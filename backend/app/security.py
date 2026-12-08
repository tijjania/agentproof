"""Auth: JWT (HS256), EIP-191 wallet verification, nonce store, API keys."""
import hashlib
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from eth_account.messages import encode_defunct
from eth_account import Account
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from . import config
from .database import get_db
from .models import ApiKey, User

_bearer = HTTPBearer(auto_error=False)

# In-memory nonce store: wallet -> (nonce, expires_epoch)
_nonce_store: dict[str, tuple[str, float]] = {}


def create_nonce(wallet: str) -> tuple[str, str]:
    nonce = secrets.token_hex(16)
    message = (
        "Sign this message to authenticate with AgentProof.\n\n"
        f"Wallet: {wallet}\n"
        f"Nonce: {nonce}"
    )
    _nonce_store[wallet] = (nonce, time.time() + config.NONCE_TTL_SECONDS)
    return nonce, message


def consume_nonce(wallet: str, message: str) -> bool:
    """Validate that `message` carries a live nonce for this wallet; consume it."""
    entry = _nonce_store.get(wallet)
    if not entry:
        return False
    nonce, expires = entry
    if time.time() > expires:
        _nonce_store.pop(wallet, None)
        return False
    if nonce not in message:
        return False
    _nonce_store.pop(wallet, None)
    return True


def verify_signature(wallet: str, message: str, signature: str) -> bool:
    """EIP-191 personal_sign recovery. Returns True iff signer == wallet."""
    try:
        recovered = Account.recover_message(
            encode_defunct(text=message), signature=signature
        )
        return recovered.lower() == wallet.lower()
    except Exception:
        return False


def approval_vote_message(
    approval_id: str, agent_id: str, decision: str, voter_wallet: str
) -> str:
    """Canonical EIP-191 message for one AgentProof approval vote."""
    return (
        "AgentProof approval vote\n"
        f"Approval ID: {approval_id}\n"
        f"Agent ID: {agent_id}\n"
        f"Decision: {decision}\n"
        f"Voter: {voter_wallet.lower()}\n"
        f"Network: {config.ME_CHAIN_ID}"
    )


def create_access_token(wallet: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": wallet.lower(),
        "iat": now,
        "exp": now + timedelta(minutes=config.JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, config.SECRET_KEY, algorithm=config.JWT_ALGORITHM)


def decode_token(token: str) -> str:
    try:
        payload = jwt.decode(
            token, config.SECRET_KEY, algorithms=[config.JWT_ALGORITHM]
        )
        return payload["sub"]
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid or expired token"
        ) from exc


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="missing bearer token"
        )
    wallet = decode_token(credentials.credentials)
    user = db.get(User, wallet)
    if user is None:
        user = User(wallet_address=wallet, role="owner")
        db.add(user)
        db.commit()
        db.refresh(user)
    return user


def get_api_key_actor(request: Request, db: Session) -> Optional[ApiKey]:
    """Validate X-API-Key header; returns the key row or None. Updates last_used_at."""
    raw = request.headers.get("X-API-Key")
    if not raw:
        return None
    prefix = raw[:11]  # ap_ + 8 chars
    digest = hashlib.sha256(raw.encode()).hexdigest()
    key = (
        db.query(ApiKey)
        .filter(ApiKey.key_hash == digest, ApiKey.key_prefix == prefix)
        .first()
    )
    if key is None:
        return None
    key.last_used_at = datetime.now(timezone.utc)
    db.commit()
    return key


def require_scopes(key: ApiKey, *scopes: str) -> None:
    if "*" in (key.scopes or []):
        return
    if not any(s in (key.scopes or []) for s in scopes):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="api key lacks required scope"
        )

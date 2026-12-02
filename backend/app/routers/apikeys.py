"""API keys: create (full key shown once), list, delete. Only the hash is stored."""
import hashlib
import secrets

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import audit
from ..models import ApiKey, User
from ..schemas import ApiKeyCreate, ApiKeyCreatedOut, ApiKeyOut
from ..security import get_current_user

router = APIRouter(prefix="/api-keys", tags=["api-keys"])


@router.post("", response_model=ApiKeyCreatedOut, status_code=status.HTTP_201_CREATED)
def create_api_key(
    body: ApiKeyCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    raw = "ap_" + secrets.token_urlsafe(32)
    prefix = raw[:11]  # ap_ + 8 chars
    key = ApiKey(
        name=body.name,
        key_prefix=prefix,
        key_hash=hashlib.sha256(raw.encode()).hexdigest(),
        owner_wallet=user.wallet_address,
        scopes=body.scopes,
    )
    db.add(key)
    db.commit()
    db.refresh(key)
    audit(db, user.wallet_address, "apikey.create", f"apikey:{key.id}",
          {"name": body.name, "prefix": prefix})
    return ApiKeyCreatedOut(
        id=key.id,
        name=key.name,
        key_prefix=key.key_prefix,
        owner_wallet=key.owner_wallet,
        scopes=list(key.scopes or []),
        created_at=key.created_at,
        last_used_at=key.last_used_at,
        api_key=raw,  # shown exactly once
    )


@router.get("", response_model=list[ApiKeyOut])
def list_api_keys(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return (
        db.query(ApiKey)
        .filter(ApiKey.owner_wallet == user.wallet_address)
        .order_by(ApiKey.created_at.desc())
        .all()
    )


@router.delete("/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_api_key(
    key_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    key = db.get(ApiKey, key_id)
    if key is None:
        raise HTTPException(status_code=404, detail="api key not found")
    if key.owner_wallet.lower() != user.wallet_address.lower():
        raise HTTPException(status_code=403, detail="not your api key")
    db.delete(key)
    db.commit()
    audit(db, user.wallet_address, "apikey.delete", f"apikey:{key_id}", {})
    return None

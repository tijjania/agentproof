"""Auth router: nonce + EIP-191 verify -> JWT."""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import audit
from ..models import User
from ..schemas import NonceOut, TokenOut, UserOut, VerifyIn, WalletIn
from ..security import (
    consume_nonce,
    create_access_token,
    create_nonce,
    get_current_user,
    verify_signature,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/nonce", response_model=NonceOut)
def get_nonce(body: WalletIn):
    nonce, message = create_nonce(body.wallet_address)
    return NonceOut(nonce=nonce, message=message)


@router.post("/verify", response_model=TokenOut)
def verify(body: VerifyIn, db: Session = Depends(get_db)):
    if not consume_nonce(body.wallet_address, body.message):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid or expired nonce — request a fresh nonce first",
        )
    if not verify_signature(body.wallet_address, body.message, body.signature):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="signature does not match wallet address",
        )
    user = db.get(User, body.wallet_address)
    if user is None:
        user = User(wallet_address=body.wallet_address, role="owner")
        db.add(user)
        db.commit()
    audit(db, body.wallet_address, "auth.verify", f"user:{body.wallet_address}", {})
    return TokenOut(access_token=create_access_token(body.wallet_address))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user

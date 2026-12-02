"""Reputation router."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import audit
from ..models import Agent, User
from ..reputation import compute_reputation
from ..schemas import ReputationOut
from ..security import get_current_user

router = APIRouter(prefix="/agents", tags=["reputation"])


@router.get("/{agent_id}/reputation", response_model=ReputationOut)
def get_reputation(agent_id: str, db: Session = Depends(get_db)):
    agent = db.get(Agent, agent_id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    return compute_reputation(db, agent)


@router.post("/{agent_id}/reputation/recompute", response_model=ReputationOut)
def recompute_reputation(
    agent_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    agent = db.get(Agent, agent_id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    rep = compute_reputation(db, agent)
    audit(db, user.wallet_address, "reputation.recompute", f"agent:{agent.id}",
          {"score": rep.score})
    return rep

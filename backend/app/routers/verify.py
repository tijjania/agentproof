"""Public agent verification — no auth required."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Activity, Agent
from ..schemas import ActivityOut, agent_out

router = APIRouter(prefix="/verify", tags=["verify"])


@router.get("/{agent_id}")
def public_verify(agent_id: str, db: Session = Depends(get_db)):
    agent = db.get(Agent, agent_id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    anchored = (
        db.query(Activity)
        .filter(Activity.agent_id == agent.id, Activity.status == "anchored")
        .order_by(Activity.created_at.desc())
        .limit(10)
        .all()
    )
    return {
        "agent": agent_out(agent),
        "verified": agent.verified_at is not None,
        "reputation_score": agent.reputation_score,
        "risk_level": agent.risk_level,
        "recent_anchored_activities": [ActivityOut.model_validate(a) for a in anchored],
    }

"""Reputation scoring — deterministic formula from API_CONTRACT.md.

start 50
+1 per verified action (cap +20)
+2 per granted approval
-5 per flagged/critical action
-10 per rejected approval
-15 if suspended
clamp 0-100
"""
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .models import Activity, Agent, Approval, Reputation


def compute_reputation(db: Session, agent: Agent) -> Reputation:
    verified = (
        db.query(Activity)
        .filter(
            Activity.agent_id == agent.id,
            Activity.status.in_(["logged", "approved", "anchored"]),
        )
        .count()
    )
    flagged = (
        db.query(Activity)
        .filter(Activity.agent_id == agent.id, Activity.severity == "critical")
        .count()
    )
    granted = (
        db.query(Approval)
        .filter(Approval.agent_id == agent.id, Approval.status == "approved")
        .count()
    )
    denied = (
        db.query(Approval)
        .filter(Approval.agent_id == agent.id, Approval.status == "rejected")
        .count()
    )
    score = 50.0
    score += min(verified, 20) * 1
    score += granted * 2
    score -= flagged * 5
    score -= denied * 10
    if agent.status == "suspended":
        score -= 15
    score = max(0.0, min(100.0, score))

    rep = db.get(Reputation, agent.id)
    if rep is None:
        rep = Reputation(agent_id=agent.id)
        db.add(rep)
    rep.score = score
    rep.verified_actions = verified
    rep.flagged_actions = flagged
    rep.approvals_granted = granted
    rep.approvals_denied = denied
    rep.last_computed = datetime.now(timezone.utc)
    agent.reputation_score = score
    db.commit()
    db.refresh(rep)
    db.refresh(agent)
    return rep

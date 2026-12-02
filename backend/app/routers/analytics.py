"""Analytics overview."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Activity, Agent, Anchor, Approval, RiskAlert

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    total_agents = db.query(Agent).count()
    active_agents = db.query(Agent).filter(Agent.status == "active").count()
    total_activities = db.query(Activity).count()
    anchored_count = db.query(Anchor).filter(Anchor.status == "checkpointed").count()
    pending_approvals = db.query(Approval).filter(Approval.status == "pending").count()
    critical_alerts = db.query(RiskAlert).filter(
        RiskAlert.level == "critical", RiskAlert.acknowledged.is_(False)
    ).count()
    avg_rep = db.query(func.avg(Agent.reputation_score)).scalar() or 0.0

    now = datetime.now(timezone.utc)
    by_day = []
    for i in range(6, -1, -1):
        day = (now - timedelta(days=i)).date()
        start = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
        end = start + timedelta(days=1)
        count = (
            db.query(Activity)
            .filter(Activity.created_at >= start, Activity.created_at < end)
            .count()
        )
        by_day.append({"date": day.isoformat(), "count": count})

    risk_breakdown = {
        level: db.query(Agent).filter(Agent.risk_level == level).count()
        for level in ("low", "medium", "high", "critical")
    }
    return {
        "total_agents": total_agents,
        "active_agents": active_agents,
        "total_activities": total_activities,
        "anchored_count": anchored_count,
        "pending_approvals": pending_approvals,
        "critical_alerts": critical_alerts,
        "avg_reputation": round(float(avg_rep), 2),
        "activities_by_day": by_day,
        "risk_breakdown": risk_breakdown,
    }

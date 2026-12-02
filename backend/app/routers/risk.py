"""Risk alerts router."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import audit
from ..models import RiskAlert, User
from ..schemas import RiskAlertOut
from ..security import get_current_user

router = APIRouter(prefix="/risk", tags=["risk"])


@router.get("/alerts", response_model=list[RiskAlertOut])
def list_alerts(
    agent_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    q = db.query(RiskAlert)
    if agent_id:
        q = q.filter(RiskAlert.agent_id == agent_id)
    return q.order_by(RiskAlert.created_at.desc()).limit(limit).all()


@router.post("/alerts/{alert_id}/acknowledge", response_model=RiskAlertOut)
def acknowledge_alert(
    alert_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    alert = db.get(RiskAlert, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="alert not found")
    alert.acknowledged = True
    db.commit()
    db.refresh(alert)
    audit(db, user.wallet_address, "risk.acknowledge", f"alert:{alert.id}", {})
    return alert

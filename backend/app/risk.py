"""Risk rules from API_CONTRACT.md.

- severity=critical -> critical alert + requires approval
- >10 activities in 60s from one agent -> high alert "burst"
- action_type in {transfer_funds, delete_data, external_payment, grant_access}
  without approval -> high alert
- failed signature verify -> critical alert
- reputation < 30 -> high alert
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from .models import Activity, Agent, RiskAlert

SENSITIVE_ACTIONS = {"transfer_funds", "delete_data", "external_payment", "grant_access"}
BURST_THRESHOLD = 10
BURST_WINDOW_SECONDS = 60


def create_alert(
    db: Session, agent_id: str, level: str, rule: str, message: str
) -> RiskAlert:
    alert = RiskAlert(
        agent_id=agent_id, level=level, rule=rule, message=message
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)
    return alert


def evaluate_activity(db: Session, agent: Agent, activity: Activity) -> list[RiskAlert]:
    alerts: list[RiskAlert] = []
    if activity.severity == "critical":
        alerts.append(
            create_alert(
                db,
                agent.id,
                "critical",
                "critical_severity",
                f"Critical activity logged: {activity.action_type} — {activity.description}",
            )
        )
    # burst: >10 activities in the last 60s
    window_start = datetime.now(timezone.utc) - timedelta(seconds=BURST_WINDOW_SECONDS)
    recent = (
        db.query(Activity)
        .filter(Activity.agent_id == agent.id, Activity.created_at >= window_start)
        .count()
    )
    if recent > BURST_THRESHOLD:
        alerts.append(
            create_alert(
                db,
                agent.id,
                "high",
                "burst",
                f"Burst detected: {recent} activities in the last 60 seconds.",
            )
        )
    # sensitive action without approval
    if activity.action_type in SENSITIVE_ACTIONS and not activity.requires_approval:
        alerts.append(
            create_alert(
                db,
                agent.id,
                "high",
                "sensitive_action_unapproved",
                f"Sensitive action '{activity.action_type}' executed without approval.",
            )
        )
    if alerts:
        agent.risk_level = "critical" if any(a.level == "critical" for a in alerts) else "high"
        db.commit()
    return alerts


def check_reputation_risk(db: Session, agent: Agent) -> RiskAlert | None:
    if agent.reputation_score < 30:
        return create_alert(
            db,
            agent.id,
            "high",
            "low_reputation",
            f"Reputation dropped below 30 (current: {agent.reputation_score:.0f}).",
        )
    return None

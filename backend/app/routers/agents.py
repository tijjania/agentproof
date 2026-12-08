"""Agent registration, identity verification, listing, owner-only PATCH."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import audit, utcnow
from ..models import Activity, Agent, RiskAlert, User
from ..reputation import compute_reputation
from ..risk import create_alert
from ..schemas import (
    ActivityOut,
    AgentCreate,
    AgentOut,
    AgentPatch,
    VerifyOwnershipIn,
    agent_out,
)
from ..security import get_current_user, verify_signature

router = APIRouter(prefix="/agents", tags=["agents"])


def _get_agent_or_404(db: Session, agent_id: str) -> Agent:
    agent = db.get(Agent, agent_id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    return agent


def _require_owner(agent: Agent, user: User):
    owners = [o.lower() for o in (agent.owners or [])]
    if user.wallet_address.lower() != agent.owner_wallet.lower() and user.wallet_address.lower() not in owners:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="only the agent owner (or a listed owner) may do this",
        )


@router.post("", response_model=AgentOut, status_code=status.HTTP_201_CREATED)
def create_agent(
    body: AgentCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    owners = list(dict.fromkeys([o.lower() for o in body.owners] + [user.wallet_address.lower()]))
    if body.approval_threshold > len(set(owners)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="approval threshold cannot exceed the number of unique owners",
        )
    agent = Agent(
        name=body.name,
        description=body.description,
        owner_wallet=user.wallet_address.lower(),
        agent_wallet=body.agent_wallet,
        public_key=body.public_key,
        category=body.category,
        status="pending",
        approval_threshold=body.approval_threshold,
        owners=owners,
        metadata_=body.metadata,
    )
    db.add(agent)
    db.commit()
    db.refresh(agent)
    compute_reputation(db, agent)
    audit(db, user.wallet_address, "agent.create", f"agent:{agent.id}", {"name": agent.name})
    return agent_out(agent)


@router.get("", response_model=list[AgentOut])
def list_agents(
    status: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    q = db.query(Agent)
    if status:
        q = q.filter(Agent.status == status)
    if search:
        like = f"%{search}%"
        q = q.filter((Agent.name.like(like)) | (Agent.description.like(like)))
    return [agent_out(a) for a in q.order_by(Agent.created_at.desc()).limit(limit).all()]


@router.get("/{agent_id}", response_model=AgentOut)
def get_agent(agent_id: str, db: Session = Depends(get_db)):
    return agent_out(_get_agent_or_404(db, agent_id))


@router.patch("/{agent_id}", response_model=AgentOut)
def patch_agent(
    agent_id: str,
    body: AgentPatch,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    agent = _get_agent_or_404(db, agent_id)
    _require_owner(agent, user)
    updates = body.model_dump(exclude_unset=True)
    next_owners = updates.get("owners", agent.owners or []) or []
    eligible_owners = {agent.owner_wallet.lower()}
    eligible_owners.update(str(owner).lower() for owner in next_owners)
    next_threshold = updates.get("approval_threshold", agent.approval_threshold)
    if next_threshold > len(eligible_owners):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="approval threshold cannot exceed the number of unique owners",
        )
    if "owners" in updates and updates["owners"] is not None:
        agent.owners = list(dict.fromkeys([o.lower() for o in updates["owners"]]))
    if "metadata" in updates and updates["metadata"] is not None:
        agent.metadata_ = updates["metadata"]
    for field in ("name", "description", "category", "status", "approval_threshold"):
        if field in updates and updates[field] is not None:
            setattr(agent, field, updates[field])
    db.commit()
    db.refresh(agent)
    compute_reputation(db, agent)
    audit(db, user.wallet_address, "agent.update", f"agent:{agent.id}", updates)
    return agent_out(agent)


@router.post("/{agent_id}/verify-ownership", response_model=AgentOut)
def verify_ownership(
    agent_id: str,
    body: VerifyOwnershipIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Verify ownership and return the FULL updated agent.

    Previously this returned only {"verified", "agent_id", "verified_at"}.
    The frontend typed that response as an Agent and rendered it as one,
    so after a successful signature the page re-rendered with owners/name/
    reputation_score missing and crashed on agent.owners.map(...). The
    contract is now: success returns the complete AgentOut (verified_at
    set, status "active"); failure is still 401 with a critical alert.
    """
    agent = _get_agent_or_404(db, agent_id)
    _require_owner(agent, user)
    if verify_signature(agent.agent_wallet, body.message, body.signature):
        agent.verified_at = utcnow()
        agent.status = "active"
        db.commit()
        db.refresh(agent)
        audit(db, user.wallet_address, "agent.verify_ownership", f"agent:{agent.id}", {"verified": True})
        return agent_out(agent)
    # Failed signature verify -> critical alert (contract risk rule)
    create_alert(
        db,
        agent.id,
        "critical",
        "failed_signature_verify",
        f"Failed ownership signature verification for agent {agent.name}.",
    )
    audit(db, user.wallet_address, "agent.verify_ownership", f"agent:{agent.id}", {"verified": False})
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="signature does not match the agent wallet",
    )


@router.get("/{agent_id}/activities", response_model=list[ActivityOut])
def list_agent_activities(
    agent_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    _get_agent_or_404(db, agent_id)
    rows = (
        db.query(Activity)
        .filter(Activity.agent_id == agent_id)
        .order_by(Activity.created_at.desc())
        .limit(limit)
        .all()
    )
    return rows

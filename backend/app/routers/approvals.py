"""Approvals: multi-owner voting; threshold reached auto-resolves activity."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import audit, utcnow
from ..models import Activity, Agent, Approval, User
from ..reputation import compute_reputation
from ..schemas import ApprovalCreate, ApprovalOut, VoteIn
from ..security import approval_vote_message, get_current_user, verify_signature

router = APIRouter(prefix="/approvals", tags=["approvals"])


def _get_approval_or_404(db: Session, approval_id: str) -> Approval:
    approval = db.get(Approval, approval_id)
    if approval is None:
        raise HTTPException(status_code=404, detail="approval not found")
    return approval


@router.get("", response_model=list[ApprovalOut])
def list_approvals(
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    q = db.query(Approval)
    if status:
        q = q.filter(Approval.status == status)
    return q.order_by(Approval.created_at.desc()).limit(limit).all()


@router.post("", response_model=ApprovalOut, status_code=status.HTTP_201_CREATED)
def create_approval(
    body: ApprovalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    agent = db.get(Agent, body.agent_id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    if body.activity_id:
        activity = db.get(Activity, body.activity_id)
        if activity is None:
            raise HTTPException(status_code=404, detail="activity not found")
        if activity.agent_id != agent.id:
            raise HTTPException(status_code=422, detail="activity does not belong to this agent")
    threshold = body.threshold if body.threshold is not None else agent.approval_threshold
    eligible_owners = {agent.owner_wallet.lower()}
    eligible_owners.update(str(owner).lower() for owner in (agent.owners or []))
    if threshold > len(eligible_owners):
        raise HTTPException(
            status_code=422,
            detail="approval threshold cannot exceed the number of unique owners",
        )
    approval = Approval(
        agent_id=body.agent_id,
        activity_id=body.activity_id,
        title=body.title,
        description=body.description,
        requested_by=user.wallet_address,
        threshold=threshold,
        status="pending",
    )
    db.add(approval)
    db.commit()
    db.refresh(approval)
    audit(db, user.wallet_address, "approval.create", f"approval:{approval.id}",
          {"agent_id": body.agent_id})
    return approval


@router.post("/{approval_id}/vote", response_model=ApprovalOut)
def vote(
    approval_id: str,
    body: VoteIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    approval = _get_approval_or_404(db, approval_id)
    if approval.status != "pending":
        raise HTTPException(status_code=409, detail=f"approval already {approval.status}")
    agent = db.get(Agent, approval.agent_id)
    owners = [o.lower() for o in (agent.owners or [])] + [agent.owner_wallet.lower()]
    voter = user.wallet_address.lower()
    if voter not in owners:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="only an agent owner may vote on this approval",
        )
    message = approval_vote_message(
        approval.id, approval.agent_id, body.decision, user.wallet_address
    )
    if not verify_signature(user.wallet_address, message, body.signature):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid approval vote signature",
        )
    votes = list(approval.votes or [])
    if any(v.get("voter", "").lower() == voter for v in votes):
        raise HTTPException(status_code=409, detail="voter has already voted")
    votes.append(
        {
            "voter": voter,
            "decision": body.decision,
            "signature": body.signature,
            "created_at": utcnow().isoformat(),
        }
    )
    approval.votes = votes
    approves = sum(1 for v in votes if v["decision"] == "approve")
    eligible_owners = {agent.owner_wallet.lower()}
    eligible_owners.update(str(owner).lower() for owner in (agent.owners or []))
    voted_wallets = {str(v.get("voter", "")).lower() for v in votes}
    remaining_owners = len(eligible_owners - voted_wallets)
    max_possible_approvals = approves + remaining_owners
    if approves >= approval.threshold:
        approval.status = "approved"
        if approval.activity_id:
            activity = db.get(Activity, approval.activity_id)
            if activity is not None and activity.status == "pending_approval":
                activity.status = "approved"
    elif max_possible_approvals < approval.threshold:
        approval.status = "rejected"
        if approval.activity_id:
            activity = db.get(Activity, approval.activity_id)
            if activity is not None and activity.status == "pending_approval":
                activity.status = "rejected"
    db.commit()
    db.refresh(approval)
    if approval.status in ("approved", "rejected"):
        compute_reputation(db, agent)
    audit(db, user.wallet_address, "approval.vote", f"approval:{approval.id}",
          {"decision": body.decision, "status": approval.status})
    return approval

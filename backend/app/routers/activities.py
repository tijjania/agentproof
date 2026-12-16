"""Activities: hash-chained logging, anchoring, chain verification."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from .. import metaearth, evm_anchor, config
from ..database import get_db
from ..nonce_lock import agent_anchor_lock, agent_write_lock
from ..helpers import (
    GENESIS_PREV_HASH,
    audit,
    payload_hash_for,
    record_hash_for,
    utcnow,
)
from ..models import Activity, Agent, Anchor, Approval, User, EvmAnchor
from ..reputation import compute_reputation
from ..risk import check_reputation_risk, evaluate_activity
from ..schemas import ActivityCreate, ActivityOut, AnchorOut, EvmAnchorOut
from ..security import decode_token, get_api_key_actor, require_scopes

router = APIRouter(tags=["activities"])
_bearer = HTTPBearer(auto_error=False)


def get_activity_actor(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> tuple[str, str]:
    """Activity ingest auth: Bearer JWT (actor=user) OR X-API-Key (actor=key).
    Returns (actor_wallet, auth_kind). Raises 401 if neither is valid."""
    if credentials is not None:
        wallet = decode_token(credentials.credentials)
        user = db.get(User, wallet)
        if user is None:
            user = User(wallet_address=wallet, role="owner")
            db.add(user)
            db.commit()
        return wallet, "jwt"
    key = get_api_key_actor(request, db)
    if key is not None:
        require_scopes(key, "activities:write")
        return key.owner_wallet, "api_key"
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="bearer token or X-API-Key required",
    )


def _get_agent_or_404(db: Session, agent_id: str) -> Agent:
    agent = db.get(Agent, agent_id)
    if agent is None:
        raise HTTPException(status_code=404, detail="agent not found")
    return agent




def _require_agent_owner(agent: Agent, wallet: str) -> None:
    """Allow only the primary owner or a configured additional owner."""
    eligible = {agent.owner_wallet.lower()}
    eligible.update(str(owner).lower() for owner in (agent.owners or []))
    if wallet.lower() not in eligible:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="only an agent owner may perform this action",
        )

def log_activity(
    db: Session, agent: Agent, body: ActivityCreate, actor_wallet: str
) -> Activity:
    """Shared core: hash chain + risk rules + approval creation + reputation.

    Serialized per agent: reading the chain head and appending must be
    atomic, or concurrent creates fork the hash chain (two activities
    with the same prev_hash). Timestamps are forced strictly monotonic
    per agent so created_at ordering always matches chain order, even
    on coarse-grained clocks.
    """
    with agent_write_lock(agent.id):
        return _log_activity_locked(db, agent, body, actor_wallet)


def _log_activity_locked(
    db: Session, agent: Agent, body: ActivityCreate, actor_wallet: str
) -> Activity:
    from datetime import timedelta, timezone

    last = (
        db.query(Activity)
        .filter(Activity.agent_id == agent.id)
        .order_by(Activity.created_at.desc())
        .first()
    )
    prev_hash = last.record_hash if last else GENESIS_PREV_HASH
    created_at = utcnow()
    if last is not None:
        last_created = last.created_at
        if last_created.tzinfo is None:
            # SQLite round-trips datetimes without tzinfo; stored values
            # are UTC.
            last_created = last_created.replace(tzinfo=timezone.utc)
        if created_at <= last_created:
            created_at = last_created + timedelta(microseconds=1)
    phash = payload_hash_for(body.payload)
    rhash = record_hash_for(prev_hash, phash, created_at)

    requires_approval = bool(body.requires_approval or body.severity == "critical")
    if requires_approval:
        eligible_owners = {agent.owner_wallet.lower()}
        eligible_owners.update(str(owner).lower() for owner in (agent.owners or []))
        if agent.approval_threshold > len(eligible_owners):
            raise HTTPException(
                status_code=409,
                detail="agent approval threshold exceeds its number of unique owners",
            )
    status_value = "pending_approval" if requires_approval else "logged"

    activity = Activity(
        agent_id=agent.id,
        action_type=body.action_type,
        description=body.description,
        payload_hash=phash,
        prev_hash=prev_hash,
        record_hash=rhash,
        severity=body.severity,
        requires_approval=requires_approval,
        status=status_value,
        created_at=created_at,
    )
    db.add(activity)
    db.commit()
    db.refresh(activity)

    if requires_approval:
        approval = Approval(
            agent_id=agent.id,
            activity_id=activity.id,
            title=f"Approval required: {body.action_type}",
            description=body.description,
            requested_by=actor_wallet,
            threshold=agent.approval_threshold,
            status="pending",
        )
        db.add(approval)
        db.commit()

    evaluate_activity(db, agent, activity)
    compute_reputation(db, agent)
    check_reputation_risk(db, agent)
    audit(
        db,
        actor_wallet,
        "activity.create",
        f"activity:{activity.id}",
        {"agent_id": agent.id, "action_type": body.action_type, "severity": body.severity},
    )
    return activity


@router.post(
    "/agents/{agent_id}/activities",
    response_model=ActivityOut,
    status_code=status.HTTP_201_CREATED,
)
def create_activity(
    agent_id: str,
    body: ActivityCreate,
    db: Session = Depends(get_db),
    actor: tuple[str, str] = Depends(get_activity_actor),
):
    agent = _get_agent_or_404(db, agent_id)
    actor_wallet, _kind = actor
    _require_agent_owner(agent, actor_wallet)
    return log_activity(db, agent, body, actor_wallet)


@router.get("/activities", response_model=list[ActivityOut])
def list_activities(
    agent_id: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    q = db.query(Activity)
    if agent_id:
        q = q.filter(Activity.agent_id == agent_id)
    if severity:
        q = q.filter(Activity.severity == severity)
    return q.order_by(Activity.created_at.desc()).limit(limit).all()


@router.post("/activities/{activity_id}/anchor", response_model=AnchorOut)
def anchor_activity(
    activity_id: str,
    db: Session = Depends(get_db),
    actor: tuple[str, str] = Depends(get_activity_actor),
):
    """Create an honest Meta Earth Hub checkpoint.

    This endpoint does not broadcast an EVM transaction. Real EVM anchoring
    will be implemented separately and must store a genuine transaction hash.
    """
    activity = db.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status_code=404, detail="activity not found")

    actor_wallet, _kind = actor
    agent = _get_agent_or_404(db, activity.agent_id)
    _require_agent_owner(agent, actor_wallet)

    existing = (
        db.query(Anchor)
        .filter(Anchor.activity_id == activity.id)
        .order_by(Anchor.created_at.desc())
        .first()
    )

    # Return a completed anchor rather than creating another one.
    if existing is not None and existing.status in ("checkpointed", "broadcast"):
        return existing

    # Only ordinary logged activities or approved activities are eligible.
    if activity.status not in ("logged", "approved"):
        raise HTTPException(
            status_code=409,
            detail=f"activity cannot be anchored while status is '{activity.status}'",
        )

    if activity.requires_approval and activity.status != "approved":
        raise HTTPException(
            status_code=409,
            detail="activity requires approval before anchoring",
        )

    try:
        checkpoint = metaearth.fetch_latest_block_checkpoint()
    except metaearth.MetaEarthUnavailable:
        if existing is None:
            existing = Anchor(
                activity_id=activity.id,
                record_hash=activity.record_hash,
                status="pending",
            )
            db.add(existing)
        else:
            existing.status = "pending"

        db.commit()
        db.refresh(existing)
        audit(
            db,
            actor_wallet,
            "activity.anchor_failed",
            f"activity:{activity.id}",
            {"reason": "metaearth unreachable", "anchor_id": existing.id},
        )
        return existing

    if existing is None:
        existing = Anchor(
            activity_id=activity.id,
            record_hash=activity.record_hash,
        )
        db.add(existing)

    existing.record_hash = activity.record_hash
    existing.me_block_height = checkpoint["height"]
    existing.me_block_hash = checkpoint["hash"]
    existing.tx_hash = None
    existing.status = "checkpointed"

    activity.status = "anchored"
    db.commit()
    db.refresh(existing)

    audit(
        db,
        actor_wallet,
        "activity.anchor",
        f"activity:{activity.id}",
        {
            "anchor_id": existing.id,
            "me_block_height": checkpoint["height"],
            "me_block_hash": checkpoint["hash"],
        },
    )
    return existing




@router.get(
    "/activities/{activity_id}/anchor/evm",
    response_model=EvmAnchorOut | None,
)
def get_activity_evm_anchor(activity_id: str, db: Session = Depends(get_db)):
    """Persisted EVM anchor state for dashboard reloads (null if none).

    Read-only: never broadcasts. The backend record is authoritative.
    """
    activity = db.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status_code=404, detail="activity not found")
    return (
        db.query(EvmAnchor)
        .filter(EvmAnchor.activity_id == activity_id)
        .order_by(EvmAnchor.created_at.desc())
        .first()
    )


@router.post(
    "/activities/{activity_id}/anchor/evm",
    response_model=EvmAnchorOut,
)
def anchor_activity_evm(
    activity_id: str,
    db: Session = Depends(get_db),
    actor: tuple[str, str] = Depends(get_activity_actor),
):
    """Serialize all EVM anchor and recovery operations for this agent."""
    activity = db.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status_code=404, detail="activity not found")

    agent = _get_agent_or_404(db, activity.agent_id)
    actor_wallet, _kind = actor
    _require_agent_owner(agent, actor_wallet)

    with agent_anchor_lock(agent.id):
        return _anchor_activity_evm_impl(activity_id, db, actor)


def _anchor_activity_evm_impl(
    activity_id: str,
    db: Session,
    actor: tuple[str, str],
):
    """Broadcast and verify a genuine Meta Earth EVM ActivityAnchor transaction."""
    activity = db.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status_code=404, detail="activity not found")

    actor_wallet, _kind = actor
    agent = _get_agent_or_404(db, activity.agent_id)
    _require_agent_owner(agent, actor_wallet)

    if activity.status not in ("logged", "approved", "anchored"):
        raise HTTPException(
            status_code=409,
            detail=f"activity cannot be EVM-anchored while status is '{activity.status}'",
        )

    if activity.requires_approval:
        approved_record = (
            db.query(Approval)
            .filter(
                Approval.activity_id == activity.id,
                Approval.status == "approved",
            )
            .first()
        )
        if approved_record is None:
            raise HTTPException(
                status_code=409,
                detail="activity requires an approved approval record before EVM anchoring",
            )

    if not config.ME_EVM_RPC_URL or not config.ME_EVM_PRIVATE_KEY:
        raise HTTPException(
            status_code=503,
            detail="EVM anchoring is not configured",
        )

    contract = config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS
    if not contract:
        raise HTTPException(
            status_code=503,
            detail="ActivityAnchor contract address is not configured",
        )

    existing = (
        db.query(EvmAnchor)
        .filter(EvmAnchor.activity_id == activity.id)
        .first()
    )

    if existing is not None:
        if existing.status == "confirmed" and existing.verified:
            return existing

        if existing.tx_hash:
            # Recover an already-broadcast transaction. Never broadcast it again.
            try:
                if existing.signed_raw_transaction:
                    if existing.nonce is None:
                        raise evm_anchor.EvmAnchorError(
                            "Prepared transaction is missing its saved nonce"
                        )

                    result = evm_anchor.resume_prepared_activity_anchor(
                        agent.id,
                        activity.record_hash,
                        activity.prev_hash,
                        existing.tx_hash,
                        existing.nonce,
                        existing.signed_raw_transaction,
                    )
                else:
                    # Legacy records: confirm only; never rebroadcast them.
                    result = evm_anchor.confirm_activity_anchor(
                        agent.id,
                        activity.record_hash,
                        activity.prev_hash,
                        existing.tx_hash,
                    )
            except evm_anchor.EvmAnchorError as exc:
                raise HTTPException(status_code=503, detail=str(exc)) from exc

            existing.agent_id_bytes32 = result["agent_id_bytes32"]
            existing.record_hash = result["record_hash"]
            existing.prev_hash = activity.prev_hash
            existing.chain_id = result["chain_id"]
            existing.contract_address = result["contract_address"]
            existing.block_number = result["block_number"]
            existing.block_hash = result["block_hash"]
            existing.status = "confirmed"
            existing.verified = result["verified"]

            activity.status = "anchored"
            db.commit()
            db.refresh(existing)

            audit(
                db,
                actor_wallet,
                "activity.evm_anchor.recovered",
                f"activity:{activity.id}",
                {
                    "evm_anchor_id": existing.id,
                    "tx_hash": existing.tx_hash,
                    "chain_id": existing.chain_id,
                    "block_number": existing.block_number,
                    "verified": existing.verified,
                },
            )
            return existing

        if existing.signed_raw_transaction:
            # A signed transaction exists without its hash. The prepared
            # callback writes both in one commit before broadcast, so this
            # state means the record was tampered with or partially
            # restored. Never broadcast over it.
            raise HTTPException(
                status_code=409,
                detail=(
                    "An EVM anchor record has a signed transaction without "
                    "a transaction hash. It requires investigation before "
                    "another broadcast."
                ),
            )

        # No transaction hash and no signed transaction: the signed
        # transaction is persisted strictly before broadcast, so this
        # intent provably never reached the network (pre-broadcast
        # failure, out-of-order head mismatch, or process death). Reuse
        # the record for a fresh attempt instead of bricking the activity.
        pending = existing
    else:
        pending = None

    # Persist an intent record before attempting the external transaction.
    from eth_utils import keccak, to_checksum_address

    if pending is None:
        pending = EvmAnchor(activity_id=activity.id, agent_id=agent.id)
        db.add(pending)

    pending.agent_id_bytes32 = "0x" + keccak(text=agent.id).hex()
    pending.record_hash = activity.record_hash.removeprefix("0x").lower()
    pending.prev_hash = activity.prev_hash.removeprefix("0x").lower()
    pending.chain_id = config.ME_EVM_CHAIN_ID
    pending.contract_address = to_checksum_address(contract)
    pending.tx_hash = None
    pending.nonce = None
    pending.signed_raw_transaction = None
    pending.block_number = None
    pending.block_hash = None
    pending.status = "pending"
    pending.verified = False

    try:
        db.commit()
        db.refresh(pending)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="An EVM anchor request already exists for this activity",
        )

    def save_prepared_transaction(
        tx_hash: str,
        nonce: int,
        raw_transaction: str,
    ) -> None:
        pending.tx_hash = tx_hash
        pending.nonce = nonce
        pending.signed_raw_transaction = raw_transaction
        pending.status = "prepared"
        db.commit()
        db.refresh(pending)

    try:
        result = evm_anchor.broadcast_activity_anchor(
            agent.id,
            activity.record_hash,
            activity.prev_hash,
            on_prepared=save_prepared_transaction,
        )
    except evm_anchor.EvmAnchorError as exc:
        db.refresh(pending)
        if pending.tx_hash and pending.signed_raw_transaction:
            # Keep the prepared transaction available for exact recovery.
            pending.status = "prepared"
        elif pending.tx_hash:
            pending.status = "broadcast"
        else:
            pending.status = "failed"
        db.commit()
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        db.rollback()
        # Log only the exception type: exception text from the DB layer
        # can embed statement parameters, including the signed raw
        # transaction, which must never reach logs.
        import logging

        logging.getLogger(__name__).error(
            "EVM anchoring failed unexpectedly: %s", type(exc).__name__
        )
        raise HTTPException(
            status_code=500,
            detail="Unexpected EVM anchoring error; inspect the anchor record before retrying",
        )

    pending.agent_id_bytes32 = result["agent_id_bytes32"]
    pending.record_hash = result["record_hash"]
    pending.prev_hash = result["prev_hash"]
    pending.chain_id = result["chain_id"]
    pending.contract_address = result["contract_address"]
    pending.tx_hash = result["tx_hash"]
    pending.block_number = result["block_number"]
    pending.block_hash = result["block_hash"]
    pending.status = "confirmed"
    pending.verified = result["verified"]

    activity.status = "anchored"
    db.commit()
    db.refresh(pending)

    audit(
        db,
        actor_wallet,
        "activity.evm_anchor",
        f"activity:{activity.id}",
        {
            "evm_anchor_id": pending.id,
            "tx_hash": pending.tx_hash,
            "chain_id": pending.chain_id,
            "block_number": pending.block_number,
            "verified": pending.verified,
        },
    )

    return pending


@router.get("/activities/{activity_id}/verify")
def verify_activity(activity_id: str, db: Session = Depends(get_db)):
    """Recompute the hash chain for one activity and check its linkage."""
    activity = db.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status_code=404, detail="activity not found")
    # Recompute record hash from stored fields (chain linkage check):
    # payload hash cannot be recomputed without the original payload, so we
    # verify the stored record_hash matches prev_hash + payload_hash + ts.
    expected = record_hash_for(activity.prev_hash, activity.payload_hash, activity.created_at)
    chain_valid = expected == activity.record_hash
    # Also verify this record is the prev_hash of the next record (if any).
    nxt = (
        db.query(Activity)
        .filter(Activity.agent_id == activity.agent_id,
                Activity.created_at > activity.created_at)
        .order_by(Activity.created_at.asc())
        .first()
    )
    next_link_ok = True if nxt is None else (nxt.prev_hash == activity.record_hash)
    return {
        "valid": bool(chain_valid and next_link_ok),
        "record_hash": activity.record_hash,
        "payload_hash": activity.payload_hash,
        "prev_hash": activity.prev_hash,
        "chain_link_valid": bool(chain_valid),
        "next_link_valid": bool(next_link_ok),
    }

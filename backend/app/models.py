"""SQLAlchemy models — one per entity in API_CONTRACT.md."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    wallet_address: Mapped[str] = mapped_column(String(64), primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    role: Mapped[str] = mapped_column(String(16), default="owner")  # owner|admin|viewer
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class Agent(Base):
    __tablename__ = "agents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    owner_wallet: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    agent_wallet: Mapped[str] = mapped_column(String(64), nullable=False)
    public_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    category: Mapped[str] = mapped_column(String(64), default="general")
    status: Mapped[str] = mapped_column(
        String(16), default="pending"
    )  # active|suspended|revoked|pending
    reputation_score: Mapped[float] = mapped_column(Float, default=50.0)
    risk_level: Mapped[str] = mapped_column(String(16), default="low")  # low|medium|high|critical
    approval_threshold: Mapped[int] = mapped_column(Integer, default=1)
    owners: Mapped[list] = mapped_column(JSON, default=list)  # list of wallet addresses
    metadata_: Mapped[dict] = mapped_column("metadata", JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Activity(Base):
    __tablename__ = "activities"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    action_type: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    prev_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    record_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), default="info")  # info|warning|critical
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(
        String(24), default="logged"
    )  # logged|pending_approval|approved|rejected|anchored
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class Anchor(Base):
    __tablename__ = "anchors"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    activity_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    record_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    me_block_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    me_block_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    tx_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    # pending|checkpointed|broadcast (only with a REAL tx hash)|failed
    status: Mapped[str] = mapped_column(String(16), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class Approval(Base):
    __tablename__ = "approvals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    activity_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    title: Mapped[str] = mapped_column(String(256), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    requested_by: Mapped[str] = mapped_column(String(64), nullable=False)
    threshold: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(
        String(16), default="pending"
    )  # pending|approved|rejected|expired
    votes: Mapped[list] = mapped_column(
        JSON, default=list
    )  # [{voter, decision, signature, created_at}]
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class Reputation(Base):
    __tablename__ = "reputations"

    agent_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    score: Mapped[float] = mapped_column(Float, default=50.0)
    verified_actions: Mapped[int] = mapped_column(Integer, default=0)
    flagged_actions: Mapped[int] = mapped_column(Integer, default=0)
    approvals_granted: Mapped[int] = mapped_column(Integer, default=0)
    approvals_denied: Mapped[int] = mapped_column(Integer, default=0)
    last_computed: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class RiskAlert(Base):
    __tablename__ = "risk_alerts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    level: Mapped[str] = mapped_column(String(16), nullable=False)  # low|medium|high|critical
    rule: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)


class ApiKey(Base):
    __tablename__ = "api_keys"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    key_prefix: Mapped[str] = mapped_column(String(16), nullable=False)
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    owner_wallet: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    scopes: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    actor_wallet: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(128), nullable=False)
    resource: Mapped[str] = mapped_column(String(256), nullable=False)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class EvmAnchor(Base):
    __tablename__ = "evm_anchors"
    __table_args__ = (
        UniqueConstraint("activity_id", name="uq_evm_anchors_activity_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    activity_id: Mapped[str] = mapped_column(String(36), nullable=False)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)

    agent_id_bytes32: Mapped[str] = mapped_column(String(66), nullable=False)
    record_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    prev_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    chain_id: Mapped[int] = mapped_column(Integer, nullable=False)
    contract_address: Mapped[str] = mapped_column(String(42), nullable=False)

    tx_hash: Mapped[str | None] = mapped_column(
        String(66), nullable=True, unique=True
    )
    nonce: Mapped[int | None] = mapped_column(Integer, nullable=True)
    signed_raw_transaction: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    block_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    block_hash: Mapped[str | None] = mapped_column(String(66), nullable=True)

    status: Mapped[str] = mapped_column(String(24), default="pending")
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)

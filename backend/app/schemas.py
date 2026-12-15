"""Pydantic v2 schemas — request/response shapes per API_CONTRACT.md."""
import re
from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator

WALLET_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
HEX64_RE = re.compile(r"^[0-9a-fA-F]{64}$")


def _norm_wallet(v: str) -> str:
    if not WALLET_RE.match(v or ""):
        raise ValueError("wallet address must be 0x + 40 hex chars")
    return v.lower()


class WalletIn(BaseModel):
    wallet_address: str

    @field_validator("wallet_address")
    @classmethod
    def _wallet(cls, v: str) -> str:
        return _norm_wallet(v)


class NonceOut(BaseModel):
    nonce: str
    message: str


class VerifyIn(BaseModel):
    wallet_address: str
    message: str = Field(min_length=1)
    signature: str = Field(min_length=1)

    @field_validator("wallet_address")
    @classmethod
    def _wallet(cls, v: str) -> str:
        return _norm_wallet(v)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    wallet_address: str
    display_name: Optional[str] = None
    role: str
    created_at: datetime

    model_config = {"from_attributes": True}


# ---- Agents ----
class AgentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: str = Field(default="", max_length=2000)
    agent_wallet: str
    public_key: Optional[str] = Field(default=None, max_length=256)
    category: str = Field(default="general", max_length=64)
    approval_threshold: int = Field(default=1, ge=1, le=10)
    owners: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("agent_wallet")
    @classmethod
    def _agent_wallet(cls, v: str) -> str:
        return _norm_wallet(v)

    @field_validator("owners")
    @classmethod
    def _owners(cls, v: list[str]) -> list[str]:
        return [_norm_wallet(w) for w in v]


class AgentPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    description: Optional[str] = Field(default=None, max_length=2000)
    category: Optional[str] = Field(default=None, max_length=64)
    status: Optional[str] = None
    approval_threshold: Optional[int] = Field(default=None, ge=1, le=10)
    owners: Optional[list[str]] = None
    metadata: Optional[dict[str, Any]] = None

    @field_validator("status")
    @classmethod
    def _status(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in ("active", "suspended", "revoked", "pending"):
            raise ValueError("invalid status")
        return v

    @field_validator("owners")
    @classmethod
    def _owners(cls, v: Optional[list[str]]) -> Optional[list[str]]:
        if v is None:
            return v
        return [_norm_wallet(w) for w in v]


class AgentOut(BaseModel):
    id: str
    name: str
    description: str
    owner_wallet: str
    agent_wallet: str
    public_key: Optional[str] = None
    category: str
    status: str
    reputation_score: float
    risk_level: str
    approval_threshold: int
    owners: list[str]
    metadata: dict[str, Any]
    created_at: datetime
    verified_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class VerifyOwnershipIn(BaseModel):
    message: str = Field(min_length=1)
    signature: str = Field(min_length=1)


# ---- Activities ----
class ActivityCreate(BaseModel):
    action_type: str = Field(min_length=1, max_length=128)
    description: str = Field(default="", max_length=2000)
    severity: str = Field(default="info")
    requires_approval: bool = False
    payload: dict[str, Any] = Field(default_factory=dict)

    @field_validator("severity")
    @classmethod
    def _severity(cls, v: str) -> str:
        if v not in ("info", "warning", "critical"):
            raise ValueError("severity must be info|warning|critical")
        return v


class ActivityOut(BaseModel):
    id: str
    agent_id: str
    action_type: str
    description: str
    payload_hash: str
    prev_hash: str
    record_hash: str
    severity: str
    requires_approval: bool
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class AnchorOut(BaseModel):
    id: str
    activity_id: str
    record_hash: str
    me_block_height: Optional[int] = None
    me_block_hash: Optional[str] = None
    tx_hash: Optional[str] = None
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class EvmAnchorOut(BaseModel):
    id: str
    activity_id: str
    agent_id: str
    agent_id_bytes32: str
    record_hash: str
    prev_hash: str
    chain_id: int
    contract_address: str
    tx_hash: Optional[str] = None
    block_number: Optional[int] = None
    block_hash: Optional[str] = None
    status: str
    verified: bool
    created_at: datetime

    model_config = {"from_attributes": True}

# ---- Approvals ----
class ApprovalCreate(BaseModel):
    agent_id: str = Field(min_length=1)
    activity_id: Optional[str] = None
    title: str = Field(min_length=1, max_length=256)
    description: str = Field(default="", max_length=2000)
    threshold: Optional[int] = Field(default=None, ge=1, le=10)


class ApprovalOut(BaseModel):
    id: str
    agent_id: str
    activity_id: Optional[str] = None
    title: str
    description: str
    requested_by: str
    threshold: int
    status: str
    votes: list[dict[str, Any]]
    created_at: datetime

    model_config = {"from_attributes": True}


class VoteIn(BaseModel):
    decision: str
    signature: str = Field(min_length=1)

    @field_validator("decision")
    @classmethod
    def _decision(cls, v: str) -> str:
        if v not in ("approve", "reject"):
            raise ValueError("decision must be approve|reject")
        return v


# ---- Reputation / Risk ----
class ReputationOut(BaseModel):
    agent_id: str
    score: float
    verified_actions: int
    flagged_actions: int
    approvals_granted: int
    approvals_denied: int
    last_computed: datetime

    model_config = {"from_attributes": True}


class RiskAlertOut(BaseModel):
    id: str
    agent_id: str
    level: str
    rule: str
    message: str
    created_at: datetime
    acknowledged: bool

    model_config = {"from_attributes": True}


# ---- API keys ----
class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    scopes: list[str] = Field(default_factory=lambda: ["activities:write"])


class ApiKeyOut(BaseModel):
    id: str
    name: str
    key_prefix: str
    owner_wallet: str
    scopes: list[str]
    created_at: datetime
    last_used_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class ApiKeyCreatedOut(ApiKeyOut):
    api_key: str  # shown exactly once


class AuditLogOut(BaseModel):
    id: str
    actor_wallet: str
    action: str
    resource: str
    details: dict[str, Any]
    created_at: datetime

    model_config = {"from_attributes": True}


def agent_out(a) -> AgentOut:
    """AgentOut builder — model stores metadata under `metadata_` (SQLAlchemy
    reserves the `metadata` attribute name), so build the response explicitly."""
    return AgentOut(
        id=a.id,
        name=a.name,
        description=a.description,
        owner_wallet=a.owner_wallet,
        agent_wallet=a.agent_wallet,
        public_key=a.public_key,
        category=a.category,
        status=a.status,
        reputation_score=a.reputation_score,
        risk_level=a.risk_level,
        approval_threshold=a.approval_threshold,
        owners=list(a.owners or []),
        metadata=dict(a.metadata_ or {}),
        created_at=a.created_at,
        verified_at=a.verified_at,
    )

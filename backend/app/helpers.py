"""Shared helpers: hash chain + audit logging."""
import hashlib
import json
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .models import AuditLog

GENESIS_PREV_HASH = "0" * 64


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def payload_hash_for(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return sha256_hex(canonical.encode())


def record_hash_for(prev_hash: str, payload_hash: str, created_at: datetime) -> str:
    # Normalize to naive UTC ISO so the hash is identical before/after a
    # SQLite round-trip (SQLite stores datetimes without tzinfo).
    ts = created_at
    if ts.tzinfo is not None:
        ts = ts.astimezone(timezone.utc).replace(tzinfo=None)
    material = f"{prev_hash}:{payload_hash}:{ts.isoformat()}"
    return sha256_hex(material.encode())


def audit(db: Session, actor_wallet: str, action: str, resource: str, details: dict | None = None):
    entry = AuditLog(
        actor_wallet=actor_wallet,
        action=action,
        resource=resource,
        details=details or {},
    )
    db.add(entry)
    db.commit()
    return entry


def utcnow() -> datetime:
    return datetime.now(timezone.utc)

"""Cross-worker EVM signer nonce coordination."""
import hashlib
import threading
from contextlib import contextmanager

from sqlalchemy import text

from .database import engine


_local_locks: dict[str, threading.Lock] = {}
_local_locks_guard = threading.Lock()


def _local_lock_for(signer: str) -> threading.Lock:
    key = signer.lower()
    with _local_locks_guard:
        if key not in _local_locks:
            _local_locks[key] = threading.Lock()
        return _local_locks[key]


def _postgres_lock_key(signer: str) -> tuple[int, int]:
    digest = hashlib.sha256(signer.lower().encode("utf-8")).digest()
    first = int.from_bytes(digest[:4], "big", signed=True)
    second = int.from_bytes(digest[4:8], "big", signed=True)
    return first, second


@contextmanager
def signer_nonce_lock(signer: str):
    """Serialize nonce allocation for one signer.

    PostgreSQL uses a session-level advisory lock on a dedicated connection.
    SQLite uses a process-local thread lock for development and tests.
    """
    if not signer or not signer.strip():
        raise ValueError("Signer address is required for nonce locking")

    if engine.dialect.name == "postgresql":
        key1, key2 = _postgres_lock_key(signer)
        connection = engine.connect()
        lock_acquired = False

        try:
            connection.execute(
                text("SELECT pg_advisory_lock(:key1, :key2)"),
                {"key1": key1, "key2": key2},
            ).scalar_one()
            lock_acquired = True

            try:
                yield
            finally:
                try:
                    unlocked = connection.execute(
                        text("SELECT pg_advisory_unlock(:key1, :key2)"),
                        {"key1": key1, "key2": key2},
                    ).scalar_one()

                    if unlocked is not True:
                        raise RuntimeError(
                            "PostgreSQL signer advisory lock was not released"
                        )
                except Exception:
                    # Never return a connection that may still hold a
                    # session-level advisory lock to the connection pool.
                    connection.invalidate()
                    raise
        finally:
            connection.close()
    else:
        lock = _local_lock_for(signer)
        with lock:
            yield


@contextmanager
def agent_anchor_lock(agent_id: str):
    """Serialize EVM anchoring operations for one agent across workers."""
    if not agent_id or not agent_id.strip():
        raise ValueError("Agent ID is required for anchor locking")

    with signer_nonce_lock(f"agent-anchor:{agent_id}"):
        yield


# Activity creation appends to the same per-agent hash chain that
# anchoring reads, so it shares the per-agent serialization lock.
# Lock ordering everywhere: agent lock first, signer nonce lock second
# (the signer lock is a leaf; nothing acquires an agent lock while
# holding it), so no deadlock cycle exists.
agent_write_lock = agent_anchor_lock

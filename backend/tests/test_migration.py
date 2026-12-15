"""Alembic migration tests on throwaway SQLite databases.

Runs the real alembic CLI in a subprocess with DATABASE_URL pointed at
a temp file, exactly as an operator would. Never touches production.
"""
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


def _alembic(db_path: Path, *args: str) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    env["DATABASE_URL"] = f"sqlite:///{db_path}"
    result = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    return result


def _tables(db_path: Path) -> set:
    with sqlite3.connect(db_path) as conn:
        return {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }


def _columns(db_path: Path, table: str) -> set:
    with sqlite3.connect(db_path) as conn:
        return {
            row[1] for row in conn.execute(f"PRAGMA table_info({table})")
        }


def _indexes(db_path: Path, table: str) -> dict:
    with sqlite3.connect(db_path) as conn:
        return {
            row[1]: row[2]  # name -> unique flag
            for row in conn.execute(f"PRAGMA index_list({table})")
        }


def test_migration_upgrade_downgrade_upgrade_fresh_db(tmp_path):
    db = tmp_path / "fresh.db"

    _alembic(db, "upgrade", "head")
    assert "evm_anchors" in _tables(db)
    columns = _columns(db, "evm_anchors")
    assert {"nonce", "signed_raw_transaction", "tx_hash"} <= columns
    indexes = _indexes(db, "evm_anchors")
    assert "ix_evm_anchors_agent_id" in indexes
    # Unique constraints exist (as unique indexes on SQLite).
    assert any(unique for unique in indexes.values())

    _alembic(db, "downgrade", "base")
    # Downgrade fully reverses upgrade: table (and its constraints and
    # indexes) are gone, not just the recovery columns.
    assert "evm_anchors" not in _tables(db)

    _alembic(db, "upgrade", "head")
    assert "evm_anchors" in _tables(db)
    assert {"nonce", "signed_raw_transaction"} <= _columns(db, "evm_anchors")


def test_migration_upgrade_existing_bare_table(tmp_path):
    """A pre-existing evm_anchors without recovery fields/constraints
    is extended in place, and downgrade still removes it cleanly."""
    db = tmp_path / "existing.db"
    with sqlite3.connect(db) as conn:
        conn.execute(
            """
            CREATE TABLE evm_anchors (
                id VARCHAR(36) PRIMARY KEY,
                activity_id VARCHAR(36) NOT NULL,
                agent_id VARCHAR(36) NOT NULL,
                agent_id_bytes32 VARCHAR(66) NOT NULL,
                record_hash VARCHAR(64) NOT NULL,
                prev_hash VARCHAR(64) NOT NULL,
                chain_id INTEGER NOT NULL,
                contract_address VARCHAR(42) NOT NULL,
                tx_hash VARCHAR(66),
                block_number INTEGER,
                block_hash VARCHAR(66),
                status VARCHAR(24) NOT NULL,
                verified BOOLEAN NOT NULL,
                created_at DATETIME NOT NULL
            )
            """
        )
        conn.execute(
            "INSERT INTO evm_anchors VALUES "
            "('id1','act1','agent1','0x00','aa','bb',400,'0x11',"
            "NULL,NULL,NULL,'pending',0,'2026-12-15 00:00:00')"
        )
        conn.commit()

    _alembic(db, "upgrade", "head")
    assert {"nonce", "signed_raw_transaction"} <= _columns(db, "evm_anchors")
    indexes = _indexes(db, "evm_anchors")
    assert "ix_evm_anchors_agent_id" in indexes
    assert any(unique for unique in indexes.values())
    # Existing row survives the upgrade.
    with sqlite3.connect(db) as conn:
        assert conn.execute(
            "SELECT COUNT(*) FROM evm_anchors"
        ).fetchone()[0] == 1

    _alembic(db, "downgrade", "base")
    assert "evm_anchors" not in _tables(db)


def test_migration_upgrade_is_idempotent_after_create_all(tmp_path):
    """If the app already created the full table via create_all, the
    migration must be a no-op rather than erroring."""
    db = tmp_path / "createall.db"
    env = dict(os.environ)
    env["DATABASE_URL"] = f"sqlite:///{db}"
    result = subprocess.run(
        [
            sys.executable, "-c",
            "from app.database import init_db; init_db()",
        ],
        cwd=BACKEND, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "evm_anchors" in _tables(db)

    _alembic(db, "upgrade", "head")
    assert {"nonce", "signed_raw_transaction"} <= _columns(db, "evm_anchors")

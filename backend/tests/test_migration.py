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
    """name -> (unique flag, origin: 'c' create, 'u' unique, 'pk')."""
    with sqlite3.connect(db_path) as conn:
        return {
            row[1]: (row[2], row[3])
            for row in conn.execute(f"PRAGMA index_list({table})")
        }


def _has_unique_constraint(db_path: Path, table: str) -> bool:
    return any(
        unique and origin == "u"
        for unique, origin in _indexes(db_path, table).values()
    )


def test_migration_upgrade_downgrade_upgrade_fresh_db(tmp_path):
    db = tmp_path / "fresh.db"

    _alembic(db, "upgrade", "head")
    assert "evm_anchors" in _tables(db)
    columns = _columns(db, "evm_anchors")
    assert {"nonce", "signed_raw_transaction", "tx_hash"} <= columns
    indexes = _indexes(db, "evm_anchors")
    assert "ix_evm_anchors_agent_id" in indexes
    # Unique constraints exist (as unique indexes on SQLite).
    assert _has_unique_constraint(db, "evm_anchors")

    _alembic(db, "downgrade", "base")
    # This migration created the table, so downgrade drops it (with
    # its constraints and indexes), and the provenance marker is gone.
    assert "evm_anchors" not in _tables(db)
    assert "agentproof_migration_state" not in _tables(db)

    _alembic(db, "upgrade", "head")
    assert "evm_anchors" in _tables(db)
    assert {"nonce", "signed_raw_transaction"} <= _columns(db, "evm_anchors")


def test_migration_upgrade_existing_bare_table(tmp_path):
    """A pre-existing evm_anchors without recovery fields/constraints
    is extended in place; downgrade preserves the table and its rows,
    reversing only what the migration added."""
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
    assert _has_unique_constraint(db, "evm_anchors")
    # Existing row survives the upgrade.
    with sqlite3.connect(db) as conn:
        assert conn.execute(
            "SELECT COUNT(*) FROM evm_anchors"
        ).fetchone()[0] == 1

    _alembic(db, "downgrade", "base")
    # The table pre-existed this migration: it and its data survive.
    assert "evm_anchors" in _tables(db)
    assert "agentproof_migration_state" not in _tables(db)
    with sqlite3.connect(db) as conn:
        rows = conn.execute(
            "SELECT id, activity_id, status FROM evm_anchors"
        ).fetchall()
    assert rows == [("id1", "act1", "pending")]
    # Only migration-introduced items were reversed.
    columns = _columns(db, "evm_anchors")
    assert "nonce" not in columns
    assert "signed_raw_transaction" not in columns
    indexes = _indexes(db, "evm_anchors")
    assert "ix_evm_anchors_agent_id" not in indexes
    assert not _has_unique_constraint(db, "evm_anchors")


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


def _create_all(db: Path) -> None:
    env = dict(os.environ)
    env["DATABASE_URL"] = f"sqlite:///{db}"
    result = subprocess.run(
        [sys.executable, "-c", "from app.database import init_db; init_db()"],
        cwd=BACKEND, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_migration_downgrade_preserves_create_all_table_and_data(tmp_path):
    """Table created by create_all (migration added nothing): downgrade
    must preserve table, rows, columns, index, and constraints."""
    db = tmp_path / "createall_downgrade.db"
    _create_all(db)
    with sqlite3.connect(db) as conn:
        conn.execute(
            "INSERT INTO evm_anchors (id, activity_id, agent_id, "
            "agent_id_bytes32, record_hash, prev_hash, chain_id, "
            "contract_address, tx_hash, nonce, signed_raw_transaction, "
            "status, verified, created_at) VALUES "
            "('id1','act1','agent1','0x00','aa','bb',400,'0x11',"
            "'0xabc',7,'0xdeadbeef','prepared',0,"
            "'2026-12-15 00:00:00')"
        )
        conn.commit()

    _alembic(db, "upgrade", "head")
    _alembic(db, "downgrade", "base")

    assert "evm_anchors" in _tables(db)
    assert {"nonce", "signed_raw_transaction"} <= _columns(db, "evm_anchors")
    assert "ix_evm_anchors_agent_id" in _indexes(db, "evm_anchors")
    with sqlite3.connect(db) as conn:
        row = conn.execute(
            "SELECT tx_hash, nonce, signed_raw_transaction "
            "FROM evm_anchors WHERE id='id1'"
        ).fetchone()
    assert row == ("0xabc", 7, "0xdeadbeef")


def test_migration_downgrade_unknown_provenance_preserves_data(tmp_path):
    """DB upgraded by an older migration version (no provenance marker):
    downgrade must not drop the table or data-bearing columns."""
    db = tmp_path / "unknown.db"
    _alembic(db, "upgrade", "head")
    with sqlite3.connect(db) as conn:
        conn.execute(
            "INSERT INTO evm_anchors (id, activity_id, agent_id, "
            "agent_id_bytes32, record_hash, prev_hash, chain_id, "
            "contract_address, tx_hash, nonce, signed_raw_transaction, "
            "status, verified, created_at) VALUES "
            "('id1','act1','agent1','0x00','aa','bb',400,'0x11',"
            "'0xabc',7,'0xdeadbeef','prepared',0,"
            "'2026-12-15 00:00:00')"
        )
        # Simulate a database upgraded before provenance tracking.
        conn.execute("DROP TABLE agentproof_migration_state")
        conn.commit()

    _alembic(db, "downgrade", "base")

    assert "evm_anchors" in _tables(db)
    assert {"nonce", "signed_raw_transaction"} <= _columns(db, "evm_anchors")
    with sqlite3.connect(db) as conn:
        row = conn.execute(
            "SELECT signed_raw_transaction FROM evm_anchors WHERE id='id1'"
        ).fetchone()
    assert row == ("0xdeadbeef",)

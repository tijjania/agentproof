"""Create or extend EVM anchor table with recovery fields.

Provenance: upgrade() records exactly what it introduced (table,
columns, index, unique constraints) in the
``agentproof_migration_state`` marker table. downgrade() reverses
only those items:

- If this migration created ``evm_anchors``, downgrade drops it.
- If the table pre-existed, downgrade preserves the table and all
  rows, dropping only the columns/index/constraints this migration
  added.
- If provenance is unknown (database upgraded by an older version of
  this migration that wrote no marker), downgrade takes the
  data-preserving path: table, rows, and data-bearing columns are
  kept; only the index and unique constraints are dropped.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e45e49c98318"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_MARKER_TABLE = "agentproof_migration_state"


def _record_provenance(items: dict) -> None:
    """Persist what this upgrade introduced, for downgrade to reverse."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if _MARKER_TABLE not in inspector.get_table_names():
        op.create_table(
            _MARKER_TABLE,
            sa.Column("revision", sa.String(64), nullable=False),
            sa.Column("item", sa.String(64), nullable=False),
            sa.Column("introduced", sa.Boolean(), nullable=False),
            sa.PrimaryKeyConstraint("revision", "item"),
        )
    # Re-upgrade after a downgrade (or a repeated run) starts clean.
    bind.execute(
        sa.text(
            f"DELETE FROM {_MARKER_TABLE} WHERE revision = :revision"
        ),
        {"revision": revision},
    )
    for item, introduced in items.items():
        bind.execute(
            sa.text(
                f"INSERT INTO {_MARKER_TABLE} "
                "(revision, item, introduced) "
                "VALUES (:revision, :item, :introduced)"
            ),
            {
                "revision": revision,
                "item": item,
                "introduced": bool(introduced),
            },
        )


def _read_provenance():
    """Return {item: introduced} or None if provenance is unknown."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if _MARKER_TABLE not in inspector.get_table_names():
        return None
    rows = bind.execute(
        sa.text(
            f"SELECT item, introduced FROM {_MARKER_TABLE} "
            "WHERE revision = :revision"
        ),
        {"revision": revision},
    ).fetchall()
    if not rows:
        return None
    return {item: bool(introduced) for item, introduced in rows}


def _clear_provenance() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if _MARKER_TABLE not in inspector.get_table_names():
        return
    bind.execute(
        sa.text(
            f"DELETE FROM {_MARKER_TABLE} WHERE revision = :revision"
        ),
        {"revision": revision},
    )
    remaining = bind.execute(
        sa.text(f"SELECT COUNT(*) FROM {_MARKER_TABLE}")
    ).scalar_one()
    if remaining == 0:
        op.drop_table(_MARKER_TABLE)


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    tables = inspector.get_table_names()

    introduced = {
        "evm_anchors_table": False,
        "nonce_column": False,
        "signed_raw_transaction_column": False,
        "agent_id_index": False,
        "activity_id_unique": False,
        "tx_hash_unique": False,
    }

    if "evm_anchors" not in tables:
        introduced.update({item: True for item in introduced})
        op.create_table(
            "evm_anchors",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("activity_id", sa.String(36), nullable=False),
            sa.Column("agent_id", sa.String(36), nullable=False),
            sa.Column("agent_id_bytes32", sa.String(66), nullable=False),
            sa.Column("record_hash", sa.String(64), nullable=False),
            sa.Column("prev_hash", sa.String(64), nullable=False),
            sa.Column("chain_id", sa.Integer(), nullable=False),
            sa.Column("contract_address", sa.String(42), nullable=False),
            sa.Column("tx_hash", sa.String(66), nullable=True),
            sa.Column("nonce", sa.Integer(), nullable=True),
            sa.Column("signed_raw_transaction", sa.Text(), nullable=True),
            sa.Column("block_number", sa.Integer(), nullable=True),
            sa.Column("block_hash", sa.String(66), nullable=True),
            sa.Column("status", sa.String(24), nullable=False),
            sa.Column("verified", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint(
                "activity_id",
                name="uq_evm_anchors_activity_id",
            ),
            sa.UniqueConstraint(
                "tx_hash",
                name="uq_evm_anchors_tx_hash",
            ),
        )
    else:
        columns = {
            column["name"]
            for column in inspector.get_columns("evm_anchors")
        }

        if "nonce" not in columns:
            introduced["nonce_column"] = True
            op.add_column(
                "evm_anchors",
                sa.Column("nonce", sa.Integer(), nullable=True),
            )

        if "signed_raw_transaction" not in columns:
            introduced["signed_raw_transaction_column"] = True
            op.add_column(
                "evm_anchors",
                sa.Column("signed_raw_transaction", sa.Text(), nullable=True),
            )

        # A pre-existing table may predate the unique constraints. Add
        # any that are missing so upgraded and fresh databases match.
        # This fails loudly if duplicate rows already exist, which is
        # correct: silently keeping duplicates would break the
        # one-anchor-per-activity invariant the recovery logic relies on.
        unique_columns = {
            tuple(constraint["column_names"])
            for constraint in inspector.get_unique_constraints("evm_anchors")
        }
        # Unique indexes (e.g. from create_all on SQLite) also enforce it.
        unique_columns.update(
            tuple(index["column_names"])
            for index in inspector.get_indexes("evm_anchors")
            if index.get("unique")
        )

        missing = []
        if ("activity_id",) not in unique_columns:
            introduced["activity_id_unique"] = True
            missing.append(
                ("uq_evm_anchors_activity_id", ["activity_id"])
            )
        if ("tx_hash",) not in unique_columns:
            introduced["tx_hash_unique"] = True
            missing.append(("uq_evm_anchors_tx_hash", ["tx_hash"]))

        if missing:
            with op.batch_alter_table("evm_anchors") as batch_op:
                for name, columns_ in missing:
                    batch_op.create_unique_constraint(name, columns_)

    inspector = sa.inspect(op.get_bind())
    indexes = {
        index["name"]
        for index in inspector.get_indexes("evm_anchors")
    }

    if "ix_evm_anchors_agent_id" not in indexes:
        introduced["agent_id_index"] = True
        op.create_index(
            "ix_evm_anchors_agent_id",
            "evm_anchors",
            ["agent_id"],
            unique=False,
        )

    _record_provenance(introduced)


def _drop_unique_for_columns(column_names) -> None:
    """Drop the unique constraint/index enforcing uniqueness on columns."""
    inspector = sa.inspect(op.get_bind())
    for constraint in inspector.get_unique_constraints("evm_anchors"):
        if tuple(constraint["column_names"]) == tuple(column_names):
            if constraint.get("name"):
                with op.batch_alter_table("evm_anchors") as batch_op:
                    batch_op.drop_constraint(
                        constraint["name"], type_="unique"
                    )
                return
    for index in inspector.get_indexes("evm_anchors"):
        if index.get("unique") and tuple(index["column_names"]) == tuple(
            column_names
        ):
            op.drop_index(index["name"], table_name="evm_anchors")
            return


def downgrade() -> None:
    """Reverse only what upgrade() introduced (see module docstring).

    WARNING for the created-table path: dropping evm_anchors deletes
    all EVM anchor/recovery records. Back them up first if any
    prepared transaction may still need recovery — without the saved
    signed transaction it cannot be safely rebroadcast.
    """
    provenance = _read_provenance()
    inspector = sa.inspect(op.get_bind())

    if "evm_anchors" not in inspector.get_table_names():
        _clear_provenance()
        return

    if provenance is not None and provenance.get("evm_anchors_table"):
        # This migration created the table; dropping it (with its
        # constraints and index) is the exact reversal.
        indexes = {
            index["name"]
            for index in inspector.get_indexes("evm_anchors")
        }
        if "ix_evm_anchors_agent_id" in indexes:
            op.drop_index(
                "ix_evm_anchors_agent_id", table_name="evm_anchors"
            )
        op.drop_table("evm_anchors")
        _clear_provenance()
        return

    # Pre-existing table (or unknown provenance): preserve the table
    # and every row. Reverse only introduced items. With unknown
    # provenance, data-bearing columns are kept; the index and unique
    # constraints (which hold no data) are dropped.
    unknown = provenance is None
    introduced = provenance or {}

    indexes = {
        index["name"]
        for index in inspector.get_indexes("evm_anchors")
    }
    if (unknown or introduced.get("agent_id_index")) and (
        "ix_evm_anchors_agent_id" in indexes
    ):
        op.drop_index("ix_evm_anchors_agent_id", table_name="evm_anchors")

    if unknown or introduced.get("activity_id_unique"):
        _drop_unique_for_columns(["activity_id"])
    if unknown or introduced.get("tx_hash_unique"):
        _drop_unique_for_columns(["tx_hash"])

    if not unknown:
        columns = {
            column["name"]
            for column in sa.inspect(op.get_bind()).get_columns(
                "evm_anchors"
            )
        }
        # Drop data-bearing recovery columns only when this migration
        # is recorded as having added them.
        if introduced.get("signed_raw_transaction_column") and (
            "signed_raw_transaction" in columns
        ):
            op.drop_column("evm_anchors", "signed_raw_transaction")
        if introduced.get("nonce_column") and "nonce" in columns:
            op.drop_column("evm_anchors", "nonce")

    _clear_provenance()

"""Create or extend EVM anchor table with recovery fields."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e45e49c98318"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    tables = inspector.get_table_names()

    if "evm_anchors" not in tables:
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
            sa.UniqueConstraint("tx_hash"),
        )
    else:
        columns = {
            column["name"]
            for column in inspector.get_columns("evm_anchors")
        }

        if "nonce" not in columns:
            op.add_column(
                "evm_anchors",
                sa.Column("nonce", sa.Integer(), nullable=True),
            )

        if "signed_raw_transaction" not in columns:
            op.add_column(
                "evm_anchors",
                sa.Column("signed_raw_transaction", sa.Text(), nullable=True),
            )

    inspector = sa.inspect(op.get_bind())
    indexes = {
        index["name"]
        for index in inspector.get_indexes("evm_anchors")
    }

    if "ix_evm_anchors_agent_id" not in indexes:
        op.create_index(
            "ix_evm_anchors_agent_id",
            "evm_anchors",
            ["agent_id"],
            unique=False,
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "evm_anchors" not in inspector.get_table_names():
        return

    columns = {
        column["name"]
        for column in inspector.get_columns("evm_anchors")
    }

    if "signed_raw_transaction" in columns:
        op.drop_column("evm_anchors", "signed_raw_transaction")

    if "nonce" in columns:
        op.drop_column("evm_anchors", "nonce")

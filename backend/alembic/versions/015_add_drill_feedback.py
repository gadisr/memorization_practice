"""Add optional private drill feedback

Revision ID: 015
Revises: 014
Create Date: 2026-12-29 22:00:00.000000

Existing session notes stay on the original session rows. Downgrading drops the new table.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "015"
down_revision = "014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "drill_feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_kind", sa.String(length=16), nullable=False),
        sa.Column("source_id", sa.String(length=128), nullable=False),
        sa.Column("drill_type", sa.String(length=50), nullable=False),
        sa.Column("tags", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("is_time_zone_fallback", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("guest_key", sa.String(length=64), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_drill_feedback_owner", "drill_feedback", ["user_id", "source_kind", "source_id"], unique=True)
    op.create_index("uq_drill_feedback_guest", "drill_feedback", ["guest_key", "source_kind", "source_id"], unique=True)
    op.create_index("ix_drill_feedback_user_time", "drill_feedback", ["user_id", "occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_drill_feedback_user_time", table_name="drill_feedback")
    op.drop_index("uq_drill_feedback_guest", table_name="drill_feedback")
    op.drop_index("uq_drill_feedback_owner", table_name="drill_feedback")
    op.drop_table("drill_feedback")

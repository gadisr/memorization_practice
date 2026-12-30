"""Add owner-scoped sticker review events

Revision ID: 010
Revises: 009
Create Date: 2026-12-29 13:00:00.000000

Existing practice stays unchanged. Downgrading drops the review event table.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "010"
down_revision = "009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sticker_review_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_id", sa.String(length=128), nullable=False),
        sa.Column("scheme", sa.String(length=32), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("piece_id", sa.String(length=64), nullable=False),
        sa.Column("asked_side", sa.String(length=16), nullable=False),
        sa.Column("letter", sa.String(length=4), nullable=False),
        sa.Column("user_answer", sa.String(length=4), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.Column("is_correction", sa.Boolean(), nullable=False),
        sa.Column("is_timed", sa.Boolean(), nullable=False),
        sa.Column("time_seconds", sa.Float(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("is_time_zone_fallback", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("session_id", sa.String(length=128), nullable=False),
        sa.Column("guest_key", sa.String(length=64), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_sticker_review_events_owner", "sticker_review_events", ["user_id", "event_id"], unique=True)
    op.create_index("uq_sticker_review_events_guest", "sticker_review_events", ["guest_key", "event_id"], unique=True)
    op.create_index("ix_sticker_review_events_user_time", "sticker_review_events", ["user_id", "occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_sticker_review_events_user_time", table_name="sticker_review_events")
    op.drop_index("uq_sticker_review_events_guest", table_name="sticker_review_events")
    op.drop_index("uq_sticker_review_events_owner", table_name="sticker_review_events")
    op.drop_table("sticker_review_events")

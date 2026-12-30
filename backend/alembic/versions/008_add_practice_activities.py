"""Add dated practice activities and client session IDs

Revision ID: 008
Revises: 007
Create Date: 2026-12-29 09:00:00.000000

Existing sessions and completed lessons keep their data and get no invented date or ID.
Downgrading drops the recorded activities. Export practice_activities first to keep them.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "008"
down_revision = "007"
branch_labels = None
depends_on = None

SESSION_TABLES = ("sessions", "notation_sessions")


def upgrade() -> None:
    op.create_table(
        "practice_activities",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("activity_id", sa.String(length=128), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("outcome", sa.String(length=20), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("is_time_zone_fallback", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("drill_type", sa.String(length=50), nullable=True),
        sa.Column("lesson", sa.Integer(), nullable=True),
        sa.Column("source", sa.String(length=32), nullable=True),
        sa.Column("guest_key", sa.String(length=64), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_practice_activities_owner", "practice_activities", ["user_id", "activity_id"], unique=True)
    op.create_index("uq_practice_activities_guest", "practice_activities", ["guest_key", "activity_id"], unique=True)
    op.create_index("ix_practice_activities_user_time", "practice_activities", ["user_id", "occurred_at"])
    for table in SESSION_TABLES:
        op.add_column(table, sa.Column("client_session_id", sa.String(length=128), nullable=True))
        op.create_index(f"uq_{table}_client_session", table, ["user_id", "client_session_id"], unique=True)


def downgrade() -> None:
    for table in reversed(SESSION_TABLES):
        op.drop_index(f"uq_{table}_client_session", table_name=table)
        op.drop_column(table, "client_session_id")
    op.drop_index("ix_practice_activities_user_time", table_name="practice_activities")
    op.drop_index("uq_practice_activities_guest", table_name="practice_activities")
    op.drop_index("uq_practice_activities_owner", table_name="practice_activities")
    op.drop_table("practice_activities")

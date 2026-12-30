"""Add daily plans, tracing results and the coaching switch

Revision ID: 012
Revises: 011
Create Date: 2026-12-29 16:00:00.000000

Existing practice stays unchanged. Coaching defaults on and stays independent of mail.
Downgrading drops the new tables and the switch column.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "012"
down_revision = "011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("coaching_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_table(
        "daily_plans",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plan_id", sa.String(length=64), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("budget", sa.String(length=16), nullable=False),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=240), nullable=False),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()).with_variant(sa.JSON(), "sqlite"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_daily_plans_owner_date", "daily_plans", ["user_id", "local_date", "budget"], unique=True)
    op.create_index("ix_daily_plans_user_date", "daily_plans", ["user_id", "local_date"])

    op.create_table(
        "tracing_results",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("result_id", sa.String(length=128), nullable=False),
        sa.Column("drill_type", sa.String(length=50), nullable=False),
        sa.Column("scramble", sa.String(length=80), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.Column("is_correction", sa.Boolean(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("is_time_zone_fallback", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("guest_key", sa.String(length=64), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_tracing_results_owner", "tracing_results", ["user_id", "result_id"], unique=True)
    op.create_index("ix_tracing_results_user_time", "tracing_results", ["user_id", "occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_tracing_results_user_time", table_name="tracing_results")
    op.drop_index("uq_tracing_results_owner", table_name="tracing_results")
    op.drop_table("tracing_results")
    op.drop_index("ix_daily_plans_user_date", table_name="daily_plans")
    op.drop_index("uq_daily_plans_owner_date", table_name="daily_plans")
    op.drop_table("daily_plans")
    op.drop_column("users", "coaching_enabled")

"""Add first-party measurement events, guest bindings and opt-outs

Revision ID: 009
Revises: 008
Create Date: 2026-12-29 12:00:00.000000

Existing practice stays unchanged. Downgrading drops the new measurement tables.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "009"
down_revision = "008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "measurement_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_id", sa.String(length=128), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("learner_key", sa.String(length=64), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("is_time_zone_fallback", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("source_category", sa.String(length=16), nullable=False),
        sa.Column("activity_id", sa.String(length=128), nullable=True),
        sa.Column("drill_type", sa.String(length=50), nullable=True),
        sa.Column("lesson", sa.Integer(), nullable=True),
        sa.Column("plan_id", sa.String(length=64), nullable=True),
        sa.Column("outcome", sa.String(length=20), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_measurement_events_learner", "measurement_events", ["learner_key", "event_id"], unique=True)
    op.create_index("uq_measurement_events_account", "measurement_events", ["user_id", "event_id"], unique=True)
    op.create_index("ix_measurement_events_local_date", "measurement_events", ["local_date"])
    op.create_table(
        "measurement_guest_bindings",
        sa.Column("guest_key", sa.String(length=64), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("bound_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("guest_key"),
    )
    op.create_table(
        "measurement_opt_outs",
        sa.Column("learner_key", sa.String(length=64), nullable=False),
        sa.Column("opted_out_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.PrimaryKeyConstraint("learner_key"),
    )


def downgrade() -> None:
    op.drop_table("measurement_opt_outs")
    op.drop_table("measurement_guest_bindings")
    op.drop_index("ix_measurement_events_local_date", table_name="measurement_events")
    op.drop_index("uq_measurement_events_account", table_name="measurement_events")
    op.drop_index("uq_measurement_events_learner", table_name="measurement_events")
    op.drop_table("measurement_events")

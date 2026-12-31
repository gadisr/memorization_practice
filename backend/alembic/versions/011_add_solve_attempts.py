"""Add the attempt journal and skill evidence tables

Revision ID: 011
Revises: 010
Create Date: 2026-12-29 14:00:00.000000

Existing practice and the first-solve milestone stay unchanged. A withdrawn flag lets a corrected success leave the original row. Downgrading drops the new tables and the flag.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "011"
down_revision = "010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "practice_activities",
        sa.Column("withdrawn", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "solve_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("attempt_id", sa.String(length=128), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("mode", sa.String(length=20), nullable=False),
        sa.Column("outcome", sa.String(length=32), nullable=False),
        sa.Column("symptom", sa.String(length=32), nullable=True),
        sa.Column("recovery_status", sa.String(length=32), nullable=True),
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
    op.create_index("uq_solve_attempts_owner", "solve_attempts", ["user_id", "attempt_id"], unique=True)
    op.create_index("uq_solve_attempts_guest", "solve_attempts", ["guest_key", "attempt_id"], unique=True)
    op.create_index("ix_solve_attempts_user_time", "solve_attempts", ["user_id", "occurred_at"])

    op.create_table(
        "skill_evidence",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("evidence_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("confirmed", sa.Boolean(), nullable=False),
        sa.Column("scramble", sa.String(length=80), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("is_time_zone_fallback", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("guest_key", sa.String(length=64), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_skill_evidence_owner", "skill_evidence", ["user_id", "kind"], unique=True)
    op.create_index("ix_skill_evidence_user_time", "skill_evidence", ["user_id", "occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_skill_evidence_user_time", table_name="skill_evidence")
    op.drop_index("uq_skill_evidence_owner", table_name="skill_evidence")
    op.drop_table("skill_evidence")
    op.drop_index("ix_solve_attempts_user_time", table_name="solve_attempts")
    op.drop_index("uq_solve_attempts_guest", table_name="solve_attempts")
    op.drop_index("uq_solve_attempts_owner", table_name="solve_attempts")
    op.drop_table("solve_attempts")
    op.drop_column("practice_activities", "withdrawn")

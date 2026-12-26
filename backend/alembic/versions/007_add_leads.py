"""Add leads table for email capture (LC-1)

Revision ID: 007
Revises: 006
Create Date: 2026-12-26 14:00:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "007"
down_revision = "006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "leads",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("experience_level", sa.String(length=50), nullable=True),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consent_version", sa.String(length=32), nullable=False),
        sa.Column("source_page", sa.String(length=255), nullable=True),
        sa.Column("first_utm_source", sa.String(length=100), nullable=True),
        sa.Column("first_utm_medium", sa.String(length=100), nullable=True),
        sa.Column("first_utm_campaign", sa.String(length=100), nullable=True),
        sa.Column("first_landing_path", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("unsubscribed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("unsubscribe_token", sa.String(length=64), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_leads_email", "leads", ["email"], unique=True)
    op.create_index("ix_leads_unsubscribe_token", "leads", ["unsubscribe_token"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_leads_unsubscribe_token", table_name="leads")
    op.drop_index("ix_leads_email", table_name="leads")
    op.drop_table("leads")

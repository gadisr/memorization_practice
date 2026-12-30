"""Add scoped mail subscriptions and a delivery claim log

Revision ID: 014
Revises: 013
Create Date: 2026-12-29 20:00:00.000000

Existing leads, tokens and one-off fulfillment stay unchanged. Sequence scopes default off.
Downgrading drops the new tables and the verified-email flag.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "014"
down_revision = "013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "mail_subscriptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("unsubscribe_token", sa.String(length=64), nullable=False),
        sa.Column("scope_welcome", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("scope_reminder", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("scope_recap", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("consent_version", sa.String(length=32), nullable=True),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("consent_source", sa.String(length=32), nullable=True),
        sa.Column("time_zone", sa.String(length=64), nullable=True),
        sa.Column("unsubscribed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("welcome_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ambiguous", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_mail_subscriptions_email", "mail_subscriptions", ["email"], unique=True)
    op.create_index("ix_mail_subscriptions_unsubscribe_token", "mail_subscriptions", ["unsubscribe_token"], unique=True)
    op.create_table(
        "mail_deliveries",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("subscription_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("message_kind", sa.String(length=16), nullable=False),
        sa.Column("eligibility_window", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("provider_id", sa.String(length=128), nullable=True),
        sa.Column("subject", sa.String(length=200), nullable=True),
        sa.Column("html", sa.Text(), nullable=True),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=False),
        sa.ForeignKeyConstraint(["subscription_id"], ["mail_subscriptions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("idempotency_key"),
    )
    op.create_index(
        "uq_mail_deliveries_claim",
        "mail_deliveries",
        ["subscription_id", "message_kind", "eligibility_window"],
        unique=True,
    )
    op.create_index("ix_mail_deliveries_email_time", "mail_deliveries", ["email", "claimed_at"])


def downgrade() -> None:
    op.drop_index("ix_mail_deliveries_email_time", table_name="mail_deliveries")
    op.drop_index("uq_mail_deliveries_claim", table_name="mail_deliveries")
    op.drop_table("mail_deliveries")
    op.drop_index("ix_mail_subscriptions_unsubscribe_token", table_name="mail_subscriptions")
    op.drop_index("ix_mail_subscriptions_email", table_name="mail_subscriptions")
    op.drop_table("mail_subscriptions")
    op.drop_column("users", "email_verified")

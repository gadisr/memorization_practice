"""Add first-touch attribution and activation stitch fields

Revision ID: 006
Revises: 005
Create Date: 2026-12-26 13:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = "006"
down_revision = "005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("first_utm_source", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("first_utm_medium", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("first_utm_campaign", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("first_utm_content", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("first_utm_term", sa.String(length=100), nullable=True))
    op.add_column("users", sa.Column("first_referrer", sa.String(length=500), nullable=True))
    op.add_column("users", sa.Column("first_landing_path", sa.String(length=255), nullable=True))
    op.add_column("users", sa.Column("first_touch_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("first_visit_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("activation_client_id", sa.String(length=128), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "activation_client_id")
    op.drop_column("users", "first_visit_at")
    op.drop_column("users", "activated_at")
    op.drop_column("users", "first_touch_at")
    op.drop_column("users", "first_landing_path")
    op.drop_column("users", "first_referrer")
    op.drop_column("users", "first_utm_term")
    op.drop_column("users", "first_utm_content")
    op.drop_column("users", "first_utm_campaign")
    op.drop_column("users", "first_utm_medium")
    op.drop_column("users", "first_utm_source")

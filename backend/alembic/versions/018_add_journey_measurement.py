"""Add coarse journey fields to first-party measurement events

Revision ID: 018
Revises: 017
Create Date: 2026-12-30 08:40:00.000000

Existing v1 events stay readable with null journey fields.
"""
from alembic import op
import sqlalchemy as sa

revision = "018"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("measurement_events", sa.Column("entry_source", sa.String(length=16), nullable=True))
    op.add_column("measurement_events", sa.Column("attempt_id", sa.String(length=128), nullable=True))
    op.add_column("measurement_events", sa.Column("variant", sa.String(length=32), nullable=True))


def downgrade() -> None:
    op.drop_column("measurement_events", "variant")
    op.drop_column("measurement_events", "attempt_id")
    op.drop_column("measurement_events", "entry_source")

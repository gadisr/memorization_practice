"""Keep discarded results as tombstones so retries cannot restore them

Revision ID: 017
Revises: 016
Create Date: 2026-12-30 01:00:00.000000

Old rows stay readable with a null discarded_at. Downgrading drops the columns.
"""
from alembic import op
import sqlalchemy as sa

revision = "017"
down_revision = "016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sessions", sa.Column("discarded_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("notation_sessions", sa.Column("discarded_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("tracing_results", sa.Column("discarded_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("tracing_results", "discarded_at")
    op.drop_column("notation_sessions", "discarded_at")
    op.drop_column("sessions", "discarded_at")

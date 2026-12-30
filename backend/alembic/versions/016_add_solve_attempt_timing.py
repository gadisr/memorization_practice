"""Add optional private timing and comment fields to solve attempts

Revision ID: 016
Revises: 015
Create Date: 2026-12-29 23:00:00.000000

Old rows stay readable with null metadata. Downgrading drops the new columns.
"""
from alembic import op
import sqlalchemy as sa

revision = "016"
down_revision = "015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("solve_attempts", sa.Column("memo_seconds", sa.Float(), nullable=True))
    op.add_column("solve_attempts", sa.Column("execution_seconds", sa.Float(), nullable=True))
    op.add_column("solve_attempts", sa.Column("comment", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("solve_attempts", "comment")
    op.drop_column("solve_attempts", "execution_seconds")
    op.drop_column("solve_attempts", "memo_seconds")

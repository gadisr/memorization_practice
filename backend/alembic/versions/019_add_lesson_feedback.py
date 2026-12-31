"""Private versioned lesson feedback."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "019"
down_revision = "018"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "lesson_feedback",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("lesson_id", sa.String(64), nullable=False),
        sa.Column("lesson_version", sa.Integer(), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("guest_digest", sa.String(64)),
        sa.Column("rating", sa.Integer()),
        sa.Column("comment", sa.Text()),
        sa.Column("reasons", sa.JSON(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("(user_id IS NULL) <> (guest_digest IS NULL)", name="ck_lesson_feedback_owner"),
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name="ck_lesson_feedback_rating"),
        sa.CheckConstraint("rating IS NOT NULL OR (comment IS NOT NULL AND length(trim(comment)) > 0)", name="ck_lesson_feedback_content"),
        sa.CheckConstraint("comment IS NULL OR length(comment) BETWEEN 1 AND 300", name="ck_lesson_feedback_length"),
        sa.CheckConstraint("lesson_version > 0 AND revision > 0", name="ck_lesson_feedback_versions"),
    )
    for suffix, owner in [("account", "user_id"), ("guest", "guest_digest")]:
        predicate = sa.text(f"{owner} IS NOT NULL")
        op.create_index(f"uq_lesson_feedback_{suffix}", "lesson_feedback", ["lesson_id", "lesson_version", owner],
                        unique=True, postgresql_where=predicate, sqlite_where=predicate)
    op.create_index("ix_lesson_feedback_recent", "lesson_feedback", ["updated_at", "id"])
    op.create_index("ix_lesson_feedback_lesson", "lesson_feedback", ["lesson_id", "lesson_version"])


def downgrade():
    op.drop_table("lesson_feedback")

"""Replies on entities and per-user likes on both comment types."""
import sqlalchemy as sa
from alembic import op

revision = "cf3429bca804"
down_revision = "b78ac5341290"


def upgrade():
    op.add_column("entity_comments", sa.Column(
        "parent_comment_id", sa.UUID(), sa.ForeignKey("entity_comments.id", ondelete="CASCADE")
    ))
    op.create_index("ix_entity_comments_parent_comment_id", "entity_comments", ["parent_comment_id"])
    for kind in ("list", "entity"):
        op.create_table(
            f"{kind}_comment_likes",
            sa.Column("comment_id", sa.UUID(), sa.ForeignKey(f"{kind}_comments.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        )


def downgrade():
    op.drop_table("entity_comment_likes")
    op.drop_table("list_comment_likes")
    op.drop_column("entity_comments", "parent_comment_id")

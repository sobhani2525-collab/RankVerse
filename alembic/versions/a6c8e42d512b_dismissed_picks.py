"""Persist explicit recommendation dismissals."""

import sqlalchemy as sa
from alembic import op

revision = "a6c8e42d512b"
down_revision = "da82167e4b10"


def upgrade():
    op.create_table(
        "user_dismissed_picks",
        sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("entity_id", sa.UUID(), sa.ForeignKey("entities.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_index("ix_user_dismissed_picks_entity_id", "user_dismissed_picks", ["entity_id"])


def downgrade():
    op.drop_table("user_dismissed_picks")

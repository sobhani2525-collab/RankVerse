"""Per-list capacity. Existing rows and their items are preserved."""
import sqlalchemy as sa
from alembic import op

revision = "da82167e4b10"
down_revision = "cf3429bca804"


def upgrade():
    op.add_column("user_lists", sa.Column("item_limit", sa.Integer(), nullable=False, server_default="150"))


def downgrade():
    op.drop_column("user_lists", "item_limit")

"""Track the last catalog discovery pass per title."""
import sqlalchemy as sa
from alembic import op

revision = "a6c71db48f20"
down_revision = "da82167e4b10"


def upgrade():
    op.add_column("entities", sa.Column("watch_checked_at", sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column("entities", "watch_checked_at")

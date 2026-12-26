"""Give existing and new recommendation dismissals an undo receipt."""

import sqlalchemy as sa
from alembic import op

revision = "c13a90e4d7b2"
down_revision = "a6c8e42d512b"


def upgrade():
    op.add_column(
        "user_dismissed_picks",
        sa.Column("id", sa.UUID(), nullable=False, server_default=sa.text("gen_random_uuid()")),
    )


def downgrade():
    op.drop_column("user_dismissed_picks", "id")

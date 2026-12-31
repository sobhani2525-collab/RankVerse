"""Allow one admin-selected quick battle on the home page."""

from alembic import op
import sqlalchemy as sa

revision = "a24e91c6d8b3"
down_revision = "9d6b0c2e7a41"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("battles", sa.Column("is_quick", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.create_index("uq_battles_quick", "battles", ["is_quick"], unique=True, postgresql_where=sa.text("is_quick"))


def downgrade() -> None:
    op.drop_index("uq_battles_quick", table_name="battles")
    op.drop_column("battles", "is_quick")

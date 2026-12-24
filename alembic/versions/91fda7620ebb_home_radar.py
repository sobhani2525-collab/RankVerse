"""Store the home radar selection."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "91fda7620ebb"
down_revision = "da82167e4b10"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "radar_settings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("config", JSONB(), nullable=False),
    )


def downgrade():
    op.drop_table("radar_settings")

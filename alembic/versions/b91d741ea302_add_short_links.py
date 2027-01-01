"""Create branded campaign short links, including the first Bale campaign."""

from alembic import op
import sqlalchemy as sa

revision = "b91d741ea302"
down_revision = "a24e91c6d8b3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    table = op.create_table(
        "short_links",
        sa.Column("code", sa.String(40), primary_key=True),
        sa.Column("destination", sa.Text(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("click_count", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.bulk_insert(table, [{
        "code": "eggers-bale",
        "destination": "https://cinemagozin.ir/lists/%D8%AF%D9%86%DB%8C%D8%A7%DB%8C-%D8%AA%D8%A7%D8%B1%DB%8C%DA%A9-%D8%B1%D8%A7%D8%A8%D8%B1%D8%AA-%D8%A7%DA%AF%D8%B1%D8%B2?utm_source=bale&utm_medium=social&utm_campaign=robert_eggers&utm_content=carousel_list",
    }])


def downgrade() -> None:
    op.drop_table("short_links")

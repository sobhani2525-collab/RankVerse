"""Allow six-entry winner-stays pools and mixed film/series pools."""
from alembic import op

revision = "9d6b0c2e7a41"
down_revision = "c13a90e4d7b2"


def upgrade():
    op.drop_constraint("ck_battles_bracket_size", "battles", type_="check")
    op.create_check_constraint(
        "ck_battles_bracket_size", "battles",
        "bracket_size IN (4, 8, 16) OR (mode = 'pool' AND bracket_size = 6)",
    )
    op.create_check_constraint(
        "ck_battles_mixed_pool", "battles", "entity_type <> 'mixed' OR mode = 'pool'",
    )


def downgrade():
    # Downgrading would make existing mixed or six-entry pools unreadable
    # to the old app. Refuse rather than delete or rewrite any user data.
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM battles WHERE entity_type = 'mixed' OR bracket_size = 6) THEN
                RAISE EXCEPTION 'Cannot downgrade while mixed or six-entry battles exist';
            END IF;
        END $$;
    """)
    op.drop_constraint("ck_battles_mixed_pool", "battles", type_="check")
    op.drop_constraint("ck_battles_bracket_size", "battles", type_="check")
    op.create_check_constraint("ck_battles_bracket_size", "battles", "bracket_size IN (4, 8, 16)")

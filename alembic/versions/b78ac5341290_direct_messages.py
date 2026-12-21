"""Private conversations and support inbox."""
from alembic import op

revision = "b78ac5341290"
down_revision = "6d1e58b4a7c2"


def upgrade():
    op.execute("""CREATE TABLE direct_messages (
        id SERIAL PRIMARY KEY,
        sender UUID REFERENCES users ON DELETE CASCADE,
        recipient UUID REFERENCES users ON DELETE CASCADE,
        admin_id UUID REFERENCES admin_accounts ON DELETE SET NULL,
        body VARCHAR(2000) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        seen BOOLEAN NOT NULL DEFAULT false,
        CHECK(sender IS NOT NULL OR recipient IS NOT NULL),
        CHECK(sender <> recipient)
    )""")
    op.create_index("ix_direct_messages_sender", "direct_messages", ["sender"])
    op.create_index("ix_direct_messages_recipient", "direct_messages", ["recipient"])
    op.execute("""CREATE TABLE message_blocks (
        owner UUID REFERENCES users ON DELETE CASCADE,
        peer UUID REFERENCES users ON DELETE CASCADE,
        PRIMARY KEY(owner, peer)
    )""")


def downgrade():
    op.drop_table("message_blocks")
    op.drop_table("direct_messages")

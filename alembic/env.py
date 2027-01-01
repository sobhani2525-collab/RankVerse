import asyncio
from logging.config import fileConfig

from sqlalchemy import pool
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context

from app.config import settings
from app.core.database import Base
# Import all models so they're registered on Base.metadata
from app.modules.entities import models as entities_models  # noqa
from app.modules.users import models as users_models  # noqa
from app.modules.lists import models as lists_models  # noqa
from app.modules.taste import models as taste_models  # noqa
from app.modules.battles import models as battles_models  # noqa
from app.modules.battles import tournament_models as tournament_models  # noqa
from app.modules.daily_battle import models as daily_battle_models  # noqa
from app.modules.admin import models as admin_models  # noqa
from app.modules.watch import models as watch_models  # noqa
from app.modules.short_links import models as short_link_models  # noqa
from app.modules.notifications import models as notifications_models  # noqa
from app.modules.alerts import models as alerts_models  # noqa
from app.modules.contact import models as contact_models  # noqa

config = context.config
config.set_main_option("sqlalchemy.url", settings.database_url.replace("%", "%%"))

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    try:
        async with connectable.connect() as connection:
            if connection.dialect.name != "postgresql":
                await connection.run_sync(do_run_migrations)
                return

            # Serialize replica startup before Alembic reads the current revision.
            # A session lock survives migrations with autocommit blocks.
            async with connection.begin():
                await connection.exec_driver_sql("SELECT pg_advisory_lock(7349201851)")
            try:
                await connection.run_sync(do_run_migrations)
            finally:
                await connection.rollback()
                await connection.exec_driver_sql("SELECT pg_advisory_unlock(7349201851)")
    finally:
        await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())

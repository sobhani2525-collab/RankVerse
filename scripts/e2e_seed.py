"""
Builds an empty schema and a couple of titles for the browser (Playwright) tests.

Run only against a scratch database (CI starts a throwaway pgvector Postgres):

    DATABASE_URL=postgresql+asyncpg://... python scripts/e2e_seed.py

It refuses to run unless the database name contains "e2e" or "test", so it can never
be pointed at the real database by accident.
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url

from app.config import settings
from app.core.database import AsyncSessionLocal

from app.modules.entities.models import EntityRanking
from app.modules.entities.repository import EntityRepository

MOVIES = [
    ("E2E Movie", "فیلم آزمایشی", "e2e-movie-2001", 2001),
    ("E2E Second Movie", "فیلم آزمایشی دوم", "e2e-second-movie-2002", 2002),
]

TASTE_MOVIES = [
    ("E2E Taste Alpha", "e2e-taste-alpha"),
    ("E2E Taste Bravo", "e2e-taste-bravo"),
    ("E2E Taste Charlie", "e2e-taste-charlie"),
    ("E2E Taste Delta", "e2e-taste-delta"),
    ("E2E Taste Echo", "e2e-taste-echo"),
]


def _guard() -> None:
    name = (make_url(settings.database_url).database or "").lower()
    if "e2e" not in name and "test" not in name:
        sys.exit(f"Refusing to seed database '{name}': its name must contain 'e2e' or 'test'.")


async def main() -> None:
    _guard()
    async with AsyncSessionLocal() as db:
        repo = EntityRepository(db)
        for title, title_fa, slug, year in MOVIES:
            await repo.create_entity(
                entity_type="movie", external_id=None, external_source=None,
                title=title, slug=slug,
                attributes={"title_fa": title_fa, "year": year, "overview": "خلاصهٔ فیلم آزمایشی."},
            )
        genre = await repo.create_entity(entity_type="genre", external_id=None, external_source=None,
                                         title="Mystery", slug="mystery", attributes={})
        for title, slug in TASTE_MOVIES:
            movie = await repo.create_entity(entity_type="movie", external_id=None, external_source=None,
                                             title=title, slug=slug, attributes={"year": 2005})
            await repo.create_relationship(movie.id, genre.id, "has_genre")
            db.add(EntityRanking(entity_id=movie.id, computed_score=8.0, total_votes=10))
        await db.commit()
    print(f"Seeded {len(MOVIES) + len(TASTE_MOVIES)} movies.")


if __name__ == "__main__":
    _guard()
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(config, "head")
    asyncio.run(main())

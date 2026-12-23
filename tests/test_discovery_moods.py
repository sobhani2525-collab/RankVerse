"""Run actual discovery queries against a small isolated copy of the three catalog tables."""
from sqlalchemy import JSON, MetaData
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.modules.entities.models import Entity, EntityRanking, RelationshipEdge
from app.modules.entities.service import EntityService


async def test_mood_filters_before_pagination_and_keeps_real_genres():
    engine = create_async_engine("sqlite+aiosqlite://")
    metadata = MetaData()
    for model in (Entity, EntityRanking, RelationshipEdge):
        table = model.__table__.to_metadata(metadata)
        for column in table.columns:
            if isinstance(column.type, JSONB):
                column.type = JSON()
    async with engine.begin() as conn:
        await conn.run_sync(metadata.create_all)
    async with AsyncSession(engine) as db:
        genres = {}
        for slug in ("crime", "drama", "mystery", "thriller", "romance", "comedy", "horror", "adventure", "action", "family", "war"):
            genres[slug] = Entity(entity_type="genre", slug=slug, title=slug)
            db.add(genres[slug])
        await db.flush()

        async def add(slug, tags, score=7.89, kind="tv_series", country="IR", imdb=8.1, **attrs):
            title = Entity(entity_type=kind, slug=slug, title=slug, attributes={
                **attrs, "country": country, "imdb_rating": imdb, "poster_path": "/poster.jpg",
            })
            db.add(title)
            await db.flush()
            db.add(EntityRanking(entity_id=title.id, computed_score=score))
            for tag in tags:
                db.add(RelationshipEdge(from_entity_id=title.id, to_entity_id=genres[tag].id, relation_type="has_genre"))

        await add("the-frog-2020", ["crime", "drama"])
        await add("both", ["crime", "mystery"], score=7.3)
        await add("suspense", ["thriller"])
        await add("drama-only", ["drama"])
        await add("foreign", ["crime"], country="US")
        await add("low", ["crime"], imdb=5)
        await add("light", ["comedy", "romance"], kind="movie")
        await add("dark", ["comedy", "horror"], kind="movie")
        await add("parasite", ["drama", "thriller", "comedy"], kind="movie")
        await add("one-piece", ["action", "adventure", "comedy"])
        await add("bluey", ["family", "comedy"])
        await add("war-comedy", ["comedy", "war"])
        await add("adventure-film", ["adventure"], kind="movie")
        await db.flush()
        service = EntityService(db)
        filters = dict(mood="mystery", origin="persian", imdb_min=6)
        items, total = await service.list_tv_series(**filters, page_size=2)
        assert total == 3
        assert [(i.slug, i.matched_genre) for i in items] == [("both", "mystery"), ("the-frog-2020", "crime")]
        assert items[1].computed_score == 7.89
        assert items[1].mood_score < items[0].mood_score
        items, total = await service.list_tv_series(**filters, page_size=2, page=2)
        assert total == 3 and items[0].matched_genre == "thriller"
        items, total = await service.list_tv_series(**filters, genre_slug="drama")
        assert total == 1 and items[0].slug == "the-frog-2020"
        items, total = await service.list_tv_series(genre_slug="mystery")
        assert total == 1 and items[0].matched_genre is None
        for mood, expected in [
            ("family", {"light"}),
            ("comedy", {"light"}),
            ("action", {"adventure-film", "parasite"}),
            ("mystery", {"parasite"}),
        ]:
            items, _ = await service.list_movies(mood=mood)
            assert {i.slug for i in items} == expected
        items, total = await service.list_movies(genre_slug="comedy")
        assert total == 3 and {i.slug for i in items} == {"dark", "light", "parasite"}
        items, total = await service.list_tv_series(mood="family")
        assert total == 1 and items[0].slug == "bluey"
        items, total = await service.list_tv_series(mood="comedy")
        assert {i.slug for i in items} == {"bluey", "one-piece"}
        items, total = await service.list_tv_series(mood="action", genre_slug="adventure")
        assert total == 1 and items[0].matched_genre == "action"
        items, total = await service.list_movies(mood="family", genre_slug="horror")
        assert total == 0 and not items
        await add("detective", ["drama"], overview="برای حل معمای قتل")
        await add("laughs", ["drama"], overview_en="A hilarious sitcom")
        await add("scary", ["horror"], overview_en="A hilarious sitcom")
        await add("both-signals", ["comedy"], overview_en="A hilarious sitcom")
        await db.flush()
        items, _ = await service.list_tv_series(mood="mystery")
        assert any(i.slug == "detective" and i.matched_genre is None for i in items)
        items, _ = await service.list_tv_series(mood="comedy")
        assert {i.slug for i in items} == {"bluey", "one-piece", "laughs", "both-signals"}
        assert [i.matched_genre for i in items if i.slug == "both-signals"] == ["comedy"]
    await engine.dispose()

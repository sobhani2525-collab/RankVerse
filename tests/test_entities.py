"""
Tests for the entities knowledge-graph repository and read endpoints.
Run with: pytest tests/test_entities.py
"""
from app.modules.entities.repository import EntityRepository


async def test_create_and_get_by_slug(db_session):
    repo = EntityRepository(db_session)
    created = await repo.create_entity(
        entity_type="movie",
        external_id="tmdb-1",
        external_source="tmdb",
        title="A Test Movie",
        slug="a-test-movie",
        attributes={"year": 2020},
    )
    await db_session.commit()

    fetched = await repo.get_by_slug("a-test-movie")
    assert fetched is not None
    assert fetched.id == created.id
    assert fetched.attributes["year"] == 2020


async def test_get_by_external_id(db_session):
    repo = EntityRepository(db_session)
    await repo.create_entity(
        entity_type="person",
        external_id="tmdb-person-42",
        external_source="tmdb_person",
        title="A Director",
        slug="a-director-42",
        attributes={},
    )
    await db_session.commit()

    found = await repo.get_by_external_id("tmdb_person", "tmdb-person-42")
    assert found is not None
    assert found.title == "A Director"

    missing = await repo.get_by_external_id("tmdb_person", "does-not-exist")
    assert missing is None


async def test_create_relationship_and_get_related(db_session):
    repo = EntityRepository(db_session)
    movie = await repo.create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Movie With Genre", slug="movie-with-genre", attributes={},
    )
    genre = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="Drama", slug="drama", attributes={},
    )
    await db_session.commit()

    await repo.create_relationship(movie.id, genre.id, "has_genre")
    await db_session.commit()

    related = await repo.get_related(movie.id, relation_type="has_genre")
    assert len(related) == 1
    assert related[0].to_entity.id == genre.id


async def test_create_relationship_is_idempotent(db_session):
    # create_relationship uses ON CONFLICT DO NOTHING on the
    # (from_entity_id, to_entity_id, relation_type) unique constraint.
    repo = EntityRepository(db_session)
    movie = await repo.create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Dup Edge Movie", slug="dup-edge-movie", attributes={},
    )
    genre = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="Comedy", slug="comedy", attributes={},
    )
    await db_session.commit()

    await repo.create_relationship(movie.id, genre.id, "has_genre")
    await repo.create_relationship(movie.id, genre.id, "has_genre")
    await db_session.commit()

    related = await repo.get_related(movie.id, relation_type="has_genre")
    assert len(related) == 1


async def test_replace_relationships_removes_stale_and_adds_missing(db_session):
    repo = EntityRepository(db_session)
    movie = await repo.create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Replace Edges Movie", slug="replace-edges-movie", attributes={},
    )
    old_genre = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="Old Genre", slug="old-genre", attributes={},
    )
    new_genre = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="New Genre", slug="new-genre", attributes={},
    )
    await db_session.commit()

    await repo.create_relationship(movie.id, old_genre.id, "has_genre")
    await db_session.commit()

    await repo.replace_relationships(movie.id, "has_genre", [new_genre.id])
    await db_session.commit()

    related = await repo.get_related(movie.id, relation_type="has_genre")
    related_ids = {r.to_entity_id for r in related}
    assert related_ids == {new_genre.id}


async def test_replace_relationships_with_empty_list_removes_all(db_session):
    repo = EntityRepository(db_session)
    movie = await repo.create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Clear Edges Movie", slug="clear-edges-movie", attributes={},
    )
    genre = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="Some Genre", slug="some-genre", attributes={},
    )
    await db_session.commit()

    await repo.create_relationship(movie.id, genre.id, "has_genre")
    await db_session.commit()

    await repo.replace_relationships(movie.id, "has_genre", [])
    await db_session.commit()

    related = await repo.get_related(movie.id, relation_type="has_genre")
    assert related == []


async def test_replace_relationships_keeps_edges_of_other_sources(db_session):
    repo = EntityRepository(db_session)
    series = await repo.create_entity(
        entity_type="tv_series", external_id=None, external_source=None,
        title="Mixed Source Series", slug="mixed-source-series", attributes={},
    )
    drama = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="Drama", slug="drama-mixed", attributes={},
    )
    biography = await repo.create_entity(
        entity_type="genre", external_id=None, external_source=None,
        title="Biography", slug="biography-mixed", attributes={},
    )
    await db_session.commit()

    await repo.create_relationship(series.id, drama.id, "has_genre")
    await repo.create_relationship(series.id, biography.id, "has_genre", source="imdb_dataset")
    await db_session.commit()

    # A TMDb re-sync that no longer lists Drama retracts only its own edge.
    await repo.replace_relationships(series.id, "has_genre", [])
    await db_session.commit()

    related = await repo.get_related(series.id, relation_type="has_genre")
    assert {r.to_entity_id for r in related} == {biography.id}


async def test_list_movies_endpoint_returns_seeded_movie(client, db_session):
    repo = EntityRepository(db_session)
    await repo.create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Listed Movie", slug="listed-movie", attributes={},
    )
    await db_session.commit()

    res = await client.get("/api/v1/movies")
    assert res.status_code == 200
    slugs = [m["slug"] for m in res.json()["data"]]
    assert "listed-movie" in slugs


async def test_get_movie_by_slug_endpoint(client, db_session):
    repo = EntityRepository(db_session)
    await repo.create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Detail Movie", slug="detail-movie", attributes={},
    )
    await db_session.commit()

    res = await client.get("/api/v1/movies/detail-movie")
    assert res.status_code == 200
    assert res.json()["data"]["slug"] == "detail-movie"


async def test_get_movie_by_slug_404_when_missing(client):
    res = await client.get("/api/v1/movies/does-not-exist")
    assert res.status_code == 404


async def test_sitemap_counts_and_pages(db_session):
    repo = EntityRepository(db_session)
    for i in range(3):
        await repo.create_entity(
            entity_type="movie", external_id=f"sm-{i}", external_source="tmdb",
            title=f"Sitemap Movie {i}", slug=f"sitemap-movie-{i}", attributes={},
        )
    await repo.create_entity(
        entity_type="genre", external_id="sm-g", external_source="tmdb",
        title="Sitemap Genre", slug="sitemap-genre", attributes={},
    )
    await db_session.commit()

    counts = await repo.sitemap_counts(("movie", "genre", "person"))
    assert counts["movie"] >= 3 and counts["genre"] >= 1 and counts["person"] >= 0

    first = await repo.sitemap_entries("movie", 0, 2)
    rest = await repo.sitemap_entries("movie", 2, 1000)
    slugs = [s for s, _ in first] + [s for s, _ in rest]
    assert len(slugs) == len(set(slugs)) == counts["movie"]


async def test_card_queries_load_only_needed_columns(db_session):
    from sqlalchemy import inspect

    repo = EntityRepository(db_session)
    mk = lambda t, s, **kw: repo.create_entity(
        entity_type=t, external_id="x-" + s, external_source="tmdb", title=s, slug=s, attributes={"year": 2001}, **kw
    )
    genre = await mk("genre", "drama")
    a, b = await mk("movie", "movie-a"), await mk("movie", "movie-b")
    person = await mk("person", "some-person")
    await db_session.commit()
    await repo.create_relationship(a.id, genre.id, "has_genre")
    await repo.create_relationship(b.id, genre.id, "has_genre")
    await repo.create_relationship(a.id, person.id, "directed_by")
    await db_session.commit()
    db_session.expunge_all()

    similar = await repo.find_similar_by_genre(a.id, "movie", exclude_ids=[a.id])
    assert [e.slug for e in similar] == ["movie-b"]
    assert "external_id" in inspect(similar[0]).unloaded
    assert similar[0].attributes["year"] == 2001

    people, total = await repo.list_people(1, 10, "all", "works")
    assert total == 1 and people[0][0].slug == "some-person" and people[0][1] == 1
    assert "external_id" in inspect(people[0][0]).unloaded


async def test_person_sitemap_matches_metadata_policy(client, db_session):
    """Count and all paginated URLs agree with the person's displayed robots policy."""
    from app.modules.entities.models import Entity, RelationshipEdge

    people = {
        "bio-only": {"biography": "A verified biography."},
        "whitespace": {"biography": " \t\n\u00a0\ufeff"},
        "one-work": {},
        "two-works-multiple-roles": {},
        "three-works": {},
        "unrelated-edge": {},
        "music-credits": {},
        "bio-and-one-work": {"biography": "Biography"},
    }
    nodes = {
        slug: Entity(entity_type="person", title=slug, slug=slug, attributes=attrs)
        for slug, attrs in people.items()
    }
    works = [
        Entity(entity_type=t, title=f"test-work-{i}", slug=f"test-work-{i}", attributes={})
        for i, t in enumerate(["movie", "tv_series", "movie", "track"])
    ]
    db_session.add_all([*nodes.values(), *works])
    await db_session.flush()

    def credit(i, person, role):
        return RelationshipEdge(from_entity_id=works[i].id, to_entity_id=nodes[person].id, relation_type=role)

    db_session.add_all([
        credit(0, "one-work", "acted_in"),
        credit(0, "two-works-multiple-roles", "acted_in"),
        credit(0, "two-works-multiple-roles", "directed_by"),
        credit(1, "two-works-multiple-roles", "creator"),
        credit(0, "three-works", "acted_in"),
        credit(1, "three-works", "creator"),
        credit(2, "three-works", "directed_by"),
        credit(2, "unrelated-edge", "related_to"),
        credit(3, "music-credits", "performed_by"),
        credit(1, "bio-and-one-work", "acted_in"),
    ])
    await db_session.commit()
    repo = EntityRepository(db_session)
    counts = await repo.sitemap_counts(("person",))
    pages = []
    for offset in range(0, counts["person"], 2):
        pages.extend(await repo.sitemap_entries("person", offset, 2))
    assert counts["person"] == 3
    assert {slug for slug, _ in pages} == {"bio-only", "three-works", "bio-and-one-work"}
    assert len(pages) == len(set(slug for slug, _ in pages)) == 3
    response = await client.get("/api/v1/sitemap/entities", params={"type": "person"})
    assert response.status_code == 200
    assert {item["slug"] for item in response.json()["data"]} == {"bio-only", "three-works", "bio-and-one-work"}

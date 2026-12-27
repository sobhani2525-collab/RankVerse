"""
Tests for GET /users/me/predicted-picks (PredictedPicksService).

Run with: TEST_DATABASE_URL=... pytest tests/test_predicted_picks.py
"""
from uuid import UUID

import pytest

from app.modules.entities.models import EntityRanking
from app.modules.entities.repository import EntityRepository
from app.modules.taste.predicted_picks import PredictedPicksService, favorite_genre_scores
from app.modules.taste.repository import TasteRepository
from app.modules.users.repository import UserRepository


async def _create_entity(entity_repo, entity_type: str, title: str, slug: str):
    return await entity_repo.create_entity(
        entity_type=entity_type, external_id=None, external_source=None,
        title=title, slug=slug, attributes={"poster_path": "/x.jpg"},
    )


async def _set_score(db_session, entity_id, computed_score: float):
    db_session.add(EntityRanking(entity_id=entity_id, computed_score=computed_score, total_votes=10))
    await db_session.flush()


def test_repeated_specific_favorites_outweigh_generic_overlap():
    ids = [UUID(int=i) for i in range(1, 5)]
    signals = tuple((title, "movie", "drama") for title in ids) + (
        (ids[0], "movie", "animation"),
        (ids[1], "movie", "animation"),
        (ids[2], "movie", "music"),
        (ids[3], "movie", "music"),
        (ids[3], "movie", "family"),
        (ids[3], "movie", "family"),
    )
    scores = favorite_genre_scores(signals)
    assert scores["animation"] == scores["music"] > scores["drama"]
    assert scores["family"] == 65


async def test_animation_and_music_favorites_beat_higher_ranked_generic_drama(
    client, db_session, test_user, auth_headers,
):
    entities = EntityRepository(db_session)
    users = UserRepository(db_session)
    genres = {
        slug: await _create_entity(entities, "genre", slug, slug)
        for slug in ("animation", "music", "drama")
    }
    for index, taste in enumerate(("animation", "animation", "music", "music")):
        title = await _create_entity(entities, "movie", f"Liked {index}", f"liked-affinity-{index}")
        for slug in (taste, "drama"):
            await entities.create_relationship(title.id, genres[slug].id, "has_genre")
        await users.add_favorite(test_user.id, title.id)

    for slug, kind, score, tags in (
        ("animated-musical", "movie", 7.0, ("animation", "music")),
        ("music-biopic", "movie", 7.5, ("music", "drama")),
        ("animated-film", "movie", 7.0, ("animation",)),
        ("popular-drama", "tv_series", 9.9, ("drama",)),
    ):
        title = await _create_entity(entities, kind, slug, slug)
        for tag in tags:
            await entities.create_relationship(title.id, genres[tag].id, "has_genre")
        await _set_score(db_session, title.id, score)
    await db_session.commit()

    response = await client.get("/api/v1/users/me/predicted-picks", headers=auth_headers)
    assert response.status_code == 200
    recommendations = response.json()["data"]
    assert recommendations[0]["entity"]["slug"] == "animated-musical"
    assert recommendations[0]["reason_title"]["title"].startswith("Liked ")
    assert {pick["entity"]["slug"] for pick in recommendations} == {
        "animated-musical", "music-biopic", "animated-film",
    }

    # The broad-only result is fourth, so ask for four to test its reason.
    response = await client.get("/api/v1/users/me/predicted-picks?limit=4", headers=auth_headers)
    assert response.status_code == 200
    expanded = response.json()["data"]
    assert len(expanded) == 4
    drama = next(pick for pick in expanded if pick["entity"]["slug"] == "popular-drama")
    assert drama["reason_title"] is None
    assert drama["reason_genres"] == ["drama"]


def test_reason_sources_diversify_equal_matches_and_stay_stable():
    a, b, c, x, y, z, extra = [UUID(int=i) for i in range(1, 8)]
    favorites = {a: {"animation"}, b: {"animation"}, c: {"animation"}}
    picks = [x, y, z, extra]
    genres = {pick: {"animation"} for pick in picks}

    sources = PredictedPicksService._reason_source_ids(picks, genres, favorites)
    assert sources == {x: c, y: b, z: a}
    assert PredictedPicksService._reason_source_ids(
        picks, genres, dict(reversed(list(favorites.items())))
    ) == sources


def test_reason_sources_reserve_unique_best_match_without_weakening_it():
    a, b, x, y, z, broad = [UUID(int=i) for i in range(1, 7)]
    favorites = {a: {"animation", "comedy"}, b: {"animation", "family", "drama"}}
    genres = {
        x: {"animation"},
        y: {"animation", "family", "drama"},
        z: {"animation", "family"},
        broad: {"comedy", "drama"},
    }

    # The highest UUID is equally strong for x but uniquely strongest for y.
    # Reassign x to its equally strong alternative; do not link z to a weaker
    # favorite once b is consumed, or name a title for broad genres alone.
    assert PredictedPicksService._reason_source_ids(
        [x, y, z, broad], genres, favorites
    ) == {x: a, y: b}


async def test_repeated_favorite_reason_falls_back_to_genre_and_is_stable(
    client, db_session, test_user, auth_headers,
):
    entities = EntityRepository(db_session)
    users = UserRepository(db_session)
    animation = await _create_entity(entities, "genre", "Animation", "animation")
    family = await _create_entity(entities, "genre", "Family", "family")
    soul = await _create_entity(entities, "movie", "Soul", "soul")
    await users.add_favorite(test_user.id, soul.id)
    for genre in (animation, family):
        await entities.create_relationship(soul.id, genre.id, "has_genre")
    for idx in range(3):
        title = await _create_entity(entities, "movie", f"Animated {idx}", f"animated-{idx}")
        for genre in (animation, family):
            await entities.create_relationship(title.id, genre.id, "has_genre")
        await _set_score(db_session, title.id, 9.0 - idx * 0.1)
    await db_session.commit()

    endpoint = "/api/v1/users/me/predicted-picks"
    response = await client.get(endpoint, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()["data"]
    assert len(data) == 3
    assert data[0]["reason_title"]["id"] == str(soul.id)
    assert all(pick["reason_title"] is None for pick in data[1:])
    assert all("animation" in pick["reason_genres"] for pick in data)
    refreshed = await client.get(endpoint, headers=auth_headers)
    assert refreshed.json()["data"] == data


async def test_empty_state_with_no_qualifying_dimensions(client, db_session, test_user, auth_headers):
    res = await client.get("/api/v1/users/me/predicted-picks", headers=auth_headers)
    assert res.status_code == 200
    assert res.json()["data"] == []


async def test_starter_and_feedback_update_cached_picks(client, db_session, test_user, auth_headers):
    entities = EntityRepository(db_session)
    users = UserRepository(db_session)
    mystery = await _create_entity(entities, "genre", "Mystery", "mystery")
    science = await _create_entity(entities, "genre", "Science Fiction", "science-fiction")

    async def screen_title(slug, kind, genre):
        entity = await _create_entity(entities, kind, slug, slug)
        await entities.create_relationship(entity.id, genre.id, "has_genre")
        await _set_score(db_session, entity.id, 9.0)
        return entity

    seed = [
        await screen_title("starter-film", "movie", mystery),
        await screen_title("starter-show", "tv_series", mystery),
        await screen_title("starter-scifi", "movie", science),
    ]
    watched = await screen_title("already-seen", "movie", mystery)
    dismissed = await screen_title("dismiss-me", "tv_series", mystery)
    similar = await screen_title("similar-mystery", "movie", mystery)
    unrelated = await screen_title("different-scifi", "movie", science)
    ids = [str(entity.id) for entity in seed]
    await users.add_favorite(test_user.id, seed[0].id)
    await db_session.commit()

    async def picks():
        result = await client.get("/api/v1/users/me/predicted-picks?limit=10", headers=auth_headers)
        assert result.status_code == 200
        return {entry["entity"]["id"]: entry["match_score"] for entry in result.json()["data"]}

    starter = "/api/v1/users/me/taste-starter"
    assert (await client.put(starter, json={"entity_ids": [*ids[:2], str(mystery.id)]}, headers=auth_headers)).status_code == 400
    assert await users.get_favorite(test_user.id, seed[1].id) is None
    for _ in range(2):
        assert (await client.put(starter, json={"entity_ids": ids}, headers=auth_headers)).status_code == 200
    assert {str(row["entity_id"]) for row in await users.list_favorites_with_movies(test_user.id)} == set(ids)

    before = await picks()
    assert not set(ids).intersection(before)
    assert {str(watched.id), str(dismissed.id), str(similar.id), str(unrelated.id)} == set(before)

    undo_urls = []
    for entity, action in [(watched, "watched"), (dismissed, "not_for_me")]:
        url = f"/api/v1/users/me/predicted-picks/{entity.id}/feedback"
        saved = await client.put(url, json={"action": action}, headers=auth_headers)
        assert saved.status_code == 200
        undo_id = saved.json()["data"]["undo_id"]
        assert undo_id
        undo_urls.append(f"{url}/{undo_id}?action={action}")
        repeated = await client.put(url, json={"action": action}, headers=auth_headers)
        assert repeated.json()["data"]["undo_id"] is None
    after = await picks()
    assert set(after) == {str(similar.id), str(unrelated.id)}
    assert after[str(similar.id)] < before[str(similar.id)]
    assert after[str(unrelated.id)] == before[str(unrelated.id)]
    assert await users.list_watched_entity_ids(test_user.id) == [watched.id]
    for url in undo_urls:
        for _ in range(2):
            assert (await client.delete(url, headers=auth_headers)).status_code == 200
    assert await users.list_watched_entity_ids(test_user.id) == []
    assert await picks() == before


@pytest.mark.parametrize("liked_type", ["movie", "tv_series"])
async def test_a_like_immediately_suggests_other_titles_without_taste_dimensions(
    client, db_session, test_user, auth_headers, liked_type,
):
    entities = EntityRepository(db_session)
    users = UserRepository(db_session)
    genre = await _create_entity(entities, "genre", "Mystery", "live-like-mystery")
    liked = await _create_entity(entities, liked_type, "Liked Title", "live-liked-title")
    similar = await _create_entity(entities, "movie", "Similar Title", "live-similar-title")
    for title in (liked, similar):
        await entities.create_relationship(title.id, genre.id, "has_genre")
        await _set_score(db_session, title.id, 9.0)
    await db_session.commit()

    async def picks():
        response = await client.get("/api/v1/users/me/predicted-picks", headers=auth_headers)
        assert response.status_code == 200
        return response.json()["data"]

    assert await picks() == []
    favorite = await users.add_favorite(test_user.id, liked.id)
    await db_session.commit()
    recommendations = await picks()
    assert [pick["entity"]["slug"] for pick in recommendations] == [similar.slug]
    assert recommendations[0]["reason_genres"] == [genre.slug]

    await users.remove_favorite(favorite)
    await db_session.commit()
    assert await picks() == []


async def test_predicted_picks_ranks_by_match_score_and_excludes_rated(
    client, db_session, test_user, auth_headers
):
    entity_repo = EntityRepository(db_session)
    taste_repo = TasteRepository(db_session)

    drama = await _create_entity(entity_repo, "genre", "Drama", "drama-predicted-test")
    comedy = await _create_entity(entity_repo, "genre", "Comedy", "comedy-predicted-test")

    high_scoring = await _create_entity(entity_repo, "movie", "High Scoring Drama", "high-scoring-drama-ppt")
    low_scoring = await _create_entity(entity_repo, "movie", "Low Scoring Drama", "low-scoring-drama-ppt")
    already_rated = await _create_entity(entity_repo, "movie", "Already Rated Drama", "already-rated-drama-ppt")
    wrong_genre = await _create_entity(entity_repo, "movie", "Comedy Movie", "comedy-movie-ppt")
    tv_candidate = await _create_entity(entity_repo, "tv_series", "Drama Show", "drama-show-ppt")
    await db_session.commit()

    for movie in (high_scoring, low_scoring, already_rated, tv_candidate):
        await entity_repo.create_relationship(movie.id, drama.id, "has_genre")
    await entity_repo.create_relationship(wrong_genre.id, comedy.id, "has_genre")
    await db_session.commit()

    await _set_score(db_session, high_scoring.id, 9.0)
    await _set_score(db_session, low_scoring.id, 5.0)
    await _set_score(db_session, already_rated.id, 9.5)
    await _set_score(db_session, wrong_genre.id, 9.9)
    await _set_score(db_session, tv_candidate.id, 8.0)
    await db_session.commit()

    await taste_repo.bulk_upsert_dimensions(
        test_user.id, "genre",
        [{"dimension_key": "drama-predicted-test", "score": 80.0, "confidence": 0.6, "sample_size": 12}],
    )
    await db_session.commit()

    # Mark one qualifying-genre movie as already rated -- it must not be
    # suggested even though it'd otherwise match and score well. Seeded
    # directly (not via POST /rate) so the real dimension-recompute
    # cascade that endpoint triggers doesn't overwrite the manually
    # seeded dimension above with one built from just this single rating.
    await UserRepository(db_session).upsert_rating(test_user.id, already_rated.id, 5)
    await db_session.commit()

    res = await client.get("/api/v1/users/me/predicted-picks", headers=auth_headers)
    assert res.status_code == 200
    picks = res.json()["data"]

    slugs = [p["entity"]["slug"] for p in picks]
    assert already_rated.slug not in slugs
    assert wrong_genre.slug not in slugs  # doesn't match the qualifying genre
    assert high_scoring.slug in slugs
    assert tv_candidate.slug in slugs  # tv_series is a valid candidate type

    # Higher computed_score among equally-matched genres should rank higher.
    assert slugs.index(high_scoring.slug) < slugs.index(low_scoring.slug)

    # match_score = 0.85 * dimension_match(80) + 0.15 * (computed_score * 10)
    high_pick = next(p for p in picks if p["entity"]["slug"] == high_scoring.slug)
    assert high_pick["match_score"] == 81.5  # 0.85*80 + 0.15*90


async def test_predicted_picks_respects_limit(client, db_session, test_user, auth_headers):
    entity_repo = EntityRepository(db_session)
    taste_repo = TasteRepository(db_session)

    drama = await _create_entity(entity_repo, "genre", "Drama", "drama-limit-test")
    for i in range(5):
        movie = await _create_entity(entity_repo, "movie", f"Limit Movie {i}", f"limit-movie-{i}-ppt")
        await db_session.commit()
        await entity_repo.create_relationship(movie.id, drama.id, "has_genre")
        await db_session.commit()
        await _set_score(db_session, movie.id, 7.0 + i * 0.1)
        await db_session.commit()

    await taste_repo.bulk_upsert_dimensions(
        test_user.id, "genre",
        [{"dimension_key": "drama-limit-test", "score": 70.0, "confidence": 0.6, "sample_size": 12}],
    )
    await db_session.commit()

    res = await client.get("/api/v1/users/me/predicted-picks", headers=auth_headers)
    assert len(res.json()["data"]) == 3  # default limit

    res = await client.get("/api/v1/users/me/predicted-picks?limit=5", headers=auth_headers)
    assert len(res.json()["data"]) == 5

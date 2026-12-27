from datetime import date
from uuid import UUID

import pytest
from pydantic import ValidationError

from app.modules.radar import Config, Pick, select_titles

TODAY = date(2026, 6, 15)
IDS = [UUID(int=i) for i in range(1, 41)]
FILMS = IDS[:20]
SERIES = IDS[20:]
TITLES = {key: {"id": key, "entity_type": "movie" if key in FILMS else "tv_series"} for key in IDS}


def selected(config, pools):
    return [title["id"] for title in select_titles(config, TITLES, pools, TODAY)]


def test_mix_and_refill_without_duplicates():
    assert selected(Config(), [FILMS, SERIES]) == [x for i in range(4) for x in (FILMS[2*i], FILMS[2*i+1], SERIES[i])]
    assert selected(Config(), [[], SERIES]) == SERIES[:12]
    assert selected(Config(), [FILMS, []]) == FILMS[:12]
    assert selected(Config(), [FILMS[:1], SERIES]) == [FILMS[0], *SERIES[:11]]


def test_pins_expire_after_final_day_and_do_not_return_as_automatic_picks():
    picks = [
        Pick(id=SERIES[2], ends_on=TODAY),
        Pick(id=FILMS[2], ends_on=date(2026, 6, 14)),
        Pick(id=UUID(int=99)),
        Pick(id=SERIES[1]),
    ]
    auto = selected(Config(picks=picks), [FILMS, SERIES])
    assert auto[:2] == [SERIES[2], SERIES[1]]
    assert FILMS[2] not in auto
    assert len(set(auto)) == len(auto) == 12
    assert sum(key in FILMS for key in auto) == 8
    assert selected(Config(mode="manual", picks=picks), [FILMS, SERIES]) == [SERIES[2], SERIES[1]]
    assert selected(Config(mode="manual"), [FILMS, SERIES]) == []


@pytest.mark.parametrize("ids", [IDS[:13], [IDS[2], IDS[2]]])
def test_invalid_selections(ids):
    with pytest.raises(ValidationError):
        Config(picks=[Pick(id=key) for key in ids])


async def test_editing_requires_admin_and_persists_order(client, db_session, auth_headers):
    from app.core.security import create_admin_access_token
    from app.modules.admin.models import AdminAccount
    from app.modules.entities.models import Entity

    url = "/api/v1/admin/radar"
    assert (await client.get(url)).status_code == 401
    assert (await client.put(url, headers=auth_headers, json={"mode": "manual"})).status_code == 401
    admin = AdminAccount(email="editor@example.org", password_hash="unused")
    films = [
        Entity(entity_type="tv_series" if i == 2 else "movie", title=f"Title {i}", slug=f"film-{i}",
               attributes={"poster_path": "/poster.jpg"} if i else {})
        for i in range(3)
    ]
    db_session.add_all([admin, *films])
    await db_session.commit()
    headers = {"Authorization": f"Bearer {create_admin_access_token(str(admin.id))}"}
    picks = [{"id": str(film.id), "ends_on": None} for film in reversed(films)]
    data = {"mode": "manual", "picks": picks}
    assert (await client.put(url, headers=headers, json=data)).status_code == 422
    picks.pop()
    assert (await client.put(url, headers=headers, json=data)).status_code == 200
    assert (await client.get(url, headers=headers)).json()["data"]["picks"] == picks
    public = (await client.get("/api/v1/radar?include_tv=true")).json()["data"]
    assert [film["id"] for film in public] == [pick["id"] for pick in picks]
    assert [film["entity_type"] for film in public] == ["tv_series", "movie"]
    legacy = (await client.get("/api/v1/radar")).json()["data"]
    assert [film["id"] for film in legacy] == [picks[1]["id"]]
    assert [film["entity_type"] for film in legacy] == ["movie"]

async def test_public_auto_radar_prefers_actual_release_dates_and_balances_types(client, db_session):
    from datetime import datetime, timedelta, timezone
    from app.modules.entities.models import Entity

    today = datetime.now(timezone(timedelta(hours=3, minutes=30))).date()
    yesterday = (today - timedelta(days=1)).isoformat()
    recent = (today - timedelta(days=5)).isoformat()
    old = (today - timedelta(days=30)).isoformat()
    future = (today + timedelta(days=1)).isoformat()
    rows = [
        ("movie", "recent-movie", {"release_date": recent}),
        ("tv_series", "new-series", {"first_air_date": yesterday}),
        ("movie", "new-movie", {"release_date": yesterday}),
        ("tv_series", "recent-series", {"first_air_date": recent}),
        # Inserted more recently, but older release dates must not win.
        ("movie", "old-movie", {"release_date": old, "external_vote_count": 999999}),
        ("tv_series", "old-series", {"first_air_date": old, "external_vote_count": 999999}),
        ("movie", "future-movie", {"release_date": future}),
        ("tv_series", "future-series", {"first_air_date": future}),
        ("movie", "unknown-date", {"year": today.year}),
        ("tv_series", "malformed-date", {"first_air_date": "2026"}),
        ("person", "a-person", {"release_date": yesterday}),
    ]
    db_session.add_all([
        Entity(entity_type=kind, title=slug, slug=slug,
               attributes={"poster_path": "/poster.jpg", **attrs})
        for kind, slug, attrs in rows
    ])
    db_session.add(Entity(entity_type="movie", title="no poster", slug="no-poster",
                          attributes={"release_date": yesterday}))
    await db_session.commit()
    response = await client.get("/api/v1/radar?include_tv=true")
    assert response.status_code == 200
    data = response.json()["data"]
    assert [(row["entity_type"], row["slug"]) for row in data] == [
        ("movie", "new-movie"), ("movie", "recent-movie"),
        ("tv_series", "new-series"), ("movie", "old-movie"),
        ("tv_series", "recent-series"), ("tv_series", "old-series"),
    ]
    legacy = (await client.get("/api/v1/radar")).json()["data"]
    assert [row["slug"] for row in legacy] == ["new-movie", "recent-movie", "old-movie"]
    assert all(row["entity_type"] == "movie" for row in legacy)

async def test_ingestion_invalidation_drops_local_radar_pool():
    from app.core.cache import cache
    from app.modules.radar import CANDIDATE_CACHE_KEY, invalidate_candidates

    async def old():
        return [["old"], []]

    async def new():
        return [["new"], []]

    assert await cache.get_or_set(CANDIDATE_CACHE_KEY, 300, old) == [["old"], []]
    assert await cache.get_or_set(CANDIDATE_CACHE_KEY, 300, new) == [["old"], []]
    invalidate_candidates()
    assert await cache.get_or_set(CANDIDATE_CACHE_KEY, 300, new) == [["new"], []]


async def test_public_radar_recovers_voted_legacy_movies_without_release_dates(client, db_session):
    from datetime import datetime, timedelta, timezone
    from app.modules.entities.models import Entity

    today = datetime.now(timezone(timedelta(hours=3, minutes=30))).date()
    future = (today + timedelta(days=1)).isoformat()
    current_year = today.year
    rows = [
        # Exact dates first within a year, even when the undated titles
        # have more votes. Use a past date in that same year.
        ("movie", "dated", {"release_date": today.isoformat()}),
        *[("movie", f"legacy-{i}", {"year": current_year, "imdb_votes": 1000-i}) for i in range(11)],
        ("movie", "future-date", {"year": current_year, "release_date": future, "imdb_votes": 10000}),
        ("movie", "future-year", {"year": current_year + 1, "imdb_votes": 10000}),
        ("movie", "year-only-future", {"year": current_year, "release_date": str(current_year+1), "imdb_votes": 10000}),
        ("movie", "unvoted", {"year": current_year}),
        ("movie", "weak-votes", {"year": current_year, "imdb_votes": 1}),
        ("movie", "malformed", {"year": current_year, "release_date": "bad-date", "imdb_votes": 10000}),
        ("movie", "prior-year-popular", {"year": current_year - 1, "imdb_votes": 999999}),
        *[("tv_series", f"series-{i}", {"first_air_date": (today-timedelta(days=i)).isoformat()}) for i in range(6)],
    ]
    db_session.add_all([
        Entity(entity_type=kind, title=slug, slug=slug,
               attributes={"poster_path": "/poster.jpg", **attrs})
        for kind, slug, attrs in rows
    ])
    await db_session.commit()
    data = (await client.get("/api/v1/radar?include_tv=true")).json()["data"]
    assert len({row["id"] for row in data}) == 12
    movies = [row["slug"] for row in data if row["entity_type"] == "movie"]
    series = [row["slug"] for row in data if row["entity_type"] == "tv_series"]
    assert movies == ["dated", *[f"legacy-{i}" for i in range(7)]]
    assert data[0]["release_date"] == today.isoformat()
    assert all(row["release_date"] is None for row in data if row["slug"].startswith("legacy-"))
    assert series == [f"series-{i}" for i in range(4)]
    legacy = (await client.get("/api/v1/radar")).json()["data"]
    assert [row["slug"] for row in legacy] == ["dated", *[f"legacy-{i}" for i in range(11)]]

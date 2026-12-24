"""Home radar. Cache candidate pools only, never editorial choices or expiry."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import BigInteger, case, cast, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.cache import cached
from app.core.database import get_db, get_read_db
from app.core.schemas import envelope
from app.modules.admin.audit import AuditLogService
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminAccount, RadarSettings
from app.modules.entities.models import Entity, EntityRanking

router = APIRouter(tags=["radar"])
LIMIT = 12
TEHRAN = timezone(timedelta(hours=3, minutes=30))


class Pick(BaseModel):
    id: UUID
    ends_on: date | None = None


class Config(BaseModel):
    mode: Literal["auto", "manual"] = "auto"
    picks: list[Pick] = Field(default_factory=list, max_length=LIMIT)

    @field_validator("picks")
    @classmethod
    def unique_movies(cls, picks):
        if len({p.id for p in picks}) != len(picks):
            raise ValueError("Duplicate radar movie")
        return picks


def select_movies(config: Config, movies: dict, pools: list, today: date) -> list:
    # Expired pins must not immediately reappear via another pool.
    blocked = {p.id for p in config.picks}
    result = []
    for pick in config.picks:
        if pick.id in movies and (not pick.ends_on or pick.ends_on >= today):
            result.append(dict(movies[pick.id], ends_on=pick.ends_on))
    if config.mode == "manual":
        return result

    def append(pool, count):
        for key in pool:
            if len(result) >= LIMIT or not count:
                break
            if key in movies and key not in blocked:
                blocked.add(key)
                result.append(movies[key])
                count -= 1

    for pool, count in zip(pools, (5, 4, 3)):
        append(pool, count)
    for pool in pools:
        append(pool, LIMIT)
    return result


async def trending_ids():
    if not settings.tmdb_api_key:
        return []
    try:
        async with asyncio.timeout(2), httpx.AsyncClient() as client:
            response = await client.get(
                f"{settings.tmdb_base_url}/trending/movie/week",
                params={"api_key": settings.tmdb_api_key},
            )
            response.raise_for_status()
            return [str(item["id"]) for item in response.json()["results"]]
    except (TimeoutError, httpx.HTTPError, KeyError, TypeError, ValueError):
        return []


def catalog(today):
    attrs = Entity.attributes
    released = attrs["release_date"].astext
    year = attrs["year"].astext
    return select(Entity.id).where(
        Entity.entity_type == "movie",
        attrs["poster_path"].astext.like("/_%"),
        func.coalesce(released, year, "") <= today.isoformat(),
    )


async def candidates(db, today):
    query = catalog(today)
    attrs = Entity.attributes
    year = attrs["year"].astext
    votes = attrs["external_vote_count"].astext
    popularity = case((votes.op("~")("^[0-9]{1,15}$"), cast(votes, BigInteger)), else_=0)
    trending = await trending_ids()
    by_external = dict((await db.execute(
        query.add_columns(Entity.external_id).where(
            Entity.external_source == "tmdb", Entity.external_id.in_(trending)
        )
    )).all())
    position = {key: i for i, key in enumerate(trending)}
    global_ids = sorted(by_external, key=lambda key: position[by_external[key]])
    # Local fallback when TMDb is unreachable or the weekly chart is sparse.
    recent = query.where(year >= str(today.year - 1), popularity > 0)
    fallback = await db.scalars(recent.order_by(popularity.desc(), Entity.id).limit(36))
    fresh = await db.scalars(recent.order_by(
        func.coalesce(attrs["release_date"].astext, year).desc(), popularity.desc(), Entity.id
    ).limit(36))
    popular = await db.scalars(query.join(EntityRanking).where(
        EntityRanking.total_votes > 0
    ).order_by(EntityRanking.total_votes.desc(), Entity.id).limit(36))
    reserve = await db.scalars(query.order_by(popularity.desc(), Entity.id).limit(36))
    return [[str(i) for i in group] for group in (
        global_ids + list(fallback), list(fresh), list(popular), list(reserve)
    )]


async def load_movies(db, ids):
    if not ids:
        return {}
    attrs = Entity.attributes
    rows = await db.execute(
        select(Entity.id, Entity.slug, Entity.title, attrs["title_fa"].astext, attrs["year"],
               attrs["poster_path"].astext, EntityRanking.computed_score).outerjoin(EntityRanking)
        .where(Entity.entity_type == "movie", Entity.id.in_(ids))
    )
    movies = {}
    for key, slug, title, title_fa, year, poster, score in rows:
        if not poster or not poster.startswith("/"):
            continue
        movies[key] = dict(
            id=key, title=title_fa or title, slug=slug,
            year=year, poster_path=poster, score=score,
        )
    return movies


async def read_config(db):
    row = await db.get(RadarSettings, 1)
    return Config.model_validate(row.config) if row else Config()


@router.get("/radar")
async def radar(db: AsyncSession = Depends(get_read_db)):
    today = datetime.now(TEHRAN).date()
    config = await read_config(db)
    pools = []
    if config.mode == "auto":
        raw = await cached("radar:candidates", 12 * 3600, lambda: candidates(db, today))
        pools = [[UUID(key) for key in pool] for pool in raw]
    ids = {p.id for p in config.picks}.union(*pools)
    movies = await load_movies(db, ids)
    return envelope(data=select_movies(config, movies, pools, today))


@router.get("/admin/radar")
async def admin_radar(admin: AdminAccount = Depends(get_current_admin), db: AsyncSession = Depends(get_db)):
    config = await read_config(db)
    movies = await load_movies(db, [p.id for p in config.picks])
    return envelope(data={**config.model_dump(), "movies": list(movies.values())})


@router.put("/admin/radar")
async def save_radar(payload: Config, request: Request, admin: AdminAccount = Depends(get_current_admin),
                     db: AsyncSession = Depends(get_db)):
    movies = await load_movies(db, [p.id for p in payload.picks])
    if len(movies) != len(payload.picks):
        raise HTTPException(422, "فقط فیلم‌های دارای پوستر قابل انتخاب هستند.")
    await db.execute(insert(RadarSettings).values(id=1, config={}).on_conflict_do_nothing())
    row = await db.get(RadarSettings, 1, with_for_update=True)
    before = row.config
    row.config = payload.model_dump(mode="json")
    await AuditLogService(db).record(admin, "radar.update", "radar", "home",
                                     before=before, after=row.config, request=request)
    await db.commit()
    return envelope(data=row.config)

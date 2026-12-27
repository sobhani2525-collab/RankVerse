"""Home radar. Cache candidate pools only, never editorial choices or expiry."""
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import BigInteger, and_, case, cast, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache, cached
from app.core.database import get_db, get_read_db
from app.core.schemas import envelope
from app.modules.admin.audit import AuditLogService
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminAccount, RadarSettings
from app.modules.entities.models import Entity, EntityRanking

router = APIRouter(tags=["radar"])
LIMIT = 12
TITLE_TYPES = ("movie", "tv_series")
AUTO_QUOTAS = (8, 4)
# Legacy records may lack release_date/first_air_date; substantial public
# votes are a more useful release signal than a year alone.
UNDATED_MIN_VOTES = 100
CANDIDATE_TTL = 300
CANDIDATE_CACHE_KEY = "radar:latest-candidates:v3"
TEHRAN = timezone(timedelta(hours=3, minutes=30))


class Pick(BaseModel):
    id: UUID
    ends_on: date | None = None


class Config(BaseModel):
    mode: Literal["auto", "manual"] = "auto"
    picks: list[Pick] = Field(default_factory=list, max_length=LIMIT)

    @field_validator("picks")
    @classmethod
    def unique_titles(cls, picks):
        if len({p.id for p in picks}) != len(picks):
            raise ValueError("Duplicate radar title")
        return picks


def select_titles(config: Config, titles: dict, pools: list, today: date) -> list:
    """Preserve editorial order and expiry; aim for eight films and four series."""
    blocked = {p.id for p in config.picks}
    result = []
    for pick in config.picks:
        if pick.id in titles and (not pick.ends_on or pick.ends_on >= today):
            result.append(dict(titles[pick.id], ends_on=pick.ends_on))
    if config.mode == "manual":
        return result

    # Choose the next slot by the 8:4 proportional quota, making the
    # usual unpinned ordering film, film, series. Pins count toward the
    # quotas but are never reordered or dropped. If one pool runs out,
    # fill from the other, including the legacy all-movie client.
    queues = [iter(pool) for pool in pools]
    counts = [sum(t["entity_type"] == kind for t in result) for kind in TITLE_TYPES]
    while len(result) < LIMIT:
        for i in sorted(range(len(TITLE_TYPES)), key=lambda index: ((counts[index] + 1) / AUTO_QUOTAS[index], index)):
            for key in queues[i]:
                if key in titles and key not in blocked:
                    blocked.add(key)
                    result.append(titles[key])
                    counts[i] += 1
                    break
            else:
                continue
            break
        else:
            break
    return result


async def candidates(db, today):
    # Much of the legacy movie catalog stores only a release year.
    # Prefer the exact release/first-air date when known; otherwise allow
    # only a credible voted title with a non-future year. Never let a known
    # future date through the fallback, and don't manufacture a date.
    attrs = Entity.attributes
    year = attrs["year"].astext
    valid_year = year.op("~")(r"^[0-9]{4}$")

    def count(field):
        votes = attrs[field].astext
        return case((votes.op("~")("^[0-9]{1,15}$"), cast(votes, BigInteger)), else_=0)

    popularity = func.greatest(count("imdb_votes"), count("external_vote_count"))
    pools = []
    for kind, field in (("movie", "release_date"), ("tv_series", "first_air_date")):
        released = attrs[field].astext
        full_date = released.op("~")(r"^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$")
        dated = and_(full_date, released <= today.isoformat())
        undated = and_(
            or_(released.is_(None), released == "", released.op("~")(r"^[0-9]{4}$")),
            valid_year,
            year <= str(today.year),
            # Even a year-only date string must not explicitly say future.
            or_(released.is_(None), released == "", released <= str(today.year)),
            popularity >= UNDATED_MIN_VOTES,
        )
        release_year = case((dated, func.substr(released, 1, 4)), else_=year)
        exact_date = case((dated, released), else_=None)
        query = select(Entity.id).where(
            Entity.entity_type == kind,
            attrs["poster_path"].astext.like("/_%"),
            or_(dated, undated),
        ).order_by(
            release_year.desc(), exact_date.desc().nulls_last(), popularity.desc(), Entity.id,
        ).limit(36)
        pools.append([str(key) for key in await db.scalars(query)])
    return pools


def invalidate_candidates():
    """Refresh this worker after an admin title sync; others catch up by TTL."""
    cache.invalidate(CANDIDATE_CACHE_KEY)


async def load_titles(db, ids):
    if not ids:
        return {}
    attrs = Entity.attributes
    rows = await db.execute(
        select(Entity.id, Entity.entity_type, Entity.slug, Entity.title, attrs["title_fa"].astext,
               attrs["year"], attrs["poster_path"].astext, EntityRanking.computed_score,
               case((Entity.entity_type == "movie", attrs["release_date"].astext),
                    else_=attrs["first_air_date"].astext)).outerjoin(EntityRanking)
        .where(Entity.entity_type.in_(TITLE_TYPES), Entity.id.in_(ids))
    )
    titles = {}
    for key, kind, slug, title, title_fa, year, poster, score, released in rows:
        if not poster or not poster.startswith("/") or len(poster) < 2:
            continue
        # Do not expose a fabricated full date for year-only records.
        try:
            exact_date = date.fromisoformat(released).isoformat() if released and len(released) == 10 else None
        except ValueError:
            exact_date = None
        titles[key] = dict(
            id=key, entity_type=kind, title=title_fa or title, slug=slug,
            year=year, poster_path=poster, score=score, release_date=exact_date,
        )
    return titles


async def read_config(db):
    row = await db.get(RadarSettings, 1)
    return Config.model_validate(row.config) if row else Config()


@router.get("/radar")
async def radar(include_tv: bool = False, db: AsyncSession = Depends(get_read_db)):
    today = datetime.now(TEHRAN).date()
    config = await read_config(db)
    pools = []
    if config.mode == "auto":
        raw = await cached(CANDIDATE_CACHE_KEY, CANDIDATE_TTL, lambda: candidates(db, today))
        pools = [[UUID(key) for key in pool] for pool in raw]
        if not include_tv:
            pools[1] = []
    ids = {p.id for p in config.picks}.union(*pools)
    titles = await load_titles(db, ids)
    # Old frontend builds hard-code /movies/{slug}; protect their links during rollout.
    if not include_tv:
        titles = {key: title for key, title in titles.items() if title["entity_type"] == "movie"}
    return envelope(data=select_titles(config, titles, pools, today))


@router.get("/admin/radar")
async def admin_radar(admin: AdminAccount = Depends(get_current_admin), db: AsyncSession = Depends(get_db)):
    config = await read_config(db)
    titles = await load_titles(db, [p.id for p in config.picks])
    # Keep the existing response key for compatibility with the admin UI.
    return envelope(data={**config.model_dump(), "movies": list(titles.values())})


@router.put("/admin/radar")
async def save_radar(payload: Config, request: Request, admin: AdminAccount = Depends(get_current_admin),
                     db: AsyncSession = Depends(get_db)):
    titles = await load_titles(db, [p.id for p in payload.picks])
    if len(titles) != len(payload.picks):
        raise HTTPException(422, "فقط فیلم‌ها و سریال‌های دارای پوستر قابل انتخاب هستند.")
    await db.execute(insert(RadarSettings).values(id=1, config={}).on_conflict_do_nothing())
    row = await db.get(RadarSettings, 1, with_for_update=True)
    before = row.config
    row.config = payload.model_dump(mode="json")
    await AuditLogService(db).record(admin, "radar.update", "radar", "home",
                                     before=before, after=row.config, request=request)
    await db.commit()
    return envelope(data=row.config)

from app.modules.comment_likes import with_likes, set_like
from app.modules.entities.models import EntityCommentLike
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core import database as _database
from app.core.cache import cached
from app.modules.entities.detail_cache import title_detail_key
from app.core.database import get_db, get_read_db
from app.core.schemas import envelope, Meta
import uuid

from app.modules.auth.dependencies import ensure_email_verified, get_current_user, get_current_user_optional
from app.modules.battles.schemas import SuggestedBattleResponse, SuggestedBattleEntity
from app.modules.battles.suggested import SuggestedBattleService
from app.modules.entities.ego import build_ego_graph, get_hero_pool
from app.modules.entities.schemas import EntityCommentCreate
from app.modules.entities.repository import EntityRepository
from app.modules.entities.service import EntityService
from app.modules.users.models import User

router = APIRouter(tags=["entities"])


async def _suggested_battle_response(
    db: AsyncSession, current_user: User | None, slug: str, entity_type: str
):
    service = SuggestedBattleService(db)
    pair = await service.get_suggested_battle_for_slug(
        current_user.id if current_user else None, slug, entity_type
    )
    if pair is None:
        return envelope(data=None)
    return envelope(
        data=SuggestedBattleResponse(
            category=entity_type,
            left=SuggestedBattleEntity(**pair.left),
            right=SuggestedBattleEntity(**pair.right),
        ).model_dump()
    )


SITEMAP_TYPES = ("movie", "tv_series", "person", "genre")


@router.get("/sitemap/entities/counts")
async def entities_sitemap_counts(db: AsyncSession = Depends(get_read_db)):
    async def load():
        # Own session: a stale value is refreshed after this request is over.
        async with _database.background_read_session() as session:
            return await EntityRepository(session).sitemap_counts(SITEMAP_TYPES)

    # The person count (EXISTS over relationships) takes seconds, and a
    # sitemap that is a day behind is harmless, so serve stale and refresh.
    data = await cached(
        ("sitemap-counts-v2",), settings.cache_ttl_sitemap, load, stale_for=settings.cache_ttl_sitemap
    )
    return envelope(data=data)


@router.get("/sitemap/entities")
async def entities_sitemap(
    type: str = Query(..., pattern="^(movie|tv_series|person|genre)$"),
    offset: int = Query(0, ge=0),
    limit: int = Query(10000, ge=1, le=50000),
    db: AsyncSession = Depends(get_read_db),
):
    rows = await EntityRepository(db).sitemap_entries(type, offset, limit)
    return envelope(data=[{"slug": slug, "updated_at": updated_at} for slug, updated_at in rows])


@router.get("/movies")
async def list_movies(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    genre: str | None = None,
    year_from: int | None = None,
    year_to: int | None = None,
    sort: str = Query("score", pattern="^(score|newest)$"),
    db: AsyncSession = Depends(get_read_db),
):
    async def load():
        items, total = await EntityService(db).list_movies(page, page_size, genre, year_from, year_to, sort)
        return envelope(
            data=[i.model_dump() for i in items],
            meta=Meta(page=page, page_size=page_size, total=total),
        )

    return await cached(
        ("movies", page, page_size, genre, year_from, year_to, sort), settings.cache_ttl_lists, load
    )


@router.get("/movies/{slug}")
async def get_movie(slug: str, db: AsyncSession = Depends(get_read_db)):
    async def load():
        return envelope(data=(await EntityService(db).get_movie_detail(slug)).model_dump())

    return await cached(title_detail_key("movie", slug), settings.cache_ttl_title_detail, load)


@router.get("/movies/{slug}/suggested-battle")
async def get_movie_suggested_battle(
    slug: str,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    """
    Only meaningful for a logged-in user with a taste anchor (see
    SuggestedBattleService) -- data is null for a guest or an anchor-less
    user, and the frontend hides the card entirely rather than erroring.
    """
    return await _suggested_battle_response(db, current_user, slug, "movie")


@router.get("/tv-series/{slug}")
async def get_tv_series(slug: str, db: AsyncSession = Depends(get_read_db)):
    async def load():
        return envelope(data=(await EntityService(db).get_tv_series_detail(slug)).model_dump())

    return await cached(title_detail_key("tv_series", slug), settings.cache_ttl_title_detail, load)


@router.get("/tv-series/{slug}/suggested-battle")
async def get_tv_series_suggested_battle(
    slug: str,
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await _suggested_battle_response(db, current_user, slug, "tv_series")


@router.get("/people/{slug}")
async def get_person(slug: str, db: AsyncSession = Depends(get_read_db)):
    async def load():
        return envelope(data=(await EntityService(db).get_person_detail(slug)).model_dump())

    return await cached(("person", slug), settings.cache_ttl_people, load)


@router.get("/graph/hero-pool")
async def hero_pool():
    return envelope(data=get_hero_pool())


@router.get("/graph/ego/{slug}")
async def get_ego_graph(slug: str, db: AsyncSession = Depends(get_read_db)):
    async def load():
        return envelope(data=await build_ego_graph(db, slug))

    return await cached(("ego-graph", slug), settings.cache_ttl_hero_pool, load)


@router.get("/genres/{slug}")
async def get_genre(slug: str, db: AsyncSession = Depends(get_read_db)):
    async def load():
        return envelope(data=(await EntityService(db).get_genre_detail(slug)).model_dump())

    return await cached(("genre", slug), settings.cache_ttl_lists, load)


@router.get("/tracks/{slug}")
async def get_track(slug: str, db: AsyncSession = Depends(get_read_db)):
    service = EntityService(db)
    track = await service.get_track_detail(slug)
    return envelope(data=track.model_dump())


@router.delete("/entities/{entity_id}/comments/{comment_id}")
async def delete_entity_comment(
    entity_id: uuid.UUID,
    comment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await EntityService(db).delete_comment(current_user.id, entity_id, comment_id)
    return envelope(data={"deleted": True})


@router.put("/entities/{entity_id}/comments/{comment_id}/like")
async def like_entity_comment(
    entity_id: uuid.UUID,
    comment_id: uuid.UUID,
    liked: bool,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from app.core.exceptions import NotFoundError

    comment = await EntityRepository(db).get_comment(comment_id)
    if not comment or comment.entity_id != entity_id:
        raise NotFoundError("Comment not found")
    return envelope(data=await set_like(db, EntityCommentLike, comment_id, current_user.id, liked))


@router.get("/entities/{entity_id}/comments")
async def list_entity_comments(entity_id: uuid.UUID, db: AsyncSession = Depends(get_read_db),
    current_user: User | None = Depends(get_current_user_optional),
):
    comments = await EntityService(db).list_comments(entity_id)
    return envelope(data=await with_likes(db, EntityCommentLike, comments, current_user))


@router.post("/entities/{entity_id}/comments")
async def add_entity_comment(
    entity_id: uuid.UUID,
    payload: EntityCommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ensure_email_verified(current_user)
    comment = await EntityService(db).add_comment(current_user.id, current_user.username, entity_id, payload)
    return envelope(data=comment.model_dump())

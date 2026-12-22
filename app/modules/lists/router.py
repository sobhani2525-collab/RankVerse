import uuid

from app.modules.comment_likes import with_likes, set_like
from app.modules.lists.models import ListCommentLike
from fastapi import APIRouter, BackgroundTasks, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.cache import cached
from app.core.database import get_db, get_read_db
from app.core.exceptions import NotFoundError
from app.core.schemas import envelope, Meta
from app.modules.auth.dependencies import (
    ensure_email_verified, get_current_user, get_current_user_optional, get_current_user_read,
)
from app.modules.lists.models import UserList, UserListItem
from app.modules.users.models import User
from app.modules.users.repository import UserRepository
from app.modules.lists.schemas import (
    ListCreate, ListUpdate, ListItemCreate, ListItemReorder, ListItemLikeCreate, CommentCreate,
    WatchLaterToggle,
)
from app.modules.lists.service import ListService, record_list_view

router = APIRouter(tags=["lists"])


@router.post("/lists")
async def create_list(
    payload: ListCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.visibility == "public":
        ensure_email_verified(current_user)  # private drafts are fine; publishing is what spam needs
    service = ListService(db)
    lst = await service.create_list(current_user.id, payload)
    return envelope(data={"id": str(lst.id), "slug": lst.slug})


@router.get("/lists")
async def discover_lists(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    entity_type: str | None = None,
    tag: str | None = None,
    tag_slug: str | None = None,
    sort: str = Query("newest", pattern="^(newest|popular)$"),
    quality_only: bool = True,
    q: str | None = Query(None, max_length=80, description="Search in list title/description"),
    db: AsyncSession = Depends(get_read_db),
):
    async def load():
        items, total = await ListService(db).discover(
            page, page_size, entity_type, tag, sort, quality_only, q, tag_slug=tag_slug
        )
        return envelope(
            data=[i.model_dump() for i in items],
            meta=Meta(page=page, page_size=page_size, total=total),
        )

    if q:  # free-text searches would only fill the cache with one-off keys
        return await load()
    return await cached(
        ("lists-discover", page, page_size, entity_type, tag, sort, quality_only, tag_slug),
        settings.cache_ttl_discover,
        load,
    )


@router.get("/sitemap/lists")
async def lists_sitemap(db: AsyncSession = Depends(get_read_db)):
    service = ListService(db)
    return envelope(data=await service.sitemap_entries())


@router.get("/lists/featured")
async def featured_lists(
    limit: int = Query(4, ge=1, le=20),
    db: AsyncSession = Depends(get_read_db),
):
    """Admin-curated featured lists, in curated order. Declared before
    /lists/{slug} so "featured" isn't read as a slug."""
    async def load():
        items = await ListService(db).featured(limit)
        return envelope(data=[i.model_dump() for i in items])

    return await cached(("featured", limit), settings.cache_ttl_featured, load)


@router.get("/lists/similar")
async def similar_lists(
    title: str = Query(..., min_length=2, max_length=200),
    db: AsyncSession = Depends(get_read_db),
):
    """Public lists whose title resembles `title` (duplicate hint for the
    new-list form). Declared before /lists/{slug} so "similar" isn't read as a slug."""
    service = ListService(db)
    return envelope(data=await service.similar_lists(title))


@router.get("/lists/{slug}")
async def get_list(
    slug: str,
    background_tasks: BackgroundTasks,
    item_offset: int | None = Query(None, ge=0),
    current_user: User | None = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_read_db),
):
    service = ListService(db)
    detail = await service.get_list_detail(slug, current_user.id if current_user else None, item_offset)
    if not item_offset:
        background_tasks.add_task(record_list_view, detail.id)
    return envelope(data=detail.model_dump())


@router.put("/lists/{slug}")
async def update_list(
    slug: str,
    payload: ListUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.visibility == "public":
        ensure_email_verified(current_user)
    service = ListService(db)
    lst = await service.update_list(current_user.id, slug, payload)
    return envelope(data={"id": str(lst.id), "slug": lst.slug})


@router.delete("/lists/{slug}")
async def delete_list(
    slug: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    await service.delete_list(current_user.id, slug)
    return envelope(data={"deleted": True})


@router.get("/users/me/lists")
async def my_lists(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    lists = await service.list_user_lists(current_user.id)
    return envelope(data=[l.model_dump() for l in lists])


@router.get("/users/me/list-stats")
async def my_list_stats(
    current_user: User = Depends(get_current_user_read),
    db: AsyncSession = Depends(get_read_db),
):
    """Totals over the lists the user created (the private will-watch system
    list excluded). Two aggregates instead of loading every list with its
    preview items like /users/me/lists does."""
    owned = (UserList.user_id == current_user.id) & (UserList.is_watch_later.is_(False))
    lists_row = (
        await db.execute(
            select(
                func.count(UserList.id),
                func.coalesce(func.sum(UserList.view_count), 0),
                func.coalesce(func.sum(UserList.like_count), 0),
                func.coalesce(func.sum(UserList.follower_count), 0),
            ).where(owned)
        )
    ).one()
    items_count = (
        await db.execute(
            select(func.count(UserListItem.id))
            .join(UserList, UserList.id == UserListItem.list_id)
            .where(owned)
        )
    ).scalar_one()
    watch_later_count = (
        await db.execute(
            select(func.count(UserListItem.id))
            .join(UserList, UserList.id == UserListItem.list_id)
            .where(UserList.user_id == current_user.id, UserList.is_watch_later.is_(True))
        )
    ).scalar_one()
    return envelope(
        data={
            "watch_later_count": watch_later_count,
            "lists_count": lists_row[0],
            "items_count": items_count,
            "views": lists_row[1],
            "likes": lists_row[2],
            "followers": lists_row[3],
        }
    )


@router.get("/users/me/watch-later")
async def get_watch_later(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """The caller's "تماشا خواهم کرد" list (created on first use) -- just
    the entity ids, for the bookmark button's initial on/off state."""
    service = ListService(db)
    entity_ids = await service.get_watch_later_entity_ids(current_user.id)
    return envelope(data={"entity_ids": [str(i) for i in entity_ids]})


@router.get("/users/me/watch-later/items")
async def get_watch_later_items(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Full entity data (poster/title/slug) for the caller's watch-later
    list -- the profile page's "بعداً خواهم دید" gallery."""
    service = ListService(db)
    items = await service.get_watch_later_items(current_user.id)
    return envelope(data=[i.model_dump() for i in items])


@router.post("/users/me/watch-later/toggle")
async def toggle_watch_later(
    payload: WatchLaterToggle,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    watching = await service.toggle_watch_later(current_user.id, payload.entity_id)
    return envelope(data={"watching": watching})


@router.get("/users/{username}/lists")
async def user_public_lists(username: str, db: AsyncSession = Depends(get_read_db)):
    user = await UserRepository(db).get_by_username(username)
    if not user:
        raise NotFoundError(f"User '{username}' not found")
    service = ListService(db)
    lists = await service.list_user_public_lists(user.id)
    return envelope(data=[l.model_dump() for l in lists])


# --- Items ---

@router.post("/lists/{slug}/items")
async def add_item(
    slug: str,
    payload: ListItemCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    item = await service.add_item(current_user.id, slug, payload)
    return envelope(data=item.model_dump())


@router.get("/lists/{slug}/candidates")
async def get_item_candidates(
    slug: str,
    type: str | None = Query(None),
    q: str = Query("", max_length=200),
    limit: int = Query(20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Add-item form results: title matches for q, or graph suggestions when
    q is empty (see ListService.get_candidates). type is optional -- omitting
    it searches/suggests across every entity type, same as /search."""
    service = ListService(db)
    candidates = await service.get_candidates(current_user.id, slug, type, q, limit)
    return envelope(data=[c.model_dump() for c in candidates])


@router.delete("/lists/{slug}/items/{item_id}")
async def remove_item(
    slug: str,
    item_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    await service.remove_item(current_user.id, slug, item_id)
    return envelope(data={"deleted": True})


@router.put("/lists/{slug}/reorder")
async def reorder_items(
    slug: str,
    payload: ListItemReorder,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    await service.reorder_items(current_user.id, slug, payload.item_ids)
    return envelope(data={"reordered": True})


@router.post("/lists/{slug}/items/{item_id}/like")
async def vote_item(
    slug: str,
    item_id: uuid.UUID,
    payload: ListItemLikeCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    result = await service.vote_item(current_user.id, slug, item_id, payload.is_like)
    return envelope(data=result.model_dump())


@router.delete("/lists/{slug}/items/{item_id}/like")
async def remove_item_vote(
    slug: str,
    item_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    result = await service.remove_item_vote(current_user.id, slug, item_id)
    return envelope(data=result.model_dump())


# --- Social ---

@router.post("/lists/{slug}/like")
async def toggle_like(
    slug: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    liked = await service.toggle_like(current_user.id, slug)
    return envelope(data={"liked": liked})


@router.post("/lists/{slug}/follow")
async def toggle_follow(
    slug: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    following = await service.toggle_follow(current_user.id, slug)
    return envelope(data={"following": following})


@router.post("/lists/{slug}/comments")
async def add_comment(
    slug: str,
    payload: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ensure_email_verified(current_user)
    service = ListService(db)
    comment = await service.add_comment(current_user.id, slug, payload)
    return envelope(data=comment.model_dump())


@router.delete("/lists/{slug}/comments/{comment_id}")
async def delete_comment(
    slug: str,
    comment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = ListService(db)
    await service.delete_comment(current_user.id, slug, comment_id)
    return envelope(data={"deleted": True})


@router.put("/lists/{slug}/comments/{comment_id}/like")
async def like_list_comment(
    slug: str,
    comment_id: uuid.UUID,
    liked: bool,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from app.core.exceptions import NotFoundError

    service = ListService(db)
    lst = await service.repo.get_by_slug(slug)
    if not lst or (lst.visibility == "private" and lst.user_id != current_user.id):
        raise NotFoundError("List not found")
    comment = await service.repo.get_comment(comment_id)
    if not comment or comment.list_id != lst.id:
        raise NotFoundError("Comment not found")
    return envelope(data=await set_like(db, ListCommentLike, comment_id, current_user.id, liked))


@router.get("/lists/{slug}/comments")
async def list_comments(slug: str, db: AsyncSession = Depends(get_read_db),
    current_user: User | None = Depends(get_current_user_optional),
):
    service = ListService(db)
    comments = await service.list_comments(slug)
    return envelope(data=await with_likes(db, ListCommentLike, comments, current_user))


@router.get("/lists/{slug}/related")
async def get_related_lists(slug: str, db: AsyncSession = Depends(get_read_db)):
    service = ListService(db)
    related = await service.get_related_lists(slug)
    return envelope(data=[r.model_dump() for r in related])


@router.get("/lists/for-entity/{entity_id}")
async def get_lists_containing_entity(entity_id: uuid.UUID, db: AsyncSession = Depends(get_read_db)):
    service = ListService(db)
    lists = await service.get_lists_containing_entity(entity_id)
    return envelope(data=[l.model_dump() for l in lists])


@router.get("/lists/{list_id}/suggestions")
async def get_list_suggestions(
    list_id: uuid.UUID,
    limit: int = Query(6, ge=1, le=20),
    db: AsyncSession = Depends(get_read_db),
):
    service = ListService(db)
    suggestions = await service.get_smart_suggestions(list_id, limit)
    return envelope(data=[s.model_dump() for s in suggestions])

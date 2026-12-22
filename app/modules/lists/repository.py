import uuid
from datetime import datetime

from sqlalchemy import Row, select, func, case, update, delete, or_, exists, union, null, false
from sqlalchemy.dialects.postgresql import array as sa_array
from sqlalchemy.orm import selectinload, joinedload, load_only
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.exceptions import ValidationError
from app.modules.lists.models import ListType
from app.modules.entities.models import Entity, EntityRanking, RelationshipEdge
from app.modules.lists.models import (
    UserList, UserListItem, ListLike, ListFollow, ListComment, ListItemLike,
    UserListSlugHistory,
)

# UserList.updated_at has onupdate=func.now(), which also fires on these
# Core UPDATEs -- so a view/like/follow/comment counter bump would read as
# "the list was just edited" (the list page's freshness badge). Setting the
# column to itself keeps it untouched; real edits go through touch().
_KEEP_UPDATED_AT = {"updated_at": UserList.updated_at}


def _matches_slug(slug: str):
    """The list's current slug, or any slug it used to have."""
    return or_(
        UserList.slug == slug,
        UserList.id.in_(
            select(UserListSlugHistory.list_id).where(UserListSlugHistory.slug == slug)
        ),
    )


class ListRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    # --- Lists ---

    async def create_list(self, **kwargs) -> UserList:
        lst = UserList(**kwargs)
        self.db.add(lst)
        await self.db.flush()
        return lst

    async def get_by_slug(self, slug: str) -> UserList | None:
        stmt = (
            select(UserList)
            .options(
                selectinload(UserList.items).selectinload(UserListItem.entity),
                selectinload(UserList.owner),
            )
            .where(_matches_slug(slug))
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_id_by_slug(self, slug: str) -> uuid.UUID | None:
        """Just the list's id (current slug or an old one): one cheap query
        for callers that don't need the list itself."""
        return (await self.db.execute(select(UserList.id).where(_matches_slug(slug), UserList.visibility != "private"))).scalar_one_or_none()

    async def get_with_item_ids(self, slug: str) -> UserList | None:
        """The list with its items (no entities, no owner) in one query."""
        stmt = select(UserList).options(joinedload(UserList.items)).where(_matches_slug(slug))
        return (await self.db.execute(stmt)).unique().scalar_one_or_none()

    async def detail_header(self, slug: str) -> UserList | None:
        stmt = select(UserList).options(joinedload(UserList.owner)).where(_matches_slug(slug))
        return (await self.db.execute(stmt)).scalar_one_or_none()

    @staticmethod
    def display_order(lst: UserList):
        if lst.list_type == ListType.COMMUNITY_ORDERED:
            score = func.coalesce(UserListItem.like_score, settings.list_item_score_global_avg)
            return score.desc(), UserListItem.added_at, UserListItem.id
        return UserListItem.position, UserListItem.id

    async def detail_page(self, lst: UserList, offset: int, size: int) -> list[UserListItem]:
        stmt = (
            select(UserListItem)
            .where(UserListItem.list_id == lst.id)
            .order_by(*self.display_order(lst))
            .offset(offset).limit(size)
            .options(joinedload(UserListItem.entity).joinedload(Entity.ranking))
        )
        return list((await self.db.scalars(stmt)).all())

    async def graph_entities(self, lst: UserList) -> list[Entity]:
        # Only the first page needs whole-list DNA. Skip all item notes,
        # rankings and other card data outside the requested page.
        stmt = (
            select(Entity).join(UserListItem, Entity.id == UserListItem.entity_id)
            .where(UserListItem.list_id == lst.id)
            .order_by(*self.display_order(lst))
            .options(load_only(Entity.id, Entity.title, Entity.slug, Entity.attributes, Entity.entity_type))
        )
        return list((await self.db.scalars(stmt)).all())

    async def get_detail_by_slug(self, slug: str) -> UserList | None:
        """get_by_slug plus each item entity's ranking row (for the
        composite score on the list detail page). One joined query rather
        than a selectinload per level: every extra round trip costs ~130ms+
        against the remote DB."""
        stmt = (
            select(UserList)
            .options(
                joinedload(UserList.items)
                .joinedload(UserListItem.entity)
                .joinedload(Entity.ranking),
                joinedload(UserList.owner),
            )
            .where(_matches_slug(slug))
        )
        result = await self.db.execute(stmt)
        return result.unique().scalar_one_or_none()

    async def graph_edges_for_entities(
        self, entity_ids: list[uuid.UUID], relation_types: list[str]
    ) -> list[tuple[uuid.UUID, str, dict, Entity]]:
        """Every outgoing (relation_type) edge of the given entities, with
        its target entity, in one query -- (from_entity_id, relation_type,
        edge_metadata, target)."""
        if not entity_ids:
            return []
        stmt = (
            select(
                RelationshipEdge.from_entity_id,
                RelationshipEdge.relation_type,
                RelationshipEdge.edge_metadata,
                Entity,
            )
            .join(Entity, Entity.id == RelationshipEdge.to_entity_id)
            .where(
                RelationshipEdge.from_entity_id.in_(entity_ids),
                RelationshipEdge.relation_type.in_(relation_types),
            )
        )
        result = await self.db.execute(stmt)
        return [(row[0], row[1], row[2] or {}, row[3]) for row in result.all()]

    async def person_credits(
        self, person_ids: list[uuid.UUID], relation_types: list[str]
    ) -> list[tuple[uuid.UUID, str, Entity]]:
        """The reverse of graph_edges_for_entities for people: every work
        pointing at one of the persons (work --directed_by/acted_in-->
        person), as (person_id, relation_type, work)."""
        if not person_ids:
            return []
        stmt = (
            select(RelationshipEdge.to_entity_id, RelationshipEdge.relation_type, Entity)
            .join(Entity, Entity.id == RelationshipEdge.from_entity_id)
            .where(
                RelationshipEdge.to_entity_id.in_(person_ids),
                RelationshipEdge.relation_type.in_(relation_types),
            )
        )
        result = await self.db.execute(stmt)
        return [(row[0], row[1], row[2]) for row in result.all()]

    async def touch(self, list_id: uuid.UUID) -> None:
        """Mark the list as edited (items added/removed/reordered)."""
        await self.db.execute(
            update(UserList).where(UserList.id == list_id).values(updated_at=func.now())
        )

    async def get_by_id(self, list_id: uuid.UUID) -> UserList | None:
        return await self.db.get(UserList, list_id)

    async def slug_exists(self, slug: str, exclude_list_id: uuid.UUID | None = None) -> bool:
        """True if another list uses the slug now or used it before. A
        list's own history doesn't count (it may reclaim its old slug)."""
        current = select(UserList.id).where(_matches_slug(slug))
        history = select(UserListSlugHistory.list_id).where(UserListSlugHistory.slug == slug)
        if exclude_list_id is not None:
            current = current.where(UserList.id != exclude_list_id)
            history = history.where(UserListSlugHistory.list_id != exclude_list_id)
        stmt = select(or_(exists(current), exists(history)))
        return bool((await self.db.execute(stmt)).scalar_one())

    async def record_old_slug(self, list_id: uuid.UUID, slug: str) -> None:
        self.db.add(UserListSlugHistory(list_id=list_id, slug=slug))
        await self.db.flush()

    async def release_old_slug(self, list_id: uuid.UUID, slug: str) -> None:
        await self.db.execute(
            delete(UserListSlugHistory).where(
                UserListSlugHistory.list_id == list_id, UserListSlugHistory.slug == slug
            )
        )

    async def sitemap_entries(self, limit: int = 50000) -> list[tuple[str, datetime]]:
        has_items = exists(select(UserListItem.id).where(UserListItem.list_id == UserList.id))
        stmt = (
            select(UserList.slug, UserList.updated_at)
            .where(
                UserList.visibility == "public",
                UserList.is_watch_later.is_(False),
                UserList.is_hidden_from_discovery.is_(False),
                has_items,
            )
            .order_by(UserList.updated_at.desc())
            .limit(limit)
        )
        return [(slug, updated) for slug, updated in (await self.db.execute(stmt)).all()]

    async def update_list(self, lst: UserList, **kwargs) -> UserList:
        for key, value in kwargs.items():
            if value is not None:
                setattr(lst, key, value)
        await self.db.flush()
        return lst

    async def delete_list(self, lst: UserList) -> None:
        await self.db.delete(lst)

    async def list_by_user(self, user_id: uuid.UUID) -> list[UserList]:
        """The user's manually-created lists -- excludes the system
        watch-later list, which has its own dedicated toggle UI."""
        stmt = (
            select(UserList)
            .where(UserList.user_id == user_id, UserList.is_watch_later.is_(False))
            .options(
                selectinload(UserList.owner),
                selectinload(UserList.items).selectinload(UserListItem.entity),
            )
            .order_by(UserList.created_at.desc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_watch_later_list(self, user_id: uuid.UUID) -> UserList | None:
        # Eager-loads each item's entity too (not just the item rows) --
        # the profile page's "watch later" gallery needs poster/title/slug,
        # not just entity ids like the bookmark button's on/off state does.
        stmt = (
            select(UserList)
            .where(UserList.user_id == user_id, UserList.is_watch_later.is_(True))
            .options(selectinload(UserList.items).selectinload(UserListItem.entity))
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_user_public(self, user_id: uuid.UUID) -> list[UserList]:
        """Like list_by_user, but scoped to a public profile page: only
        public lists, and eager-loaded the same way discover() is so the
        poster-collage preview can be built from it."""
        stmt = (
            select(UserList)
            .where(UserList.user_id == user_id, UserList.visibility == "public")
            .options(
                selectinload(UserList.owner),
                selectinload(UserList.items).selectinload(UserListItem.entity),
            )
            .order_by(UserList.created_at.desc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def similar_title_candidates(
        self, words: list[str], limit: int = 60
    ) -> list[tuple[UserList, int]]:
        """Public lists whose title contains any of `words` (already
        normalised), with their item counts -- the rough net that
        lists/similar.py then scores."""
        if not words:
            return []
        # Fold Arabic ي/ك and the zero-width non-joiner so stored titles match
        # normalised words.
        title = func.lower(func.translate(UserList.title, "يك‌", "یک "))
        item_count = (
            select(func.count(UserListItem.id))
            .where(UserListItem.list_id == UserList.id)
            .correlate(UserList)
            .scalar_subquery()
        )
        stmt = (
            select(UserList, item_count)
            .where(
                UserList.visibility == "public",
                UserList.is_watch_later.is_(False),
                or_(*[title.contains(w, autoescape=True) for w in words]),
            )
            .options(joinedload(UserList.owner))
            .order_by(UserList.like_count.desc())
            .limit(limit)
        )
        return [(lst, count) for lst, count in (await self.db.execute(stmt)).all()]

    async def discover(
        self,
        page: int = 1,
        page_size: int = 20,
        entity_type: str | None = None,
        tag: str | None = None,
        sort_by: str = "newest",
        quality_only: bool = False,
        q: str | None = None,
        *,
        tag_slug: str | None = None,
    ) -> tuple[list[UserList], int]:
        # Fetch the page and its count together. Card items are fetched separately
        # so discovery doesn't hydrate the full item and entity objects.
        stmt = select(UserList, func.count().over().label("total")).where(
            UserList.visibility == "public"
        )

        if entity_type:
            stmt = stmt.where(UserList.entity_type == entity_type)
        if tag:
            stmt = stmt.where(UserList.tags.contains([tag]))
        elif tag_slug:
            tags = func.jsonb_array_elements_text(UserList.tags).table_valued("value")
            # Keep the separator set in sync with listTagSlug in the frontend.
            matching_tag = (
                select(1)
                .select_from(tags)
                .where(func.regexp_replace(tags.c.value, "[ \t\r\n\u200c-]+", "-", "g") == tag_slug)
                .correlate(UserList)
            )
            stmt = stmt.where(matching_tag.exists())
        if q:
            # Same Persian folding as the global search (ي/ك, آ/ا, half-space).
            from app.modules.search.router import _FOLD_TABLE, _escape_like, _fold_sql

            term = _escape_like(" ".join(q.translate(_FOLD_TABLE).split()))
            if term:
                stmt = stmt.where(
                    or_(
                        _fold_sql(UserList.title).ilike(f"%{term}%"),
                        _fold_sql(func.coalesce(UserList.description, "")).ilike(f"%{term}%"),
                    )
                )
        if quality_only:
            item_count = (
                select(func.count(UserListItem.id))
                .where(UserListItem.list_id == UserList.id)
                .correlate(UserList)
                .scalar_subquery()
            )
            # Hidden always wins; an admin-featured list skips the size/title bar.
            stmt = stmt.where(
                UserList.is_hidden_from_discovery.is_(False),
                or_(
                    UserList.is_featured.is_(True),
                    (item_count >= settings.list_discovery_min_items)
                    & (func.char_length(func.trim(UserList.title)) >= settings.list_discovery_min_title_length),
                ),
            )

        if sort_by == "popular":
            stmt = stmt.order_by(UserList.like_count.desc())
        else:
            stmt = stmt.order_by(UserList.created_at.desc())

        stmt = (
            stmt.options(joinedload(UserList.owner))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        result = await self.db.execute(stmt)
        rows = result.unique().all()
        total = rows[0].total if rows else 0
        return [row.UserList for row in rows], total

    async def discovery_items(self, list_ids: list[uuid.UUID], preview_size: int) -> list[Row]:
        if not list_ids:
            return []
        items = (
            select(
                UserListItem.list_id,
                UserListItem.entity_id,
                func.row_number().over(
                    partition_by=UserListItem.list_id,
                    order_by=UserListItem.position,
                ).label("position"),
            )
            .where(UserListItem.list_id.in_(list_ids))
            .subquery()
        )
        in_preview = items.c.position <= preview_size
        stmt = (
            select(
                items.c.list_id,
                Entity.id,
                Entity.entity_type,
                case((in_preview, Entity.slug)).label("slug"),
                case((in_preview, Entity.title)).label("title"),
                case((in_preview, Entity.attributes)).label("attributes"),
            )
            .select_from(items)
            .join(Entity, Entity.id == items.c.entity_id)
            .order_by(items.c.list_id, items.c.position)
        )
        return list((await self.db.execute(stmt)).all())

    async def featured(self, limit: int) -> list[UserList]:
        stmt = (
            select(UserList)
            .where(
                UserList.is_featured.is_(True),
                UserList.visibility == "public",
                UserList.is_hidden_from_discovery.is_(False),
            )
            .order_by(
                UserList.featured_order.asc().nulls_last(),
                UserList.featured_at.desc().nulls_last(),
            )
            .options(
                joinedload(UserList.owner),
                selectinload(UserList.items).selectinload(UserListItem.entity),
            )
            .limit(limit)
        )
        return list((await self.db.execute(stmt)).unique().scalars().all())

    # --- Items ---

    async def add_item(
        self,
        list_id: uuid.UUID,
        entity_id: uuid.UUID,
        entity_type: str,
        note: str | None,
        position: int,
        added_by_user_id: uuid.UUID,
    ) -> UserListItem:
        # Serialize writers on the parent, then count in a fresh statement
        # so a concurrent insert committed while waiting is visible.
        capacity = (await self.db.execute(
            select(UserList.item_limit).where(UserList.id == list_id).with_for_update()
        )).scalar_one()
        if await self.count_items(list_id) >= capacity:
            raise ValidationError(f"ظرفیت این فهرست تکمیل است. سقف فهرست {capacity} آیتم است.")
        item = UserListItem(
            list_id=list_id,
            entity_id=entity_id,
            entity_type=entity_type,
            note=note,
            position=position,
            added_by_user_id=added_by_user_id,
        )
        self.db.add(item)
        await self.db.flush()
        return item

    async def get_item(self, list_id: uuid.UUID, item_id: uuid.UUID) -> UserListItem | None:
        stmt = select(UserListItem).where(
            UserListItem.id == item_id, UserListItem.list_id == list_id
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_item_entity_ids(self, list_id: uuid.UUID) -> list[uuid.UUID]:
        stmt = select(UserListItem.entity_id).where(UserListItem.list_id == list_id)
        result = await self.db.execute(stmt)
        return [row[0] for row in result.all()]

    async def entities_by_ids(self, entity_ids: list[uuid.UUID]) -> list[Entity]:
        if not entity_ids:
            return []
        result = await self.db.execute(select(Entity).where(Entity.id.in_(entity_ids)))
        return list(result.scalars().all())

    async def entities_linked_to_people(
        self,
        person_ids: set[uuid.UUID],
        entity_types: list[str] | None,
        exclude_ids: set[uuid.UUID],
        limit: int,
    ) -> list[Entity]:
        """Entities (of `entity_types`, or any type when omitted) that a
        person in `person_ids` directed, created or acted in, best-ranked
        first -- a loose pool; the caller scores how each one connects."""
        if not person_ids:
            return []
        linked = select(RelationshipEdge.from_entity_id).where(
            RelationshipEdge.to_entity_id.in_(person_ids),
            RelationshipEdge.relation_type.in_(["directed_by", "creator", "acted_in"]),
        )
        stmt = select(Entity).where(Entity.id.in_(linked))
        return await self._ranked(stmt, entity_types, exclude_ids, limit)

    async def entities_with_genres(
        self,
        genre_ids: set[uuid.UUID],
        entity_types: list[str],
        exclude_ids: set[uuid.UUID],
        limit: int,
    ) -> list[Entity]:
        """Best-ranked entities of `entity_types` tagged with any of the genres."""
        if not genre_ids or not entity_types:
            return []
        tagged = select(RelationshipEdge.from_entity_id).where(
            RelationshipEdge.to_entity_id.in_(genre_ids),
            RelationshipEdge.relation_type == "has_genre",
        )
        stmt = select(Entity).where(Entity.id.in_(tagged))
        return await self._ranked(stmt, entity_types, exclude_ids, limit)

    async def genres_by_title(self, titles: set[str]) -> list[Entity]:
        if not titles:
            return []
        stmt = select(Entity).where(Entity.entity_type == "genre", func.lower(Entity.title).in_(titles))
        return list((await self.db.execute(stmt)).scalars().all())

    async def entities_matching_hints(
        self,
        person_ids: set[uuid.UUID],
        genre_ids: set[uuid.UUID],
        decade: int | None,
        entity_types: list[str],
        exclude_ids: set[uuid.UUID],
        limit: int,
        countries: set[str] | None = None,
    ) -> list[Entity]:
        """Best-ranked entities satisfying every given constraint: linked to
        any of `person_ids` (director, creator or actor), tagged with any of
        `genre_ids`, made in one of `countries`, released in the decade
        starting `decade`."""
        if not (person_ids or genre_ids or decade or countries) or not entity_types:
            return []
        stmt = select(Entity)
        if person_ids:
            stmt = stmt.where(Entity.id.in_(
                select(RelationshipEdge.from_entity_id).where(
                    RelationshipEdge.to_entity_id.in_(person_ids),
                    RelationshipEdge.relation_type.in_(["directed_by", "creator", "acted_in"]),
                )
            ))
        if genre_ids:
            stmt = stmt.where(Entity.id.in_(
                select(RelationshipEdge.from_entity_id).where(
                    RelationshipEdge.to_entity_id.in_(genre_ids),
                    RelationshipEdge.relation_type == "has_genre",
                )
            ))
        if countries:
            stmt = stmt.where(Entity.attributes["country"].as_string().in_(countries))
        if decade:
            stmt = stmt.where(Entity.attributes["year"].as_integer().between(decade, decade + 9))
        return await self._ranked(stmt, entity_types, exclude_ids, limit)

    async def people_matching_hints(
        self,
        genre_ids: set[uuid.UUID],
        countries: set[str],
        decade: int | None,
        exclude_ids: set[uuid.UUID],
        limit: int,
    ) -> list[Entity]:
        """People (actors first) credited on titles that satisfy every given
        constraint (genre, country, decade); those with the most matching
        titles, then the best-ranked, first."""
        if not (genre_ids or countries or decade):
            return []
        titles = select(Entity.id).where(Entity.entity_type.in_(["movie", "tv_series"]))
        if genre_ids:
            titles = titles.where(Entity.id.in_(
                select(RelationshipEdge.from_entity_id).where(
                    RelationshipEdge.to_entity_id.in_(genre_ids),
                    RelationshipEdge.relation_type == "has_genre",
                )
            ))
        if countries:
            titles = titles.where(Entity.attributes["country"].as_string().in_(countries))
        if decade:
            titles = titles.where(Entity.attributes["year"].as_integer().between(decade, decade + 9))
        matching = func.count(func.distinct(RelationshipEdge.from_entity_id))
        stmt = (
            select(Entity)
            .join(RelationshipEdge, RelationshipEdge.to_entity_id == Entity.id)
            .outerjoin(EntityRanking, EntityRanking.entity_id == Entity.id)
            .where(
                RelationshipEdge.from_entity_id.in_(titles),
                RelationshipEdge.relation_type == "acted_in",
                Entity.entity_type == "person",
            )
            .group_by(Entity.id, EntityRanking.computed_score)
            .order_by(matching.desc(), EntityRanking.computed_score.desc().nulls_last(), Entity.title)
            .limit(limit)
        )
        if exclude_ids:
            stmt = stmt.where(Entity.id.not_in(exclude_ids))
        return list((await self.db.execute(stmt)).scalars().all())

    async def co_credited_people(
        self, work_ids: set[uuid.UUID], exclude_ids: set[uuid.UUID], limit: int
    ) -> list[Entity]:
        """People credited on any of `work_ids`, those on the most of them
        first -- the colleagues of whoever those works came from."""
        if not work_ids:
            return []
        shared = func.count(func.distinct(RelationshipEdge.from_entity_id))
        stmt = (
            select(Entity)
            .join(RelationshipEdge, RelationshipEdge.to_entity_id == Entity.id)
            .where(
                RelationshipEdge.from_entity_id.in_(work_ids),
                RelationshipEdge.relation_type.in_(["directed_by", "creator", "acted_in"]),
                Entity.entity_type == "person",
            )
            .group_by(Entity.id)
            .order_by(shared.desc(), Entity.title)
            .limit(limit)
        )
        if exclude_ids:
            stmt = stmt.where(Entity.id.not_in(exclude_ids))
        return list((await self.db.execute(stmt)).scalars().all())

    async def _ranked(self, stmt, entity_types, exclude_ids, limit) -> list[Entity]:
        stmt = stmt.outerjoin(EntityRanking, EntityRanking.entity_id == Entity.id)
        if entity_types:
            stmt = stmt.where(Entity.entity_type.in_(entity_types))
        if exclude_ids:
            stmt = stmt.where(Entity.id.not_in(exclude_ids))
        stmt = stmt.order_by(EntityRanking.computed_score.desc().nulls_last(), Entity.title).limit(limit)
        return list((await self.db.execute(stmt)).scalars().all())

    async def item_exists(self, list_id: uuid.UUID, entity_id: uuid.UUID) -> bool:
        stmt = select(func.count()).select_from(UserListItem).where(
            UserListItem.list_id == list_id, UserListItem.entity_id == entity_id
        )
        return (await self.db.execute(stmt)).scalar_one() > 0

    async def count_items(self, list_id: uuid.UUID) -> int:
        stmt = select(func.count()).select_from(UserListItem).where(UserListItem.list_id == list_id)
        return (await self.db.execute(stmt)).scalar_one()

    async def get_item_by_entity(self, list_id: uuid.UUID, entity_id: uuid.UUID) -> UserListItem | None:
        stmt = select(UserListItem).where(
            UserListItem.list_id == list_id, UserListItem.entity_id == entity_id
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def max_position(self, list_id: uuid.UUID) -> int:
        stmt = select(func.max(UserListItem.position)).where(UserListItem.list_id == list_id)
        result = (await self.db.execute(stmt)).scalar_one_or_none()
        return result or 0

    async def remove_item(self, item: UserListItem) -> None:
        await self.db.delete(item)

    async def reorder_items(self, list_id: uuid.UUID, item_ids: list[uuid.UUID]) -> None:
        for position, item_id in enumerate(item_ids):
            stmt = (
                update(UserListItem)
                .where(UserListItem.id == item_id, UserListItem.list_id == list_id)
                .values(position=position)
            )
            await self.db.execute(stmt)

    # --- Likes ---

    async def get_like(self, list_id: uuid.UUID, user_id: uuid.UUID) -> ListLike | None:
        stmt = select(ListLike).where(ListLike.list_id == list_id, ListLike.user_id == user_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def add_like(self, list_id: uuid.UUID, user_id: uuid.UUID) -> ListLike:
        like = ListLike(list_id=list_id, user_id=user_id)
        self.db.add(like)
        await self.db.execute(
            update(UserList).where(UserList.id == list_id).values(like_count=UserList.like_count + 1, **_KEEP_UPDATED_AT)
        )
        await self.db.flush()
        return like

    async def remove_like(self, like: ListLike) -> None:
        await self.db.delete(like)
        await self.db.execute(
            update(UserList).where(UserList.id == like.list_id).values(like_count=UserList.like_count - 1, **_KEEP_UPDATED_AT)
        )

    # --- Item likes (per-item, distinct from the whole-list ListLike above) ---

    async def get_item_like(self, item_id: uuid.UUID, user_id: uuid.UUID) -> ListItemLike | None:
        stmt = select(ListItemLike).where(
            ListItemLike.list_item_id == item_id, ListItemLike.user_id == user_id
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def upsert_item_vote(self, item_id: uuid.UUID, user_id: uuid.UUID, is_like: bool) -> ListItemLike:
        existing = await self.get_item_like(item_id, user_id)
        if existing:
            existing.is_like = is_like
        else:
            existing = ListItemLike(list_item_id=item_id, user_id=user_id, is_like=is_like)
            self.db.add(existing)
        await self.db.flush()
        return existing

    async def remove_item_vote(self, vote: ListItemLike) -> None:
        await self.db.delete(vote)
        await self.db.flush()

    async def count_item_votes(self, item_id: uuid.UUID) -> tuple[int, int]:
        stmt = select(
            func.sum(case((ListItemLike.is_like.is_(True), 1), else_=0)),
            func.sum(case((ListItemLike.is_like.is_(False), 1), else_=0)),
        ).where(ListItemLike.list_item_id == item_id)
        likes, dislikes = (await self.db.execute(stmt)).one()
        return likes or 0, dislikes or 0

    async def item_vote_counts_for_list(self, list_id: uuid.UUID) -> dict[uuid.UUID, tuple[int, int]]:
        stmt = (
            select(
                ListItemLike.list_item_id,
                func.sum(case((ListItemLike.is_like.is_(True), 1), else_=0)),
                func.sum(case((ListItemLike.is_like.is_(False), 1), else_=0)),
            )
            .join(UserListItem, UserListItem.id == ListItemLike.list_item_id)
            .where(UserListItem.list_id == list_id)
            .group_by(ListItemLike.list_item_id)
        )
        result = await self.db.execute(stmt)
        return {row[0]: (row[1] or 0, row[2] or 0) for row in result.all()}

    async def user_item_votes_for_list(self, list_id: uuid.UUID, user_id: uuid.UUID) -> dict[uuid.UUID, bool]:
        stmt = (
            select(ListItemLike.list_item_id, ListItemLike.is_like)
            .join(UserListItem, UserListItem.id == ListItemLike.list_item_id)
            .where(UserListItem.list_id == list_id, ListItemLike.user_id == user_id)
        )
        result = await self.db.execute(stmt)
        return {row[0]: row[1] for row in result.all()}

    async def item_vote_summary(
        self, list_id: uuid.UUID, user_id: uuid.UUID | None, item_ids: list[uuid.UUID] | None = None
    ) -> dict[uuid.UUID, tuple[int, int, bool | None]]:
        """item_vote_counts_for_list and user_item_votes_for_list in one query:
        item id -> (likes, dislikes, the viewer's own vote or None)."""
        if user_id is None:
            my_vote = null()
        else:
            my_vote = func.max(
                case((ListItemLike.user_id == user_id, case((ListItemLike.is_like.is_(True), 1), else_=0)))
            )
        stmt = (
            select(
                ListItemLike.list_item_id,
                func.sum(case((ListItemLike.is_like.is_(True), 1), else_=0)),
                func.sum(case((ListItemLike.is_like.is_(False), 1), else_=0)),
                my_vote,
            )
            .join(UserListItem, UserListItem.id == ListItemLike.list_item_id)
            .where(UserListItem.list_id == list_id)
            .group_by(ListItemLike.list_item_id)
        )
        if item_ids is not None:
            stmt = stmt.where(ListItemLike.list_item_id.in_(item_ids))
        return {
            row[0]: (int(row[1] or 0), int(row[2] or 0), None if row[3] is None else bool(row[3]))
            for row in (await self.db.execute(stmt)).all()
        }

    async def social_summary(self, list_id: uuid.UUID, user_id: uuid.UUID | None) -> tuple[int, bool, bool]:
        """(contributor count, viewer liked the list, viewer follows it) in one
        statement instead of three round trips."""
        users = union(
            select(UserListItem.added_by_user_id.label("uid")).where(UserListItem.list_id == list_id),
            select(ListItemLike.user_id.label("uid"))
            .join(UserListItem, UserListItem.id == ListItemLike.list_item_id)
            .where(UserListItem.list_id == list_id),
            select(ListLike.user_id.label("uid")).where(ListLike.list_id == list_id),
            select(ListFollow.user_id.label("uid")).where(ListFollow.list_id == list_id),
            select(ListComment.user_id.label("uid")).where(ListComment.list_id == list_id),
        ).subquery()
        contributors = select(func.count()).select_from(users).where(users.c.uid.is_not(None)).scalar_subquery()
        if user_id is None:
            liked, following = false(), false()
        else:
            liked = exists().where(ListLike.list_id == list_id, ListLike.user_id == user_id)
            following = exists().where(ListFollow.list_id == list_id, ListFollow.user_id == user_id)
        row = (await self.db.execute(select(contributors, liked, following))).one()
        return int(row[0]), bool(row[1]), bool(row[2])

    async def count_contributors(self, list_id: uuid.UUID) -> int:
        """Distinct users who took part in the list: added an item, voted on
        an item, liked / followed the list, or commented."""
        users = union(
            select(UserListItem.added_by_user_id.label("uid")).where(UserListItem.list_id == list_id),
            select(ListItemLike.user_id.label("uid"))
            .join(UserListItem, UserListItem.id == ListItemLike.list_item_id)
            .where(UserListItem.list_id == list_id),
            select(ListLike.user_id.label("uid")).where(ListLike.list_id == list_id),
            select(ListFollow.user_id.label("uid")).where(ListFollow.list_id == list_id),
            select(ListComment.user_id.label("uid")).where(ListComment.list_id == list_id),
        ).subquery()
        stmt = select(func.count()).select_from(users).where(users.c.uid.is_not(None))
        return (await self.db.execute(stmt)).scalar_one()

    async def set_item_like_score(self, item_id: uuid.UUID, score: float) -> None:
        await self.db.execute(
            update(UserListItem).where(UserListItem.id == item_id).values(like_score=score)
        )

    # --- Follows ---

    async def get_follow(self, list_id: uuid.UUID, user_id: uuid.UUID) -> ListFollow | None:
        stmt = select(ListFollow).where(ListFollow.list_id == list_id, ListFollow.user_id == user_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def add_follow(self, list_id: uuid.UUID, user_id: uuid.UUID) -> ListFollow:
        follow = ListFollow(list_id=list_id, user_id=user_id)
        self.db.add(follow)
        await self.db.execute(
            update(UserList).where(UserList.id == list_id).values(follower_count=UserList.follower_count + 1, **_KEEP_UPDATED_AT)
        )
        await self.db.flush()
        return follow

    async def remove_follow(self, follow: ListFollow) -> None:
        await self.db.delete(follow)
        await self.db.execute(
            update(UserList).where(UserList.id == follow.list_id).values(follower_count=UserList.follower_count - 1, **_KEEP_UPDATED_AT)
        )

    # --- Comments ---

    async def add_comment(self, list_id: uuid.UUID, user_id: uuid.UUID, body: str, parent_comment_id: uuid.UUID | None) -> ListComment:
        comment = ListComment(
            list_id=list_id, user_id=user_id, body=body, parent_comment_id=parent_comment_id
        )
        self.db.add(comment)
        await self.db.execute(
            update(UserList).where(UserList.id == list_id).values(comment_count=UserList.comment_count + 1, **_KEEP_UPDATED_AT)
        )
        await self.db.flush()
        return comment

    async def get_comment(self, comment_id: uuid.UUID) -> ListComment | None:
        return await self.db.get(ListComment, comment_id)

    async def delete_comment_thread(self, comment: ListComment) -> int:
        """Deletes a comment and every reply under it; returns how many comments went."""
        ids = [comment.id]
        frontier = [comment.id]
        while frontier:
            result = await self.db.execute(
                select(ListComment.id).where(ListComment.parent_comment_id.in_(frontier))
            )
            frontier = [row for row in result.scalars().all() if row not in ids]
            ids.extend(frontier)
        await self.db.execute(delete(ListComment).where(ListComment.id.in_(ids)))
        await self.db.execute(
            update(UserList)
            .where(UserList.id == comment.list_id)
            .values(comment_count=func.greatest(UserList.comment_count - len(ids), 0), **_KEEP_UPDATED_AT)
        )
        await self.db.flush()
        return len(ids)

    async def list_comments(self, list_id: uuid.UUID) -> list[tuple[ListComment, str]]:
        from app.modules.users.models import User

        stmt = (
            select(ListComment, User.username)
            .join(User, User.id == ListComment.user_id)
            .where(ListComment.list_id == list_id)
            .order_by(ListComment.created_at.asc())
        )
        result = await self.db.execute(stmt)
        return list(result.tuples().all())

    async def increment_view(self, list_id: uuid.UUID) -> None:
        await self.db.execute(
            update(UserList).where(UserList.id == list_id).values(view_count=UserList.view_count + 1, **_KEEP_UPDATED_AT)
        )

    async def lists_sharing_items(
        self, list_id: uuid.UUID, entity_ids: list[uuid.UUID], limit: int
    ) -> list[tuple[uuid.UUID, int]]:
        """Other public lists holding any of entity_ids, most shared first:
        (list_id, shared_item_count)."""
        if not entity_ids:
            return []
        shared = func.count(UserListItem.id)
        stmt = (
            select(UserListItem.list_id, shared)
            .join(UserList, UserList.id == UserListItem.list_id)
            .where(
                UserListItem.entity_id.in_(entity_ids),
                UserListItem.list_id != list_id,
                UserList.visibility == "public",
            )
            .group_by(UserListItem.list_id, UserList.like_count)
            .order_by(shared.desc(), UserList.like_count.desc())
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return [(row[0], row[1]) for row in result.all()]

    async def lists_sharing_tags(
        self, exclude_ids: list[uuid.UUID], tags: list[str], limit: int
    ) -> list[UserList]:
        """Public lists carrying any of tags (owner + items eager-loaded)."""
        if not tags or limit <= 0:
            return []
        stmt = (
            select(UserList)
            .where(
                UserList.visibility == "public",
                UserList.id.notin_(exclude_ids),
                UserList.tags.op("?|")(sa_array(tags)),
            )
            .options(
                joinedload(UserList.owner),
                joinedload(UserList.items).joinedload(UserListItem.entity),
            )
            .order_by(UserList.like_count.desc())
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return list(result.unique().scalars().all())

    async def get_many_with_items(self, list_ids: list[uuid.UUID]) -> list[UserList]:
        """Lists by id (owner + items eager-loaded), in no particular order."""
        if not list_ids:
            return []
        stmt = (
            select(UserList)
            .where(UserList.id.in_(list_ids))
            .options(
                joinedload(UserList.owner),
                joinedload(UserList.items).joinedload(UserListItem.entity),
            )
        )
        result = await self.db.execute(stmt)
        return list(result.unique().scalars().all())

    async def find_lists_containing_entity(
        self, entity_id: uuid.UUID, limit: int = 20
    ) -> list[UserList]:
        stmt = (
            select(UserList)
            .join(UserListItem, UserListItem.list_id == UserList.id)
            .where(UserListItem.entity_id == entity_id, UserList.visibility == "public")
            .options(
                selectinload(UserList.owner),
                selectinload(UserList.items).selectinload(UserListItem.entity),
            )
            .order_by(UserList.like_count.desc())
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

import uuid

from app.config import settings
from app.core.cache import cached
from sqlalchemy import Integer, and_, bindparam, case, cast, delete, false, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import aliased, contains_eager, joinedload, load_only, selectinload, with_expression
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.entities.models import Entity, EntityComment, PersonStats, RelationshipEdge, EntityRanking
from app.modules.users.models import User


# Ordered by relevance. Romantic comedies also carry the comedy tag.
MOOD_GENRES = {
    "mystery": ("mystery", "crime", "thriller"),
    "action": ("action", "adventure", "thriller"),
    "family": ("family", "romance", "comedy"),
    "comedy": ("comedy", "romantic-comedy"),
}
# Genre tags approximate tone. Apply exclusions only to mood searches.
MOOD_EXCLUSIONS = {
    "family": ("horror", "thriller", "crime", "war", "action", "mystery"),
    "comedy": ("horror", "thriller", "war"),
}


def mood_step(mood: str) -> float:
    # Top crime dramas otherwise crowd out actual mysteries.
    return 0.75 if mood == "mystery" else 0.35


# High-specificity phrases only. Synopsis matches rank after explicit genres.
MOOD_PHRASES = {
    "mystery": ("solve the mystery", "unravel the mystery", "murder investigation", "حل معمای", "کشف راز قتل"),
    "family": ("heartwarming", "feel-good", "داستانی دلنشین", "داستانی گرم و صمیمی"),
    "comedy": ("sitcom", "hilarious", "laugh-out-loud", "موقعیت‌های خنده‌دار", "کمدی موقعیت"),
    "action": ("high-speed chase", "non-stop action", "action-packed", "تعقیب و گریز نفس‌گیر", "پر از اکشن"),
}


def _mood_matches(mood: str, entity_type: str):
    genres = MOOD_GENRES[mood]
    priority = case({slug: i for i, slug in enumerate(genres)}, value=Entity.slug)
    matches = (
        select(RelationshipEdge.from_entity_id.label("title_id"), func.min(priority).label("priority"))
        .join(Entity, Entity.id == RelationshipEdge.to_entity_id)
        .where(RelationshipEdge.relation_type == "has_genre", Entity.slug.in_(genres))
        .group_by(RelationshipEdge.from_entity_id)
    )
    overview = func.lower(
        func.coalesce(Entity.attributes["overview_en"].as_string(), "") + " "
        + func.coalesce(Entity.attributes["overview"].as_string(), "")
    )
    synopsis = select(Entity.id.label("title_id"), literal(len(genres)).label("priority")).where(
        Entity.entity_type == entity_type,
        or_(*(overview.contains(phrase) for phrase in MOOD_PHRASES[mood])),
    )
    candidates = matches.union_all(synopsis).subquery()
    matches = select(
        candidates.c.title_id, func.min(candidates.c.priority).label("priority")
    ).group_by(candidates.c.title_id)
    excluded_genres = MOOD_EXCLUSIONS.get(mood)
    if excluded_genres:
        excluded = (
            select(RelationshipEdge.from_entity_id)
            .join(Entity, Entity.id == RelationshipEdge.to_entity_id)
            .where(RelationshipEdge.relation_type == "has_genre", Entity.slug.in_(excluded_genres))
        )
        matches = matches.where(candidates.c.title_id.not_in(excluded))
    return matches.subquery()


# Columns the list/card responses read from an Entity (attributes carries
# poster, year, title_fa, media); external ids and timestamps stay unloaded.
_CARD_COLUMNS = (Entity.id, Entity.entity_type, Entity.title, Entity.slug, Entity.attributes)


# People ranked "by score": credits' mean score is pulled toward this value
# with the weight of this many extra credits.
PEOPLE_SCORE_PRIOR = 7.0
PEOPLE_SCORE_PRIOR_WEIGHT = 12


def _persian_work(entity):
    """Persian-language title: TMDb original_language "fa" or Iranian origin
    (the same definition the catalog import uses, see sync/catalog.py)."""
    return func.coalesce(
        or_(
            entity.attributes["original_language"].as_string() == "fa",
            entity.attributes["country"].as_string() == "IR",
        ),
        false(),
    )


PEOPLE_ROLE_TYPES = {
    "director": ["directed_by"],
    "actor": ["acted_in"],
    "creator": ["creator"],
    "all": ["directed_by", "acted_in", "creator"],
}


def credit_stats_query(role: str, origin: str):
    """Per-person credit aggregate: (person_id, works, avg_score, scored).
    `role` narrows which credit edges count; `origin` counts only credits on
    titles of that origin. The one expensive scan behind the people ranking."""
    work = aliased(Entity)
    q = (
        select(
            RelationshipEdge.to_entity_id.label("person_id"),
            func.count(RelationshipEdge.id).label("works"),
            func.avg(EntityRanking.computed_score).label("avg_score"),
            func.count(EntityRanking.computed_score).label("scored"),
        )
        .outerjoin(EntityRanking, EntityRanking.entity_id == RelationshipEdge.from_entity_id)
        .where(RelationshipEdge.relation_type.in_(PEOPLE_ROLE_TYPES.get(role, PEOPLE_ROLE_TYPES["all"])))
    )
    if origin != "all":
        q = q.join(work, work.id == RelationshipEdge.from_entity_id)
        q = _apply_origin(q, work, origin)
    return q.group_by(RelationshipEdge.to_entity_id)


def shrunk_score(scored, avg_score):
    """Bayesian-shrunk mean: a few great credits don't outrank a long run of
    strong ones (same v/(v+k) idea as the title ranking)."""
    return (scored * avg_score + PEOPLE_SCORE_PRIOR_WEIGHT * PEOPLE_SCORE_PRIOR) / (
        scored + PEOPLE_SCORE_PRIOR_WEIGHT
    )


def _apply_origin(stmt, entity, origin: str):
    if origin == "persian":
        return stmt.where(_persian_work(entity))
    if origin == "foreign":
        return stmt.where(~_persian_work(entity))
    return stmt


# Once person_stats has been seen populated it stays so (it is only ever
# rebuilt in one transaction), so the check isn't repeated on every request.
_person_stats_ready = False


class EntityRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_slug(self, slug: str, entity_type: str | None = None) -> Entity | None:
        # joinedload, not selectinload: the one-to-one ranking comes back in
        # the same query instead of costing a second DB round trip.
        stmt = select(Entity).options(joinedload(Entity.ranking)).where(Entity.slug == slug)
        if entity_type:
            stmt = stmt.where(Entity.entity_type == entity_type)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_id(self, entity_id: uuid.UUID) -> Entity | None:
        return await self.db.get(Entity, entity_id)

    async def get_by_external_id(
        self, external_source: str, external_id: str, entity_type: str | None = None
    ) -> Entity | None:
        # entity_type matters for source "tmdb": TMDb movie ids and TV ids are
        # separate numbering spaces, so the same external_id can be both a
        # movie and a tv_series.
        stmt = select(Entity).where(
            Entity.external_source == external_source,
            Entity.external_id == external_id,
        )
        if entity_type:
            stmt = stmt.where(Entity.entity_type == entity_type)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_movies(
        self,
        page: int = 1,
        page_size: int = 20,
        genre_slug: str | None = None,
        year_from: int | None = None,
        year_to: int | None = None,
        sort_by: str = "score",
        entity_type: str = "movie",
        origin: str = "all",
        exclude_genre_slugs: tuple[str, ...] = (),
        runtime_under: int | None = None,
        imdb_min: float | None = None,
        mood: str | None = None,
    ) -> tuple[list[Entity], int]:
        stmt = select(Entity).where(Entity.entity_type == entity_type)

        # One row per work, even if several of its genres fit the mood.
        matches = _mood_matches(mood, entity_type) if mood else None
        if matches is not None:
            stmt = stmt.join(matches, matches.c.title_id == Entity.id)
        if genre_slug:
            genre_subq = (
                select(RelationshipEdge.from_entity_id)
                .join(Entity, Entity.id == RelationshipEdge.to_entity_id)
                .where(
                    RelationshipEdge.relation_type == "has_genre",
                    Entity.slug == genre_slug,
                )
            )
            stmt = stmt.where(Entity.id.in_(genre_subq))

        stmt = _apply_origin(stmt, Entity, origin)

        if exclude_genre_slugs:
            excluded = (
                select(RelationshipEdge.from_entity_id)
                .join(Entity, Entity.id == RelationshipEdge.to_entity_id)
                .where(
                    RelationshipEdge.relation_type == "has_genre",
                    Entity.slug.in_(exclude_genre_slugs),
                )
            )
            stmt = stmt.where(Entity.id.not_in(excluded))

        if year_from:
            stmt = stmt.where(Entity.attributes["year"].as_integer() >= year_from)
        if year_to:
            stmt = stmt.where(Entity.attributes["year"].as_integer() <= year_to)
        if imdb_min is not None:
            stmt = stmt.where(Entity.attributes["imdb_rating"].as_float() >= imdb_min)
        if runtime_under is not None:
            key = "episode_runtime" if entity_type == "tv_series" else "runtime"
            stored_runtime = Entity.attributes[key].as_string()
            runtime = case((stored_runtime.bool_op("~")("^[0-9]{1,4}$"), cast(stored_runtime, Integer)))
            stmt = stmt.where(runtime > 0, runtime < runtime_under)

        # The total rides along as an uncorrelated scalar subquery (Postgres
        # evaluates it once), and the ranking comes from the join already
        # needed for ordering -- one round trip instead of count + page +
        # ranking load.
        count_stmt = select(func.count()).select_from(stmt.subquery())
        page_stmt = (
            stmt.outerjoin(EntityRanking, EntityRanking.entity_id == Entity.id)
            .options(contains_eager(Entity.ranking))
            .add_columns(count_stmt.scalar_subquery().label("total"))
        )
        score = EntityRanking.computed_score
        if matches is not None and mood:
            page_stmt = page_stmt.options(
                with_expression(Entity.mood_priority, matches.c.priority)
            ).execution_options(populate_existing=True)
            score = score - matches.c.priority * mood_step(mood)
        if sort_by == "score":
            page_stmt = page_stmt.order_by(score.desc().nulls_last(), Entity.id)
        elif sort_by == "newest":
            page_stmt = page_stmt.order_by(Entity.created_at.desc())
        elif sort_by == "votes":
            page_stmt = page_stmt.order_by(EntityRanking.total_votes.desc().nulls_last(), Entity.id)
        elif sort_by == "year_desc":
            page_stmt = page_stmt.order_by(Entity.attributes["year"].as_integer().desc().nulls_last(), Entity.id)
        elif sort_by == "year_asc":
            page_stmt = page_stmt.order_by(Entity.attributes["year"].as_integer().asc().nulls_last(), Entity.id)

        page_stmt = page_stmt.offset((page - 1) * page_size).limit(page_size)
        rows = (await self.db.execute(page_stmt)).all()
        if rows:
            return [row[0] for row in rows], rows[0][1]
        # Past the last page there's no row to carry the total.
        return [], (await self.db.execute(count_stmt)).scalar_one()

    async def list_people(
        self, page: int, page_size: int, role: str, sort_by: str, origin: str = "all"
    ) -> tuple[list[tuple[Entity, int, float | None]], int]:
        """People ranked by their credits. `role` narrows which credit edges
        count (director/actor/creator, or all); works_count is the number of
        such credits and avg_score the mean computed_score of the credited
        titles that have one. sort_by "score" only admits people with at
        least 3 scored titles so a single hit doesn't top the list."""
        if role not in PEOPLE_ROLE_TYPES:
            role = "all"
        # Hot path: the precomputed person_stats table, once it's been filled.
        global _person_stats_ready
        if not _person_stats_ready:
            _person_stats_ready = (await self.db.execute(select(PersonStats.person_id).limit(1))).first() is not None
        if _person_stats_ready:
            return await self._list_people_from_stats(page, page_size, role, sort_by, origin)

        credits = credit_stats_query(role, origin).subquery()
        stmt = (
            select(Entity, credits.c.works, credits.c.avg_score, func.count().over().label("total"))
            .options(load_only(*_CARD_COLUMNS))
            .join(credits, credits.c.person_id == Entity.id)
            .where(Entity.entity_type == "person")
        )

        if sort_by == "score":
            # Bayesian-shrunk mean: a few great credits don't outrank a long
            # run of strong ones (same v/(v+k) idea as the title ranking).
            shrunk = shrunk_score(credits.c.scored, credits.c.avg_score)
            stmt = stmt.where(credits.c.scored >= 3).order_by(shrunk.desc().nulls_last(), Entity.id)
        else:
            stmt = stmt.order_by(credits.c.works.desc(), Entity.title, Entity.id)

        rows = (await self.db.execute(stmt.offset((page - 1) * page_size).limit(page_size))).all()
        if not rows:
            return [], 0
        return [(e, int(w), float(a) if a is not None else None) for e, w, a, _ in rows], rows[0][3]

    async def _list_people_from_stats(
        self, page: int, page_size: int, role: str, sort_by: str, origin: str
    ) -> tuple[list[tuple[Entity, int, float | None]], int]:
        """list_people served from person_stats: same filters and ordering,
        no aggregation. The total is a plain count over the same slice."""
        slice_ = (PersonStats.role == role, PersonStats.origin == origin)
        stmt = (
            select(Entity, PersonStats.works, PersonStats.avg_score)
            .options(load_only(*_CARD_COLUMNS))
            .join(PersonStats, PersonStats.person_id == Entity.id)
            .where(*slice_, Entity.entity_type == "person")
        )
        count_stmt = select(func.count()).select_from(PersonStats).where(*slice_)
        if sort_by == "score":
            stmt = stmt.where(PersonStats.scored >= 3).order_by(PersonStats.shrunk.desc().nulls_last(), Entity.id)
            count_stmt = count_stmt.where(PersonStats.scored >= 3)
        else:
            stmt = stmt.order_by(PersonStats.works.desc(), Entity.title, Entity.id)
        rows = (await self.db.execute(stmt.offset((page - 1) * page_size).limit(page_size))).all()
        if not rows:
            return [], 0
        # The total is the same for every page of a ranking, and only changes
        # when person_stats is rebuilt.
        total = await cached(
            ("people-total", role, origin, sort_by),
            settings.cache_ttl_people,
            lambda: self._scalar(count_stmt),
        )
        return [(e, int(w), float(a) if a is not None else None) for e, w, a in rows], total

    async def _scalar(self, stmt) -> int:
        return (await self.db.execute(stmt)).scalar_one()

    async def list_collaborators(
        self, person_id: uuid.UUID, limit: int
    ) -> list[tuple[Entity, int]]:
        """People credited (director/creator/actor) on the same titles as
        `person_id`, most shared titles first."""
        credit_types = ["directed_by", "creator", "acted_in"]
        mine = aliased(RelationshipEdge)
        theirs = aliased(RelationshipEdge)
        shared = func.count(func.distinct(mine.from_entity_id))
        stmt = (
            select(Entity, shared.label("shared"))
            .select_from(mine)
            .join(theirs, theirs.from_entity_id == mine.from_entity_id)
            .join(Entity, Entity.id == theirs.to_entity_id)
            .where(
                mine.to_entity_id == person_id,
                mine.relation_type.in_(credit_types),
                theirs.relation_type.in_(credit_types),
                theirs.to_entity_id != person_id,
                Entity.entity_type == "person",
            )
            .group_by(Entity.id)
            .order_by(shared.desc(), Entity.title, Entity.id)
            .limit(limit)
        )
        return [(e, int(n)) for e, n in (await self.db.execute(stmt)).all()]

    async def add_comment(self, entity_id: uuid.UUID, user_id: uuid.UUID, body: str, parent_comment_id: uuid.UUID | None = None) -> EntityComment:
        comment = EntityComment(entity_id=entity_id, user_id=user_id, body=body, parent_comment_id=parent_comment_id)
        self.db.add(comment)
        await self.db.flush()
        return comment

    async def get_comment(self, comment_id: uuid.UUID) -> EntityComment | None:
        return await self.db.get(EntityComment, comment_id)

    async def delete_comment(self, comment: EntityComment) -> None:
        await self.db.delete(comment)
        await self.db.flush()

    async def list_comments(self, entity_id: uuid.UUID) -> list[tuple[EntityComment, str]]:
        stmt = (
            select(EntityComment, User.username)
            .join(User, User.id == EntityComment.user_id)
            .where(EntityComment.entity_id == entity_id)
            .order_by(EntityComment.created_at.asc())
        )
        return [(c, u) for c, u in (await self.db.execute(stmt)).all()]

    async def get_relationships(
        self, entity_id: uuid.UUID, relation_type: str
    ) -> list[RelationshipEdge]:
        stmt = select(RelationshipEdge).options(
            selectinload(RelationshipEdge.to_entity)
        ).where(
            RelationshipEdge.from_entity_id == entity_id,
            RelationshipEdge.relation_type == relation_type,
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_relationships_by_type(
        self, entity_id: uuid.UUID, relation_types: list[str]
    ) -> dict[str, list[RelationshipEdge]]:
        """Outgoing edges of several relation types in one round trip (the
        target entity joined in), grouped by type; types with no edges map
        to an empty list."""
        stmt = (
            select(RelationshipEdge)
            .options(joinedload(RelationshipEdge.to_entity))
            .where(
                RelationshipEdge.from_entity_id == entity_id,
                RelationshipEdge.relation_type.in_(relation_types),
            )
        )
        grouped: dict[str, list[RelationshipEdge]] = {t: [] for t in relation_types}
        for edge in (await self.db.execute(stmt)).scalars().all():
            grouped[edge.relation_type].append(edge)
        return grouped

    async def get_incoming_relationships_by_type(
        self, entity_id: uuid.UUID, relation_types: list[str]
    ) -> dict[str, list[RelationshipEdge]]:
        """Incoming counterpart of get_relationships_by_type -- e.g. all of a
        person's credits -- with each source entity and its ranking joined in."""
        stmt = (
            select(RelationshipEdge)
            .options(joinedload(RelationshipEdge.from_entity).joinedload(Entity.ranking))
            .where(
                RelationshipEdge.to_entity_id == entity_id,
                RelationshipEdge.relation_type.in_(relation_types),
            )
        )
        grouped: dict[str, list[RelationshipEdge]] = {t: [] for t in relation_types}
        for edge in (await self.db.execute(stmt)).scalars().all():
            grouped[edge.relation_type].append(edge)
        return grouped

    async def get_incoming_relationships(
        self, entity_id: uuid.UUID, relation_type: str
    ) -> list[RelationshipEdge]:
        """Edges pointing at entity_id, e.g. a person's directed_by/acted_in credits."""
        stmt = select(RelationshipEdge).options(
            selectinload(RelationshipEdge.from_entity).selectinload(Entity.ranking)
        ).where(
            RelationshipEdge.to_entity_id == entity_id,
            RelationshipEdge.relation_type == relation_type,
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_related(self, entity_id: uuid.UUID, relation_type: str | None = None, limit: int = 12):
        stmt = (
            select(RelationshipEdge)
            .options(joinedload(RelationshipEdge.to_entity))
            .where(RelationshipEdge.from_entity_id == entity_id)
            .order_by(RelationshipEdge.weight.desc())
            .limit(limit)
        )
        if relation_type:
            stmt = stmt.where(RelationshipEdge.relation_type == relation_type)
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_shared_connections(self, entity1_id: uuid.UUID, entity2_id: uuid.UUID):
        from sqlalchemy import text
        stmt = text("""
            select r1.relation_type, e.title
            from relationships r1
            join relationships r2
                on r1.to_entity_id = r2.to_entity_id
                and r1.relation_type = r2.relation_type
            join entities e on e.id = r1.to_entity_id
            where r1.from_entity_id = :e1
            and r2.from_entity_id = :e2
            and r1.relation_type in ('directed_by', 'has_genre', 'acted_in')
        """)
        result = await self.db.execute(stmt, {"e1": str(entity1_id), "e2": str(entity2_id)})
        return result.all()

    async def get_shared_connections_many(
        self, entity_id: uuid.UUID, other_ids: list[uuid.UUID]
    ) -> dict[uuid.UUID, list[tuple[str, str]]]:
        """get_shared_connections for several entities at once: other_id ->
        [(relation_type, shared target's title), ...], one round trip instead
        of one per entity. Entities with nothing shared map to []."""
        shared: dict[uuid.UUID, list[tuple[str, str]]] = {other_id: [] for other_id in other_ids}
        if not other_ids:
            return shared
        own = aliased(RelationshipEdge)
        other = aliased(RelationshipEdge)
        stmt = (
            select(other.from_entity_id, own.relation_type, Entity.title)
            .join(
                other,
                and_(other.to_entity_id == own.to_entity_id, other.relation_type == own.relation_type),
            )
            .join(Entity, Entity.id == own.to_entity_id)
            .where(
                own.from_entity_id == entity_id,
                other.from_entity_id.in_(other_ids),
                own.relation_type.in_(("directed_by", "has_genre", "acted_in")),
            )
        )
        for other_id, relation_type, title in (await self.db.execute(stmt)).all():
            shared[other_id].append((relation_type, title))
        return shared

    async def find_top_shared_relation(
        self, entity_ids: list[uuid.UUID], min_shared: int
    ) -> list[tuple[str, uuid.UUID, str, int]]:
        """
        All (relation_type, target_entity_id) pairs that at least
        `min_shared` of entity_ids point to via an outgoing edge, each with
        the target's title and how many of entity_ids share it. One simple
        indexed aggregate query (from_entity_id is indexed) -- callers pick
        the best row themselves (e.g. to apply a relation_type priority
        tie-break), no heavy recommendation engine involved.
        """
        if not entity_ids:
            return []
        stmt = (
            select(
                RelationshipEdge.relation_type,
                RelationshipEdge.to_entity_id,
                Entity.title,
                func.count(func.distinct(RelationshipEdge.from_entity_id)).label("shared_count"),
            )
            .join(Entity, Entity.id == RelationshipEdge.to_entity_id)
            .where(RelationshipEdge.from_entity_id.in_(entity_ids))
            .group_by(RelationshipEdge.relation_type, RelationshipEdge.to_entity_id, Entity.title)
            .having(func.count(func.distinct(RelationshipEdge.from_entity_id)) >= min_shared)
        )
        result = await self.db.execute(stmt)
        return [(row[0], row[1], row[2], row[3]) for row in result.all()]

    async def find_entities_by_relation(
        self,
        relation_type: str,
        target_id: uuid.UUID,
        exclude_ids: list[uuid.UUID],
        limit: int = 6,
    ) -> list[Entity]:
        """Entities with their own outgoing (relation_type, target_id) edge --
        e.g. other movies directed_by the same person -- excluding entities
        already in the caller's set (e.g. the list's current items)."""
        stmt = (
            select(Entity)
            .join(RelationshipEdge, RelationshipEdge.from_entity_id == Entity.id)
            .where(
                RelationshipEdge.relation_type == relation_type,
                RelationshipEdge.to_entity_id == target_id,
                Entity.id.notin_(exclude_ids),
            )
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def find_similar_by_genre(
        self, entity_id: uuid.UUID, entity_type: str, exclude_ids: list[uuid.UUID], limit: int = 6
    ) -> list[Entity]:
        """Fallback for the /entities/{id}/related endpoint when the
        similar_to graph has too few (or zero) edges for this entity -- a
        smaller/regional title with sparse director/cast data often never
        clears build_similarity_graph.py's >=2-shared-connection bar, which
        left "اگر این را دوست داری..." empty far more often than it should
        be. Same entity_type only, ranked by how many genres are shared
        (most overlap first) then by computed_score."""
        genre_ids = (
            select(RelationshipEdge.to_entity_id)
            .where(
                RelationshipEdge.from_entity_id == entity_id,
                RelationshipEdge.relation_type == "has_genre",
            )
            .scalar_subquery()
        )

        shared_count = func.count(RelationshipEdge.to_entity_id).label("shared_genres")

        stmt = (
            select(Entity, shared_count)
            .options(load_only(*_CARD_COLUMNS))
            .join(RelationshipEdge, RelationshipEdge.from_entity_id == Entity.id)
            .outerjoin(EntityRanking, EntityRanking.entity_id == Entity.id)
            .where(
                RelationshipEdge.relation_type == "has_genre",
                RelationshipEdge.to_entity_id.in_(genre_ids),
                Entity.entity_type == entity_type,
                Entity.id != entity_id,
                Entity.id.notin_(exclude_ids),
            )
            .group_by(Entity.id, EntityRanking.computed_score)
            .order_by(shared_count.desc(), EntityRanking.computed_score.desc().nulls_last())
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return [row[0] for row in result.all()]

    async def genre_ids_of(self, entity_id: uuid.UUID) -> list[uuid.UUID]:
        stmt = select(RelationshipEdge.to_entity_id).where(
            RelationshipEdge.from_entity_id == entity_id, RelationshipEdge.relation_type == "has_genre"
        )
        return list((await self.db.execute(stmt)).scalars().all())

    async def top_by_shared_genres(
        self, genre_ids: list[uuid.UUID], entity_type: str, limit: int, persian: bool | None = None
    ) -> list[Entity]:
        """The `limit` best titles of entity_type for a set of genres: most of
        the genres shared first, then highest computed_score. Same ordering as
        find_similar_by_genre, but for a genre set instead of one entity, so
        the answer can be shared by every title with that set."""
        shared_count = func.count(RelationshipEdge.to_entity_id).label("shared_genres")
        stmt = (
            select(Entity, shared_count)
            .options(load_only(*_CARD_COLUMNS))
            .join(RelationshipEdge, RelationshipEdge.from_entity_id == Entity.id)
            .outerjoin(EntityRanking, EntityRanking.entity_id == Entity.id)
            .where(
                RelationshipEdge.relation_type == "has_genre",
                RelationshipEdge.to_entity_id.in_(genre_ids),
                Entity.entity_type == entity_type,
            )
            .group_by(Entity.id, EntityRanking.computed_score)
            .order_by(shared_count.desc(), EntityRanking.computed_score.desc().nulls_last(), Entity.id)
            .limit(limit)
        )
        if persian is not None:
            # Same side of the Persian / non-Persian divide as the source
            # title: a genre like "drama" alone must not pair an Iranian
            # period series with Breaking Bad.
            stmt = stmt.where(_persian_work(Entity) == persian)
        return [row[0] for row in (await self.db.execute(stmt)).all()]

    async def get_related_ids(self, entity_id: uuid.UUID, limit: int = 30) -> list[uuid.UUID]:
        stmt = (
            select(RelationshipEdge.to_entity_id)
            .where(
                RelationshipEdge.from_entity_id == entity_id,
                RelationshipEdge.relation_type.in_(["similar_to", "has_genre"]),
            )
            .limit(limit)
        )
        result = await self.db.execute(stmt)
        return [row[0] for row in result.all()]
    
    async def create_entity(self, **kwargs) -> Entity:
        entity = Entity(**kwargs)
        self.db.add(entity)
        await self.db.flush()
        return entity

    async def get_or_create_many(
        self,
        entity_type: str,
        rows: list[dict],
        key: str = "external_id",
        external_source: str | None = None,
        fill_missing_key: str | None = None,
    ) -> dict[str, uuid.UUID]:
        """
        Batched find-or-create for small shared entities (people, genres,
        networks): one SELECT, one INSERT ... ON CONFLICT (slug) DO NOTHING
        for whatever's missing, and one re-SELECT if anything was inserted --
        instead of a SELECT (+ INSERT) round trip per row. Each row is a dict
        with title/slug/external_id/external_source. key is what rows are
        matched and returned by: "external_id" (scoped to external_source)
        or "slug" (genres, which are shared across sources by slug).

        ON CONFLICT DO NOTHING also makes this safe against a concurrent
        sync inserting the same row first -- the re-SELECT just finds it.
        Returns {row[key]: entity id}.

        A row may carry "attributes" (used when it's inserted). With
        fill_missing_key, an already-existing row whose attributes lack that
        key gets the row's attributes merged in -- e.g. people created
        before their photo was recorded get it on the next sync that sees
        them. Rows that already have the key are never touched, and the
        UPDATE is skipped entirely when nothing is missing.
        """
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        unique = {r[key]: r for r in rows}
        if not unique:
            return {}

        def lookup(with_fill_flag: bool = False):
            column = Entity.external_id if key == "external_id" else Entity.slug
            columns = [column, Entity.id]
            if with_fill_flag:
                columns.append(Entity.attributes.has_key(fill_missing_key))
            stmt = select(*columns).where(Entity.entity_type == entity_type, column.in_(list(unique)))
            if key == "external_id":
                stmt = stmt.where(Entity.external_source == external_source)
            return stmt

        if fill_missing_key:
            existing = (await self.db.execute(lookup(with_fill_flag=True))).all()
            found = {k: entity_id for k, entity_id, _ in existing}
            to_fill = [
                {"b_id": entity_id, "b_attrs": unique[k]["attributes"]}
                for k, entity_id, has_key in existing
                if not has_key and unique[k].get("attributes")
            ]
            if to_fill:
                table = Entity.__table__
                await self.db.execute(
                    update(table)
                    .where(table.c.id == bindparam("b_id"), ~table.c.attributes.has_key(fill_missing_key))
                    .values(attributes=table.c.attributes.op("||")(bindparam("b_attrs", type_=JSONB))),
                    to_fill,
                )
        else:
            found = dict((await self.db.execute(lookup())).all())
        missing = [r for k, r in unique.items() if k not in found]
        if missing:
            await self.db.execute(
                pg_insert(Entity)
                .values(
                    [
                        {
                            "id": uuid.uuid4(),
                            "entity_type": entity_type,
                            "external_id": r.get("external_id"),
                            "external_source": r.get("external_source"),
                            "title": r["title"],
                            "slug": r["slug"],
                            "attributes": r.get("attributes") or {},
                        }
                        for r in missing
                    ]
                )
                .on_conflict_do_nothing(index_elements=["slug"])
            )
            found = dict((await self.db.execute(lookup())).all())
        return found

    async def create_relationships_bulk(
        self, from_entity_id: uuid.UUID, edges: list[tuple[uuid.UUID, str, dict | None]], source: str = "sync"
    ) -> None:
        """
        create_relationship for many (to_entity_id, relation_type,
        edge_metadata) edges in one INSERT, with the same semantics:
        idempotent, an existing edge is left untouched.
        """
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        if not edges:
            return
        await self.db.execute(
            pg_insert(RelationshipEdge)
            .values(
                [
                    {
                        "id": uuid.uuid4(),
                        "from_entity_id": from_entity_id,
                        "to_entity_id": to_id,
                        "relation_type": relation_type,
                        "edge_metadata": metadata or {},
                        "weight": 1.0,
                        "source": source,
                    }
                    for to_id, relation_type, metadata in edges
                ]
            )
            .on_conflict_do_nothing(index_elements=["from_entity_id", "to_entity_id", "relation_type"])
        )

    async def create_relationship(
        self,
        from_entity_id: uuid.UUID,
        to_entity_id: uuid.UUID,
        relation_type: str,
        edge_metadata: dict | None = None,
        weight: float = 1.0,
        source: str = "sync",
        update_metadata_on_conflict: bool = False,
    ) -> None:
        """
        Idempotent on (from, to, relation_type). By default an existing edge
        is left untouched; update_metadata_on_conflict refreshes its
        edge_metadata instead, for edges whose metadata comes from source
        data that can change between syncs (e.g. a TV director's episode_count).
        """
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        stmt = pg_insert(RelationshipEdge).values(
            from_entity_id=from_entity_id,
            to_entity_id=to_entity_id,
            relation_type=relation_type,
            edge_metadata=edge_metadata or {},
            weight=weight,
            source=source,
        )
        conflict_cols = ["from_entity_id", "to_entity_id", "relation_type"]
        if update_metadata_on_conflict:
            stmt = stmt.on_conflict_do_update(
                index_elements=conflict_cols,
                set_={"edge_metadata": stmt.excluded.edge_metadata},
            )
        else:
            stmt = stmt.on_conflict_do_nothing(index_elements=conflict_cols)
        await self.db.execute(stmt)
        await self.db.flush()

    async def replace_relationships(
        self,
        from_entity_id: uuid.UUID,
        relation_type: str,
        to_entity_ids: list[uuid.UUID],
        source: str = "sync",
        edge_metadata_by_target: dict[uuid.UUID, dict] | None = None,
    ) -> None:
        """
        Make from_entity_id's relation_type edges match to_entity_ids exactly:
        creates any missing ones and deletes any existing edge of this
        relation_type pointing somewhere no longer in the list. create_relationship
        alone is additive-only (ON CONFLICT DO NOTHING), so an edge made by a
        sync run whose source data has since changed (e.g. a genre remapping)
        would otherwise never be retracted -- this reconciles it instead of
        leaving it to accumulate stale edges across re-syncs.

        edge_metadata_by_target, when given, sets each kept edge's metadata
        (refreshed on existing edges too, not only on newly created ones).

        Only edges with this same `source` are ever deleted, so edges another
        source owns (e.g. the IMDb-dataset Biography genre, see
        sync.imdb_genres) survive a TMDb re-sync.
        """
        stale_stmt = delete(RelationshipEdge).where(
            RelationshipEdge.from_entity_id == from_entity_id,
            RelationshipEdge.relation_type == relation_type,
            RelationshipEdge.source == source,
        )
        if to_entity_ids:
            stale_stmt = stale_stmt.where(RelationshipEdge.to_entity_id.notin_(to_entity_ids))
        await self.db.execute(stale_stmt)
        for to_entity_id in to_entity_ids:
            if edge_metadata_by_target is None:
                await self.create_relationship(from_entity_id, to_entity_id, relation_type, source=source)
            else:
                await self.create_relationship(
                    from_entity_id, to_entity_id, relation_type,
                    edge_metadata=edge_metadata_by_target.get(to_entity_id),
                    source=source,
                    update_metadata_on_conflict=True,
                )

    # --- Sitemap ---

    @staticmethod
    def person_has_credits():
        """Any actual incoming work credit (for the admin coverage metric)."""
        return select(RelationshipEdge.from_entity_id).where(
            RelationshipEdge.to_entity_id == Entity.id,
            RelationshipEdge.relation_type.in_(("directed_by", "creator", "acted_in", "performed_by")),
        ).correlate(Entity).exists()

    @staticmethod
    def _sitemap_filter(entity_type: str):
        """Include only canonical entities eligible under the page metadata policy.

        Match frontend/lib/seo.ts personMetadata: a non-blank biography OR
        at least three distinct incoming directed/created/acted-in works.
        A single title with two roles is one work; unrelated graph edges and
        performed_by do not count toward this policy. The existing incoming
        relationship index supports this correlated query.
        """
        cond = Entity.entity_type == entity_type
        if entity_type == "person":
            # Use ECMAScript String.trim's whitespace set, including NBSP,
            # tabs and line separators, so SQL and browser agree.
            trim_chars = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
            biography = func.btrim(func.coalesce(Entity.attributes["biography"].astext, ""), trim_chars)
            three_distinct_works = (
                select(RelationshipEdge.from_entity_id)
                .where(
                    RelationshipEdge.to_entity_id == Entity.id,
                    RelationshipEdge.relation_type.in_(("directed_by", "creator", "acted_in")),
                )
                .distinct()
                .offset(2)
                .limit(1)
                .correlate(Entity)
                .exists()
            )
            cond = and_(cond, or_(biography != "", three_distinct_works))
        return cond

    async def sitemap_counts(self, entity_types: tuple[str, ...]) -> dict[str, int]:
        counts: dict[str, int] = {}
        for t in entity_types:
            stmt = select(func.count(Entity.id)).where(self._sitemap_filter(t))
            counts[t] = (await self.db.execute(stmt)).scalar_one()
        return counts

    async def sitemap_entries(self, entity_type: str, offset: int, limit: int):
        """(slug, updated_at) for one stable, id-ordered page of an entity type."""
        stmt = (
            select(Entity.slug, Entity.updated_at)
            .where(self._sitemap_filter(entity_type))
            .order_by(Entity.id)
            .offset(offset)
            .limit(limit)
        )
        return [(slug, updated) for slug, updated in (await self.db.execute(stmt)).all()]

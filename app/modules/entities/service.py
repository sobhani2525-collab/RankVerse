import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.cache import cached
from app.core.exceptions import ForbiddenError, NotFoundError
from app.modules.entities.awards import awards_for
from app.modules.entities.repository import EntityRepository, MOOD_GENRES, mood_step
from app.modules.watch.service import public_links_for
from app.modules.entities.schemas import (
    AlbumSummary,
    CastMember,
    EntityCommentCreate,
    EntityCommentPublic,
    MediaInfo,
    MovieDetail,
    MovieListItem,
    PersonDetail,
    PersonListItem,
    PersonSummary,
    GenreDetail,
    GenreSummary,
    TrackDetail,
    TVSeriesDetail,
)

TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w500"


def _extract_media(attributes: dict) -> MediaInfo:
    """
    Maps whatever an entity's raw, source-specific attributes hold into the
    standard media shape. New sync sources should write attributes["media"]
    directly; the poster_path fallback exists only for movies ingested
    before that became the standard (see sync/normalizer.py).
    """
    media = attributes.get("media") or {}
    image_url = media.get("image_url")
    if not image_url and attributes.get("poster_path"):
        image_url = f"{TMDB_IMAGE_BASE}{attributes['poster_path']}"
    return MediaInfo(
        image_url=image_url,
        audio_preview_url=media.get("audio_preview_url"),
        video_url=media.get("video_url"),
    )


def _movie_list_item(entity, mood: str | None = None) -> MovieListItem:
    priority = entity.mood_priority if mood else None
    score = entity.ranking.computed_score if entity.ranking else None
    runtime = entity.attributes.get("runtime")
    episode_runtime = entity.attributes.get("episode_runtime")
    return MovieListItem(
        episode_runtime=episode_runtime if type(episode_runtime) is int else None,
        imdb_rating=entity.attributes.get("imdb_rating"),
        id=entity.id,
        slug=entity.slug,
        title=entity.title,
        title_fa=entity.attributes.get("title_fa"),
        entity_type=entity.entity_type,
        poster_path=entity.attributes.get("poster_path"),
        year=entity.attributes.get("year"),
        runtime=runtime if type(runtime) is int else None,
        computed_score=score,
        matched_genre=MOOD_GENRES[mood][priority] if mood and priority is not None and priority < len(MOOD_GENRES[mood]) else None,
        mood_score=score - priority * mood_step(mood) if mood and priority is not None and score is not None else None,
        total_votes=entity.ranking.total_votes if entity.ranking else 0,
        media=_extract_media(entity.attributes),
    )


def _by_score_desc(item: MovieListItem):
    """Sort key matching computed_score DESC NULLS LAST, the same ordering
    ranking/service.py's RANK() query and list_movies() use everywhere else."""
    return (item.computed_score is None, -(item.computed_score or 0))




def _person_image(entity) -> str | None:
    return ((entity.attributes or {}).get("media") or {}).get("image_url")


def _more_cast(attributes: dict) -> list[CastMember]:
    return [
        CastMember(
            name=c["name"],
            character=c.get("character"),
            image_url=f"https://image.tmdb.org/t/p/w185{c['profile_path']}" if c.get("profile_path") else None,
        )
        for c in (attributes.get("more_cast") or [])
        if c.get("name")
    ]


class EntityService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = EntityRepository(db)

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
    ) -> tuple[list[MovieListItem], int]:
        entities, total = await self.repo.list_movies(
            page, page_size, genre_slug, year_from, year_to, sort_by, entity_type, origin, exclude_genre_slugs,
            runtime_under=runtime_under, imdb_min=imdb_min, mood=mood,
        )
        return [_movie_list_item(e, mood) for e in entities], total

    async def list_people(
        self, page: int = 1, page_size: int = 24, role: str = "all", sort_by: str = "works", origin: str = "all"
    ) -> tuple[list[PersonListItem], int]:
        # The credit aggregation behind this scans every credit edge (seconds
        # on a big catalog) and changes slowly, so recent answers are reused.
        return await cached(
            ("people", page, page_size, role, sort_by, origin),
            settings.cache_ttl_people,
            lambda: self._list_people_uncached(page, page_size, role, sort_by, origin),
        )

    async def _list_people_uncached(
        self, page: int, page_size: int, role: str, sort_by: str, origin: str
    ) -> tuple[list[PersonListItem], int]:
        rows, total = await self.repo.list_people(page, page_size, role, sort_by, origin)
        return [
            PersonListItem(
                id=e.id,
                slug=e.slug,
                title=e.title,
                title_fa=(e.attributes or {}).get("title_fa"),
                media=_extract_media(e.attributes),
                works_count=works,
                avg_score=avg,
            )
            for e, works, avg in rows
        ], total

    async def list_tv_series(
        self,
        page: int = 1,
        page_size: int = 20,
        genre_slug: str | None = None,
        year_from: int | None = None,
        year_to: int | None = None,
        sort_by: str = "score",
        origin: str = "all",
        runtime_under: int | None = None,
        imdb_min: float | None = None,
        mood: str | None = None,
    ) -> tuple[list[MovieListItem], int]:
        """Mirrors list_movies for entity_type='tv_series' -- MovieListItem's
        fields (title/poster/year/score/votes/media) are generic enough to
        reuse as-is rather than duplicating the shape under a new name."""
        return await self.list_movies(
            page, page_size, genre_slug, year_from, year_to, sort_by, "tv_series", origin,
            runtime_under=runtime_under, imdb_min=imdb_min, mood=mood,
        )

    async def get_movie_entity(self, slug: str):
        entity = await self.repo.get_by_slug(slug, entity_type="movie")
        if not entity:
            raise NotFoundError(f"Movie '{slug}' not found")
        return entity

    async def get_tv_series_entity(self, slug: str):
        entity = await self.repo.get_by_slug(slug, entity_type="tv_series")
        if not entity:
            raise NotFoundError(f"TV series '{slug}' not found")
        return entity

    async def get_movie_detail(self, slug: str) -> MovieDetail:
        entity = await self.get_movie_entity(slug)

        edges = await self.repo.get_relationships_by_type(entity.id, ["directed_by", "acted_in", "has_genre"])
        director_edges = edges["directed_by"]
        cast_edges = edges["acted_in"]
        genre_edges = edges["has_genre"]

        directors = [
            PersonSummary(id=e.to_entity.id, slug=e.to_entity.slug, title=e.to_entity.title, title_fa=(e.to_entity.attributes or {}).get("title_fa"), image_url=_person_image(e.to_entity), role="director")
            for e in director_edges
        ]
        cast = [
            PersonSummary(
                id=e.to_entity.id,
                slug=e.to_entity.slug,
                title=e.to_entity.title,
                title_fa=(e.to_entity.attributes or {}).get("title_fa"),
                image_url=_person_image(e.to_entity),
                role=e.edge_metadata.get("character"),
            )
            for e in sorted(cast_edges, key=lambda e: e.edge_metadata.get("order", 99))
        ]
        genres = [
            GenreSummary(id=e.to_entity.id, slug=e.to_entity.slug, title=e.to_entity.title)
            for e in genre_edges
        ]

        return MovieDetail(
            id=entity.id,
            slug=entity.slug,
            title=entity.title,
            title_fa=entity.attributes.get("title_fa"),
            poster_path=entity.attributes.get("poster_path"),
            year=entity.attributes.get("year"),
            overview=entity.attributes.get("overview"),
            imdb_id=entity.attributes.get("imdb_id"),
            imdb_rating=entity.attributes.get("imdb_rating"),
            imdb_votes=entity.attributes.get("imdb_votes"),
            runtime=entity.attributes.get("runtime"),
            country=entity.attributes.get("country"),
            computed_score=entity.ranking.computed_score if entity.ranking else None,
            total_votes=entity.ranking.total_votes if entity.ranking else 0,
            media=_extract_media(entity.attributes),
            directors=directors,
            cast=cast,
            more_cast=_more_cast(entity.attributes),
            trailer_key=entity.attributes.get("trailer_key"),
            aparat_trailer=entity.attributes.get("aparat_trailer"),
            watch_links=await public_links_for(self.db, entity.id),
            genres=genres,
            awards=await awards_for(self.db, entity.id),
        )

    async def get_tv_series_detail(self, slug: str) -> TVSeriesDetail:
        """Mirrors get_movie_detail -- same edge types (has_genre/acted_in),
        plus 'creator' (tv_series' equivalent of directed_by, see
        sync/normalizer.py) and 'aired_on' (networks) which movies don't have."""
        entity = await self.get_tv_series_entity(slug)

        edges = await self.repo.get_relationships_by_type(
            entity.id, ["creator", "directed_by", "acted_in", "has_genre", "aired_on"]
        )
        creator_edges = edges["creator"]
        director_edges = edges["directed_by"]
        cast_edges = edges["acted_in"]
        genre_edges = edges["has_genre"]
        network_edges = edges["aired_on"]

        creators = [
            PersonSummary(id=e.to_entity.id, slug=e.to_entity.slug, title=e.to_entity.title, title_fa=(e.to_entity.attributes or {}).get("title_fa"), image_url=_person_image(e.to_entity), role="creator")
            for e in creator_edges
        ]
        directors = [
            PersonSummary(id=e.to_entity.id, slug=e.to_entity.slug, title=e.to_entity.title, title_fa=(e.to_entity.attributes or {}).get("title_fa"), image_url=_person_image(e.to_entity), role="director")
            for e in director_edges
        ]
        cast = [
            PersonSummary(
                id=e.to_entity.id,
                slug=e.to_entity.slug,
                title=e.to_entity.title,
                title_fa=(e.to_entity.attributes or {}).get("title_fa"),
                image_url=_person_image(e.to_entity),
                role=e.edge_metadata.get("character"),
            )
            for e in sorted(cast_edges, key=lambda e: e.edge_metadata.get("order", 99))
        ]
        genres = [
            GenreSummary(id=e.to_entity.id, slug=e.to_entity.slug, title=e.to_entity.title)
            for e in genre_edges
        ]
        networks = [
            GenreSummary(id=e.to_entity.id, slug=e.to_entity.slug, title=e.to_entity.title)
            for e in network_edges
        ]

        return TVSeriesDetail(
            id=entity.id,
            slug=entity.slug,
            title=entity.title,
            title_fa=entity.attributes.get("title_fa"),
            poster_path=entity.attributes.get("poster_path"),
            year=entity.attributes.get("year"),
            overview=entity.attributes.get("overview"),
            imdb_id=entity.attributes.get("imdb_id"),
            imdb_rating=entity.attributes.get("imdb_rating"),
            imdb_votes=entity.attributes.get("imdb_votes"),
            episode_runtime=entity.attributes.get("episode_runtime"),
            number_of_seasons=entity.attributes.get("number_of_seasons"),
            number_of_episodes=entity.attributes.get("number_of_episodes"),
            status=entity.attributes.get("status"),
            first_air_date=entity.attributes.get("first_air_date"),
            last_air_date=entity.attributes.get("last_air_date"),
            country=entity.attributes.get("country"),
            computed_score=entity.ranking.computed_score if entity.ranking else None,
            total_votes=entity.ranking.total_votes if entity.ranking else 0,
            media=_extract_media(entity.attributes),
            creators=creators,
            directors=directors,
            cast=cast,
            more_cast=_more_cast(entity.attributes),
            trailer_key=entity.attributes.get("trailer_key"),
            aparat_trailer=entity.attributes.get("aparat_trailer"),
            watch_links=await public_links_for(self.db, entity.id),
            genres=genres,
            networks=networks,
            awards=await awards_for(self.db, entity.id),
        )

    async def get_person_detail(self, slug: str) -> PersonDetail:
        entity = await self.repo.get_by_slug(slug, entity_type="person")
        if not entity:
            raise NotFoundError(f"Person '{slug}' not found")

        edges = await self.repo.get_incoming_relationships_by_type(
            entity.id, ["directed_by", "creator", "acted_in", "performed_by"]
        )
        directed_edges = edges["directed_by"]
        # 'creator' is tv_series' equivalent of directed_by (see sync/normalizer.py's
        # created_by handling) -- kept as its own field rather than merged into
        # `directed` since "directed" and "created" are different roles and a person
        # could plausibly have both (a movie director who also created a show).
        created_edges = edges["creator"]
        acted_in_edges = edges["acted_in"]
        performed_by_edges = edges["performed_by"]

        # Related people = frequent collaborators (shared titles), topped up
        # with the most-credited people of the same field and origin.
        related_people = [
            PersonListItem(
                id=e.id,
                slug=e.slug,
                title=e.title,
                title_fa=(e.attributes or {}).get("title_fa"),
                media=_extract_media(e.attributes),
                works_count=n,
            )
            for e, n in await self.repo.list_collaborators(entity.id, 12)
        ]
        if len(related_people) < 12:
            role_counts = {
                "director": len(directed_edges),
                "creator": len(created_edges),
                "actor": len(acted_in_edges),
            }
            top_role = max(role_counts, key=lambda r: role_counts[r])
            if role_counts[top_role] > 0:
                origin = "persian" if entity.attributes.get("title_fa") else "foreign"
                candidates, _ = await self.list_people(page=1, page_size=24, role=top_role, origin=origin)
                seen = {p.id for p in related_people} | {entity.id}
                related_people += [p for p in candidates if p.id not in seen][: 12 - len(related_people)]

        return PersonDetail(
            id=entity.id,
            slug=entity.slug,
            title=entity.title,
            title_fa=entity.attributes.get("title_fa"),
            awards=await awards_for(self.db, entity.id),
            biography=entity.attributes.get("biography"),
            birth_year=entity.attributes.get("birth_year"),
            media=_extract_media(entity.attributes),
            directed=sorted(
                (_movie_list_item(e.from_entity) for e in directed_edges), key=_by_score_desc
            ),
            created=sorted(
                (_movie_list_item(e.from_entity) for e in created_edges), key=_by_score_desc
            ),
            acted_in=sorted(
                (_movie_list_item(e.from_entity) for e in acted_in_edges), key=_by_score_desc
            ),
            tracks=sorted(
                (
                    _movie_list_item(e.from_entity)
                    for e in performed_by_edges
                    if e.from_entity.entity_type == "track"
                ),
                key=_by_score_desc,
            ),
            albums=sorted(
                (
                    _movie_list_item(e.from_entity)
                    for e in performed_by_edges
                    if e.from_entity.entity_type == "album"
                ),
                key=_by_score_desc,
            ),
            related_people=related_people,
        )

    async def add_comment(self, user_id: uuid.UUID, username: str, entity_id: uuid.UUID, payload: EntityCommentCreate) -> EntityCommentPublic:
        if not await self.repo.get_by_id(entity_id):
            raise NotFoundError("Entity not found")
        if payload.parent_comment_id:
            parent = await self.repo.get_comment(payload.parent_comment_id)
            if not parent or parent.entity_id != entity_id:
                raise NotFoundError("Comment not found")
        comment = await self.repo.add_comment(entity_id, user_id, payload.body, payload.parent_comment_id)
        await self.db.commit()
        return EntityCommentPublic(
            id=comment.id, user_id=user_id, username=username, body=comment.body, parent_comment_id=comment.parent_comment_id, created_at=comment.created_at
        )

    async def delete_comment(self, user_id: uuid.UUID, entity_id: uuid.UUID, comment_id: uuid.UUID) -> None:
        comment = await self.repo.get_comment(comment_id)
        if comment is None or comment.entity_id != entity_id:
            raise NotFoundError("Comment not found")
        if comment.user_id != user_id:
            raise ForbiddenError("You can only delete your own comments")
        await self.repo.delete_comment(comment)
        await self.db.commit()

    async def list_comments(self, entity_id: uuid.UUID) -> list[EntityCommentPublic]:
        rows = await self.repo.list_comments(entity_id)
        return [
            EntityCommentPublic(id=c.id, user_id=c.user_id, username=u, body=c.body, parent_comment_id=c.parent_comment_id, created_at=c.created_at)
            for c, u in rows
        ]

    async def get_genre_detail(self, slug: str) -> GenreDetail:
        entity = await self.repo.get_by_slug(slug, entity_type="genre")
        if not entity:
            raise NotFoundError(f"Genre '{slug}' not found")

        movies, _ = await self.list_movies(page=1, page_size=50, genre_slug=slug, sort_by="score")
        tv_series, _ = await self.list_tv_series(page=1, page_size=50, genre_slug=slug, sort_by="score")

        return GenreDetail(
            id=entity.id,
            slug=entity.slug,
            title=entity.title,
            description=entity.attributes.get("description"),
            media=_extract_media(entity.attributes),
            movies=movies,
            tv_series=tv_series,
        )

    async def get_track_detail(self, slug: str) -> TrackDetail:
        entity = await self.repo.get_by_slug(slug, entity_type="track")
        if not entity:
            raise NotFoundError(f"Track '{slug}' not found")

        artist_edges = await self.repo.get_relationships(entity.id, "performed_by")
        album_edges = await self.repo.get_relationships(entity.id, "part_of")

        artist = None
        other_tracks: list[MovieListItem] = []
        if artist_edges:
            artist_entity = artist_edges[0].to_entity
            artist = PersonSummary(
                id=artist_entity.id, slug=artist_entity.slug, title=artist_entity.title, role="artist"
            )
            other_edges = await self.repo.get_incoming_relationships(artist_entity.id, "performed_by")
            other_tracks = sorted(
                (
                    _movie_list_item(e.from_entity)
                    for e in other_edges
                    if e.from_entity.entity_type == "track" and e.from_entity.id != entity.id
                ),
                key=_by_score_desc,
            )

        album = None
        if album_edges:
            album_entity = album_edges[0].to_entity
            album = AlbumSummary(id=album_entity.id, slug=album_entity.slug, title=album_entity.title)

        return TrackDetail(
            id=entity.id,
            slug=entity.slug,
            title=entity.title,
            media=_extract_media(entity.attributes),
            artist=artist,
            album=album,
            other_tracks=other_tracks,
        )

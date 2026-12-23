import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.watch.schemas import WatchLinkPublic


class MediaInfo(BaseModel):
    """Standard media shape every entity type maps its raw attributes into,
    so display components can key off presence of these fields rather than
    entity_type (a movie has image_url, a future song has audio_preview_url, etc.)."""
    image_url: str | None = None
    audio_preview_url: str | None = None
    video_url: str | None = None


class PersonSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str  # person's name, reuses Entity.title
    title_fa: str | None = None  # Persian-script name (Iranian people), see normalizer.person_name_attrs
    image_url: str | None = None  # profile photo (attributes.media.image_url)
    role: str | None = None  # 'director' | 'actor' (from edge metadata)


class CastMember(BaseModel):
    """Billed cast beyond the linked top 5: no person page, just name/role/photo."""
    name: str
    character: str | None = None
    image_url: str | None = None


class GenreSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str


class MovieListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str
    # Persian title from TMDb's fa-IR translation, when it has one distinct
    # from the English title (see sync/normalizer.py's _persian_title) --
    # None for anything not yet re-synced, or with no Persian translation
    # available. Display components compose "{title_fa} ({title})" when set.
    title_fa: str | None = None
    entity_type: str = "movie"
    poster_path: str | None = None
    year: int | None = None
    runtime: int | None = None
    episode_runtime: int | None = None
    matched_genre: str | None = None
    mood_score: float | None = None
    imdb_rating: float | None = None
    computed_score: float | None = None
    total_votes: int = 0
    media: MediaInfo = MediaInfo()


class ImdbInfo(BaseModel):
    # Written by scripts/sync_imdb_ratings.py from IMDb's ratings dataset;
    # imdb_id comes from TMDb at sync time. All three can be missing.
    imdb_id: str | None = None
    imdb_rating: float | None = None
    imdb_votes: int | None = None


class AwardItem(BaseModel):
    award: str
    award_name: str
    award_name_fa: str
    category: str
    category_fa: str | None = None
    year: int
    status: str  # won | nominated
    for_title: str | None = None  # a person's award: the title it was for
    for_slug: str | None = None


class MovieDetail(MovieListItem, ImdbInfo):
    overview: str | None = None
    runtime: int | None = None
    country: str | None = None
    directors: list[PersonSummary] = []
    cast: list[PersonSummary] = []
    more_cast: list[CastMember] = []
    trailer_key: str | None = None  # YouTube video id
    aparat_trailer: str | None = None  # Aparat video hash, set by an admin
    watch_links: list[WatchLinkPublic] = []
    genres: list[GenreSummary] = []
    awards: list[AwardItem] = []


class TVSeriesDetail(MovieListItem, ImdbInfo):
    entity_type: str = "tv_series"
    overview: str | None = None
    number_of_seasons: int | None = None
    number_of_episodes: int | None = None
    status: str | None = None
    first_air_date: str | None = None
    last_air_date: str | None = None
    country: str | None = None
    creators: list[PersonSummary] = []
    directors: list[PersonSummary] = []
    cast: list[PersonSummary] = []
    more_cast: list[CastMember] = []
    trailer_key: str | None = None  # YouTube video id
    aparat_trailer: str | None = None  # Aparat video hash, set by an admin
    watch_links: list[WatchLinkPublic] = []
    genres: list[GenreSummary] = []
    networks: list[GenreSummary] = []
    awards: list[AwardItem] = []


class MovieListResponse(BaseModel):
    items: list[MovieListItem]


class PersonListItem(BaseModel):
    id: uuid.UUID
    slug: str
    title: str
    title_fa: str | None = None
    media: MediaInfo = MediaInfo()
    works_count: int = 0
    avg_score: float | None = None


class PersonDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str
    title_fa: str | None = None
    biography: str | None = None
    birth_year: int | None = None
    media: MediaInfo = MediaInfo()
    directed: list[MovieListItem] = []
    created: list[MovieListItem] = []
    acted_in: list[MovieListItem] = []
    tracks: list[MovieListItem] = []
    albums: list[MovieListItem] = []
    related_people: list[PersonListItem] = []
    awards: list[AwardItem] = []


class GenreDetail(GenreSummary):
    description: str | None = None
    media: MediaInfo = MediaInfo()
    movies: list[MovieListItem] = []
    tv_series: list[MovieListItem] = []


class AlbumSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str


class TrackDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str
    media: MediaInfo = MediaInfo()
    artist: PersonSummary | None = None
    album: AlbumSummary | None = None
    other_tracks: list[MovieListItem] = []


class EntityCommentCreate(BaseModel):
    parent_comment_id: uuid.UUID | None = None
    body: str = Field(min_length=1, max_length=2000)


class EntityCommentPublic(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    username: str | None = None
    body: str
    parent_comment_id: uuid.UUID | None = None
    created_at: datetime

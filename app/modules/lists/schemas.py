import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.modules.entities.schemas import MediaInfo
from app.modules.lists.models import ListType, ContributionMode


class ListCreate(BaseModel):
    """Every manually-created list is public, open to anyone's contributions,
    and ordered by community vote -- there's no per-list choice for any of
    that anymore (see ListService.create_list). The one exception, the
    private per-user "will watch" list, is never created through this
    endpoint at all -- see ListService.get_or_create_watch_later_list."""
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    entity_type: str | None = None
    tags: list[str] = []
    # "private" makes a draft: the new-list form creates one after step 1 and
    # the owner publishes it (PUT visibility=public) once items are added.
    visibility: Literal["public", "private"] = "public"


class WatchLaterToggle(BaseModel):
    entity_id: uuid.UUID


class ListUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    visibility: str | None = Field(default=None, pattern="^(public|unlisted|private)$")
    cover_image_url: str | None = None
    tags: list[str] | None = None
    list_type: ListType | None = None
    contribution_mode: ContributionMode | None = None


class ListItemCreate(BaseModel):
    entity_id: uuid.UUID
    note: str | None = None


class ListItemReorder(BaseModel):
    item_ids: list[uuid.UUID]


class ListItemLikeCreate(BaseModel):
    is_like: bool


class EntityMini(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str
    entity_type: str
    # Raw TMDb path -- movies/tv only, and only ones synced before the
    # standard `media` shape below existed. Prefer media.image_url; this
    # stays for frontend call sites still building their own sized URL from
    # it (see _extract_media's own poster_path fallback).
    poster_path: str | None = None
    # Persian title when TMDb has one (see sync/normalizer._persian_title);
    # the frontend's displayTitle() composes "title_fa (title)".
    title_fa: str | None = None
    # Standard media shape (see _extract_media) -- the only field that
    # resolves a person's photo, since people store it under
    # attributes["profile_path"], not poster_path.
    media: MediaInfo = Field(default_factory=MediaInfo)


class EntityRef(BaseModel):
    """A graph neighbour (person/genre) linked from a list item."""
    id: uuid.UUID
    slug: str
    title: str
    title_fa: str | None = None  # Persian-script name (people), when known
    entity_type: str


class ListEdge(BaseModel):
    """Why display rank `from_rank` connects to `from_rank + 1`."""
    from_rank: int
    kind: Literal["people", "genre", "none"]
    label_fa: str | None = None
    # Joined target names ("A · B"); targets carry slugs for linking and,
    # for genres, the canonical name the frontend translates.
    value: str | None = None
    targets: list[EntityRef] = []


class ListBacklink(BaseModel):
    """Rank `rank` also shares a person with earlier, non-adjacent rank
    `target_position` (both 1-based display ranks)."""
    rank: int
    target_position: int
    person_name: str
    person_name_fa: str | None = None
    person_slug: str


class DnaCount(BaseModel):
    entity: EntityRef
    count: int


class DecadeCount(BaseModel):
    decade: int
    count: int


class ListDna(BaseModel):
    type_counts: dict[str, int] = {}
    genres: list[DnaCount] = []
    hubs: list[DnaCount] = []
    decades: list[DecadeCount] = []


class ListBattlePair(BaseModel):
    left_rank: int
    right_rank: int
    category: str
    kind: Literal["director", "actor"]
    label_fa: str
    person: EntityRef
    # Same-type pairs in the whole list, for "همه N جفت".
    pair_count: int


class ListItemPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    position: int
    note: str | None = None
    added_at: datetime
    added_by_user_id: uuid.UUID
    like_score: float | None = None
    like_count: int = 0
    dislike_count: int = 0
    is_own: bool = False
    can_remove: bool = False
    my_vote: bool | None = None
    entity: EntityMini
    year: int | None = None
    # A series' creator when it has one, else the (first) director.
    director: EntityRef | None = None
    lead_actor: EntityRef | None = None
    genres: list[EntityRef] = []
    # The entity's synopsis: TMDb's fa-IR overview, else the English one
    # (see sync/normalizer._overview_attrs).
    overview: str | None = None
    # EntityRanking.computed_score -- None when the entity has no ranking
    # row yet; never filled in with a placeholder.
    composite_score: float | None = None


class ListSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    slug: str
    title: str
    description: str | None = None
    entity_type: str | None = None
    is_ranked: bool
    visibility: str
    cover_image_url: str | None = None
    tags: list[str] = []
    list_type: ListType
    contribution_mode: ContributionMode
    view_count: int
    like_count: int
    comment_count: int
    follower_count: int
    created_at: datetime
    owner_username: str | None = None
    owner_avatar_key: str | None = None
    owner_display_name: str | None = None
    # Admin-featured (card badge); see app/modules/admin.
    is_featured: bool = False
    # First few items (position order), for a poster collage on list cards.
    # Only populated by ListService.discover today -- other ListSummary call
    # sites (list_by_user, related, for-entity) don't eager-load items/owner,
    # so this stays empty and owner_username stays None there.
    preview_items: list[EntityMini] = Field(default_factory=list)
    # Total items -- filled alongside preview_items (same eager-loaded
    # `items`), so the owner's profile can flag drafts that still need
    # MIN_ITEMS_TO_PUBLISH before they can be published.
    item_count: int = 0


class FeaturedListSummary(ListSummary):
    featured_at: datetime | None = None


class RelatedListSummary(ListSummary):
    # Why this list is related: how many items it shares with the source
    # list, and/or a tag both carry. At least one is always set.
    shared_item_count: int = 0
    shared_tag: str | None = None


class ListDetail(ListSummary):
    item_limit: int = 150
    updated_at: datetime | None = None
    items: list[ListItemPublic] = []
    is_liked: bool = False
    is_following: bool = False
    is_owner: bool = False
    # Constellation data (see app/modules/lists/graph.py), in display order.
    edges: list[ListEdge] = []
    backlinks: list[ListBacklink] = []
    dna: ListDna | None = None
    # Distinct users who added / voted / liked / followed / commented.
    contributor_count: int = 0
    is_active: bool = False
    battle_pair: ListBattlePair | None = None

class CandidateReason(BaseModel):
    """How a candidate connects to the list (see lists/suggest.py)."""
    strength: int  # 0 none, 1 genre, 2 people, 3 people through several items, 4 asked for by the list title
    kind: Literal["people", "genre", "title", "none"]
    text: str
    score: float


class ListCandidate(BaseModel):
    """An entity the viewer could add to a list (GET /lists/{slug}/candidates),
    with the same graph fields as a ListItemPublic so the client can say how
    it connects to the list and draw its edge once it's added."""
    entity: EntityMini
    year: int | None = None
    director: EntityRef | None = None
    lead_actor: EntityRef | None = None
    genres: list[EntityRef] = []
    overview: str | None = None
    reason: CandidateReason | None = None


class ListItemSuggestion(BaseModel):
    entity: EntityMini
    reason: str
    reason_label_fa: str


class ListItemVoteResult(BaseModel):
    like_score: float | None
    like_count: int
    dislike_count: int
    my_vote: bool | None


class CommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    parent_comment_id: uuid.UUID | None = None


class CommentPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    user_id: uuid.UUID
    username: str | None = None
    body: str
    parent_comment_id: uuid.UUID | None = None
    created_at: datetime

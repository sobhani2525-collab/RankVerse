import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, ConfigDict, Field


class AdminLogin(BaseModel):
    email: EmailStr
    password: str


class AdminPasswordChange(BaseModel):
    current_password: str
    # NIST 800-63B: length matters more than composition rules, so this is
    # the only client-independent constraint enforced here.
    new_password: str = Field(min_length=12)


class AdminPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    role: str
    last_login_at: datetime | None = None


class AdminTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    admin: AdminPublic


class AdminListRow(BaseModel):
    id: uuid.UUID
    title: str
    slug: str
    owner_username: str | None
    entity_type: str | None
    visibility: str
    item_count: int
    item_limit: int = 150
    is_watch_later: bool = False
    like_count: int
    comment_count: int
    created_at: datetime
    is_featured: bool
    featured_order: int | None
    is_hidden_from_discovery: bool
    curation_note: str | None


class AdminListUpdate(BaseModel):
    item_limit: int | None = Field(default=None, ge=150, le=2147483647, strict=True)
    is_featured: bool | None = None
    featured_order: int | None = None
    is_hidden_from_discovery: bool | None = None
    curation_note: str | None = Field(default=None, max_length=500)


class AdminFeaturedReorder(BaseModel):
    ids: list[uuid.UUID]


class AdminListItemRow(BaseModel):
    id: uuid.UUID
    position: int
    entity_id: uuid.UUID
    entity_type: str
    title: str
    title_fa: str | None = None
    slug: str
    added_by_username: str | None = None
    note: str | None = None


class AdminListItemNoteUpdate(BaseModel):
    note: str | None = Field(max_length=500)


class AdminItemsReorder(BaseModel):
    item_ids: list[uuid.UUID]

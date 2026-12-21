import uuid
from datetime import datetime

from sqlalchemy import String, Text, ForeignKey, SmallInteger, DateTime, func, UniqueConstraint, CheckConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    username: Mapped[str] = mapped_column(String(100), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(default=True)
    # NULL until the address is confirmed via the emailed link (or a password
    # reset, which proves the same thing). Informational: nothing is blocked on it.
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Optional profile fields (see PROFILE_AVATAR_KEYS in users/schemas.py).
    display_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    bio: Mapped[str | None] = mapped_column(String(300), nullable=True)
    avatar_key: Mapped[str | None] = mapped_column(String(20), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)

    # Admin-managed state (see app/modules/admin/users_service.py). Status is
    # derived, never stored: deleted_at set -> "deleted", is_active false ->
    # "blocked", otherwise "active".
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    blocked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    blocked_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    blocked_by_admin_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    admin_note: Mapped[str | None] = mapped_column(Text, nullable=True)


class UserRating(Base):
    __tablename__ = "user_ratings"
    __table_args__ = (
        UniqueConstraint("user_id", "entity_id", name="uq_user_entity_rating"),
        CheckConstraint("score >= 1 AND score <= 5", name="ck_rating_range"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("entities.id", ondelete="CASCADE"), index=True)
    score: Mapped[int] = mapped_column(SmallInteger, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class UserFavorite(Base):
    """
    A lightweight ♥ "like"/wishlist toggle -- deliberately separate from
    UserRating rather than a shortcut for "rate 5", since the two express
    different things (a quick like while browsing vs. a deliberate
    judgement after watching). See TasteDimensionComputer in
    app/modules/taste/compute.py for how this feeds Taste DNA: a favorite
    only nudges genre dimensions (as a weaker signal than an explicit
    rating, and never for an entity the user has already rated), it does
    not touch the rating baseline or taste anchors.
    """
    __tablename__ = "user_favorites"
    __table_args__ = (UniqueConstraint("user_id", "entity_id", name="uq_user_entity_favorite"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("entities.id", ondelete="CASCADE"), index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserWatched(Base):
    """
    "تماشا کرده‌ام" -- the user marks a movie/series as seen, independent of
    whether they rated it. Deliberately its own table (like UserFavorite):
    it does not feed Taste DNA, it only records the fact of having watched.
    """
    __tablename__ = "user_watched"
    __table_args__ = (UniqueConstraint("user_id", "entity_id", name="uq_user_entity_watched"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("entities.id", ondelete="CASCADE"), index=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserFollow(Base):
    __tablename__ = "user_follows"
    __table_args__ = (CheckConstraint("follower_id <> followee_id", name="ck_user_follow_not_self"),)

    follower_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    followee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class DirectMessage(Base):
    """NULL on either side denotes the shared support inbox."""
    __tablename__ = "direct_messages"
    __table_args__ = (
        CheckConstraint("sender IS NOT NULL OR recipient IS NOT NULL"),
        CheckConstraint("sender <> recipient"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    sender: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    recipient: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    admin_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("admin_accounts.id", ondelete="SET NULL"))
    body: Mapped[str] = mapped_column(String(2000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    seen: Mapped[bool] = mapped_column(default=False)


class MessageBlock(Base):
    __tablename__ = "message_blocks"

    owner: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    peer: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)

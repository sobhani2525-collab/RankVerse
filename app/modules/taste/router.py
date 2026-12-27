import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.cache import cached
from app.core.database import get_db, get_read_db
from app.core.exceptions import NotFoundError
from app.core.schemas import envelope
from app.modules.auth.dependencies import get_current_user, get_current_user_read
from app.modules.entities.models import Entity
from app.modules.users.models import User, UserWatched
from app.modules.users.repository import UserRepository
from app.modules.users.service import UserService
from app.modules.taste import refresh as taste_refresh
from app.modules.taste.compute import PERSPECTIVE_OTHER, SNAPSHOT_MODEL_VERSION
from app.modules.taste.models import UserDismissedPick
from app.modules.taste.predicted_picks import CANDIDATE_ENTITY_TYPES, PredictedPicksService
from app.modules.taste.schemas import PickReasonTitle, PredictedPickPublic, TasteAnchorEntity
from app.modules.taste.service import TasteService

router = APIRouter(tags=["taste"])


class StarterFavorites(BaseModel):
    entity_ids: list[uuid.UUID] = Field(min_length=3, max_length=3)


PickFeedbackAction = Literal["watched", "not_for_me"]


class PickFeedback(BaseModel):
    action: PickFeedbackAction


@router.put("/users/me/taste-starter")
async def start_taste(
    payload: StarterFavorites,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await UserService(db).add_taste_starter_favorites(current_user.id, payload.entity_ids)
    return envelope(data={"entity_ids": payload.entity_ids})


@router.put("/users/me/predicted-picks/{entity_id}/feedback")
async def save_pick_feedback(
    entity_id: uuid.UUID,
    payload: PickFeedback,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    exists = await db.scalar(select(Entity.id).where(Entity.id == entity_id, Entity.entity_type.in_(CANDIDATE_ENTITY_TYPES)))
    if exists is None:
        raise NotFoundError("Movie or series not found")
    model = UserWatched if payload.action == "watched" else UserDismissedPick
    undo_id = await db.scalar(
        insert(model).values(user_id=current_user.id, entity_id=entity_id)
        .on_conflict_do_nothing(index_elements=[model.user_id, model.entity_id])
        .returning(model.id)
    )
    await db.commit()
    return envelope(data={"action": payload.action, "undo_id": undo_id})


@router.delete("/users/me/predicted-picks/{entity_id}/feedback/{undo_id}")
async def undo_pick_feedback(
    entity_id: uuid.UUID,
    undo_id: uuid.UUID,
    action: PickFeedbackAction,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    model = UserWatched if action == "watched" else UserDismissedPick
    # A retry cannot delete a newer mark or one that existed before this action.
    await db.execute(delete(model).where(
        model.user_id == current_user.id, model.entity_id == entity_id, model.id == undo_id,
    ))
    await db.commit()
    return envelope(data=None)


async def _upgrade_if_stale(db: AsyncSession, user_id, profile) -> None:
    """A profile computed by an older model version gets recomputed in the
    background, so existing users see the current Taste DNA on their next
    visit instead of after their next vote (there's no nightly batch)."""
    if profile.snapshot is not None and profile.snapshot.model_version != SNAPSHOT_MODEL_VERSION:
        await taste_refresh.refresh(db, user_id)


@router.get("/users/me/taste-dna")
async def my_taste_dna(
    entity_scope: str = Query("movie"),
    current_user: User = Depends(get_current_user_read),
    db: AsyncSession = Depends(get_read_db),
):
    service = TasteService(db)
    profile = await service.get_taste_profile(current_user.id, entity_scope)
    await _upgrade_if_stale(db, current_user.id, profile)
    return envelope(data=profile.model_dump())


@router.get("/users/me/predicted-picks")
async def my_predicted_picks(
    limit: int = Query(3, ge=1, le=10),
    current_user: User = Depends(get_current_user_read),
    db: AsyncSession = Depends(get_read_db),
):
    """
    Separate from GET /users/me/taste-dna on purpose: that endpoint is a
    handful of cheap single-table reads of already-persisted derived data
    (see TasteService.get_taste_profile), while this runs a multi-join,
    genre-scored candidate query live on every call (no persisted
    predicted-picks table -- "not rated yet" only means something at read
    time). Keeping it separate means the core profile load never pays for
    this heavier query, and the frontend can fetch/show it lazily.
    """
    service = PredictedPicksService(db)
    favorites = await service.favorite_signals(current_user.id)
    exclusions = await service.exclusion_signals(current_user.id)

    async def load():
        picks = await service.get_predicted_picks(current_user.id, limit=limit, favorites=favorites, exclusions=exclusions)
        # Plain dicts only: the cached value must not hold ORM objects.
        return [
            PredictedPickPublic(
                entity=TasteAnchorEntity(
                    id=pick.entity.id,
                    slug=pick.entity.slug,
                    title=pick.entity.title,
                    entity_type=pick.entity.entity_type,
                    poster_path=pick.entity.attributes.get("poster_path"),
                    title_fa=pick.entity.attributes.get("title_fa"),
                ),
                match_score=pick.match_score,
                reason_genres=pick.reason_genres,
                reason_title=PickReasonTitle(
                    id=pick.reason_title.id,
                    title=pick.reason_title.title,
                    title_fa=pick.reason_title.attributes.get("title_fa"),
                ) if pick.reason_title else None,
                year=pick.entity.attributes.get("year") if isinstance(pick.entity.attributes.get("year"), int) else None,
            ).model_dump()
            for pick in picks
        ]

    # The candidate query scores every unrated title in the user's genres, so
    # a short per-user cache avoids repeating it. Live preferences also keep
    # results current when changes and reads reach different workers.
    data = await cached(
        ("predicted-picks-v7", current_user.id, limit, favorites, exclusions),
        settings.cache_ttl_lists,
        load,
    )
    return envelope(data=data)


@router.get("/users/{username}/taste-dna")
async def public_taste_dna(
    username: str,
    entity_scope: str = Query("movie"),
    db: AsyncSession = Depends(get_read_db),
):
    """Same payload as /users/me/taste-dna, for a public profile page."""
    user = await UserRepository(db).get_by_username(username)
    if not user:
        raise NotFoundError(f"User '{username}' not found")
    profile = await TasteService(db).get_taste_profile(user.id, entity_scope, perspective=PERSPECTIVE_OTHER)
    await _upgrade_if_stale(db, user.id, profile)
    return envelope(data=profile.model_dump())

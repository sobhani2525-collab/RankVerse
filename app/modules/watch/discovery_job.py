"""Populate the existing watch-link table from public provider catalogs."""

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert

from app.core.database import AsyncSessionLocal
from app.modules.admin.models import AdminAuditLog
from app.modules.entities.detail_cache import invalidate_title_detail
from app.modules.entities.models import Entity
from app.modules.watch.discovery import SEARCH, discover_title
from app.modules.watch.models import WatchLink
from app.modules.watch.service import WATCHABLE_TYPES

BATCH_SIZE = 8
REFRESH_AFTER = timedelta(days=30)
RETRY_AFTER = timedelta(hours=12)


async def discover_watch_links() -> int:
    cutoff = datetime.now(timezone.utc) - REFRESH_AFTER
    # Reserve a small batch without holding a DB connection during HTTP calls.
    async with AsyncSessionLocal() as db:
        titles = (await db.execute(
            select(Entity.id, Entity.entity_type, Entity.slug, Entity.title, Entity.attributes)
            .where(
                Entity.entity_type.in_(WATCHABLE_TYPES),
                Entity.attributes["year"].astext.is_not(None),
                or_(Entity.watch_checked_at.is_(None), Entity.watch_checked_at <= cutoff),
            )
            .order_by(Entity.watch_checked_at.asc().nulls_first(), Entity.created_at.desc(), Entity.id)
            .limit(BATCH_SIZE)
            .with_for_update(skip_locked=True)
        )).all()
        claim = datetime.now(timezone.utc) - REFRESH_AFTER + timedelta(hours=1)
        if titles:
            await db.execute(update(Entity).where(Entity.id.in_([title.id for title in titles])).values(
                watch_checked_at=claim, updated_at=Entity.updated_at,
            ))
        await db.commit()

    changed = 0
    unavailable: set[str] = set()
    async with httpx.AsyncClient(
        timeout=8, headers={"Accept": "application/json", "User-Agent": "CinemaGozin catalog lookup/1.0"},
    ) as client:
        for index, (entity_id, kind, slug, title, attrs) in enumerate(titles):
            if index:
                # A title may make two lookups per provider (Persian and original names).
                await asyncio.sleep(0.5)
            matches, failed = await discover_title(client, kind, title, attrs or {}, set(SEARCH) - unavailable)
            unavailable.update(failed)
            now = datetime.now(timezone.utc)
            async with AsyncSessionLocal() as db:
                current_id = (await db.execute(
                    select(Entity.id).where(Entity.id == entity_id, Entity.watch_checked_at == claim).with_for_update()
                )).scalar_one_or_none()
                if current_id is None:
                    continue
                await db.execute(update(Entity).where(Entity.id == entity_id).values(
                    watch_checked_at=now - REFRESH_AFTER + RETRY_AFTER if unavailable else now,
                    updated_at=Entity.updated_at,
                ))
                removed = set((await db.execute(
                    select(AdminAuditLog.before["provider"].astext)
                    .where(AdminAuditLog.action == "watch_link.delete",
                           AdminAuditLog.target_type == "entity", AdminAuditLog.target_id == str(entity_id))
                )).scalars())
                values = [
                    dict(entity_id=entity_id, provider=match.provider, url=match.url,
                         access_type=match.access, source="catalog", verified_at=now)
                    for match in matches if match.provider not in removed
                ]
                if values:
                    statement = insert(WatchLink).values(values)
                    written = (await db.execute(statement.on_conflict_do_update(
                        index_elements=[WatchLink.entity_id, WatchLink.provider],
                        set_=dict(url=statement.excluded.url, access_type=statement.excluded.access_type,
                                  verified_at=now, updated_at=now),
                        where=(WatchLink.source == "catalog") & WatchLink.is_affiliate.is_(False),
                    ).returning(WatchLink.id))).scalars().all()
                else:
                    written = []
                await db.commit()
            if written:
                invalidate_title_detail(kind, slug)
                changed += len(written)
    return changed

"""Insert verified provider links for movies and series by exact IMDb ID.

The provider export is a trusted CSV with columns imdb_id, provider, url and
access_type. The pilot takes the first ten distinct entity UUIDs from a CSV
with an entity_id column, already sorted by GA4 title page views descending.
In GA4 register entity_id as an event-scoped custom dimension and restrict
the report to page_view on /movies/detail and /tv-series/detail.
Only use exports containing verified title-page links from the providers.
Run with --apply to write, or with --all to use the whole provider export.
"""

import argparse
import asyncio
import csv
import re
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.core.database import AsyncSessionLocal
from app.modules.admin.models import AdminAuditLog
from app.modules.entities.models import Entity
from app.modules.watch.models import WatchLink
from app.modules.watch.providers import validate_link
from app.modules.watch.service import WATCHABLE_TYPES


def load_feed(path: Path) -> dict[tuple[str, str], tuple[str, str]]:
    links = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not {"imdb_id", "provider", "url", "access_type"} <= set(reader.fieldnames or []):
            raise ValueError("Expected columns: imdb_id, provider, url, access_type")
        for row in reader:
            imdb_id = (row["imdb_id"] or "").strip()
            provider = (row["provider"] or "").strip()
            access_type = (row["access_type"] or "").strip()
            if not re.fullmatch(r"tt[0-9]{7,}", imdb_id):
                raise ValueError(f"Invalid IMDb ID on CSV line {reader.line_num}")
            value = (validate_link(provider, row["url"], access_type), access_type)
            key = (imdb_id, provider)
            if key in links and links[key] != value:
                raise ValueError(f"Conflicting links for {imdb_id} / {provider}")
            links[key] = value
    return links


def load_pilot(path: Path) -> list[uuid.UUID]:
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if "entity_id" not in (reader.fieldnames or []):
            raise ValueError("Expected a ranked CSV with an entity_id column")
        ids: dict[uuid.UUID, None] = {}
        for row in reader:
            value = (row["entity_id"] or "").strip()
            if value and value not in {"(not set)", "(other)"}:
                ids[uuid.UUID(value)] = None
                if len(ids) == 10:
                    break
    if len(ids) < 10:
        raise ValueError("The pilot needs ten distinct title IDs from the views report")
    return list(ids)


async def sync(feed: dict, pilot: list[uuid.UUID] | None, apply: bool) -> None:
    if not feed:
        raise ValueError("The provider export contains no links")
    imdb = Entity.attributes["imdb_id"].astext
    providers_by_imdb: dict[str, list[str]] = {}
    for imdb_id, provider in feed:
        providers_by_imdb.setdefault(imdb_id, []).append(provider)

    async with AsyncSessionLocal() as db:
        # Find duplicate IMDb IDs across the whole catalog, including outside
        # the pilot, so ambiguous matches never become public links.
        rows = (await db.execute(
            select(Entity.id, Entity.slug, imdb)
            .where(Entity.entity_type.in_(WATCHABLE_TYPES), imdb.in_(providers_by_imdb))
        )).all()
        matches: dict[str, list[tuple[uuid.UUID, str]]] = {}
        for entity_id, slug, imdb_id in rows:
            matches.setdefault(imdb_id, []).append((entity_id, slug))

        wanted = set(pilot) if pilot is not None else None
        candidates = [
            (entries[0][0], entries[0][1], imdb_id, provider)
            for imdb_id, entries in matches.items()
            if len(entries) == 1 and (wanted is None or entries[0][0] in wanted)
            for provider in providers_by_imdb[imdb_id]
        ]
        for entity_id in (wanted or set()) - {row[0] for row in candidates}:
            print(f"No unambiguous verified link for pilot title {entity_id}")

        skipped = 0
        inserted = 0
        for start in range(0, len(candidates), 500):
            batch = candidates[start:start + 500]
            ids = {row[0] for row in batch}
            existing = set((await db.execute(
                select(WatchLink.entity_id, WatchLink.provider).where(WatchLink.entity_id.in_(ids))
            )).tuples().all())
            # A link an admin deleted should not reappear on the next import.
            deleted = set((await db.execute(
                select(AdminAuditLog.target_id, AdminAuditLog.before["provider"].astext).where(
                    AdminAuditLog.action == "watch_link.delete",
                    AdminAuditLog.target_type == "entity",
                    AdminAuditLog.target_id.in_(str(entity_id) for entity_id in ids),
                )
            )).tuples().all())
            values = []
            for entity_id, slug, imdb_id, provider in batch:
                if (entity_id, provider) in existing or (str(entity_id), provider) in deleted:
                    skipped += 1
                    continue
                url, access_type = feed[(imdb_id, provider)]
                if pilot is not None:
                    print(f"{slug} [{imdb_id}] → {provider}")
                values.append(dict(
                    entity_id=entity_id, provider=provider, url=url, access_type=access_type,
                    source="feed", verified_at=datetime.now(timezone.utc),
                ))
            if values and apply:
                result = await db.execute(insert(WatchLink).values(values).on_conflict_do_nothing(
                    index_elements=[WatchLink.entity_id, WatchLink.provider],
                ))
                inserted += result.rowcount
            elif not apply:
                inserted += len(values)

        if apply:
            await db.commit()
        print(f"{'Inserted' if apply else 'Would insert'} {inserted} links; skipped {skipped} existing or deleted links.")
        print(f"Unmatched or ambiguous IMDb IDs: {sum(len(matches.get(key, ())) != 1 for key in providers_by_imdb)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("feed", type=Path)
    scope = parser.add_mutually_exclusive_group(required=True)
    scope.add_argument("--top-titles", type=Path)
    scope.add_argument("--all", action="store_true")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    asyncio.run(sync(load_feed(args.feed), load_pilot(args.top_titles) if args.top_titles else None, args.apply))


if __name__ == "__main__":
    main()

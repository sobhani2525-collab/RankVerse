"""Fill missing TV durations by ID. Dry run by default.

Pass IMDb title.episode.tsv.gz and title.basics.tsv.gz, optionally a TMDb
TV CSV (id, episode_run_time) and TVmaze CSV (imdb_id, average_runtime).
Review the plan before re-running with --apply and --expected-count N.
"""
import argparse
import asyncio
import csv
import gzip
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import text

from app.core.database import AsyncSessionLocal
from app.modules.sync.episode_runtime import typical_minutes, valid_minutes


def read_imdb(episodes, basics, wanted):
    parents = {}
    with gzip.open(episodes, "rb") as stream:
        for line in stream:
            episode, parent, season, number = line.rstrip().split(b"\t")
            if parent in wanted and season.isdigit() and int(season) > 0 and number.isdigit() and int(number) > 0:
                parents[episode] = parent
    series = {}
    lengths = defaultdict(list)
    with gzip.open(basics, "rb") as stream:
        for line in stream:
            key = line[:line.find(b"\t")]
            if key not in parents and key not in wanted:
                continue
            fields = line.rstrip().split(b"\t")
            if len(fields) != 9:
                continue
            if key in wanted:
                series[key.decode()] = [v.decode() for v in (fields[1], fields[2], fields[5], fields[7])]
            elif fields[1] == b"tvEpisode" and fields[7].isdigit() and valid_minutes(int(fields[7])):
                lengths[parents[key].decode()].append(int(fields[7]))
    return series, lengths


def read_minutes(path, key, field):
    if not path:
        return {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return {r[key]: int(r[field]) for r in csv.DictReader(stream)
                if r[key] and r[field].isdigit() and valid_minutes(int(r[field]))}


def resolve(row, series, lengths, tmdb, maze):
    imdb = row["imdb"]
    ref = tmdb.get(row["external_id"]) if row["external_source"] == "tmdb" else None
    kind, _, _, runtime = series.get(imdb, (None, None, None, ""))
    values = lengths.get(imdb, []) if kind in ("tvSeries", "tvMiniSeries") else []
    # Long IMDb miniseries runtimes may describe the entire work.
    listed = int(runtime) if runtime.isdigit() and 0 < int(runtime) <= 90 else None
    if kind not in ("tvSeries", "tvMiniSeries"):
        listed = None
    median = typical_minutes(values)
    # A few providers repeat the entire season length on individual episodes.
    if median and listed and median > 3 * listed:
        median = None
    if median and len(values) >= 3:
        return median, "imdb_episodes", len(values)
    # Some two-part series report the combined runtime in one provider.
    other = ref or maze.get(imdb)
    if kind == "tvMiniSeries" and str(row["episodes"]) == "2" and runtime.isdigit() and other:
        shorter, longer = sorted((int(runtime), other))
        if 0 < shorter <= 120 and abs(2 * shorter - longer) <= 3:
            return shorter, "imdb_series" if shorter == int(runtime) else "tmdb_format" if ref else "tvmaze_average", None
    if listed:
        return listed, "imdb_series", None
    if ref and (kind != "tvMiniSeries" or ref <= 120):
        return ref, "tmdb_format", None
    if imdb and maze.get(imdb) and (kind != "tvMiniSeries" or maze[imdb] <= 120):
        return maze[imdb], "tvmaze_average", None
    if median and (len(values) >= 2 or str(row["episodes"]) == "1"):
        return median, "imdb_episodes", len(values)
    return None


READ = """
SELECT id::text AS id, slug, external_id, external_source, attributes->>'imdb_id' AS imdb,
       attributes->>'number_of_episodes' AS episodes
FROM entities WHERE entity_type='tv_series' AND attributes->>'episode_runtime' IS NULL
ORDER BY id
"""
WRITE = """
UPDATE entities AS e SET attributes = e.attributes || p.patch
FROM jsonb_to_recordset(CAST(:payload AS jsonb)) AS p(id uuid, external_id text, imdb text, patch jsonb)
WHERE e.id = p.id AND e.entity_type='tv_series'
  AND e.external_id IS NOT DISTINCT FROM p.external_id
  AND (e.attributes->>'imdb_id') IS NOT DISTINCT FROM p.imdb
  AND e.attributes->>'episode_runtime' IS NULL
RETURNING e.id
"""


async def main(args):
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(text(READ))).mappings().all()
    wanted = {r["imdb"].encode() for r in rows if r["imdb"]}
    series, lengths = read_imdb(args.episodes, args.basics, wanted)
    tmdb = read_minutes(args.tmdb, "id", "episode_run_time")
    maze = read_minutes(args.tvmaze, "imdb_id", "average_runtime")
    reviewed = read_minutes(args.reviewed, "external_id", "episode_runtime")
    updates = []
    missing = []
    for row in rows:
        result = resolve(row, series, lengths, tmdb, maze)
        if not result and row["external_source"] == "tmdb" and row["external_id"] in reviewed:
            result = reviewed[row["external_id"]], "reviewed", None
        if not result:
            missing.append(row["slug"])
            continue
        minutes, source, samples = result
        patch = {"episode_runtime": minutes, "episode_runtime_source": source}
        if samples:
            patch["episode_runtime_samples"] = samples
        updates.append({**row, "patch": patch})
    print(len(updates), "eligible,", len(missing), "unresolved", Counter(u["patch"]["episode_runtime_source"] for u in updates))
    if args.report:
        args.report.write_text(json.dumps({"updates": updates, "missing": missing}, indent=2), encoding="utf-8")
    if args.apply:
        if len(updates) != args.expected_count:
            raise RuntimeError("Review the dry run and pass the exact --expected-count")
        async with AsyncSessionLocal() as db, db.begin():
            await db.execute(text("SET LOCAL lock_timeout = '4s'"))
            for offset in range(0, len(updates), 250):
                batch = updates[offset:offset + 250]
                written = (await db.execute(text(WRITE), {"payload": json.dumps(batch)})).scalars().all()
                if {str(i) for i in written} != {u["id"] for u in batch}:
                    raise RuntimeError("Catalog changed, rolling back. Repeat the dry run.")
        print("Committed", len(updates))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=Path, required=True)
    parser.add_argument("--basics", type=Path, required=True)
    parser.add_argument("--tmdb", type=Path)
    parser.add_argument("--tvmaze", type=Path)
    parser.add_argument("--reviewed", type=Path, help="Verified CSV with external_id (TMDb) and episode_runtime")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--expected-count", type=int)
    asyncio.run(main(parser.parse_args()))

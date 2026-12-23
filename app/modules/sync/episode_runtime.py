"""Typical episode duration, in whole minutes. Never infer it from a season total."""
from statistics import median, median_low


def valid_minutes(value):
    return type(value) is int and 0 < value <= 600


def typical_minutes(lengths):
    values = [n for n in lengths if valid_minutes(n)]
    return int(median(values) + 0.5) if values else None


def tmdb_runtime(raw: dict) -> dict:
    episodes = (raw.get("season/1") or {}).get("episodes") or []
    lengths = [
        e.get("runtime") for e in episodes
        if e.get("season_number", 1) == 1 and (e.get("episode_number") or 0) > 0
        and valid_minutes(e.get("runtime"))
    ]
    formats = [n for n in (raw.get("episode_run_time") or []) if valid_minutes(n)]
    if len(lengths) >= 3 or (lengths and not formats):
        return {"episode_runtime": typical_minutes(lengths), "episode_runtime_source": "tmdb_season",
                "episode_runtime_samples": len(lengths)}
    if formats:
        # TMDb lists formats, not observations. Prefer a real format on an even split.
        return {"episode_runtime": median_low(formats), "episode_runtime_source": "tmdb_format"}
    return {"episode_runtime": None}

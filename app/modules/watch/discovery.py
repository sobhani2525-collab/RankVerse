"""Discover public title-page links from Iranian streaming catalogs."""

import asyncio
import logging
import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import quote, urlsplit

import httpx

from app.core.exceptions import ValidationError
from app.modules.watch.providers import validate_link

logger = logging.getLogger(__name__)
TRANSLATION = str.maketrans("يك٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "یک01234567890123456789")


@dataclass(frozen=True)
class Candidate:
    provider: str
    url: str
    names: tuple[str | None, ...]
    kind: str | None
    year: str | int | None
    access: str = "unknown"


def normalized(name: str) -> str:
    name = unicodedata.normalize("NFKC", name).casefold().translate(TRANSLATION)
    name = "".join(c for c in name if unicodedata.category(c) != "Mn")
    name = re.sub(r"[^\w]+|_", " ", name).strip()
    return re.sub(r"^(فیلم|سریال) ", "", name)


def years(value: str | int | None) -> set[int]:
    value = str(value).strip().translate(TRANSLATION)
    if not re.fullmatch(r"[0-9]{4}", value):
        return set()
    year = int(value)
    if 1300 <= year < 1500:
        return {year + 621, year + 622}
    return {year} if 1880 <= year <= 2100 else set()


async def filimo(client: httpx.AsyncClient, query: str) -> list[Candidate]:
    url = "https://www.filimo.com/api/fa/v1/movie/movie/list/tagid/1000300/text/" + quote(query, safe="")
    response = await client.get(url)
    response.raise_for_status()
    results = []
    payload = response.json()
    if not isinstance(payload.get("data"), list):
        raise ValueError("Unexpected Filimo catalog response")
    for row in payload.get("included", []):
        if row.get("type") != "movies":
            continue
        item = row["attributes"]
        uid = str(item.get("uid", ""))
        serial = item.get("serial") or {}
        badge = item.get("badge") or {}
        if badge.get("commingsoon") or not re.fullmatch(r"[A-Za-z0-9]+", uid):
            continue
        is_series = serial.get("enable") is True
        if is_series and str(serial.get("parent_id")) != uid:
            continue
        results.append(Candidate(
            "filimo", f"https://www.filimo.com/m/{uid}", (item.get("movie_title"), item.get("movie_title_en")),
            "tv_series" if is_series else "movie", item.get("pro_year"),
            "free" if badge.get("free") is True else "unknown",
        ))
    return results


async def namava(client: httpx.AsyncClient, query: str) -> list[Candidate]:
    response = await client.get("https://www.namava.ir/api/v5.0/search/advance", params={
        "type": "all", "count": 20, "page": 1, "query": query,
    })
    response.raise_for_status()
    results = []
    for group in response.json()["result"]["result_items"]:
        for item in group.get("groups", {}).get("Media", {}).get("items", []):
            if item.get("publishInFuture") or item.get("unknownDatePublish"):
                continue
            kind = {"Movie": "movie", "Series": "tv_series"}.get(item.get("type"))
            url = item.get("url") or ""
            prefix = "series" if kind == "tv_series" else "movie"
            if not kind or not re.match(rf"/{prefix}/[0-9]+(?:-|$)", urlsplit(url).path):
                continue
            access = {"Free": "free", "Subscription": "subscription"}.get(item.get("contentPlayAccessType"), "unknown")
            results.append(Candidate("namava", url, (item.get("name"),), kind, item.get("startProductionYear"), access))
    return results


async def filmnet(client: httpx.AsyncClient, query: str) -> list[Candidate]:
    response = await client.get("https://filmnet.ir/api-v2/video-contents", params={"query": query, "count": 20})
    response.raise_for_status()
    results = []
    for item in response.json()["data"]:
        key = item.get("short_id") or ""
        if item.get("status") != "active" or not re.fullmatch(r"sc[A-Za-z0-9]+", key):
            continue
        kind = {"single_video": "movie", "series": "tv_series"}.get(item.get("type"))
        results.append(Candidate(
            "filmnet", f"https://filmnet.ir/contents/{key}", (item.get("title"), item.get("original_name")),
            kind, item.get("year"),
        ))
    return results


SEARCH = {"filimo": filimo, "namava": namava, "filmnet": filmnet}


async def discover(client: httpx.AsyncClient, provider: str, kind: str,
                   title: str, title_fa: str | None, year: str | int | None) -> Candidate | None:
    target_years = years(year)
    if not target_years:
        return None
    queries = {normalized(name): name for name in (title, title_fa) if name and normalized(name)}
    matches = {}
    for query in queries.values():
        for candidate in await SEARCH[provider](client, query):
            names = {normalized(name) for name in candidate.names if name}
            if candidate.kind != kind or not names.intersection(queries):
                continue
            candidate_years = years(candidate.year)
            if not target_years.intersection(candidate_years):
                continue
            if len(target_years) == len(candidate_years) == 2 and target_years != candidate_years:
                continue
            validate_link(candidate.provider, candidate.url, candidate.access)
            matches[candidate.url] = candidate
    return next(iter(matches.values())) if len(matches) == 1 else None


async def discover_title(client: httpx.AsyncClient, kind: str, title: str,
                         attrs: dict, providers: set[str]) -> tuple[list[Candidate], set[str]]:
    names = sorted(providers)
    results = await asyncio.gather(*(
        discover(client, provider, kind, title, attrs.get("title_fa"), attrs.get("year"))
        for provider in names
    ), return_exceptions=True)
    found = []
    failed: set[str] = set()
    for provider, result in zip(names, results):
        if isinstance(result, (httpx.HTTPError, ValidationError, ValueError, TypeError, KeyError, AttributeError)):
            logger.warning("Watch catalog %s unavailable: %s", provider, type(result).__name__)
            failed.add(provider)
        elif isinstance(result, BaseException):
            raise result
        elif result is not None:
            found.append(result)
    return found, failed

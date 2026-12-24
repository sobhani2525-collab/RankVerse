import httpx
import pytest

from app.modules.watch.discovery import discover, discover_title


@pytest.mark.asyncio
async def test_filmnet_matches_kind_name_and_year_and_skips_ambiguous_results():
    titles = [
        {"short_id": "scGood", "status": "active", "type": "series", "title": "سریال پوست شیر", "year": 1401},
        {"short_id": "scMovie", "status": "active", "type": "single_video", "title": "پوست شیر", "year": 1401},
        {"short_id": "scOtherYear", "status": "active", "type": "series", "title": "پوست شیر", "year": 1390},
        {"short_id": "scInactive", "status": "inactive", "type": "series", "title": "پوست شیر", "year": 1401},
    ]
    transport = httpx.MockTransport(lambda request: httpx.Response(200, json={"data": titles}))
    async with httpx.AsyncClient(transport=transport) as client:
        match = await discover(client, "filmnet", "tv_series", "پوست شیر", None, 2022)
        assert match.url == "https://filmnet.ir/contents/scGood"
        assert match.access == "unknown"
        titles.append({**titles[0], "short_id": "scDuplicate"})
        assert await discover(client, "filmnet", "tv_series", "پوست شیر", None, 2022) is None


@pytest.mark.asyncio
async def test_failed_provider_does_not_prevent_other_matches():
    def handle(request):
        if request.url.host == "www.filimo.com":
            return httpx.Response(429)
        return httpx.Response(200, json={"data": [
            {"short_id": "scGood", "status": "active", "type": "single_video", "original_name": "A Film", "year": 2024},
        ]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        links, failed = await discover_title(client, "movie", "A Film", {"year": 2024}, {"filimo", "filmnet"})
    assert failed == {"filimo"}
    assert [link.provider for link in links] == ["filmnet"]

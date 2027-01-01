from urllib.parse import parse_qs, urlsplit

import pytest
import pytest_asyncio

from app.core.security import create_admin_access_token, hash_password
from app.modules.admin.models import AdminAccount
from app.modules.short_links.urls import campaign_url

ADMIN = "/api/v1/admin/short-links"
PUBLIC = "/api/v1/short-links"


@pytest_asyncio.fixture
async def admin_headers(db_session):
    admin = AdminAccount(email="short@example.com", password_hash=hash_password("Sup3rSecret!1234"))
    db_session.add(admin)
    await db_session.commit()
    return {"Authorization": f"Bearer {create_admin_access_token(str(admin.id))}"}


def test_utm_preserves_existing_params_and_fragment():
    url = campaign_url("/lists/دنیای-تاریک?tag=x&tag=y&utm_source=old#جزئیات",
                       {"utm_source": "bale", "utm_medium": "social", "utm_campaign": "رابرت اگرز"})
    parsed = urlsplit(url)
    assert parsed.netloc == "cinemagozin.ir"
    assert parse_qs(parsed.query) == {
        "tag": ["x", "y"], "utm_source": ["bale"], "utm_medium": ["social"], "utm_campaign": ["رابرت اگرز"],
    }
    assert parsed.fragment and "%" in parsed.path


@pytest.mark.parametrize("url", [
    "//evil.test", "https://evil.test", "https://cinemagozin.ir.evil.test/",
    "https://cinemagozin.ir@evil.test/", "http://cinemagozin.ir/",
    "/%2F%2Fevil.test", "/%5cevil.test", "/foo/../s/x", "/%73/x",
    "/s/a", "/admin/login", "/api/v1/health", "/x%0d%0a",
    "javascript:alert(1)", "/x?tag=%0A",
])
def test_rejects_unsafe_destinations(url):
    with pytest.raises(ValueError):
        campaign_url(url, {})


async def test_admin_permissions_and_lifecycle(client, auth_headers, admin_headers):
    payload = {"destination": "/lists/اگرز?tag=x#top", "code": "eggers-bale",
               "utm_source": "bale", "utm_medium": "social", "utm_campaign": "robert_eggers"}
    assert (await client.get(ADMIN)).status_code == 401
    assert (await client.post(ADMIN + "/preview", json=payload, headers=auth_headers)).status_code in (401, 403)
    assert (await client.post(ADMIN, json=payload, headers=auth_headers)).status_code in (401, 403)
    assert (await client.get(PUBLIC + "/eggers-bale")).status_code == 404

    preview = await client.post(ADMIN + "/preview", json=payload, headers=admin_headers)
    assert preview.status_code == 200
    assert (await client.get(ADMIN, headers=admin_headers)).json()["data"] == []
    created = await client.post(ADMIN, json=payload, headers=admin_headers)
    assert created.status_code == 201, created.text
    data = created.json()["data"]
    assert data["short_url"] == "https://cinemagozin.ir/s/eggers-bale"
    assert data["destination"] == preview.json()["data"]["destination"]
    assert data["click_count"] == 0
    assert (await client.post(ADMIN, json=payload, headers=admin_headers)).status_code == 409
    assert (await client.post(ADMIN, json={**payload, "destination": "//evil.test"}, headers=admin_headers)).status_code == 400

    redirect = await client.get(PUBLIC + "/eggers-bale", follow_redirects=False)
    assert redirect.status_code == 302
    assert redirect.headers["location"] == data["destination"]
    assert redirect.headers["cache-control"] == "no-store"
    listed = (await client.get(ADMIN, headers=admin_headers)).json()["data"][0]
    assert listed["click_count"] == 1
    disabled = await client.patch(ADMIN + "/eggers-bale", json={"is_active": False}, headers=admin_headers)
    assert disabled.status_code == 200
    assert (await client.get(PUBLIC + "/eggers-bale")).status_code == 404
    assert (await client.patch(ADMIN + "/eggers-bale", json={"is_active": True}, headers=admin_headers)).status_code == 200
    assert (await client.get(PUBLIC + "/eggers-bale", follow_redirects=False)).status_code == 302
    listed = (await client.get(ADMIN, headers=admin_headers)).json()["data"][0]
    assert listed["click_count"] == 2


async def test_generated_code(client, admin_headers):
    response = await client.post(ADMIN, json={"destination": "/"}, headers=admin_headers)
    assert response.status_code == 201
    assert len(response.json()["data"]["code"]) == 8

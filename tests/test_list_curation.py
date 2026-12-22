"""
Admin list curation (featured / hidden) and the public discovery quality filter.
Run with: pytest tests/test_list_curation.py
"""
import pytest_asyncio

from app.core.security import create_admin_access_token, hash_password
from app.modules.admin.models import AdminAccount
from app.modules.entities.repository import EntityRepository
from app.modules.lists.models import UserList, UserListItem


async def _make_list(db, owner, title, n_items, slug=None):
    repo = EntityRepository(db)
    lst = UserList(user_id=owner.id, title=title, slug=slug or title.replace(" ", "-").lower())
    db.add(lst)
    await db.flush()
    for i in range(n_items):
        movie = await repo.create_entity(
            entity_type="movie", external_id=None, external_source=None,
            title=f"{lst.slug} movie {i}", slug=f"{lst.slug}-movie-{i}", attributes={},
        )
        db.add(UserListItem(
            list_id=lst.id, entity_id=movie.id, entity_type="movie",
            position=i + 1, added_by_user_id=owner.id,
        ))
    await db.commit()
    return lst


@pytest_asyncio.fixture
async def admin_headers(db_session):
    admin = AdminAccount(email="admin@example.com", password_hash=hash_password("Sup3rSecret!1234"))
    db_session.add(admin)
    await db_session.commit()
    return {"Authorization": f"Bearer {create_admin_access_token(str(admin.id))}"}


async def _slugs(client, path="/api/v1/lists"):
    res = await client.get(path)
    assert res.status_code == 200
    return [i["slug"] for i in res.json()["data"]]


async def test_quality_filter_drops_small_and_short_title_lists(client, db_session, test_user):
    await _make_list(db_session, test_user, "Great Movies", 3)
    await _make_list(db_session, test_user, "Tiny List", 2)
    await _make_list(db_session, test_user, "abc", 5)
    slugs = await _slugs(client)
    assert slugs == ["great-movies"]
    assert set(await _slugs(client, "/api/v1/lists?quality_only=false")) == {"great-movies", "tiny-list", "abc"}


async def test_featured_list_bypasses_quality_bar_and_hidden_list_is_dropped(
    client, db_session, test_user, admin_headers
, monkeypatch):
    monkeypatch.setattr("app.config.settings.cache_enabled", False)
    small = await _make_list(db_session, test_user, "Tiny List", 1)
    big = await _make_list(db_session, test_user, "Big List", 4)

    res = await client.patch(
        f"/api/v1/admin/lists/{small.id}", headers=admin_headers, json={"is_featured": True}
    )
    assert res.status_code == 200
    assert res.json()["data"]["is_featured"] is True
    assert "tiny-list" in await _slugs(client)

    res = await client.patch(
        f"/api/v1/admin/lists/{big.id}", headers=admin_headers, json={"is_hidden_from_discovery": True}
    )
    assert res.status_code == 200
    assert "big-list" not in await _slugs(client)
    # Still opens by direct link, and stays out of the sitemap.
    assert (await client.get("/api/v1/lists/big-list")).status_code == 200
    sitemap = await client.get("/api/v1/sitemap/lists")
    assert "big-list" not in [e["slug"] for e in sitemap.json()["data"]]


async def test_featured_endpoint_order_and_reorder(client, db_session, test_user, admin_headers, monkeypatch):
    # Ordering is under test, not the response cache.
    monkeypatch.setattr("app.config.settings.cache_enabled", False)
    a = await _make_list(db_session, test_user, "List Alpha", 3)
    b = await _make_list(db_session, test_user, "List Bravo", 3)
    for lst in (a, b):
        r = await client.patch(f"/api/v1/admin/lists/{lst.id}", headers=admin_headers, json={"is_featured": True})
        assert r.status_code == 200
    response = await client.get("/api/v1/lists/featured")
    assert response.status_code == 200
    rows = response.json()["data"]
    assert [row["slug"] for row in rows] == ["list-alpha", "list-bravo"]
    assert all(row["featured_at"] and row["owner_username"] == test_user.username for row in rows)

    res = await client.post(
        "/api/v1/admin/lists/featured/reorder", headers=admin_headers, json={"ids": [str(b.id), str(a.id)]}
    )
    assert res.status_code == 200
    assert await _slugs(client, "/api/v1/lists/featured") == ["list-bravo", "list-alpha"]

    # Un-featuring clears order/time and drops it from the endpoint.
    r = await client.patch(f"/api/v1/admin/lists/{b.id}", headers=admin_headers, json={"is_featured": False})
    assert r.json()["data"]["featured_order"] is None
    assert await _slugs(client, "/api/v1/lists/featured") == ["list-alpha"]


async def test_admin_lists_table_filters(client, db_session, test_user, admin_headers):
    await _make_list(db_session, test_user, "Table Small", 1)
    await _make_list(db_session, test_user, "Table Large", 5)
    res = await client.get("/api/v1/admin/lists?min_items=3&q=table", headers=admin_headers)
    assert res.status_code == 200
    rows = res.json()["data"]
    assert [r["slug"] for r in rows] == ["table-large"]
    assert rows[0]["item_count"] == 5 and rows[0]["owner_username"] == "tester"


async def test_admin_endpoints_reject_missing_and_user_tokens(client, db_session, test_user, auth_headers):
    lst = await _make_list(db_session, test_user, "Some List", 3)
    for method, path, body in [
        ("get", "/api/v1/admin/lists", None),
        ("patch", f"/api/v1/admin/lists/{lst.id}", {"is_featured": True}),
        ("post", "/api/v1/admin/lists/featured/reorder", {"ids": []}),
    ]:
        for headers in ({}, auth_headers):
            res = await getattr(client, method)(path, headers=headers, **({"json": body} if body else {}))
            assert res.status_code == 401, (method, path)


async def test_admin_can_delete_list(client, db_session, test_user, admin_headers, auth_headers):
    lst = await _make_list(db_session, test_user, "Junk List", 1)
    assert (await client.delete(f"/api/v1/admin/lists/{lst.id}", headers=auth_headers)).status_code == 401
    assert (await client.delete(f"/api/v1/admin/lists/{lst.id}", headers=admin_headers)).status_code == 200
    assert (await client.get("/api/v1/lists/junk-list")).status_code == 404


async def test_admin_item_control(client, db_session, test_user, admin_headers):
    lst = await _make_list(db_session, test_user, "Item Control", 3)
    base = f"/api/v1/admin/lists/{lst.id}/items"
    items = (await client.get(base, headers=admin_headers)).json()["data"]
    ids = [i["id"] for i in items]
    assert len(ids) == 3

    res = await client.put(f"{base}/reorder", headers=admin_headers, json={"item_ids": ids[::-1]})
    assert [i["id"] for i in res.json()["data"]] == ids[::-1]
    bad = await client.put(f"{base}/reorder", headers=admin_headers, json={"item_ids": ids[:2]})
    assert bad.status_code == 400

    res = await client.delete(f"{base}/{ids[0]}", headers=admin_headers)
    assert res.status_code == 200 and len(res.json()["data"]) == 2
    assert (await client.get(base)).status_code == 401


async def test_admin_can_edit_and_clear_a_public_item_note(client, db_session, test_user, admin_headers):
    lst = await _make_list(db_session, test_user, "Featured Notes", 1)
    base = f"/api/v1/admin/lists/{lst.id}"
    items = (await client.get(f"{base}/items", headers=admin_headers)).json()["data"]
    path = f"{base}/items/{items[0]['id']}/note"
    assert (await client.patch(path, json={"note": "A note"})).status_code == 401
    saved = await client.patch(path, headers=admin_headers, json={"note": "  Why this film fits.  "})
    assert saved.status_code == 200
    assert saved.json()["data"]["note"] == "Why this film fits."

    public = (await client.get(f"/api/v1/lists/{lst.slug}")).json()["data"]
    assert public["items"][0]["note"] == "Why this film fits."

    cleared = await client.patch(path, headers=admin_headers, json={"note": ""})
    assert cleared.status_code == 200
    public = (await client.get(f"/api/v1/lists/{lst.slug}")).json()["data"]
    assert public["items"][0]["note"] is None


async def test_discover_search_matches_title_and_description_with_persian_folding(client, db_session, test_user):
    nolan = await _make_list(db_session, test_user, "Nolan Best", 3, slug="nolan-best")
    await _make_list(db_session, test_user, "Comedy Night", 3, slug="comedy-night")
    persian = await _make_list(db_session, test_user, "برترین‌های نولان", 3, slug="persian-nolan")
    nolan.description = "Mind-bending films"
    persian.description = "ياد آن روزها"  # Arabic yeh in the stored text
    await db_session.commit()

    base = "/api/v1/lists?quality_only=false&q="
    assert set(await _slugs(client, base + "nolan")) == {"nolan-best"}
    assert set(await _slugs(client, base + "NOLAN")) == {"nolan-best"}  # case-insensitive
    assert set(await _slugs(client, base + "mind-bending")) == {"nolan-best"}  # description
    assert set(await _slugs(client, base + "برترین های")) == {"persian-nolan"}  # ZWNJ typed as a space
    assert set(await _slugs(client, base + "یاد")) == {"persian-nolan"}  # Persian yeh finds Arabic yeh
    assert await _slugs(client, base + "zzz-nothing") == []
    # A literal % or _ in the query is not a wildcard.
    assert await _slugs(client, base + "%25") == []


async def test_capacity_preserves_legacy_items_and_admin_can_raise_it(
    client, db_session, test_user, auth_headers, admin_headers,
):
    lst = await _make_list(db_session, test_user, "Large list", 151)
    url = f"/api/v1/lists/{lst.slug}"
    admin_url = f"/api/v1/admin/lists/{lst.id}"
    entity = await EntityRepository(db_session).create_entity(
        entity_type="movie", external_id=None, external_source=None,
        title="Extra", slug="extra", attributes={},
    )
    await db_session.commit()
    payload = {"entity_id": str(entity.id)}
    assert (await client.post(url + "/items", headers=auth_headers, json=payload)).status_code == 400
    data = (await client.get(url, headers=auth_headers)).json()["data"]
    assert data["item_limit"] == 150
    assert len(data["items"]) == 151
    invalid = await client.patch(admin_url, headers=admin_headers, json={"item_limit": 149})
    assert invalid.status_code in (400, 422)
    raised = await client.patch(admin_url, headers=admin_headers, json={"item_limit": 152})
    assert raised.json()["data"]["item_limit"] == 152
    assert (await client.post(url + "/items", headers=auth_headers, json=payload)).status_code == 200


async def test_list_pages_preserve_graph_and_order(client, db_session, test_user, auth_headers):
    lst = await _make_list(db_session, test_user, "Paged list", 25)
    url = f"/api/v1/lists/{lst.slug}"
    full = (await client.get(url, headers=auth_headers)).json()["data"]
    pages = [(await client.get(url, params={"item_offset": offset}, headers=auth_headers)).json()["data"]
             for offset in (0, 12, 24)]
    assert [len(page["items"]) for page in pages] == [12, 12, 1]
    assert all(page["item_count"] == 25 for page in pages)
    assert pages[0]["dna"] == full["dna"]
    for field in ("items", "edges"):
        assert [entry for page in pages for entry in page[field]] == full[field]

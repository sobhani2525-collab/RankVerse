import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.exceptions import RankVerseError, rankverse_exception_handler
from app.modules.users import messaging as mail
from app.modules.admin.models import AdminAccount


@pytest.mark.asyncio
async def test_private_and_support_mail(monkeypatch):
    pytest.importorskip("aiosqlite")
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        for model in (mail.User, AdminAccount, mail.M, mail.MessageBlock):
            await conn.run_sync(model.__table__.create)

    async def noop(*args):
        pass

    monkeypatch.setattr(mail, "enforce", noop)
    monkeypatch.setattr(mail, "ensure_email_verified", lambda user: None)
    app = FastAPI()
    app.add_exception_handler(RankVerseError, rankverse_exception_handler)
    app.include_router(mail.user_mail)
    app.include_router(mail.mailbox(True))
    async with AsyncSession(engine, expire_on_commit=False) as db:
        a, b, c = [mail.User(username=n, email=n, hashed_password="x") for n in "abc"]
        admin = AdminAccount(email="support", password_hash="x")
        db.add_all([a, b, c, admin])
        await db.commit()
        actor = a
        app.dependency_overrides[mail.get_current_user] = lambda: actor
        app.dependency_overrides[mail.get_current_admin] = lambda: admin
        app.dependency_overrides[mail.get_db] = lambda: db
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            pa, pb = "/mail/"+str(a.id), "/mail/"+str(b.id)
            letter = {"body": "hello"}
            assert (await client.post(pa, json=letter)).status_code == 400
            assert (await client.post(pb, json={"body":" "})).status_code == 422
            assert (await client.post(pb, json=letter)).status_code == 200
            assert (await client.get("/admin/mail")).json()["data"] == []
            actor = c
            assert (await client.get(pa)).json()["data"]["items"] == []
            actor = b
            assert (await client.get("/mail")).json()["data"][0]["unread"] == 1
            await client.post(pa+"/read?through=1")
            assert (await client.get("/mail/unread")).json()["data"] == 0
            await client.post(pa+"/block?enabled=true")
            actor = a
            assert (await client.post(pb, json=letter)).status_code == 403
            assert (await client.post("/admin"+pa, json=letter)).status_code == 200
            assert (await client.get("/mail/support")).json()["data"]["items"][0]["body"] == "hello"
            assert (await client.post("/mail/support", json=letter)).status_code == 200
            assert len((await client.get("/admin"+pa)).json()["data"]["items"]) == 2
    await engine.dispose()

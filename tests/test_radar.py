from datetime import date
from uuid import UUID

import pytest
from pydantic import ValidationError

from app.modules.radar import Config, Pick, select_movies

TODAY = date(2026, 6, 15)
IDS = [UUID(int=i) for i in range(1, 41)]
MOVIES = {key: {"id": key} for key in IDS}


def selected(config, pools):
    return [movie["id"] for movie in select_movies(config, MOVIES, pools, TODAY)]


def test_mix_and_refill_without_duplicates():
    pools = [IDS[:10], IDS[3:16], IDS[16:25]]
    assert selected(Config(), pools) == IDS[:9] + IDS[16:19]
    assert selected(Config(), [[], [], [], IDS]) == IDS[:12]


def test_pins_expire_after_final_day_and_do_not_return_as_automatic_picks():
    picks = [
        Pick(id=IDS[22], ends_on=TODAY),
        Pick(id=IDS[2], ends_on=date(2026, 6, 14)),
        Pick(id=UUID(int=99)),
        Pick(id=IDS[21]),
    ]
    assert selected(Config(picks=picks), [IDS]) == [IDS[22], IDS[21], *IDS[:2], *IDS[3:11]]
    assert selected(Config(mode="manual", picks=picks), [IDS]) == [IDS[22], IDS[21]]
    assert selected(Config(mode="manual"), [IDS]) == []


@pytest.mark.parametrize("ids", [IDS[:13], [IDS[2], IDS[2]]])
def test_invalid_selections(ids):
    with pytest.raises(ValidationError):
        Config(picks=[Pick(id=key) for key in ids])


async def test_editing_requires_admin_and_persists_order(client, db_session, auth_headers):
    from app.core.security import create_admin_access_token
    from app.modules.admin.models import AdminAccount
    from app.modules.entities.models import Entity

    url = "/api/v1/admin/radar"
    assert (await client.get(url)).status_code == 401
    assert (await client.put(url, headers=auth_headers, json={"mode": "manual"})).status_code == 401
    admin = AdminAccount(email="editor@example.org", password_hash="unused")
    films = [
        Entity(entity_type="movie", title=f"Movie {i}", slug=f"film-{i}",
               attributes={"poster_path": "/poster.jpg"} if i else {})
        for i in range(3)
    ]
    db_session.add_all([admin, *films])
    await db_session.commit()
    headers = {"Authorization": f"Bearer {create_admin_access_token(str(admin.id))}"}
    picks = [{"id": str(film.id), "ends_on": None} for film in reversed(films)]
    data = {"mode": "manual", "picks": picks}
    assert (await client.put(url, headers=headers, json=data)).status_code == 422
    picks.pop()
    assert (await client.put(url, headers=headers, json=data)).status_code == 200
    assert (await client.get(url, headers=headers)).json()["data"]["picks"] == picks
    public = (await client.get("/api/v1/radar")).json()["data"]
    assert [film["id"] for film in public] == [pick["id"] for pick in picks]

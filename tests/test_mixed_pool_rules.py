"""Pure guards: mixed film/TV is a pool only and never alters the Elo ladder."""
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from app.core.exceptions import RankVerseError
from app.modules.battles import bracket, pool, tournament_manage, tournament_service


def test_six_is_a_pool_size_not_an_elimination_size():
    for kind in ("movie", "tv_series", "mixed"):
        tournament_manage.validate_structure("pool", kind, 6)
    assert 6 not in bracket.BRACKET_SIZES
    with pytest.raises(ValueError):
        bracket.total_rounds(6)
    with pytest.raises(RankVerseError):
        tournament_manage.validate_structure("tournament", "movie", 6)
    with pytest.raises(RankVerseError):
        tournament_manage.validate_structure("tournament", "mixed", 4)


def test_mixed_only_accepts_movie_and_tv_series():
    film, series, person = [SimpleNamespace(entity_type=k) for k in ("movie", "tv_series", "person")]
    tournament_service.validate_entities_compatible([film, series], "mixed")
    with pytest.raises(RankVerseError):
        tournament_service.validate_entities_compatible([film, person], "mixed")
    with pytest.raises(RankVerseError):
        tournament_service.validate_entities_compatible([film, series], "movie")


async def test_mixed_pool_skips_entire_global_score_path():
    db = AsyncMock()
    await pool._apply_score(db, SimpleNamespace(entity_type="mixed"), object(), object())
    assert not db.mock_calls

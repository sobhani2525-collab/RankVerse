"""Seed the verified foreign-catalog watch-link pilot."""
from alembic import op
from sqlalchemy import text

revision = "d63bc90e17a2"
down_revision = "a6c71db48f20"

# Public title pages checked on 2026-12-24. Use stable catalog slugs so
# installations with regenerated entity IDs can still apply the seed.
LINKS = (
    ("nobody-2021", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/nobody/", "cc7b2af8-99fe-58d6-a74a-d19c0a0d38d0"),
    ("nobody-2021", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10028469", "ce1e25a9-73a6-501e-abed-e4683fe2a070"),
    ("inception-2010", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/inception/", "37d61ac5-fe2e-592b-8388-fa24ea118f31"),
    ("inception-2010", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10051396", "fcef1f31-ef80-500a-be38-dbd8fecd2351"),
    ("interstellar-2014", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/interstellar/", "0b374d26-c15f-5b98-b012-f22a83e75295"),
    ("interstellar-2014", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10051394", "6c8021c5-f61c-5b67-b083-ae3ff4000847"),
    ("se7en-1995", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/se7en/", "de7e062b-5923-5ce4-9f9e-760539bc0b4d"),
    ("se7en-1995", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10018618", "ac342a79-cfb6-5627-a987-0be337d84cb7"),
    ("zodiac-2007", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/zodiac/", "09c8f13d-d58e-5ad8-9355-726aad9a5020"),
    ("zodiac-2007", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10013383", "9d58a8d3-9d94-576e-8b58-a8decc60f013"),
    ("batman-begins-2005", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/batman-begins/", "0489cfa2-0afa-514f-bfaa-ea2337aeb99f"),
    ("batman-begins-2005", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10051445", "2feba490-846e-5b0d-978d-563b0b02d434"),
    ("the-dark-knight-2008", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/the-dark-knight/", "9085c518-f6a2-590a-810e-3d806f17abfc"),
    ("the-dark-knight-2008", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10051391", "24ec3884-9300-5444-be7a-f517cc7450f6"),
    ("the-shining-1980", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/the-shining/", "7dce98c9-934c-5f06-8099-ee645ea53f46"),
    ("the-shining-1980", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10009279", "544e5368-04d8-572c-93fa-21fe31eb2ee1"),
    ("the-mauritanian-2021", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/the-mauritanian/", "95b65cd9-8ad7-5572-a882-7fe22130e204"),
    ("the-mauritanian-2021", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10056626", "91e0ab1d-2b05-588d-8b6d-2e24630a2f9b"),
    ("moneyball-2011", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/moneyball/", "85431b23-ffba-5f68-89f0-1ca2da987799"),
    ("moneyball-2011", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10018573", "2c337817-f7d2-5cf2-92bd-f1945961c93d"),
    ("a-working-man-2025", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/a-working-man/", "fdc26dc6-f6a9-5e58-9a3e-b701bdafb2c3"),
    ("a-working-man-2025", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10079202", "3af6970a-efe1-5a0c-ade6-4bec74f3a7b7"),
    ("fight-or-flight-2025", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/fight-or-flight/", "67723899-f5c8-562e-b54d-08bb089e1f98"),
    ("fight-or-flight-2025", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10082991", "5bff8fea-1e25-57a4-b9bc-db23c542571a"),
    ("fight-club-1999", "movie", "nmedia",
     "https://nmedia.ir/foreign-movies/fight-club/", "e7914ed1-f57d-5ae6-95b1-376ad5c2fff1"),
    ("shutter-island-2010", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10043021", "fffee8a3-987a-5015-aa13-32372ce40a97"),
    ("prisoners-2013", "movie", "tamashakhoneh",
     "https://tmk.ir/movies/10000158", "4bac7f56-b72f-522c-8361-387fd525c894"),
    ("chernobyl-2019", "tv_series", "tamashakhoneh",
     "https://tmk.ir/series/100070", "25ce368a-d5a8-5a46-a7c5-fb2be010d909"),
    ("dark-2017", "tv_series", "tamashakhoneh",
     "https://tmk.ir/series/100124", "f47f3c4f-56d1-52fc-875f-965145d34c16"),
    ("the-last-of-us-2023", "tv_series", "tamashakhoneh",
     "https://tmk.ir/series/101383", "0569f80e-0137-5e67-81c9-2bf3db9ceead"),
    ("breaking-bad-2008", "tv_series", "tamashakhoneh",
     "https://tmk.ir/series/100840", "e9c733c7-f543-5c5d-90fa-4dd115b79729"),
    ("severance-2022", "tv_series", "tamashakhoneh",
     "https://tmk.ir/series/101222", "d50e3a08-d9d8-5619-b646-7104e4138114"),
)


def upgrade():
    statement = text("""
        INSERT INTO watch_links (id, entity_id, provider, url, access_type, source, verified_at)
        SELECT CAST(:link_id AS uuid), e.id, :provider, :url, 'unknown', 'foreign_pilot',
               TIMESTAMPTZ '2026-12-24 00:00:00+00'
        FROM entities AS e
        WHERE e.slug = :slug AND e.entity_type = :kind
          AND NOT EXISTS (
            SELECT 1 FROM admin_audit_logs AS a
            WHERE a.target_type = 'entity' AND a.target_id = CAST(e.id AS text)
              AND a.action = 'watch_link.delete' AND a.before->>'provider' = :provider
          )
        ON CONFLICT DO NOTHING
    """)
    for slug, kind, provider, url, link_id in LINKS:
        op.execute(statement.bindparams(slug=slug, kind=kind, provider=provider, url=url, link_id=link_id))


def downgrade():
    statement = text("""
        DELETE FROM watch_links WHERE id = CAST(:link_id AS uuid) AND source = 'foreign_pilot'
    """)
    for _, _, _, _, link_id in LINKS:
        op.execute(statement.bindparams(link_id=link_id))

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    environment: str = "development"

    database_url: str
    # Optional; see app.core.database.make_bulk_sessionmaker.
    bulk_database_url: str = ""
    redis_url: str = "redis://localhost:6379/0"

    # Connection pool of ONE backend process. The Liara Postgres allows 100
    # connections for ALL clients (this API, local dev servers, scripts); a
    # cold title page fans out to several at once (one per ranking group), so
    # 5 + 5 ran dry under a handful of concurrent visitors. Stay well under
    # the server cap and fail fast, instead of hanging a request for 30s,
    # when the pool is exhausted.
    db_pool_size: int = 10
    db_max_overflow: int = 10
    db_pool_timeout: int = 15  # seconds to wait for a free connection
    db_statement_timeout_ms: int = 20000  # cancel a runaway query instead of holding its connection
    db_pool_recycle: int = 300  # drop connections the pooler may have closed

    # Google Sign-In (OAuth client ID of type Web application); empty = the
    # feature is off. The same ID goes to the frontend as NEXT_PUBLIC_GOOGLE_CLIENT_ID.
    google_client_id: str = ""

    jwt_secret: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    refresh_token_expire_days: int = 30
    admin_access_token_expire_minutes: int = 30
    password_reset_token_expire_minutes: int = 30
    email_verification_token_expire_hours: int = 48

    # Used to build the link inside a password-reset email. No transactional
    # email provider is wired up yet (see UserService.request_password_reset)
    # -- override via env for whichever origin should receive the click.
    frontend_base_url: str = "http://localhost:3000"

    # Browser origins allowed to call the API (comma-separated). frontend_base_url
    # is always allowed too, so setting FRONTEND_BASE_URL for the real domain is
    # enough; list extras here (e.g. a staging origin).
    cors_origins: str = (
        "https://cinemagozin.ir,https://www.cinemagozin.ir,"
        "https://cinemagozinbk.ir,https://www.cinemagozinbk.ir,"
        "http://localhost:3000"
    )

    # Transactional email (see app/core/email.py). "log" only logs messages.
    email_provider: str = "log"  # "log" | "smtp"
    # Posting comments and publishing lists needs a confirmed email -- but only
    # while real email is configured (otherwise nobody could ever confirm).
    require_verified_email: bool = True
    email_from: str = ""
    email_from_name: str = "سینماگزین"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_starttls: bool = True  # STARTTLS on the (usually 587) connection
    smtp_use_ssl: bool = False  # implicit TLS (usually 465); overrides STARTTLS
    # Local dev only: return reset/verify links in API responses (see
    # app.core.email.dev_auth_links_enabled). Off unless explicitly set, so a
    # missing ENVIRONMENT or a broken email config can't expose them.
    dev_auth_links: bool = False

    tmdb_api_key: str = ""
    tmdb_base_url: str = "https://api.themoviedb.org/3"
    # TMDb credits TV directing per episode, so a long-running show can have
    # dozens of one-off episode directors. Only people who directed at least
    # this share of a series' episodes get a directed_by edge (see
    # normalizer.select_tv_directors); if nobody clears it, the single
    # most-prolific director is kept so the series isn't left without one.
    tv_director_min_episode_ratio: float = 0.2

    internal_api_key: str = ""

    # Swagger UI (/docs, /redoc) and /openapi.json. Off unless explicitly
    # enabled (local .env), so production never lists the internal and admin
    # endpoints even if ENVIRONMENT isn't set there.
    api_docs_enabled: bool = False

    # Error reporting (see app/main.py). Empty DSN = disabled.
    sentry_dsn: str = ""
    sentry_environment: str = ""  # defaults to ENVIRONMENT
    sentry_traces_sample_rate: float = 0.0

    # Used only by scripts/translate_overviews.py (machine-translating
    # English TMDb overviews to Persian). Empty falls back to the SDK's own
    # credential resolution (ANTHROPIC_API_KEY env var, `ant auth login`).
    anthropic_api_key: str = ""
    overview_translation_model: str = "claude-haiku-4-5"
    # Titles originally in an Asian, Arabic or Turkish language (see
    # sync/translation.LOW_PRIORITY_LANGUAGES) are only machine-translated
    # when TMDb has at least this many votes for them, i.e. they are well known.
    overview_translation_min_votes_asian: int = 3000
    # People whose English biography is machine-translated (scripts/
    # translate_biographies.py) must have at least this many credited titles
    # (person_stats.works); lesser-known people keep the English biography.
    biography_translation_min_works: int = 5
    # scripts/translate_biographies_direct.py: synchronous calls through an
    # Anthropic-compatible gateway (no Message Batches). Empty model/base URL
    # fall back to overview_translation_model / the SDK default.
    anthropic_base_url: str = ""
    biography_translation_model: str = ""
    # Room for a reasoning model's hidden thinking plus the Persian text.
    biography_translation_max_tokens: int = 16000
    # scripts/translate_titles_direct.py: machine Persian titles are made only
    # for movies/series with at least this many TMDb votes.
    title_translation_min_votes: int = 1000

    # NOTE on the 1-5 rating scale (migrated from 1-10, see
    # alembic/versions/*_rescale_user_ratings_to_five_stars.py): every
    # constant below that is a *count* threshold (how many votes/samples
    # before we trust the data) is intentionally left unchanged by that
    # migration. ranking_min_votes/taste_dimension_confidence_k/
    # taste_snapshot_confidence_k/list_item_score_k all gate the Bayesian
    # v/(v+k) shrinkage on the NUMBER of ratings collected, not on the
    # numeric range those ratings fall in -- 50 votes still means "50
    # votes' worth of evidence" whether each vote is worth 1-10 or 1-5, so
    # there is no statistical reason to retune them for the new scale.
    # The one constant that DOES need rescaling is taste_anchor_min_rating
    # below, because it's a literal cutoff expressed in raw rating units
    # (score >= N), not a sample count.
    ranking_min_votes: int = 50
    # Public discovery quality bar (/lists, home "latest lists"): a list needs
    # at least this many items and a title of this length to show up unless an
    # admin featured it. See ListRepository.discover(quality_only=True).
    list_discovery_min_items: int = 3
    list_discovery_min_title_length: int = 5
    ranking_user_weight: float = 0.7
    ranking_external_weight: float = 0.3
    # External (IMDb/TMDb) score shrinkage: like ranking_min_votes, but toward
    # the catalog-wide mean rating so a 10.0 from 1-2 voters can't outrank
    # a well-established title. TMDb has far fewer voters than IMDb.
    ranking_external_prior: float = 6.5
    ranking_imdb_min_votes: int = 5000
    ranking_tmdb_min_votes: int = 200
    ranking_group_min_size: int = 5
    # Battle results' pull on the ranking score (see RankingService): the
    # most points a battle record can add to or remove from an entity's
    # score, and the battles played before half of that weight applies.
    ranking_battle_weight: float = 0.5
    ranking_battle_min_matches: int = 20

    # Taste DNA genre scoring (see TasteDimensionComputer in
    # app/modules/taste/compute.py). A genre's score blends two separate
    # signals: how much the user *prefers* it (ratings relative to their own
    # average, battle win rate, ♥) -- taste_dimension_rating_weight -- and
    # how much more often they *choose* it than the platform's users do
    # (lift over the platform/catalog base rate) --
    # taste_dimension_engagement_weight. The confidence shrinkage is the
    # same v/(v+k) family as ranking_min_votes above, applied to one user's
    # per-genre signal count.
    taste_dimension_confidence_k: int = 10
    taste_dimension_rating_weight: float = 0.7
    taste_dimension_engagement_weight: float = 0.3
    taste_dimension_confidence_threshold: float = 0.35

    # A ♥ favorite (UserFavorite) on a title the user hasn't rated counts as
    # a pseudo-rating of at least this many stars -- and always at least
    # half a star above the user's own average, so a generous rater's ♥
    # never reads as "below average". An entity the user has explicitly
    # rated always uses that rating instead, never both.
    taste_favorite_rating_equivalent: int = 4

    # How much one battle vote (PairVote) weighs in a genre's preference
    # relative to one explicit rating. A battle feeds the genre's win rate
    # (winner's genres win, loser's genres lose) instead of a pseudo-rating,
    # so it never gets compared against the user's rating average.
    taste_battle_signal_weight: float = 0.5

    # Taste DNA anchor scoring (see TasteAnchorComputer in the same file).
    # taste_anchor_min_rating is expressed in raw UserRating.score units
    # (RATING_SCALE_MIN..RATING_SCALE_MAX in taste/compute.py), so it was
    # rescaled from 8 (out of the old 1-10 range) to 4 (out of the current
    # 1-5 range) via the same round-half-up rule the data migration uses,
    # to keep "counts as a taste anchor" meaning the same relative bar
    # (roughly the top two rating values) on the new scale.
    taste_anchor_min_rating: int = 4
    taste_anchor_rating_weight: float = 0.6
    taste_anchor_centrality_weight: float = 0.4
    taste_anchor_max_count: int = 6

    # Taste DNA snapshot scoring (see TasteSnapshotComputer in the same file).
    taste_snapshot_confidence_k: int = 15
    taste_snapshot_dimension_weight: float = 0.5
    taste_snapshot_vote_weight: float = 0.5
    taste_snapshot_label_dimension_count: int = 2

    # Taste DNA contribution scoring (see ContributionStatsComputer in the
    # same file). A battle vote and a written comment take more deliberate
    # effort than a single rating tap, hence the higher weights. A ♥
    # favorite is a single tap with even less deliberation than a rating
    # (no score to choose), hence the lowest weight of the four.
    taste_contribution_vote_weight: float = 1.0
    taste_contribution_battle_weight: float = 2.0
    taste_contribution_comment_weight: float = 3.0
    taste_contribution_favorite_weight: float = 0.5

    # Predicted picks (see PredictedPicksService in
    # app/modules/taste/predicted_picks.py): how much a candidate's match
    # score favors "fits your taste dimensions" vs. "is just good".
    # Should sum to 1.0.
    taste_predicted_picks_dimension_weight: float = 0.85
    taste_predicted_picks_ranking_weight: float = 0.15

    # Community-ordered list item scoring (see app/modules/lists/scoring.py):
    # a Bayesian-average shrinkage of the like/dislike ratio toward a global
    # prior, same v/(v+k) family as ranking_min_votes above. K is how many
    # votes it takes for an item's own ratio to outweigh the prior.
    list_item_score_k: float = 5.0
    list_item_score_global_avg: float = 0.5
    # A list counts as "active" once this many distinct users have taken
    # part (see ListRepository.count_contributors).
    list_active_min_contributors: int = 3

    # Smart graph-based list-item suggestions (see
    # ListService.get_smart_suggestions): a real-time aggregate over the
    # existing relationships graph for a list's current items, not the
    # heavier batch recommendation engine. min_shared_items is how many of
    # the list's items must share a (relation_type, target) edge before it
    # counts as a signal; relation_priority (comma-separated, most
    # important first) picks which relation wins when several qualify --
    # e.g. a shared director outranks a shared genre even if more items
    # share the genre, since genre overlap is common and a weak signal by
    # comparison. shared_count only breaks ties within the same priority.
    list_suggestion_min_shared_items: int = 2
    list_suggestion_limit: int = 6
    list_suggestion_relation_priority: str = (
        "directed_by,creator,has_genre,acted_in,performed_by,part_of,aired_on,similar_to"
    )

    # List detail "constellation" (see app/modules/lists/graph.py): why two
    # consecutive list items are connected. edge_priority is the order the
    # kinds are tried in (comma-separated from director,actor,genre; the
    # first one that matches wins). cast_depth is how many top-billed actors
    # per title count as that title's cast (sync stores the top 5).
    # Hubs are people appearing in >= hub_min_items items, top hub_limit.
    list_graph_edge_priority: str = "director,actor,genre"
    list_graph_cast_depth: int = 3
    list_graph_max_genres_per_edge: int = 2
    list_graph_hub_limit: int = 3
    list_graph_hub_min_items: int = 2
    # Add-item graph suggestions: how many entities linked to the list's
    # people to consider before keeping the director/lead-actor matches.
    list_candidate_pool_size: int = 300
    # Related lists (ListService.get_related_lists): how many to return.
    list_related_limit: int = 6

    # Daily battle (see app/modules/daily_battle): the auto-picked pair comes
    # from the top `pool_size` movies by score, with Elo ratings within
    # `elo_window` of each other (widened step by step when nothing fits) and
    # neither movie featured in the last `no_repeat_days` days. A guest (no
    # account) may cast at most `guest_ip_limit` votes per IP per day.
    daily_battle_pool_size: int = 400
    daily_battle_elo_window: int = 150
    daily_battle_no_repeat_days: int = 60
    daily_battle_guest_ip_limit: int = 20

    # Tournament battles (see app/modules/battles/tournament_*.py). Limits on
    # user-made brackets, and how a user battle weighs on the ranking score
    # compared with an official one (wired in with the score phase).
    # 0 = no limit (switched off for now; set e.g. 5 / 3 to enforce)
    battle_max_active_per_user: int = 0
    battle_max_new_per_day: int = 0
    battle_title_min_length: int = 3
    battle_title_max_length: int = 100
    battle_user_weight: float = 0.25
    battle_min_voters_for_score: int = 5
    battle_max_elo_effect: float = 24.0  # most Elo points one battle may move one entity in total

    # In-process response cache (app/core/cache.py); TTLs in seconds.
    cache_enabled: bool = True
    cache_ttl_hero_pool: int = 600
    cache_ttl_featured: int = 300
    cache_ttl_lists: int = 300  # movie/tv lists, rankings, genres, highlights
    cache_ttl_people: int = 900
    cache_ttl_title_detail: int = 300  # GET /movies/{slug}, /tv-series/{slug}
    cache_ttl_sitemap: int = 86400
    cache_ttl_group_scores: int = 900  # per-group score lists behind the ranking highlights
    cache_ttl_similar: int = 3600  # top same-genre titles per genre set (the /related fallback)
    cache_ttl_daily_battle: int = 120  # today's pair + yesterday's result (per-viewer parts are never cached)
    cache_ttl_guest_battle: int = 600  # guest battle pools reused from a small rotating set
    guest_battle_pool_slots: int = 6
    # Create today's daily battle ahead of the first visitor (see daily_battle/precreate.py).
    daily_battle_precreate: bool = True
    cache_ttl_discover: int = 60  # GET /lists (new lists should show up quickly)
    # Rankings are served stale for up to this long past their TTL while one
    # background load refreshes them, so no visitor waits on a cold query.
    cache_stale_seconds: int = 3600
    # Background rebuild of the person_stats table (people ranking); 0 disables.
    person_stats_refresh_hours: int = 12
    # In-app housekeeping loop (app/core/periodic.py): tournament round
    # deadlines, notification and admin-alert cleanup.
    periodic_jobs_enabled: bool = True

    watch_discovery_enabled: bool = False

    # Daily auto-created list (app/modules/auto_lists): when enabled, the
    # periodic loop creates `auto_lists_per_day` public list(s) per Tehran day
    # under the account with this email, at a date-dependent hour.
    auto_lists_enabled: bool = False
    auto_lists_user_email: str = "cinemagozin@gmail.com"
    # Comma-separated emails; each day's lists/battles pick one of them at
    # random. Empty = just auto_lists_user_email.
    auto_lists_user_emails: str = ""
    auto_lists_per_day: int = 1
    # Daily auto battles ("winner stays" pools, same accounts as the lists).
    auto_battles_enabled: bool = False
    auto_battles_per_day: int = 3
    # Chance (0..1) that an auto list/battle is limited to Iranian titles / people
    # of Iranian titles (the catalog is mostly foreign, so this evens the mix).
    auto_persian_share: float = 0.5
    # Chance (0..1) of a curated conceptual theme ("unexpected endings", "time travel"...).
    auto_concept_share: float = 0.3
    # Chance (0..1) of a "cinema couple" movie theme (two actors, or director + actor).
    auto_duo_share: float = 0.2
    # Only curated concepts and cinema couples (ignores the shares above); false = the full mix.
    auto_curated_only: bool = True

    # --- In-app notifications (app/modules/notifications) ---
    notif_like_cooldown_seconds: int = 60  # like/unlike/like again inside this window notifies once
    notif_retention_days: int = 30  # read notifications older than this are purged by the cleanup job
    notif_page_size: int = 20
    notif_page_size_max: int = 50
    notif_dropdown_size: int = 10
    notif_payload_text_max: int = 100  # comment snippet length kept in payload (keeps rows small)

    # --- Admin operational alerts (app/modules/alerts) ---
    alert_cooldown_seconds: int = 900  # a repeat of an open alert inside this window only bumps counters
    alert_webhook_url: str = ""  # optional generic webhook (Eitaa/Telegram/email bridge); empty = off
    alert_webhook_timeout_seconds: float = 5.0
    alert_slow_request_seconds: float = 4.0  # home-page style queries slower than this raise a warning
    alert_slow_paths: str = "/api/v1/ranking,/api/v1/lists/featured,/api/v1/movies,/api/v1/battles"  # comma-separated prefixes watched for slowness
    alert_admin_login_fail_threshold: int = 5
    alert_db_size_warn_mb: int = 8000  # 0 disables; the Liara Postgres plan has a 10 GB disk
    alert_admin_login_fail_window_seconds: int = 600
    alert_retention_days: int = 90  # resolved alerts older than this are purged

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]
        base = self.frontend_base_url.strip().rstrip("/")
        if base and base not in origins:
            origins.append(base)
        return origins

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

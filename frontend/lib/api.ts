import { encodeListSlug } from "./list-url";
import { trackAnalytics } from "./ga4";
import type { FeaturedListSummary } from "./types";
import { Envelope, MovieDetail, MovieListItem, PersonDetail, GenreDetail, TrackDetail, TvSeriesDetail, ListSummary, ListDetail, RelatedListSummary, ListComment, ListType, ListContributionMode, EntityMini, BattleEntity, NextBattleResponse, ThemedBattle, CastVoteResponse, VoteOutcome, TasteProfile, PredictedPick, SuggestedBattle, PublicUser, ListItem, ListCandidate, DailyBattleToday, DailySide } from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";

export const ACCESS_TOKEN_STORAGE_KEY = "rankverse_token";
export const REFRESH_TOKEN_STORAGE_KEY = "rankverse_refresh_token";

// --- Silent token refresh ---
//
// authFetch and every authenticated helper below route through
// fetchWithAuthRetry: on a 401, it uses the stored refresh token to get a
// new access token and retries the request once. Callers that hold their
// own copy of the access token (e.g. AuthProvider's React state) can stay
// in sync by subscribing via onAccessTokenRefreshed.

type TokenRefreshListener = (accessToken: string) => void;
let tokenRefreshListeners: TokenRefreshListener[] = [];

// Fired when the server refuses the stored refresh token (the password was
// changed or reset elsewhere, or the account is gone): the session is over.
let sessionEndedListeners: (() => void)[] = [];

export function onSessionEnded(listener: () => void): () => void {
  sessionEndedListeners.push(listener);
  return () => {
    sessionEndedListeners = sessionEndedListeners.filter((l) => l !== listener);
  };
}

class SessionEndedError extends Error {}

export function onAccessTokenRefreshed(listener: TokenRefreshListener): () => void {
  tokenRefreshListeners.push(listener);
  return () => {
    tokenRefreshListeners = tokenRefreshListeners.filter((l) => l !== listener);
  };
}

export async function refreshAccessToken(refreshToken: string): Promise<string> {
  const qs = new URLSearchParams({ refresh_token: refreshToken });
  const res = await fetch(`${API_BASE}/auth/refresh?${qs.toString()}`, { method: "POST" });
  const json: Envelope<{ access_token: string; token_type: string }> = await res.json();
  if (res.status === 401) throw new SessionEndedError(json.error?.message || "Session ended");
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || "Failed to refresh session");
  }
  return json.data.access_token;
}

async function fetchWithAuthRetry(path: string, init: RequestInit): Promise<Response> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (res.status !== 401 || typeof window === "undefined") {
    return res;
  }

  const storedRefreshToken = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  if (!storedRefreshToken) {
    return res;
  }

  try {
    const newAccessToken = await refreshAccessToken(storedRefreshToken);
    localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, newAccessToken);
    tokenRefreshListeners.forEach((listener) => listener(newAccessToken));

    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${newAccessToken}`);
    return fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch (err) {
    if (err instanceof SessionEndedError) {
      localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
      localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
      sessionEndedListeners.forEach((listener) => listener());
    }
    return res;
  }
}

// Public reads give up after this long instead of hanging a page render
// (or a Worker request) until the backend's own ~60s DB timeout. Next's
// fetch cache key ignores `signal`, so this doesn't affect caching.
const READ_TIMEOUT_MS = 8000;

export class ApiTimeoutError extends Error {
  constructor(path: string) {
    super(`CinemaGozin API timeout (${READ_TIMEOUT_MS / 1000}s) on ${path}`);
    this.name = "ApiTimeoutError";
  }
}

async function fetchWithTimeout(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new ApiTimeoutError(path);
    }
    throw err;
  }
}

// How long server-side reads stay in Next's fetch cache. In production that
// cache lives in Workers KV (open-next.config.ts), whose free plan allows
// only 1000 writes/day -- every refresh of a page or fetch entry is one --
// so these are deliberately coarse. Page-level `revalidate` exports match
// them (Next uses the smaller of the two). User-specific state (own rating,
// favorites, votes) is read client-side and isn't affected.
const DETAIL_TTL = 3600; // entity pages and their sections
export const RANKING_TTL = 1800; // ranking tables, home page
const COMMUNITY_TTL = 600; // lists and public profiles

/** A non-2xx backend response; `status` lets pages tell "missing" (404) apart from "backend unreachable". */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export function isNotFoundError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

async function fetchEnvelope<T>(path: string, revalidateSeconds = RANKING_TTL, tags?: string[]): Promise<T> {
  return (await fetchFullEnvelope<T>(path, revalidateSeconds, tags)).data;
}

/** Like fetchEnvelope, but keeps the envelope's meta (paged reads need meta.total). */
async function fetchFullEnvelope<T>(path: string, revalidateSeconds = RANKING_TTL, tags?: string[]): Promise<Envelope<T>> {
  const res = await fetchWithTimeout(
    path,
    revalidateSeconds > 0 ? { next: { revalidate: revalidateSeconds, tags } } : { cache: "no-store" }
  );

  if (!res.ok) {
    throw new ApiError(res.status, `CinemaGozin API error (${res.status}) on ${path}`);
  }

  const json: Envelope<T> = await res.json();
  if (json.error) {
    throw new Error(json.error.message);
  }
  return json;
}

export async function getTopMovies(params: {
  page?: number;
  page_size?: number;
  genre?: string;
} = {}): Promise<MovieListItem[]> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  if (params.genre) qs.set("genre", params.genre);

  return fetchEnvelope<MovieListItem[]>(`/rankings/movies?${qs.toString()}`);
}

export async function getMovieBySlug(slug: string): Promise<MovieDetail> {
  return fetchEnvelope<MovieDetail>(`/movies/${slug}`, DETAIL_TTL);
}

export async function getTopTvSeries(params: {
  page?: number;
  page_size?: number;
  genre?: string;
} = {}): Promise<MovieListItem[]> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  if (params.genre) qs.set("genre", params.genre);

  return fetchEnvelope<MovieListItem[]>(`/rankings/tv-series?${qs.toString()}`);
}

export async function getTvSeriesBySlug(slug: string): Promise<TvSeriesDetail> {
  return fetchEnvelope<TvSeriesDetail>(`/tv-series/${slug}`, DETAIL_TTL);
}

export async function getPersonBySlug(slug: string): Promise<PersonDetail> {
  return fetchEnvelope<PersonDetail>(`/people/${slug}`, DETAIL_TTL);
}

export async function getGenreBySlug(slug: string): Promise<GenreDetail> {
  return fetchEnvelope<GenreDetail>(`/genres/${slug}`, DETAIL_TTL);
}

export async function getTrackBySlug(slug: string): Promise<TrackDetail> {
  return fetchEnvelope<TrackDetail>(`/tracks/${slug}`, DETAIL_TTL);
}

async function postEnvelope<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: Envelope<T> = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `CinemaGozin API error (${res.status}) on ${path}`);
  }
  return json.data;
}

export type ContactCategory = "bug" | "inappropriate" | "content_error" | "suggestion" | "copyright" | "other";

/** Contact page submission; a signed-in sender's token links the message to their account. */
export async function sendContactMessage(
  payload: {
    category: ContactCategory;
    subject: string;
    message: string;
    name?: string;
    email?: string;
    page_url?: string;
    website?: string;
  },
  token: string | null
): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithAuthRetry("/contact", { method: "POST", headers, body: JSON.stringify(payload) });
  if (res.ok) return;
  const json = await res.json().catch(() => null);
  if (res.status === 429) throw new Error(json?.error?.message || "تعداد پیام‌ها زیاد است. کمی بعد دوباره امتحان کن.");
  if (res.status === 422) {
    // FastAPI names the bad field in detail[].loc, e.g. ["body", "email"].
    const fields: string[] = Array.isArray(json?.detail) ? json.detail.map((d: { loc?: unknown[] }) => String(d.loc?.at(-1))) : [];
    const label: Record<string, string> = { email: "ایمیل", subject: "عنوان", message: "متن پیام", page_url: "لینک صفحه", name: "نام" };
    const named = fields.map((f) => label[f]).filter(Boolean);
    throw new Error(named.length ? `${named.join("، ")} معتبر نیست؛ لطفاً بررسی کن.` : "لطفاً فیلدهای فرم را بررسی کن.");
  }
  throw new Error("ارسال پیام ممکن نشد. دوباره امتحان کن.");
}

export async function registerUser(payload: {
  email: string;
  username: string;
  password: string;
}) {
  const account = await postEnvelope<{ id: string; email: string; username: string }>(
    "/auth/register",
    payload
  );
  trackAnalytics("sign_up", { method: "email" });
  return account;
}

export async function loginUser(payload: { email: string; password: string }) {
  return postEnvelope<{ access_token: string; refresh_token: string }>(
    "/auth/login",
    payload
  );
}

export async function loginWithGoogle(credential: string) {
  const tokens = await postEnvelope<{ access_token: string; refresh_token: string; account_created?: boolean }>("/auth/google", {
    credential,
  });
  if (tokens.account_created) trackAnalytics("sign_up", { method: "google" });
  return tokens;
}

export async function getMe(token: string) {
  return authFetch<{
    id: string;
    email: string;
    username: string;
    email_verified: boolean;
    display_name: string | null;
    bio: string | null;
    avatar_key: string | null;
  }>("/auth/me", token);
}

export interface ProfileUpdate {
  display_name?: string | null;
  bio?: string | null;
  avatar_key?: string | null;
}

/** Only the fields present change; null (or blank text) clears one. */
export async function updateMyProfile(token: string, update: ProfileUpdate) {
  return authFetch<{ id: string; email: string; username: string; email_verified: boolean } & ProfileUpdate>(
    "/users/me",
    token,
    { method: "PATCH", body: update }
  );
}

export async function changeMyPassword(token: string, currentPassword: string, newPassword: string) {
  return authFetch<{ changed: boolean; access_token: string; refresh_token: string }>("/auth/change-password", token, {
    method: "POST",
    body: { current_password: currentPassword, new_password: newPassword },
  });
}

/** Permanently erases the signed-in account (needs the account password). */
export async function deleteMyAccount(token: string, password: string) {
  return authFetch<{ deleted: boolean }>("/auth/delete-account", token, { method: "POST", body: { password } });
}

export async function verifyEmail(token: string) {
  return postEnvelope<{ verified: boolean }>("/auth/verify-email", { token });
}

export async function resendVerificationEmail(token: string) {
  return authFetch<{ sent?: boolean; already_verified?: boolean; dev_verify_link?: string }>(
    "/auth/resend-verification",
    token,
    { method: "POST" }
  );
}

export async function requestPasswordReset(email: string) {
  return postEnvelope<{ message: string; dev_reset_link?: string }>("/auth/forgot-password", {
    email,
  });
}

export async function resetPassword(token: string, newPassword: string) {
  return postEnvelope<{ reset: boolean }>("/auth/reset-password", {
    token,
    new_password: newPassword,
  });
}

export interface UserRating {
  id: string;
  entity_id: string;
  score: number;
  movie_slug: string;
  movie_title: string;
  movie_title_fa: string | null;
  movie_poster_path: string | null;
}

export async function getMyRatings(token: string): Promise<UserRating[]> {
  return authFetch<UserRating[]>("/users/me/ratings", token);
}

export async function getMyTasteDna(token: string, entityScope: string = "movie"): Promise<TasteProfile> {
  return authFetch<TasteProfile>(`/users/me/taste-dna?entity_scope=${entityScope}`, token);
}

export interface MyListStats {
  watch_later_count: number;
  lists_count: number;
  items_count: number;
  views: number;
  likes: number;
  followers: number;
}

export async function getMyListStats(token: string): Promise<MyListStats> {
  return authFetch<MyListStats>("/users/me/list-stats", token);
}

export async function getMyPredictedPicks(token: string, limit?: number): Promise<PredictedPick[]> {
  return authFetch<PredictedPick[]>(`/users/me/predicted-picks${limit ? `?limit=${limit}` : ""}`, token);
}

export type PickFeedback = "watched" | "not_for_me";

export function savePickFeedback(token: string, entityId: string, action: PickFeedback) {
  return authFetch<{ action: PickFeedback; undo_id: string | null }>(`/users/me/predicted-picks/${encodeURIComponent(entityId)}/feedback`, token, {
    method: "PUT", body: { action },
  });
}

export function undoPickFeedback(token: string, entityId: string, action: PickFeedback, undoId: string) {
  return authFetch<null>(`/users/me/predicted-picks/${encodeURIComponent(entityId)}/feedback/${encodeURIComponent(undoId)}?action=${action}`, token, { method: "DELETE" });
}

export function saveTasteStarter(token: string, entityIds: string[]) {
  return authFetch<{ entity_ids: string[] }>("/users/me/taste-starter", token, {
    method: "PUT", body: { entity_ids: entityIds },
  });
}

function suggestedBattlePathFor(entityType: string, slug: string): string {
  return entityType === "tv_series"
    ? `/tv-series/${slug}/suggested-battle`
    : `/movies/${slug}/suggested-battle`;
}

export async function getSuggestedBattle(
  token: string,
  entityType: string,
  slug: string
): Promise<SuggestedBattle | null> {
  return authFetch<SuggestedBattle | null>(suggestedBattlePathFor(entityType, slug), token);
}

function ratePathFor(entityType: string, slug: string): string {
  return entityType === "tv_series" ? `/tv-series/${slug}/rate` : `/movies/${slug}/rate`;
}

export async function rateEntity(
  token: string,
  slug: string,
  score: number,
  entityType: string = "movie"
) {
  return authFetch<{ id: string; entity_id: string; score: number }>(
    ratePathFor(entityType, slug),
    token,
    { method: "POST", body: { score } }
  );
}

export async function unrateEntity(
  token: string,
  slug: string,
  entityType: string = "movie"
): Promise<{ deleted: boolean }> {
  return authFetch(ratePathFor(entityType, slug), token, { method: "DELETE" });
}

export async function rateMovie(token: string, slug: string, score: number) {
  return rateEntity(token, slug, score, "movie");
}

export async function unrateMovie(token: string, slug: string): Promise<{ deleted: boolean }> {
  return unrateEntity(token, slug, "movie");
}

export interface UserFavorite {
  id: string;
  entity_id: string;
  movie_slug: string;
  movie_title: string;
  movie_poster_path: string | null;
}

function favoritePathFor(entityType: string, slug: string): string {
  if (entityType === "tv_series") return `/tv-series/${slug}/favorite`;
  if (entityType === "person") return `/persons/${slug}/favorite`;
  return `/movies/${slug}/favorite`;
}

export async function toggleFavorite(
  token: string,
  slug: string,
  entityType: string = "movie"
): Promise<{ favorited: boolean }> {
  return authFetch<{ favorited: boolean }>(favoritePathFor(entityType, slug), token, { method: "POST" });
}

export async function getMyFavorites(token: string): Promise<UserFavorite[]> {
  return authFetch<UserFavorite[]>("/users/me/favorites", token);
}

// --- Authenticated helper ---

export async function authFetch<T>(
  path: string,
  token: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  return (await authFetchEnvelope<T>(path, token, options)).data;
}

/** Like authFetch, but keeps the envelope's meta (paged reads need meta.total). */
export async function authFetchEnvelope<T>(
  path: string,
  token: string,
  options: { method?: string; body?: unknown } = {}
): Promise<Envelope<T>> {
  const res = await fetchWithAuthRetry(path, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });
  const json: Envelope<T> = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `CinemaGozin API error (${res.status}) on ${path}`);
  }
  return json;
}

// --- Lists: public reads ---

export async function discoverLists(params: {
  page?: number;
  page_size?: number;
  entity_type?: string;
  tag?: string;
  tag_slug?: string;
  sort?: "newest" | "popular";
  q?: string;
} = {}, revalidateSeconds: number = COMMUNITY_TTL, tags?: string[]): Promise<ListSummary[]> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  if (params.entity_type) qs.set("entity_type", params.entity_type);
  if (params.tag) qs.set("tag", params.tag);
  if (params.tag_slug) qs.set("tag_slug", params.tag_slug);
  if (params.sort) qs.set("sort", params.sort);
  if (params.q) qs.set("q", params.q);
  return fetchEnvelope<ListSummary[]>(`/lists?${qs.toString()}`, revalidateSeconds, tags);
}

/** Lists per page on /lists (the server render and the browser pager share it). */
export const LISTS_PAGE_SIZE = 6;

/** One page of discoverLists plus the total count, for a numbered pager. */
export async function discoverListsPage(
  params: Parameters<typeof discoverLists>[0] = {},
  revalidateSeconds: number = COMMUNITY_TTL,
  tags?: string[],
): Promise<{ items: ListSummary[]; total: number | null }> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const json = await fetchFullEnvelope<ListSummary[]>(`/lists?${qs.toString()}`, revalidateSeconds, tags);
  return { items: json.data, total: json.meta?.total ?? null };
}

/** Total number of public lists (envelope meta.total of a one-item page). */
export async function getListsTotal(revalidateSeconds: number = RANKING_TTL): Promise<number | null> {
  const path = "/lists?page_size=1";
  const res = await fetchWithTimeout(path, { next: { revalidate: revalidateSeconds, tags: [LISTS_CACHE_TAG] } });
  if (!res.ok) {
    throw new ApiError(res.status, `CinemaGozin API error (${res.status}) on ${path}`);
  }
  const json: Envelope<ListSummary[]> = await res.json();
  if (json.error) {
    throw new Error(json.error.message);
  }
  return json.meta?.total ?? null;
}

/** Total number of public battles on the battles hub (envelope meta.total of a one-item page). */
export async function getBattlesTotal(revalidateSeconds: number = RANKING_TTL): Promise<number | null> {
  const path = "/battles?page_size=1";
  const res = await fetchWithTimeout(path, { next: { revalidate: revalidateSeconds } });
  if (!res.ok) {
    throw new ApiError(res.status, `CinemaGozin API error (${res.status}) on ${path}`);
  }
  const json: Envelope<unknown[]> = await res.json();
  if (json.error) {
    throw new Error(json.error.message);
  }
  return json.meta?.total ?? null;
}

/** Cache tag for every public read that depends on admin list curation; the admin proxy revalidates it. */
export const LISTS_CACHE_TAG = "lists";

/** Admin-featured lists in curated order (public, non-hidden). */
export async function getFeaturedLists(limit = 4, revalidateSeconds: number = RANKING_TTL): Promise<FeaturedListSummary[]> {
  return fetchEnvelope<FeaturedListSummary[]>(`/lists/featured?limit=${limit}`, revalidateSeconds, [LISTS_CACHE_TAG]);
}

// --- Public user profiles ---

export async function getPublicUser(username: string): Promise<PublicUser> {
  return fetchEnvelope<PublicUser>(`/users/${encodeURIComponent(username)}`, COMMUNITY_TTL);
}

export async function getPublicTasteDna(username: string, entityScope: string = "movie"): Promise<TasteProfile> {
  return fetchEnvelope<TasteProfile>(`/users/${encodeURIComponent(username)}/taste-dna?entity_scope=${entityScope}`, COMMUNITY_TTL);
}

export async function getPublicUserLists(username: string): Promise<ListSummary[]> {
  return fetchEnvelope<ListSummary[]>(`/users/${encodeURIComponent(username)}/lists`, COMMUNITY_TTL);
}

export async function getListBySlug(slug: string, token?: string | null, itemOffset?: number): Promise<ListDetail> {
  const path = `/lists/${encodeListSlug(slug)}` + (itemOffset === undefined ? "" : `?item_offset=${itemOffset}`);
  if (token) {
    return authFetch<ListDetail>(path, token);
  }
  const res = await fetchWithTimeout(path, { cache: "no-store" });
  const json: Envelope<ListDetail> = await res.json();
  if (!res.ok || json.error) {
    throw new ApiError(res.status, json.error?.message || "Failed to fetch list");
  }
  return json.data;
}

/** Public, non-empty lists for sitemap.xml. */
export async function getListsSitemap(): Promise<{ slug: string; updated_at: string | null }[]> {
  return fetchEnvelope<{ slug: string; updated_at: string | null }[]>(`/sitemap/lists`, 3600);
}

/** Public pool battles for sitemap.xml. */
export async function getBattlesSitemap(): Promise<{ slug: string; updated_at: string | null }[]> {
  return fetchEnvelope<{ slug: string; updated_at: string | null }[]>(`/sitemap/battles`, 3600);
}

export type SitemapEntityType = "movie" | "tv_series" | "person" | "genre";

export async function getEntitySitemapCounts(): Promise<Record<SitemapEntityType, number>> {
  return fetchEnvelope<Record<SitemapEntityType, number>>(`/sitemap/entities/counts`, 3600);
}

export async function getEntitySitemapPage(
  type: SitemapEntityType,
  offset: number,
  limit: number,
): Promise<{ slug: string; updated_at: string | null }[]> {
  return fetchEnvelope<{ slug: string; updated_at: string | null }[]>(
    `/sitemap/entities?type=${type}&offset=${offset}&limit=${limit}`,
    3600,
  );
}

export async function getListComments(slug: string): Promise<ListComment[]> {
  // Uncached: the list page is rendered per request anyway (its list read is
  // no-store), and a freshly posted comment should show on the next load.
  return fetchEnvelope<ListComment[]>(`/lists/${encodeListSlug(slug)}/comments`, 0);
}

export async function getRelatedLists(slug: string): Promise<RelatedListSummary[]> {
  return fetchEnvelope<RelatedListSummary[]>(`/lists/${encodeListSlug(slug)}/related`, COMMUNITY_TTL);
}

export async function getListsContainingEntity(entityId: string): Promise<ListSummary[]> {
  // A section of the movie/series pages, so it shares their TTL instead of
  // pulling the whole page down to the lists one.
  return fetchEnvelope<ListSummary[]>(`/lists/for-entity/${entityId}`, DETAIL_TTL);
}

export interface SmartSuggestion {
  entity: EntityMini;
  reason: string;
  reason_label_fa: string;
}

// Real-time (not cached) -- reflects the list's current items, which can
// change from one moment to the next while the user is adding items.
export async function getListSuggestions(listId: string, limit: number = 6): Promise<SmartSuggestion[]> {
  const res = await fetch(`${API_BASE}/lists/${listId}/suggestions?limit=${limit}`, { cache: "no-store" });
  const json: Envelope<SmartSuggestion[]> = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || "Failed to fetch suggestions");
  }
  return json.data;
}

// --- Lists: authenticated writes ---

export async function createList(
  token: string,
  payload: {
    title: string;
    description?: string;
    entity_type?: string;
    tags?: string[];
    /** "private" creates a draft the owner publishes later. */
    visibility?: "public" | "private";
  }
): Promise<{ id: string; slug: string }> {
  const list = await authFetch<{ id: string; slug: string }>("/lists", token, { method: "POST", body: payload });
  trackAnalytics("list_create");
  if (payload.visibility !== "private") trackAnalytics("list_published");
  return list;
}

export async function updateList(
  token: string,
  slug: string,
  payload: Partial<{
    title: string;
    description: string;
    visibility: string;
    cover_image_url: string;
    tags: string[];
    list_type: ListType;
    contribution_mode: ListContributionMode;
  }>
): Promise<{ id: string; slug: string }> {
  return authFetch(`/lists/${encodeListSlug(slug)}`, token, { method: "PUT", body: payload });
}

export async function deleteList(token: string, slug: string): Promise<{ deleted: boolean }> {
  return authFetch(`/lists/${encodeListSlug(slug)}`, token, { method: "DELETE" });
}

export async function getMyLists(token: string): Promise<ListSummary[]> {
  return authFetch(`/users/me/lists`, token);
}

export async function getWatchLaterEntityIds(token: string): Promise<string[]> {
  return authFetch<{ entity_ids: string[] }>(`/users/me/watch-later`, token).then((d) => d.entity_ids);
}

export async function getWatchLaterItems(token: string): Promise<EntityMini[]> {
  return authFetch(`/users/me/watch-later/items`, token);
}

export async function toggleWatchLater(token: string, entityId: string): Promise<{ watching: boolean }> {
  return authFetch(`/users/me/watch-later/toggle`, token, { method: "POST", body: { entity_id: entityId } });
}

export async function getWatchedEntityIds(token: string): Promise<string[]> {
  return authFetch<{ entity_ids: string[] }>(`/users/me/watched`, token).then((d) => d.entity_ids);
}

export async function toggleWatched(token: string, entityId: string): Promise<{ watched: boolean }> {
  return authFetch(`/users/me/watched/toggle`, token, { method: "POST", body: { entity_id: entityId } });
}

export async function addListItem(
  token: string,
  slug: string,
  payload: { entity_id: string; note?: string }
): Promise<ListItem> {
  const item = await authFetch<ListItem>(`/lists/${encodeListSlug(slug)}/items`, token, { method: "POST", body: payload });
  trackAnalytics("list_item_add");
  return item;
}

/** Add-item form results: title matches for q, graph suggestions when q is empty. */
export async function getListCandidates(
  token: string,
  slug: string,
  q: string,
  limit: number = 12
): Promise<ListCandidate[]> {
  const qs = new URLSearchParams({ q, limit: String(limit) });
  return authFetch<ListCandidate[]>(`/lists/${encodeListSlug(slug)}/candidates?${qs.toString()}`, token);
}

export async function removeListItem(token: string, slug: string, itemId: string) {
  return authFetch<{ deleted: boolean }>(`/lists/${encodeListSlug(slug)}/items/${itemId}`, token, { method: "DELETE" });
}

export async function reorderListItems(token: string, slug: string, itemIds: string[]) {
  return authFetch<{ reordered: boolean }>(`/lists/${encodeListSlug(slug)}/reorder`, token, {
    method: "PUT",
    body: { item_ids: itemIds },
  });
}

export interface ListItemVoteResult {
  like_score: number | null;
  like_count: number;
  dislike_count: number;
  my_vote: boolean | null;
}

export async function voteListItem(
  token: string,
  slug: string,
  itemId: string,
  isLike: boolean
): Promise<ListItemVoteResult> {
  const vote = await authFetch<ListItemVoteResult>(`/lists/${encodeListSlug(slug)}/items/${itemId}/like`, token, {
    method: "POST",
    body: { is_like: isLike },
  });
  if (vote.my_vote === isLike) trackAnalytics("list_item_vote");
  return vote;
}

export async function removeListItemVote(
  token: string,
  slug: string,
  itemId: string
): Promise<ListItemVoteResult> {
  return authFetch(`/lists/${encodeListSlug(slug)}/items/${itemId}/like`, token, { method: "DELETE" });
}

export async function toggleListLike(token: string, slug: string): Promise<{ liked: boolean }> {
  return authFetch(`/lists/${encodeListSlug(slug)}/like`, token, { method: "POST" });
}

export async function toggleListFollow(token: string, slug: string): Promise<{ following: boolean }> {
  return authFetch(`/lists/${encodeListSlug(slug)}/follow`, token, { method: "POST" });
}

export async function addListComment(
  token: string,
  slug: string,
  payload: { body: string; parent_comment_id?: string }
): Promise<ListComment> {
  return authFetch(`/lists/${encodeListSlug(slug)}/comments`, token, { method: "POST", body: payload });
}

export async function deleteListComment(token: string, slug: string, commentId: string): Promise<{ deleted: boolean }> {
  return authFetch(`/lists/${encodeListSlug(slug)}/comments/${commentId}`, token, { method: "DELETE" });
}

export async function deleteEntityComment(token: string, entityId: string, commentId: string): Promise<{ deleted: boolean }> {
  return authFetch(`/entities/${entityId}/comments/${commentId}`, token, { method: "DELETE" });
}

export async function getEntityComments(entityId: string): Promise<ListComment[]> {
  return fetchEnvelope<ListComment[]>(`/entities/${entityId}/comments`, 0);
}

export function commentPath(entityId?: string, slug?: string) {
  return entityId ? `/entities/${entityId}/comments` : `/lists/${encodeListSlug(slug ?? "")}/comments`;
}

export async function addEntityComment(token: string, entityId: string, payload: { body: string; parent_comment_id?: string }): Promise<ListComment> {
  return authFetch(`/entities/${entityId}/comments`, token, { method: "POST", body: payload });
}

// --- Search: global site search (no type = every entity_type) and
// list-scoped search (a type filters to one entity_type, e.g. adding an
// item to a movie-only list) ---

export interface SearchResult {
  id: string;
  slug: string;
  title: string;
  title_fa: string | null;
  type: string;
  image_url: string | null;
  year?: number | string | null;
}

export async function searchEntities(
  q: string,
  type?: string,
  options?: { scope?: "screen" | "galaxy"; signal?: AbortSignal },
): Promise<SearchResult[]> {
  if (!q.trim()) return [];
  const qs = new URLSearchParams({ q });
  if (type) qs.set("type", type);
  if (options?.scope) qs.set("scope", options.scope);
  if (options) qs.set("tolerant", "true");
  const res = await fetch(`${API_BASE}/search?${qs.toString()}`, { cache: "no-store", signal: options?.signal });
  const json: Envelope<SearchResult[]> = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || "Search failed");
  }
  return json.data;
}

/**
 * IMPORTANT: unlike the rest of this file, the /battles endpoints do
 * NOT wrap their responses in the {data, meta, error} Envelope shape —
 * they return the raw JSON body directly. So these two functions parse
 * the response directly instead of going through authFetch, though they
 * still use fetchWithAuthRetry for the silent-refresh-on-401 behavior.
 * If the backend is ever updated to use the Envelope convention here
 * too, these two functions are the only place that needs to change.
 */

export async function getNextBattle(
  token: string,
  category: string = "movie",
  preselected?: { leftId: string; rightId: string }
): Promise<NextBattleResponse> {
  const qs = new URLSearchParams({ category });
  if (preselected) {
    qs.set("left_id", preselected.leftId);
    qs.set("right_id", preselected.rightId);
  }
  const res = await fetchWithAuthRetry(`/battles/next?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(
      body?.detail || `CinemaGozin API error (${res.status}) on /battles/next`
    );
  }
  return res.json();
}

/** Open to guests (random theme); a token makes the theme personal. */
export async function getThemedBattle(
  token?: string | null,
  pair?: { category: string; leftId: string; rightId: string } | null,
  theme?: { kind: string; value: string } | null
): Promise<ThemedBattle> {
  const qs = new URLSearchParams();
  if (theme) {
    qs.set("theme_kind", theme.kind);
    qs.set("theme_value", theme.value);
  }
  if (pair) {
    qs.set("category", pair.category);
    qs.set("left_id", pair.leftId);
    qs.set("right_id", pair.rightId);
  }
  const res = await fetchWithAuthRetry(`/battles/themed?${qs.toString()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail || `CinemaGozin API error (${res.status}) on /battles/themed`);
  }
  return res.json();
}

export async function castBattleVote(
  token: string,
  payload: {
    category: string;
    left_item: string;
    right_item: string;
    winner: VoteOutcome;
  }
): Promise<CastVoteResponse> {
  const res = await fetchWithAuthRetry(`/battles/vote`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(
      body?.detail || `CinemaGozin API error (${res.status}) on /battles/vote`
    );
  }
  const vote: CastVoteResponse = await res.json();
  if (payload.winner !== "skip") trackAnalytics("battle_vote", { surface: "arena" });
  return vote;
}

/**
 * The daily battle. Raw JSON like /battles (no envelope). A guest is told apart
 * by the X-Guest-Id UUID the client keeps in localStorage; a token takes
 * precedence on the server. Resolves to null when there is no battle today (404).
 */
export async function getDailyBattle(token: string | null, guestId: string | null): Promise<DailyBattleToday | null> {
  const res = await fetchWithAuthRetry(`/daily-battle/today`, { headers: dailyHeaders(token, guestId), cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : `CinemaGozin API error (${res.status}) on /daily-battle/today`);
  }
  return res.json();
}

export async function castDailyVote(
  token: string | null,
  guestId: string | null,
  payload: { daily_battle_id: string; choice: DailySide }
): Promise<DailyBattleToday> {
  const res = await fetchWithAuthRetry(`/daily-battle/vote`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...dailyHeaders(token, guestId) },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : `CinemaGozin API error (${res.status}) on /daily-battle/vote`);
  }
  const vote: DailyBattleToday = await res.json();
  if (vote.vote_recorded === true) trackAnalytics("battle_vote", { surface: "daily" });
  return vote;
}

function dailyHeaders(token: string | null, guestId: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (guestId) headers["X-Guest-Id"] = guestId;
  return headers;
}

export interface RelatedEntity {
  id: string;
  title: string;
  slug: string;
  entity_type: string;
  weight: number;
  relation_type: string;
  poster_path: string | null;
  year?: number | null;
  title_fa?: string | null;
  reason: string | null;
}

export async function getRelatedEntities(entityId: string, limit: number = 6): Promise<RelatedEntity[]> {
  return fetchEnvelope<RelatedEntity[]>(`/entities/${entityId}/related?limit=${limit}`, DETAIL_TTL);
}

export interface SimilarRankingSource {
  title: string;
  title_fa?: string | null;
  year?: number | null;
  poster_url?: string | null;
}

export async function getRelatedEntitiesWithSource(
  entityId: string,
  limit: number,
): Promise<{ items: RelatedEntity[]; source?: SimilarRankingSource }> {
  const data = await fetchEnvelope<RelatedEntity[] | { items: RelatedEntity[]; source: SimilarRankingSource }>(
    `/entities/${entityId}/related?limit=${limit}&include_source=true`,
    DETAIL_TTL,
  );
  return Array.isArray(data) ? { items: data } : data;
}

export interface RankingHighlight {
  dimension: string;
  group: { id: string; slug: string; title: string; title_fa?: string | null };
  rank: number;
  group_size: number;
}

export async function getMovieRankings(slug: string): Promise<RankingHighlight[]> {
  return fetchEnvelope<RankingHighlight[]>(`/movies/${slug}/rankings`, DETAIL_TTL);
}

export async function getTvSeriesRankings(slug: string): Promise<RankingHighlight[]> {
  return fetchEnvelope<RankingHighlight[]>(`/tv-series/${slug}/rankings`, DETAIL_TTL);
}


// --- Rankings: paged reads with the total count ---
//
// getTopMovies/getTopTvSeries above return only `data`, dropping the
// envelope's meta -- the /rankings page needs `meta.total` to paginate, so
// this reads the whole envelope instead. `fresh` skips every cache layer
// (Next's fetch cache on the server, the HTTP cache in the browser); the
// home page's "your vote changes the universe" block uses it to re-read the
// ranking right after a rating is saved.

export interface RankingsPage {
  items: MovieListItem[];
  total: number | null;
}

export interface PersonListItem {
  id: string;
  slug: string;
  title: string;
  title_fa?: string | null;
  media: { image_url: string | null };
  works_count: number;
  avg_score: number | null;
}

export async function getPeoplePage(
  params: { page?: number; page_size?: number; role?: string; sort?: string; origin?: string } = {}
): Promise<{ items: PersonListItem[]; total: number | null }> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  if (params.role) qs.set("role", params.role);
  if (params.origin) qs.set("origin", params.origin);
  if (params.sort) qs.set("sort", params.sort);
  const path = `/rankings/people?${qs.toString()}`;

  const res = await fetchWithTimeout(path, { next: { revalidate: RANKING_TTL } });
  if (!res.ok) {
    throw new ApiError(res.status, `CinemaGozin API error (${res.status}) on ${path}`);
  }
  const json: Envelope<PersonListItem[]> = await res.json();
  if (json.error) {
    throw new Error(json.error.message);
  }
  return { items: json.data, total: json.meta?.total ?? null };
}

export async function getRankingsPage(
  entityType: "movie" | "tv_series",
  params: { page?: number; page_size?: number; genre?: string; sort?: string; year_from?: number; year_to?: number; origin?: string; runtime_under?: number; mood?: string; imdb_min?: number } = {},
  options: { fresh?: boolean } = {}
): Promise<RankingsPage> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  if (params.genre) qs.set("genre", params.genre);
  if (params.sort) qs.set("sort", params.sort);
  if (params.origin) qs.set("origin", params.origin);
  if (params.year_from) qs.set("year_from", String(params.year_from));
  if (params.year_to) qs.set("year_to", String(params.year_to));
  if (params.mood) qs.set("mood", params.mood);
  if (params.imdb_min) qs.set("imdb_min", String(params.imdb_min));
  if (params.runtime_under) qs.set("runtime_under", String(params.runtime_under));
  const path = `/rankings/${entityType === "tv_series" ? "tv-series" : "movies"}?${qs.toString()}`;

  const res = await fetchWithTimeout(
    path,
    options.fresh ? { cache: "no-store" } : { next: { revalidate: RANKING_TTL } }
  );
  if (!res.ok) {
    throw new ApiError(res.status, `CinemaGozin API error (${res.status}) on ${path}`);
  }
  const json: Envelope<MovieListItem[]> = await res.json();
  if (json.error) {
    throw new Error(json.error.message);
  }
  return { items: json.data, total: json.meta?.total ?? null };
}

export interface SimilarList {
  slug: string;
  title: string;
  owner_username: string | null;
  item_count: number;
  like_count: number;
  /** Same title once normalised (vs. merely overlapping words). */
  exact: boolean;
}

/** Public lists whose title resembles `title`, for the new-list form's duplicate hint. */
export async function getSimilarLists(title: string, signal?: AbortSignal): Promise<SimilarList[]> {
  const res = await fetch(`${API_BASE}/lists/similar?title=${encodeURIComponent(title)}`, {
    cache: "no-store",
    signal,
  });
  const json: Envelope<SimilarList[]> = await res.json();
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || "Failed to fetch similar lists");
  }
  return json.data;
}

// --- Home hero: ego graph around one entity (see app/modules/entities/ego.py) ---

export interface EgoNode {
  id: string;
  slug: string;
  title: string;
  title_fa: string | null;
  entity_type: string;
  year: number | null;
  score: number | null;
  image_url: string | null;
  role: "center" | "work" | "person" | "genre";
  // Persons only: "directed_by" | "creator" | "acted_in" on the board's titles.
  credits?: string[];
}

export interface EgoGraph {
  center_id: string;
  nodes: EgoNode[];
  edges: { source: string; target: string; kind: "credit" | "genre" }[];
}

export async function getEgoGraph(slug: string): Promise<EgoGraph> {
  return fetchEnvelope<EgoGraph>(`/graph/ego/${encodeURIComponent(slug)}`, DETAIL_TTL);
}

// Pre-built ego graphs for the hero's rotating centre (indexed once on the
// server; empty until its first build finishes).
export async function getHeroGraphs(revalidateSeconds: number = RANKING_TTL): Promise<EgoGraph[]> {
  return fetchEnvelope<EgoGraph[]>("/graph/hero-pool", revalidateSeconds);
}

export interface PairSuggestionEntity {
  id: string;
  slug: string;
  title: string;
  title_fa: string | null;
  entity_type: string;
  poster_path: string | null;
}

export interface PairSuggestion {
  category: string;
  score: number;
  left: PairSuggestionEntity;
  right: PairSuggestionEntity;
  rivals: PairSuggestionEntity[];
}

/** Two titles the user rated the same plus rivals from the graph; null when there is no such pair. */
export async function getPairSuggestion(token: string): Promise<PairSuggestion | null> {
  return authFetch<PairSuggestion | null>("/battles/suggestion", token);
}

export interface SimilarUser {
  id: string;
  username: string;
  display_name: string | null;
  avatar_key: string | null;
  match_percent: number;
  common_count: number;
  following: boolean;
}

export async function getSimilarUsers(token: string, limit = 8): Promise<SimilarUser[]> {
  return authFetch<SimilarUser[]>(`/users/similar?limit=${limit}`, token);
}

/** Toggles the follow; resolves to the new state. */
export async function toggleUserFollow(token: string, userId: string): Promise<{ following: boolean }> {
  return authFetch<{ following: boolean }>(`/users/${userId}/follow`, token, { method: "POST" });
}

export interface RadarMovie {
  id: string;
  // Older cached radar responses only contained movies.
  entity_type?: "movie" | "tv_series";
  slug: string;
  title: string;
  year: number | null;
  poster_path: string;
  score: number | null;
  ends_on?: string | null;
}

export function getRadar() {
  return fetchEnvelope<RadarMovie[]>("/radar?include_tv=true", 300, ["home-radar"]);
}

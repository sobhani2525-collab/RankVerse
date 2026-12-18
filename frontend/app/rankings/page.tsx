import type { Metadata } from "next";
import { NavTransitionBody, NavTransitionProvider, TransitionLink } from "@/components/NavTransition";
import RankingsPager from "@/components/RankingsPager";
import AddToListMenu from "@/components/entities/add-to-list-menu";
import PosterCard, { type PosterCardEntity } from "@/components/entities/poster-card";
import RankingFilters from "@/components/RankingFilters";
import SimilarRankingFilter from "@/components/SimilarRankingFilter";
import { getRankingsPage, getRelatedEntitiesWithSource, type SimilarRankingSource } from "@/lib/api";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { genreLabel } from "@/lib/genre-labels";
import { toFaDigits } from "@/lib/format-number";
import { SITE_LOCALE, SITE_NAME } from "@/lib/site";
import {
  DECADES, ORIGIN_OPTIONS, RANKING_PAGE_SIZE as PAGE_SIZE, SORT_OPTIONS, type RankingType,
  parseDecade, parseOrigin, parsePage, parseRankingType, parseSort,
} from "@/lib/ranking-options";

export const revalidate = 1800;

const GENRES = [
  "action", "adventure", "animation", "biography", "comedy", "crime", "documentary", "drama", "family",
  "fantasy", "history", "horror", "music", "mystery", "romance", "science-fiction", "thriller", "war", "western",
];


interface Filters {
  genre?: string;
  sort?: string;
  decade?: number;
  origin?: string;
  runtimeUnder?: number;
}

function buildHref(type: RankingType, page: number, f: Filters = {}): string {
  const qs = new URLSearchParams();
  if (type === "tv_series") qs.set("type", "tv_series");
  if (f.genre) qs.set("genre", f.genre);
  if (f.decade) qs.set("decade", String(f.decade));
  if (f.origin && f.origin !== "all") qs.set("origin", f.origin);
  if (f.sort && f.sort !== "score") qs.set("sort", f.sort);
  if (type === "movie" && f.runtimeUnder) qs.set("runtime_under", String(f.runtimeUnder));
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return s ? `/rankings?${s}` : "/rankings";
}

type RankingsSearchParams = { type?: string; page?: string; genre?: string; sort?: string; decade?: string; origin?: string; runtime_under?: string; similar_to?: string; similar_title?: string };

export async function generateMetadata({ searchParams }: { searchParams: Promise<RankingsSearchParams> }): Promise<Metadata> {
  const params = await searchParams;
  const type = parseRankingType(params.type);
  const page = parsePage(params.page);
  const genre = GENRES.includes(params.genre ?? "") ? params.genre : undefined;
  const decade = parseDecade(params.decade);
  const plural = type === "tv_series" ? "سریال‌ها" : "فیلم‌ها";
  // Genre/decade pages are real landing pages ("بهترین فیلم‌های ترسناک دهه ۹۰").
  // Re-sorted or origin-filtered views duplicate them, so they stay out of the index.
  const duplicate = Boolean(params.similar_to) || (params.sort !== undefined && params.sort !== "score") || (params.origin ?? "all") !== "all" || (type === "movie" && params.runtime_under === "90");
  const canonical = buildHref(type, page, { genre, decade });

  const parts = [`بهترین ${plural}`];
  if (genre) parts[0] = `بهترین ${plural.replace("ها", "های")} ${genreLabel(genre)}`;
  if (decade) parts.push(`دهه ${toFaDigits(decade)}`);
  const base = parts.join(" ");
  const title = page > 1 ? `${base} — صفحهٔ ${toFaDigits(page)}` : base;
  const description = `رتبه‌بندی ${base} بر اساس امتیاز ترکیبی ${SITE_NAME}: رأی کاربران، امتیاز بیرونی و نتایج نبردها.`;

  return {
    title,
    description,
    alternates: { canonical },
    robots: duplicate ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: { type: "website", url: canonical, siteName: SITE_NAME, locale: SITE_LOCALE, title, description },
  };
}

export default async function RankingsPageRoute({
  searchParams,
}: {
  searchParams: Promise<RankingsSearchParams>;
}) {
  const params = await searchParams;
  const type = parseRankingType(params.type);
  const page = parsePage(params.page);
  const genre = params.genre?.trim() || undefined;
  const sort = parseSort(params.sort);
  const decade = parseDecade(params.decade);
  const origin = parseOrigin(params.origin);
  const runtimeUnder = type === "movie" && params.runtime_under === "90" ? 90 : undefined;
  const filters: Filters = { genre, sort, decade, origin, runtimeUnder };
  const similar = typeof params.similar_to === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(params.similar_to)
    ? { id: params.similar_to, title: typeof params.similar_title === "string" ? params.similar_title : "" }
    : undefined;

  let result: { items: PosterCardEntity[]; total: number | null } = { items: [], total: null };
  let source: SimilarRankingSource | undefined = similar;
  let loadError: string | null = null;
  try {
    if (similar) {
      const { items: related, source: metadata } = await getRelatedEntitiesWithSource(similar.id, PAGE_SIZE);
      source = metadata ?? source;
      const items = related.filter((item) => item.id !== similar.id && (item.entity_type === "movie" || item.entity_type === "tv_series"));
      result = { items, total: items.length };
    } else {
      result = await getRankingsPage(type, {
        page,
        page_size: PAGE_SIZE,
        genre,
        sort,
        origin,
        runtime_under: runtimeUnder,
        year_from: decade,
        year_to: decade ? decade + 9 : undefined,
      });
    }
  } catch (err) {
    loadError = err instanceof Error ? err.message : "خطا در دریافت اطلاعات";
  }

  const totalPages = result.total !== null ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : null;
  const hasNext = totalPages !== null ? page < totalPages : result.items.length === PAGE_SIZE;

  return (
    <main className="mx-auto max-w-7xl px-6 py-14">
      <NavTransitionProvider>
      <p className="kicker text-teal/80">The universe, ranked</p>
      <h1 className="font-display mt-3 text-3xl text-ink sm:text-4xl">{similar ? "آثار مشابه" : runtimeUnder ? "فیلم‌های زیر ۹۰ دقیقه" : "رتبه‌بندی کامل"}</h1>
      {!similar && runtimeUnder && (
        <TransitionLink href={buildHref(type, 1, { ...filters, runtimeUnder: undefined })} className="mt-2 inline-flex min-h-11 items-center text-sm text-gold">
          برداشتن فیلتر مدت
        </TransitionLink>
      )}
      {!similar && <p className="mt-2 text-sm text-muted">بر اساس امتیاز ترکیبی CinemaGozin — رأی کاربران به‌همراه داده‌های بیرونی.</p>}

      <SimilarRankingFilter source={source} clearHref={buildHref(type, 1, filters)} />

      {!similar && <div className="mt-8 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full border border-border bg-surface/60 p-1" role="tablist" aria-label="نوع رتبه‌بندی">
          {(
            [
              ["movie", "فیلم"],
              ["tv_series", "سریال"],
            ] as const
          ).map(([value, label]) => (
            <TransitionLink
              key={value}
              href={buildHref(value, 1, filters)}
              role="tab"
              aria-selected={type === value}
              className={`rounded-full px-4 py-1.5 text-sm transition ${type === value ? "bg-gold/15 text-gold" : "text-muted hover:text-ink"}`}
            >
              {label}
            </TransitionLink>
          ))}
        </div>

        <RankingFilters
          selects={[
            {
              label: "ژانر:",
              en: "GENRE",
              value: genre ?? "",
              options: [
                ["", "همه", buildHref(type, 1, { ...filters, genre: undefined })],
                ...(genre && !GENRES.includes(genre)
                  ? [[genre, genreLabel(genre), buildHref(type, 1, filters)] as const]
                  : []),
                ...GENRES.map((g) => [g, genreLabel(g), buildHref(type, 1, { ...filters, genre: g })] as const),
              ],
            },
            {
              label: "زبان:",
              en: "LANGUAGE",
              value: origin,
              options: ORIGIN_OPTIONS.map(([v, l]) => [v, l, buildHref(type, 1, { ...filters, origin: v })] as const),
            },
            {
              label: "دهه:",
              en: "DECADE",
              value: decade ? String(decade) : "",
              options: [
                ["", "همه", buildHref(type, 1, { ...filters, decade: undefined })],
                ...DECADES.map((d) => [String(d), toFaDigits(d), buildHref(type, 1, { ...filters, decade: d })] as const),
              ],
            },
            {
              label: "نمایش بر اساس:",
              en: "SORT BY",
              value: sort,
              options: SORT_OPTIONS.map(([v, l]) => [v, l, buildHref(type, 1, { ...filters, sort: v })] as const),
            },
          ]}
        />

        {result.total !== null && (
          <span className="text-xs text-muted">
            <span className="num">{toFaDigits(result.total)}</span> عنوان
          </span>
        )}
      </div>}

      <div className="mt-8">
        <NavTransitionBody contentKey={similar ? similarRankingsHref(similar) : buildHref(type, page, filters)}>
        {loadError ? (
          <div className="rounded-xl border border-gold/30 bg-gold/5 px-6 py-8 text-center text-muted">
            اتصال به CinemaGozin Core Engine برقرار نشد.
            <span className="num mt-1 block text-xs text-gold/70">{loadError}</span>
          </div>
        ) : result.items.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface/60 px-6 py-10 text-center text-muted">
            {similar ? "اثر مشابهی پیدا نشد." : "عنوانی با این فیلترها پیدا نشد."}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
            {result.items.map((item) => (
              similar ? (
                <div key={item.id} className="flex min-w-0 flex-col gap-2">
                  <PosterCard entity={item} fluid />
                  <AddToListMenu entity={item} compact />
                </div>
              ) : (
                <PosterCard key={item.id} entity={item} fluid />
              )
            ))}
          </div>
        )}
        </NavTransitionBody>
      </div>

      {!similar && !loadError && <RankingsPager page={page} totalPages={totalPages} hasNext={hasNext} hrefFor={(p) => buildHref(type, p, filters)} />}
      </NavTransitionProvider>
    </main>
  );
}

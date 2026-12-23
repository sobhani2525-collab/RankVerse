import type { Metadata } from "next";
import { NavTransitionBody, NavTransitionProvider, TransitionLink } from "@/components/NavTransition";
import RankingsPager from "@/components/RankingsPager";
import AddToListMenu from "@/components/entities/add-to-list-menu";
import PosterCard, { type PosterCardEntity } from "@/components/entities/poster-card";
import RankingGrid from "./RankingGrid";
import { imdbMinimums, moods, periods, periodLabel, runtimeLimits, yearRange, type Period } from "@/lib/discovery-filters";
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
  mood?: keyof typeof moods;
  sort?: string;
  decade?: number;
  origin?: string;
  runtimeUnder?: number;
  imdbMin?: number;
  period?: Period;
}

function buildHref(type: RankingType, page: number, f: Filters = {}): string {
  const qs = new URLSearchParams();
  if (type === "tv_series") qs.set("type", "tv_series");
  if (f.mood) qs.set("mood", f.mood);
  if (f.genre) qs.set("genre", f.genre);
  if (f.decade) qs.set("decade", String(f.decade));
  if (f.origin && f.origin !== "all") qs.set("origin", f.origin);
  if (f.sort && f.sort !== "score") qs.set("sort", f.sort);
  if (f.period && f.period !== "all") qs.set("period", f.period);
  if (f.imdbMin) qs.set("imdb_min", String(f.imdbMin));
  if (f.runtimeUnder && runtimeLimits(type).includes(f.runtimeUnder)) qs.set("runtime_under", String(f.runtimeUnder));
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return s ? `/rankings?${s}` : "/rankings";
}

type RankingsSearchParams = { type?: string; page?: string; mood?: string; genre?: string; sort?: string; decade?: string; origin?: string; runtime_under?: string; imdb_min?: string; period?: string; similar_to?: string; similar_title?: string };

export async function generateMetadata({ searchParams }: { searchParams: Promise<RankingsSearchParams> }): Promise<Metadata> {
  const params = await searchParams;
  const type = parseRankingType(params.type);
  const page = parsePage(params.page);
  const genre = GENRES.includes(params.genre ?? "") ? params.genre : undefined;
  const decade = parseDecade(params.decade);
  const plural = type === "tv_series" ? "سریال‌ها" : "فیلم‌ها";
  // Genre/decade pages are real landing pages ("بهترین فیلم‌های ترسناک دهه ۹۰").
  // Re-sorted or origin-filtered views duplicate them, so they stay out of the index.
  const duplicate = Boolean(params.similar_to) || (params.sort !== undefined && params.sort !== "score") || (params.origin ?? "all") !== "all" || Boolean(params.mood || params.runtime_under || params.imdb_min || params.period);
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
  const mood = (Object.keys(moods) as (keyof typeof moods)[]).find(key => key === params.mood);
  const genre = params.genre?.trim() || undefined;
  const sort = parseSort(params.sort);
  const decade = parseDecade(params.decade);
  const origin = parseOrigin(params.origin);
  const runtimeUnder = runtimeLimits(type).find(n => String(n) === params.runtime_under);
  const imdbMin = imdbMinimums.find(n => String(n) === params.imdb_min);
  const period = (Object.keys(periods) as Period[]).find(key => !decade && key === params.period) ?? "all";
  const filters: Filters = { mood, genre, sort, decade, origin, runtimeUnder, imdbMin, period };
  const filtered = Boolean(mood || genre || decade || origin !== "all" || runtimeUnder || imdbMin || period !== "all" || sort !== "score");
  const resetHref = buildHref(type, 1);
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
        mood,
        sort,
        origin,
        runtime_under: runtimeUnder,
        imdb_min: imdbMin,
        ...(decade ? { year_from: decade, year_to: decade + 9 } : yearRange(period)),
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
      <h1 className="font-display mt-3 text-3xl text-ink sm:text-4xl">{similar ? "آثار مشابه" : runtimeUnder ? `${type === "movie" ? "فیلم‌های" : "سریال‌ها با مدت معمول هر قسمت"} زیر ${toFaDigits(runtimeUnder)} دقیقه` : "رتبه‌بندی کامل"}</h1>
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

        <div className="contents max-sm:[&>div]:w-full max-sm:[&>div>button]:w-full max-sm:[&>div>button]:justify-between max-sm:[&>div>div]:w-full [&>div>button]:min-h-11 [&>div>button]:h-auto [&_.truncate]:whitespace-normal">
        <RankingFilters
          selects={[
            {
              label: "حس و حال:",
              en: "MOOD",
              value: mood ?? "",
              options: [
                ["", "فرقی نداره", buildHref(type, 1, { ...filters, mood: undefined })],
                ...(Object.keys(moods) as (keyof typeof moods)[]).map(key => [
                  key, moods[key], buildHref(type, 1, { ...filters, mood: key }),
                ] as const),
              ],
            },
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
              label: "مبدأ:",
              en: "ORIGIN",
              value: origin,
              options: ORIGIN_OPTIONS.map(([v, l]) => [v, v === "persian" ? "ایرانی" : l, buildHref(type, 1, { ...filters, origin: v })] as const),
            },
            {
              label: "دورهٔ زمانی:",
              en: "PERIOD",
              value: decade ? String(decade) : period,
              options: [
                ...(Object.keys(periods) as Period[]).map(key => [
                  key, key === "all" ? "همه" : periodLabel(key),
                  buildHref(type, 1, { ...filters, decade: undefined, period: key }),
                ] as const),
                ...DECADES.map(d => [String(d), `دههٔ ${toFaDigits(d)}`, buildHref(type, 1, { ...filters, period: undefined, decade: d })] as const),
              ],
            },
            {
              label: type === "movie" ? "مدت فیلم:" : "مدت معمول هر قسمت:",
              en: "RUNTIME",
              value: String(runtimeUnder ?? ""),
              options: [
                ["", "همه", buildHref(type, 1, { ...filters, runtimeUnder: undefined })],
                ...runtimeLimits(type).map(n => [String(n), `زیر ${toFaDigits(n)} دقیقه`, buildHref(type, 1, { ...filters, runtimeUnder: n })] as const),
              ],
            },
            {
              label: "حداقل IMDb:",
              en: "IMDB",
              value: String(imdbMin ?? ""),
              options: [
                ["", "همه", buildHref(type, 1, { ...filters, imdbMin: undefined })],
                ...imdbMinimums.map(n => [String(n), `${toFaDigits(n)} و بالاتر`, buildHref(type, 1, { ...filters, imdbMin: n })] as const),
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
        </div>

        {filtered && <TransitionLink href={resetHref} className="inline-flex min-h-11 items-center text-sm font-bold text-teal hover:underline">
          پاک کردن فیلترها
        </TransitionLink>}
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
            {!similar && filtered && (
              <div className="mt-3 flex flex-wrap justify-center gap-4 text-sm text-teal">
                {runtimeUnder && <TransitionLink href={buildHref(type, 1, { ...filters, runtimeUnder: undefined })}>بدون محدودیت زمان</TransitionLink>}
                {mood && <TransitionLink href={buildHref(type, 1, { ...filters, mood: undefined })}>بدون محدودیت حس و حال</TransitionLink>}
                {imdbMin && <TransitionLink href={buildHref(type, 1, { ...filters, imdbMin: undefined })}>بدون حداقل امتیاز</TransitionLink>}
                <TransitionLink href={resetHref}>نمایش همه</TransitionLink>
              </div>
            )}
          </div>
        ) : !similar ? (
          <RankingGrid items={result.items} />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
            {result.items.map((item) => (
              <div key={item.id} className="flex min-w-0 flex-col gap-2">
                <PosterCard entity={item} fluid posterAction="watchLater" />
                <AddToListMenu entity={item} compact />
              </div>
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

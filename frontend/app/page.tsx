import { SwordsIcon } from "@/components/list-detail/icons";
import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import HomeStats from "@/components/home/HomeStats";
import HomeHero from "@/components/home/HomeHero";
import Radar from "@/components/home/Radar";
import HomeDiscovery from "@/components/home/HomeDiscovery";
import { HomePicksProvider } from "@/components/home/HomePicks";
import HomeBattleRows from "@/components/home/HomeBattleRows";
import TasteBand from "@/components/home/TasteBand";
import SimilarTasters from "@/components/home/SimilarTasters";
import SuggestedPairCard from "@/components/home/SuggestedPairCard";
import FeaturedBattleRun from "@/components/home/FeaturedBattleRun";
import { getPublicFeaturedBattle } from "@/lib/tournament-server";
import HomeLists from "@/components/home/HomeLists";
import BackToTop from "@/components/BackToTop";
import {
  getRadar, getRankingsPage, getHeroGraphs, getListsTotal, getBattlesTotal, getPeoplePage, getMovieBySlug, getFeaturedLists,
} from "@/lib/api";
import { toHomeTitle } from "@/lib/home-data";
import { POOL_SIZE, weeklyFeaturedList } from "@/lib/home-lists";
import { rethrowOutsideBuild } from "@/lib/isr";
import { MovieDetail, MovieListItem } from "@/lib/types";

export const revalidate = 1800;

export const metadata: Metadata = { alternates: { canonical: "/" } };

// Backend load per home render is kept small and bounded: 3 list reads in
// parallel; as soon as the movie list lands, detail fetches for only the
// top DETAILED movies, at most DETAIL_CONCURRENCY at a time. Details feed the
// hero constellation's edges, hover cards, ranking-row metadata and genre
// clusters; titles past DETAILED simply render without them.
const DETAILED = 6;
const DETAIL_CONCURRENCY = 3;
const MOVIE_WINDOW = 24; // top 10 + "beyond the top 10"

/** Fetches movie details in small sequential batches; if an entire batch fails the backend is struggling, so the rest are skipped. */
async function fetchDetails(slugs: string[]): Promise<{ details: MovieDetail[] }> {
  const details: MovieDetail[] = [];
  for (let i = 0; i < slugs.length; i += DETAIL_CONCURRENCY) {
    const batch = await Promise.allSettled(slugs.slice(i, i + DETAIL_CONCURRENCY).map((slug) => getMovieBySlug(slug)));
    const ok = batch.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    details.push(...ok);
    if (ok.length === 0) break;
  }
  return { details };
}

async function HomeRadar() {
  const movies = await getRadar().catch(() => []);
  return <Radar movies={movies} />;
}

async function HomeFeaturedBattle() {
  const battle = await getPublicFeaturedBattle();
  const playable = battle?.mode === "pool" && battle.status === "active" && battle.participants.length >= 2;

  return (
    <div className={playable ? "grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : ""}>
      {playable && (
        <div className="flex items-center justify-center rounded-3xl border border-violet-light/30 bg-[radial-gradient(ellipse_at_top,#302651,#111528_65%)] px-4 py-6 text-center sm:px-7">
          <FeaturedBattleRun battle={battle} compact />
        </div>
      )}
      <HomeBattleRows exclude={playable ? battle.slug : undefined} />
    </div>
  );
}

export default function HomePage() {
  const moviePage = getRankingsPage("movie", { page_size: MOVIE_WINDOW });
  return (
    <main className="bg-[#0b0d1c]">
      <HomePicksProvider>
        <HomeDiscovery>
          <Suspense fallback={<div aria-hidden className="h-[min(calc(66vw_+_12px),320px)] lg:hidden" />}>
            <HomeRadar />
          </Suspense>
        </HomeDiscovery>
        <div id="home-galaxy" tabIndex={-1} className="scroll-mt-24">
          <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-8 sm:px-6" role="status">در حال بارگذاری کهکشان…</div>}>
            <HomeGalaxy />
          </Suspense>
        </div>
        <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted" role="status">در حال دریافت محتوای سینماگزین…</p>}>
          <HomeSections moviePage={moviePage} />
        </Suspense>
        <Suspense fallback={null}>
          <HomeStatistics moviePage={moviePage} />
        </Suspense>
      </HomePicksProvider>
    </main>
  );
}

async function HomeGalaxy() {
  const graphs = await getHeroGraphs().catch(() => []);
  return <HomeHero graphs={graphs} />;
}

async function HomeStatistics({ moviePage }: { moviePage: ReturnType<typeof getRankingsPage> }) {
  const [movies, tv, lists, people, battles] = await Promise.allSettled([
    moviePage,
    getRankingsPage("tv_series", { page_size: 10 }),
    getListsTotal(),
    getPeoplePage({ page_size: 1 }),
    getBattlesTotal(),
  ]);
  return (
    <HomeStats
      movieTotal={movies.status === "fulfilled" ? movies.value.total : null}
      tvTotal={tv.status === "fulfilled" ? tv.value.total : null}
      listTotal={lists.status === "fulfilled" ? lists.value : null}
      artistTotal={people.status === "fulfilled" ? people.value.total : null}
      battleTotal={battles.status === "fulfilled" ? battles.value : null}
    />
  );
}

async function HomeSections({ moviePage }: { moviePage: ReturnType<typeof getRankingsPage> }) {
  // Independent reads, fetched together; each failure only hides its own
  // section (movies failing shows the error state below). The movie
  // details chain off the movie list alone, so they don't wait for the
  // other two reads.
  const [movieRes, extrasRes, featuredListRes] = await Promise.allSettled([
    moviePage,
    moviePage.then((page) => fetchDetails(page.items.slice(0, DETAILED).map((m) => m.slug))),
    getFeaturedLists(POOL_SIZE),
  ]);

  const movies: MovieListItem[] = movieRes.status === "fulfilled" ? movieRes.value.items : [];
  if (movieRes.status === "rejected") rethrowOutsideBuild(movieRes.reason);
  const loadError =
    movieRes.status === "rejected"
      ? movieRes.reason instanceof Error
        ? movieRes.reason.message
        : "خطا در دریافت اطلاعات"
      : null;
  const featuredLists = featuredListRes.status === "fulfilled" ? featuredListRes.value : [];
  const featuredList = weeklyFeaturedList(featuredLists);

  const extras = extrasRes.status === "fulfilled" ? extrasRes.value : { details: [] };
  const detailById = new Map<string, MovieDetail>();
  extras.details.forEach((d) => detailById.set(d.id, d));

  const titles = movies.map((m, i) => toHomeTitle(m, i + 1, detailById.get(m.id)));
  const leader = titles[0] ?? null;

  if (loadError || !leader) {
    return (
      <>
        <TasteBand />
        <section className="mx-auto max-w-7xl px-6 py-14">
          {loadError ? (
            <div className="rounded-xl border border-gold/30 bg-gold/5 px-6 py-8 text-center text-muted">
              اتصال به CinemaGozin Core Engine برقرار نشد.
              <span className="num mt-1 block text-xs text-gold/70">{loadError}</span>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-surface/60 px-6 py-10 text-center text-muted">
              هنوز فیلمی همگام‌سازی نشده. اولین sync را از طریق API انجام دهید.
            </div>
          )}
        </section>
        <HomeLists featured={featuredList} initialPicked={featuredLists} />
      </>
    );
  }

  return (
    <>
      <TasteBand />
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-14" aria-label="نبردها">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-black text-ink sm:text-3xl">
              <SwordsIcon className="h-7 w-7 text-gold" /> میدان نبرد سینما
            </h2>
            <p className="mt-2 text-sm text-ink-dim">انتخاب کن، رقابت کن، سلیقه‌ات رو به چالش بکش!</p>
          </div>
          <Link href="/battles" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-violet-light hover:underline">
            مشاهده همه نبردها <span aria-hidden="true">←</span>
          </Link>
        </div>
        <Suspense fallback={<p role="status">در حال دریافت نبردها…</p>}>
          <HomeFeaturedBattle />
        </Suspense>
        <SuggestedPairCard />
      </section>
      <SimilarTasters />
      <HomeLists featured={featuredList} initialPicked={featuredLists} />
      <BackToTop />
    </>
  );
}

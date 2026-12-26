"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { useWatchLater } from "@/contexts/WatchLaterContext";
import { getMyRatings, getMyLists, getMyTasteDna, getWatchLaterItems, UserRating } from "@/lib/api";
import { TasteProfile, ListSummary, EntityMini } from "@/lib/types";
import { tournamentApi, TournamentSummary } from "@/lib/tournament";
import TournamentCard from "@/components/tournament/TournamentCard";
import Loading, { Spinner } from "@/components/Loading";
import TasteDnaSection from "@/components/TasteDnaSection";
import TasteDnaErrorState from "@/components/TasteDnaErrorState";
import TasteStarter from "@/components/profile/taste-starter";
import SimilarTasters from "@/components/profile/similar-tasters";
import EntityMedia from "@/components/entities/entity-media";
import PosterCard from "@/components/entities/poster-card";
import { AuthorAvatar } from "@/components/lists/list-card";
import ListTicketCard from "@/components/lists/list-ticket-card";
import { listSummaryToTicketCard } from "@/lib/entity-card-adapters";
import ProfileStats from "@/components/profile/profile-stats";
import ExpandableSection from "@/components/profile/expandable-section";
import ProfileEditor from "@/components/profile/profile-editor";
import IncompleteListCard, { isIncompleteList } from "@/components/profile/incomplete-list-card";
import AccountSettings from "@/components/profile/account-settings";
import { StarIcon, ListIcon, SwordsIcon, MessageCircleIcon } from "@/components/list-detail/icons";
import { draftListHref } from "@/lib/list-url";
import { toFaDigits } from "@/lib/format-number";
import { displayTitle } from "@/lib/title";
import CardTitle from "@/components/entities/card-title";
import { genreLabel } from "@/lib/genre-labels";

// TMDb poster base — اگه جای دیگه‌ای توی پروژه یه هلپر برای این داری
// (مثلاً lib/tmdb.ts)، به‌جای این ثابت از همون استفاده کن.
const TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w185";
// Items shown before "show all": one row at the widest breakpoint --
// six posters, or three of the larger list / battle cards.
const PREVIEW = 6;
const LIST_PREVIEW = 3;

function TrophyIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
      <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6" />
    </svg>
  );
}

export default function ProfilePage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();
  const { toggleWatchLater } = useWatchLater();
  const [editing, setEditing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [ratings, setRatings] = useState<UserRating[] | null>(null);
  const [loadingRatings, setLoadingRatings] = useState(true);
  const [ratingsError, setRatingsError] = useState<string | null>(null);

  const [lists, setLists] = useState<ListSummary[] | null>(null);
  const [loadingLists, setLoadingLists] = useState(true);
  const [listsError, setListsError] = useState<string | null>(null);

  const [taste, setTaste] = useState<TasteProfile | null>(null);
  const [loadingTaste, setLoadingTaste] = useState(true);
  const [tasteError, setTasteError] = useState<string | null>(null);
  const [tasteReloadKey, setTasteReloadKey] = useState(0);

  const [playedBattles, setPlayedBattles] = useState<TournamentSummary[]>([]);
  const [playedTotal, setPlayedTotal] = useState(0);

  const [watchLater, setWatchLater] = useState<EntityMini[] | null>(null);
  const [loadingWatchLater, setLoadingWatchLater] = useState(true);
  const [watchLaterError, setWatchLaterError] = useState<string | null>(null);

  // گارد احراز هویت
  useEffect(() => {
    if (!authLoading && !token) {
      router.replace("/login");
    }
  }, [authLoading, token, router]);

  // دریافت رتبه‌بندی‌های کاربر
  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    getMyRatings(token)
      .then((data) => {
        if (!cancelled) setRatings(data);
      })
      .catch(() => {
        if (!cancelled) setRatingsError("دریافت رتبه‌بندی‌ها با مشکل مواجه شد.");
      })
      .finally(() => {
        if (!cancelled) setLoadingRatings(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  // دریافت فهرست‌های ساخته‌شده توسط کاربر
  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    getMyLists(token)
      .then((data) => {
        if (!cancelled) setLists(data);
      })
      .catch(() => {
        if (!cancelled) setListsError("دریافت فهرست‌ها با مشکل مواجه شد.");
      })
      .finally(() => {
        if (!cancelled) setLoadingLists(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  // دریافت Taste DNA کاربر — section جدا و مستقل از رتبه‌بندی‌ها/فهرست‌ها،
  // با error state جدا از empty state (پروفایل واقعاً خالیه در مقابل
  // fetch شکست خورده): tasteReloadKey با هر بار retry تغییر می‌کنه تا
  // این effect دوباره اجرا بشه.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoadingTaste(true);
    setTasteError(null);

    getMyTasteDna(token)
      .then((data) => {
        if (!cancelled) setTaste(data);
      })
      .catch(() => {
        if (!cancelled) setTasteError("دریافت Taste DNA با مشکل مواجه شد.");
      })
      .finally(() => {
        if (!cancelled) setLoadingTaste(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, tasteReloadKey]);

  // Battles (pool or tournament) the user picked or voted in. Optional
  // extra like the old predicted-picks card: a failure just hides it.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    tournamentApi
      .minePage(token, { tab: "played", page_size: 24 })
      .then(({ items, total }) => {
        if (cancelled) return;
        setPlayedBattles(items);
        setPlayedTotal(total);
      })
      .catch(() => {
        if (!cancelled) setPlayedBattles([]);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  // فیلم/سریال‌هایی که با گزینه «بعداً تماشا می‌کنم» ذخیره شده‌اند
  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    getWatchLaterItems(token)
      .then((data) => {
        if (!cancelled) setWatchLater(data);
      })
      .catch(() => {
        if (!cancelled) setWatchLaterError("دریافت فهرست «بعداً می‌بینم» با مشکل مواجه شد.");
      })
      .finally(() => {
        if (!cancelled) setLoadingWatchLater(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  // The taste card renders as soon as the signed-in profile mounts. Anchors
  // further down wait for the sections above them to settle.
  const [hashScrolled, setHashScrolled] = useState(false);
  useEffect(() => {
    if (hashScrolled || authLoading || !user) return;
    const id = window.location.hash.slice(1);
    if (!id) return;
    if (id !== "my-taste" && (loadingTaste || loadingLists || loadingRatings || loadingWatchLater)) return;
    const target = document.getElementById(id);
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView({ block: "start" });
      setHashScrolled(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [hashScrolled, authLoading, user, loadingTaste, loadingLists, loadingRatings, loadingWatchLater]);

  const totalCount = ratings?.length ?? 0;
  const contribution = taste?.contribution_stats ?? null;
  const topGenres = taste?.dimensions.filter((genre) => genre.score > 50).slice(0, 3) ?? [];

  // Its own section after Taste DNA (it's a to-watch list, not part of the
  // taste reading); #watch-later deep links land here.
  const privateLists = (lists ?? []).filter((list) => list.visibility === "private");
  const incompleteLists = (lists ?? []).filter((list) => list.visibility !== "private" && isIncompleteList(list));
  const completeLists = (lists ?? []).filter((list) => !isIncompleteList(list));

  const watchLaterSection = (
    <ExpandableSection
      id="watch-later"
      en="WATCH LATER"
      fa="تماشا خواهم کرد"
      preview={PREVIEW}
      gridClassName="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
      fallback={
        loadingWatchLater ? (
          <Loading />
        ) : watchLaterError ? (
          <div className="rounded-2xl border border-border-soft bg-surface/60 px-5 py-8 text-center text-sm text-muted">{watchLaterError}</div>
        ) : (
          <div className="rounded-2xl border border-border-soft bg-surface/60 px-5 py-8 text-center">
            <p className="text-sm text-muted">هنوز چیزی را برای تماشای بعدی ذخیره نکرده‌اید.</p>
            <Link href="/" className="mt-3 inline-block text-sm text-gold hover:underline">
              رفتن به فهرست فیلم‌ها
            </Link>
          </div>
        )
      }
    >
      {(watchLater ?? []).map((entity) => (
        <PosterCard
          key={entity.id}
          entity={entity}
          fluid
          onRemove={(e) => {
            toggleWatchLater(e.id);
            setWatchLater((prev) => prev?.filter((x) => x.id !== e.id) ?? prev);
          }}
        />
      ))}
    </ExpandableSection>
  );

  if (authLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg">
        <Loading />
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-[1440px] px-4 pb-24 pt-10 lg:px-20 lg:pt-16">
      {/* --- Hero --- */}
      <div className="flex items-center gap-5 border-b border-border-soft pb-6 sm:pb-8">
        <AuthorAvatar
          author={{ username: user.username, avatarKey: user.avatar_key }}
          sizeClassName="h-20 w-20 md:h-24 md:w-24"
          textClassName="text-3xl md:text-4xl"
        />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl text-ink md:text-4xl">{user.display_name || user.username}</h1>
          <p className="num mt-1.5 text-right text-sm text-muted" dir="ltr">
            {user.display_name ? `@${user.username} · ` : ""}
            {user.email}
          </p>
          {user.bio && <p className="mt-3 max-w-xl whitespace-pre-line text-[15px] leading-8 text-ink/85">{user.bio}</p>}
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            aria-expanded={editing}
            className="mt-4 rounded-lg border border-border px-4 py-1.5 text-sm text-ink transition hover:border-gold/40 hover:text-gold"
          >
            {editing ? "بستن" : "ویرایش پروفایل"}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            className="mr-2 mt-4 rounded-lg border border-border px-4 py-1.5 text-sm text-muted transition hover:border-gold/40 hover:text-gold"
          >
            {settingsOpen ? "بستن تنظیمات" : "تنظیمات حساب"}
          </button>
        </div>
      </div>
      {editing && <ProfileEditor onDone={() => setEditing(false)} />}
      {settingsOpen && <AccountSettings />}

      <section id="my-taste" aria-labelledby="my-taste-title" className="mt-5 scroll-mt-24 rounded-2xl border border-teal/25 bg-surface px-4 py-4 sm:mt-6 sm:p-6">
        <h2 id="my-taste-title" className="text-lg font-extrabold text-ink sm:text-xl">سلیقهٔ سینمایی من</h2>
        {loadingTaste && <div className="mt-3"><Spinner className="h-5 w-5" /></div>}
        {!loadingTaste && tasteError && (
          <div className="mt-3"><TasteDnaErrorState onRetry={() => setTasteReloadKey((key) => key + 1)} /></div>
        )}
        {!loadingTaste && !tasteError && taste && (
          taste.snapshot ? (
            <>
              <p className="mt-2 text-sm font-semibold text-ink-dim">{taste.snapshot.label}</p>
              {topGenres.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {topGenres.map((genre) => (
                    <li key={genre.dimension_key} className="rounded-full bg-teal/10 px-2.5 py-1 text-xs text-teal">{genreLabel(genre.dimension_key)}</li>
                  ))}
                </ul>
              )}
              <details className="mt-2">
                <summary className="w-fit cursor-pointer py-3 text-sm font-semibold text-gold focus-visible:outline-gold">جزئیات سلیقه</summary>
                <TasteDnaSection profile={taste} />
              </details>
            </>
          ) : token && <TasteStarter key={user.id} token={token} />
        )}
      </section>

      <SimilarTasters key={user.id} />

      {/* --- Activity: non-zero counts + contribution level, one card --- */}
      {!loadingRatings && !loadingLists && !loadingTaste && (
        <div className="mt-10">
          <ProfileStats
            contributionScore={contribution?.contribution_score ?? null}
            stats={[
              { key: "ratings", value: totalCount, label: "امتیاز ثبت‌شده", icon: <StarIcon size={22} />, tone: "text-gold", href: "#my-ratings" },
              { key: "lists", value: lists?.length ?? 0, label: "فهرست ساخته‌شده", icon: <ListIcon size={22} />, tone: "text-teal", href: "#my-lists" },
              { key: "votes", value: contribution?.battles_count ?? 0, label: "رأی در نبردها", icon: <SwordsIcon size={22} />, tone: "text-violet-light" },
              { key: "played", value: playedTotal, label: "نبرد شرکت‌کرده", icon: <TrophyIcon />, tone: "text-violet-light", href: "#my-battles" },
              { key: "comments", value: contribution?.comments_count ?? 0, label: "نظر", icon: <MessageCircleIcon size={22} />, tone: "text-ink-dim" },
            ]}
          />
        </div>
      )}

      {watchLaterSection}

      {/* --- Unfinished lists (owner-only: this page is always the viewer's own) --- */}
      <div id="my-lists" className="scroll-mt-24">
        <ExpandableSection
          id="private-lists"
          en="PRIVATE LISTS"
          fa="فهرست‌های خصوصی من"
          aside={<Link href="/lists/new" className="text-xs font-semibold text-gold hover:underline">+ ساخت فهرست خصوصی</Link>}
          preview={LIST_PREVIEW}
          gridClassName="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
          fallback={<p className="text-sm text-dim">{loadingLists ? "در حال بارگذاری…" : listsError || "فهرست خصوصی را فقط خودتان می‌بینید. برای شروع یک فهرست بسازید."}</p>}
        >
          {privateLists.map((list) => (
            <Link key={list.id} href={draftListHref(list.slug)} className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-surface p-5 hover:border-teal">
              <span className="text-xs text-teal">خصوصی · {toFaDigits(list.item_count ?? 0)} آیتم</span>
              <strong className="line-clamp-2 text-ink">{list.title}</strong>
              <span className="mt-auto text-sm text-gold">مشاهده و ویرایش</span>
            </Link>
          ))}
        </ExpandableSection>
      </div>

      {incompleteLists.length > 0 && (
        <ExpandableSection
          id="my-incomplete-lists"
          en="UNFINISHED LISTS"
          fa="فهرست‌های نیمه‌کاره"
          preview={LIST_PREVIEW}
          gridClassName="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {incompleteLists.map((list) => (
            <IncompleteListCard key={list.id} list={list} />
          ))}
        </ExpandableSection>
      )}

      {/* --- Lists --- */}
      <ExpandableSection
        id="published-lists"
        en="PUBLIC LISTS"
        fa="فهرست‌های عمومی من"
        aside={
          <Link href="/lists/new" className="text-xs font-semibold text-gold hover:underline">
            + فهرست جدید
          </Link>
        }
        preview={LIST_PREVIEW}
        gridClassName="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3"
        fallback={
          loadingLists ? (
            <Loading />
          ) : listsError ? (
            <div className="rounded-2xl border border-border-soft bg-surface/60 px-5 py-8 text-center text-sm text-muted">{listsError}</div>
          ) : (
            <div className="rounded-2xl border border-border-soft bg-surface/60 px-5 py-8 text-center">
              <p className="text-sm text-muted">
                {incompleteLists.length > 0 ? "هنوز هیچ فهرستی را کامل منتشر نکرده‌اید." : "هنوز فهرستی منتشر نکرده‌اید."}
              </p>
              {incompleteLists.length === 0 && (
                <Link href="/lists/new" className="mt-4 inline-block text-sm text-gold hover:underline">
                  ساخت اولین فهرست
                </Link>
              )}
            </div>
          )
        }
      >
        {completeLists.map((list) => (
          <ListTicketCard key={list.id} list={listSummaryToTicketCard(list)} />
        ))}
      </ExpandableSection>

      {/* --- Battles played --- */}
      {playedBattles.length > 0 && (
        <ExpandableSection
          id="my-battles"
          en="YOUR BATTLES"
          fa="نبردهایی که در آن شرکت کرده‌اید"
          preview={LIST_PREVIEW}
          total={playedTotal}
          gridClassName="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {playedBattles.map((b) => (
            <TournamentCard key={b.slug} battle={b} />
          ))}
        </ExpandableSection>
      )}

      {/* --- Ratings --- */}
      <ExpandableSection
        id="my-ratings"
        en="YOUR RATINGS"
        fa="امتیازهای شما"
        preview={PREVIEW}
        gridClassName="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 lg:gap-5"
        fallback={
          loadingRatings ? (
            <Loading />
          ) : ratingsError ? (
            <div className="rounded-2xl border border-border-soft bg-surface/60 px-5 py-8 text-center text-sm text-muted">{ratingsError}</div>
          ) : (
            <div className="rounded-2xl border border-border-soft bg-surface/60 px-5 py-8 text-center">
              <p className="text-sm text-muted">هنوز به هیچ فیلمی امتیاز نداده‌اید.</p>
              <Link href="/" className="mt-4 inline-block text-sm text-gold hover:underline">
                رفتن به فهرست فیلم‌ها
              </Link>
            </div>
          )
        }
      >
        {(ratings ?? []).map((r) => {
          const title = displayTitle({ title: r.movie_title, title_fa: r.movie_title_fa });
          return (
            <Link key={r.id} href={`/movies/${r.movie_slug}`} className="group flex flex-col gap-2">
            <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-border-soft bg-surface2">
              <EntityMedia
                src={r.movie_poster_path ? `${TMDB_POSTER_BASE}${r.movie_poster_path}` : null}
                alt={title}
                mediaKind="image"
              />
              <div
                className="num pointer-events-none absolute right-2 top-2 flex items-center gap-1 rounded-full border border-gold/40 px-2 py-0.5 text-xs font-bold text-gold backdrop-blur-sm"
                style={{ background: "rgba(7,11,22,.85)" }}
                aria-label={`امتیاز شما: ${r.score} از ۵`}
              >
                ★ {toFaDigits(r.score)}
              </div>
            </div>
            <span className="min-w-0 text-sm font-bold text-ink transition group-hover:text-teal">
              <CardTitle entity={{ title: r.movie_title, title_fa: r.movie_title_fa }} className="truncate" />
            </span>
          </Link>
          );
        })}
      </ExpandableSection>
    </main>
  );
}

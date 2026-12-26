"use client";

import { useCallback, useEffect, useState } from "react";
import PosterImage from "@/components/battle/PosterImage";
import { SwordsIcon } from "@/components/list-detail/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import { PairSuggestion, PairSuggestionEntity, getPairSuggestion } from "@/lib/api";
import { tournamentApi, tournamentHref } from "@/lib/tournament";
import { displayTitle } from "@/lib/title";
import { toFaDigits } from "@/lib/format-number";

const poster = (e: PairSuggestionEntity) => (e.poster_path ? `https://image.tmdb.org/t/p/w185${e.poster_path}` : null);

/** «Make a battle from your ratings»: two titles you scored the same, a VS, and rivals from the graph. */
export default function SuggestedPairCard() {
  const router = useRouter();
  const { isAuthenticated, loading: authLoading, getToken } = useAuth();
  const { openLoginModal } = useAuthGate();
  const [data, setData] = useState<PairSuggestion | null>(null);
  const [rival, setRival] = useState<PairSuggestionEntity | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "error">("loading");
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) return setState("none");
    setState("loading");
    try {
      const next = await getPairSuggestion(token);
      setData(next);
      setRival(next?.rivals[0] ?? null);
      setState(next ? "ready" : "none");
    } catch {
      setState("error");
    }
  }, [getToken]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) return setState("none");
    void load();
  }, [authLoading, isAuthenticated, load]);

  const banner = "mt-5 rounded-3xl border border-violet-light/30 bg-gradient-to-l from-[#29234b] via-[#161a31] to-[#122c34] p-5 sm:px-8";
  const action = "inline-flex min-h-11 items-center justify-center rounded-xl bg-gradient-to-l from-[#a99bff] to-[#5fd8bf] px-6 text-sm font-extrabold text-[#0b0d1c]";
  if (!authLoading && (!isAuthenticated || state === "none")) {
    return (
      <section className={`${banner} flex flex-wrap items-center gap-5`} aria-label="پیشنهاد ساخت نبرد">
        <SwordsIcon className="hidden h-14 w-14 text-gold sm:block" />
        <div className="grow">
          <h3 className="text-lg font-extrabold text-ink">فیلم‌های محبوبت رو به چالش بکش</h3>
          <p className="mt-1 text-sm leading-7 text-ink-dim">رقیب‌ها رو انتخاب کن و ببین بقیه به کدوم فیلم رأی می‌دن.</p>
        </div>
        {isAuthenticated ? <Link href="/battles/new" className={action}>ساخت نبرد</Link> : (
          <button type="button" onClick={() => openLoginModal()} className={action}>ورود و ساخت نبرد</button>
        )}
      </section>
    );
  }
  if (state === "loading") return <div className="mt-4 h-28 animate-pulse rounded-3xl bg-surface2/50" aria-busy="true" />;
  if (state === "error" || !data) {
    return (
      <p role="alert" className="mt-4 text-sm text-muted">
        پیشنهاد ساخت نبرد دریافت نشد. <button type="button" onClick={() => void load()} className="underline">تلاش دوباره</button>
      </p>
    );
  }

  // The second film's slot shows the picked rival; a battle needs 4 entries, so publish uses the pair + two rivals.
  const second = rival ?? data.right;
  const others = data.rivals.filter((r) => r.id !== rival?.id);
  const canPublish = data.rivals.length >= 2;

  async function publish() {
    const token = getToken();
    if (!token || !data || publishing) return;
    setPublishing(true);
    setError(null);
    try {
      const ids = [data.left, second, data.right, ...data.rivals]
        .map((e) => e.id)
        .filter((id, i, all) => all.indexOf(id) === i)
        .slice(0, 4);
      const { slug } = await tournamentApi.create(token, {
        title: `${displayTitle(data.left)} یا ${displayTitle(second)}؟`,
        entity_type: data.category as "movie" | "tv_series",
        bracket_size: 4,
      });
      await tournamentApi.setEntries(token, slug, ids);
      await tournamentApi.publish(token, slug, { visibility: "public" });
      router.push(tournamentHref(slug));
    } catch (e) {
      setError(e instanceof Error ? e.message : "انتشار ممکن نشد");
      setPublishing(false);
    }
  }

  return (
    <section
      aria-label="پیشنهاد ساخت نبرد"
      className="relative mx-auto mt-6 grid max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#14172b] shadow-lg md:grid-cols-[21rem_1fr]"
    >
      <div className="relative flex items-center justify-center gap-4 bg-[radial-gradient(ellipse_at_center,#584180_0%,#25203f_62%,#191a32_100%)] px-5 py-8">
        {[data.left, second].map((e, index) => (
          <div key={e.id} className={`relative w-[42%] max-w-32 overflow-hidden rounded-xl border border-white/25 bg-surface2 shadow-xl motion-safe:transition-transform hover:rotate-0 ${index ? "-rotate-6" : "rotate-6"}`}>
            <div className="relative aspect-[2/3]">
              <PosterImage src={poster(e)} sizes="128px" />
            </div>
            <p title={displayTitle(e)} className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent px-2 pb-3 pt-10 text-center text-sm font-bold text-white">
              <bdi className="line-clamp-2">{e.title_fa || e.title}</bdi>
            </p>
          </div>
        ))}
        <span aria-hidden="true" className="absolute grid h-12 w-12 place-items-center rounded-full border border-gold bg-[#161326] text-base font-black italic text-gold shadow-[0_0_24px_#f5b94a66]">VS</span>
      </div>
      <div className="relative flex min-w-0 flex-col justify-center border-t border-dashed border-white/20 p-5 text-center md:border-r md:border-t-0 md:px-9 md:py-7 md:text-right">
        <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-bold md:justify-start">
          <span className="inline-flex items-center gap-2 text-violet-light">
            <SwordsIcon className="h-4 w-4" /> نبرد پیشنهادی برای تو
          </span>
          {!rival && (
            <span className="rounded-full bg-gold/10 px-3 py-1 text-gold">★ امتیاز تو به هر دو {toFaDigits(data.score)}</span>
          )}
        </div>
        <h3 className="mt-3 text-xl font-black leading-9 text-ink sm:text-2xl">کدوم رو بیشتر دوست داری؟</h3>
        <p className="mt-2 text-sm leading-6 text-ink-dim">
          <bdi>{data.left.title_fa || data.left.title}</bdi>
          <span className="mx-2 text-gold">یا</span>
          <bdi>{second.title_fa || second.title}</bdi>
        </p>
        {others.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 md:justify-start">
            <span className="me-1 text-xs text-ink-dim">تغییر حریف</span>
            {data.rivals.map((r) => (
              <button
                key={r.id}
                type="button"
                title={displayTitle(r)}
                disabled={publishing}
                onClick={() => setRival(r)}
                aria-pressed={rival?.id === r.id}
                aria-label={`حریف: ${displayTitle(r)}`}
                className={`relative h-[66px] w-11 overflow-hidden rounded-lg bg-surface2 focus-visible:outline-gold ${rival?.id === r.id ? "ring-2 ring-gold" : "opacity-70 hover:opacity-100"}`}
              >
                <PosterImage src={poster(r)} sizes="44px" />
              </button>
            ))}
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-xs text-gold">{error}</p>}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3 md:justify-start">
          {canPublish ? (
            <button type="button" onClick={publish} disabled={publishing} className={`${action} disabled:opacity-60`}>
              {publishing ? "در حال انتشار…" : "انتشار نبرد"}
            </button>
          ) : (
            <Link href="/battles/new" className={action}>ساخت نبرد</Link>
          )}
          <button type="button" disabled={publishing} onClick={() => void load()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-bold text-ink transition hover:bg-white/10">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h2c6 0 8 12 14 12h2m-3-3 3 3-3 3M3 18h2c2 0 3-1 5-3m4-6c2-2 3-3 5-3h2m-3-3 3 3-3 3" />
            </svg>
            جفت دیگر
          </button>
        </div>
      </div>
    </section>
  );
}

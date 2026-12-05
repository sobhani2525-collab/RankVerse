"use client";

import Link from "next/link";
import Image from "next/image";
import { createContext, useContext, useEffect, useState } from "react";
import CardTitle from "@/components/entities/card-title";
import WatchLaterButton from "@/components/entities/watch-later-button";
import { getRankingsPage, getRelatedEntities, getWatchedEntityIds, toggleWatched } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { detailPathFor } from "@/lib/entity-routes";
import { trackDiscovery } from "@/lib/discovery-analytics";
import { toFaDigits } from "@/lib/format-number";
import { genreLabel } from "@/lib/genre-labels";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { displayTitle } from "@/lib/title";
import { useHomePicks } from "./HomePicks";

type Choice = { id: string; title: string; title_fa?: string | null; href: string; poster?: string | null; year?: number | null; runtime?: number | null; label?: string; reason?: string; type?: string; role?: "general" | "short" | "discovery" };

const DAY_MS = 86_400_000;
const TEHRAN_OFFSET_MS = 210 * 60_000;
const BATCH_SIZE = 3;
const PAGE_SIZE = 12;
const TYPES = [["", "همه"], ["movie", "فیلم"], ["tv_series", "سریال"]] as const;
const MOODS = [["", "همه"], ["comedy", "خنده‌دار"], ["action", "پرهیجان"], ["mystery", "معمایی"], ["family", "خانوادگی"], ["romance", "عاشقانه"], ["animation", "انیمیشن"]] as const;
type ScreenType = (typeof TYPES)[number][0];
const WATCHED_KEY = "cinemagozin:tonight-watched";
const DISMISSED_KEY = "cinemagozin:tonight-dismissed";
const UNDO_MS = 10_000;
const actionClass = "min-h-11 px-2 text-sm font-bold text-teal hover:underline disabled:opacity-50";
const choiceGridClass = "mt-3 grid gap-3 md:grid-cols-3";
const choiceFrameClass = "flex min-w-0 flex-col rounded-2xl border border-violet-light/20 bg-gradient-to-bl from-[#25213d] to-[#14182c] p-3";
const TonightActions = createContext<{
  watched: ReadonlySet<string>;
  dismissed: ReadonlySet<string>;
  busy: boolean;
  markWatched: (choice: Choice) => void;
  dismiss: (choice: Choice) => void;
  showSimilar: (choice: Choice) => void;
} | null>(null);

function PickFilters<Value extends string>({ label, options, value, onChange }: {
  label: string;
  options: ReadonlyArray<readonly [Value, string]>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="mb-2 text-xs font-bold text-ink-dim">{label}</legend>
      {options.map(([key, title]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className="min-h-11 rounded-full border border-border px-3 text-sm text-ink-dim hover:border-teal aria-pressed:border-teal aria-pressed:bg-teal/15 aria-pressed:text-teal">
          {title}
        </button>
      ))}
    </fieldset>
  );
}

function buildRounds(groups: Choice[][]): Choice[][] {
  const used = new Set<string>();
  const rounds: Choice[][] = [];
  for (let index = 0; index < Math.max(0, ...groups.map((group) => group.length)); index++) {
    const round = groups.flatMap((group) => {
      const choice = group.find((item) => !used.has(item.id));
      if (!choice) return [];
      used.add(choice.id);
      return [choice];
    });
    if (round.length) rounds.push(round);
  }
  return rounds;
}

function compactSimilarityReason(reason: string) {
  const details = reason.split(" • ");
  const genres = details.find((detail) => detail.startsWith("ژانر مشترک:"));
  const sharedGenre = genres?.slice("ژانر مشترک:".length).trim().split(/[،,]/)[0];
  const connection = details.some((detail) => detail.includes("کارگردانی کرده"))
    ? "کارگردان مشترک"
    : details.some((detail) => detail.includes("بازی کرده")) ? "بازیگر مشترک" : "";
  return [sharedGenre ? `${genreLabel(sharedGenre)} · ژانر مشترک` : "", connection].filter(Boolean).join(" · ")
    || (reason === "ژانر مشترک" ? reason : "شباهت کلی");
}

export default function TonightChoices({ fallback, groups }: { fallback: Choice[]; groups?: Choice[][] }) {
  const [type, setType] = useState<ScreenType>("");
  const [genre, setGenre] = useState("");
  const [similar, setSimilar] = useState<Choice | null>(null);
  const { user, getToken, token } = useAuth();
  const [guestWatched, setGuestWatched] = useState<string[]>([]);
  const [accountWatched, setAccountWatched] = useState<{ userId: string; ids: string[] }>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [undo, setUndo] = useState<{ choice: Choice; userId: string | undefined } | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const userId = user?.id;
  const savedIds = accountWatched?.userId === userId ? accountWatched?.ids : undefined;
  const watched = new Set(userId ? savedIds : guestWatched);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(WATCHED_KEY) ?? "[]");
      if (Array.isArray(stored)) setGuestWatched(stored.filter((id): id is string => typeof id === "string"));
    } catch {}
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refreshDismissed() {
      const now = Date.now() + TEHRAN_OFFSET_MS;
      try {
        const stored = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "null");
        setDismissed(stored?.day === Math.floor(now / DAY_MS) && Array.isArray(stored.ids)
          ? stored.ids.filter((id: unknown): id is string => typeof id === "string")
          : []);
      } catch { setDismissed([]); }
      timer = setTimeout(refreshDismissed, DAY_MS - now % DAY_MS);
    }
    refreshDismissed();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  function dismiss(choice: Choice) {
    const ids = [...dismissed, choice.id];
    setDismissed(ids);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify({ day: Math.floor((Date.now() + TEHRAN_OFFSET_MS) / DAY_MS), ids }));
    } catch {}
  }

  useEffect(() => {
    if (!token || !userId) return;
    let active = true;
    getWatchedEntityIds(token).then((ids) => {
      if (active) setAccountWatched((previous) => ({
        userId,
        ids: [...new Set([...ids, ...(previous?.userId === userId ? previous.ids : [])])],
      }));
    }).catch(() => {});
    return () => { active = false; };
  }, [token, userId]);

  async function changeWatched(choice: Choice, next: boolean) {
    if (busy || (next && watched.has(choice.id))) return;
    setFeedback("");
    setUndo(null);
    function confirm(changed: boolean) {
      if (next && changed) setUndo({ choice, userId });
      setFeedback(next
        ? userId ? `«${displayTitle(choice)}» در سابقهٔ تماشا ثبت شد.` : `«${displayTitle(choice)}» از پیشنهادها کنار گذاشته شد.`
        : `علامت تماشای «${displayTitle(choice)}» برداشته شد.`);
    }
    if (!userId) {
      const ids = next ? [...guestWatched, choice.id] : guestWatched.filter((id) => id !== choice.id);
      setGuestWatched(ids);
      try { localStorage.setItem(WATCHED_KEY, JSON.stringify(ids)); } catch {}
      confirm(true);
      return;
    }
    setBusy(true);
    try {
      const authToken = getToken();
      if (!authToken) throw new Error("Missing session");
      const ids = await getWatchedEntityIds(authToken);
      const changed = ids.includes(choice.id) !== next;
      if (changed && (await toggleWatched(authToken, choice.id)).watched !== next) {
        throw new Error("Watched mark was not saved");
      }
      setAccountWatched({ userId, ids: next ? [...new Set([...ids, choice.id])] : ids.filter((id) => id !== choice.id) });
      confirm(changed);
    } catch {
      if (!next) setUndo({ choice, userId });
      setFeedback(next ? "ثبت تماشا ممکن نشد. دوباره تلاش کن." : "بازگردانی ممکن نشد. دوباره تلاش کن.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <TonightActions.Provider value={{ watched, dismissed: new Set(dismissed), busy, markWatched: (choice) => changeWatched(choice, true), dismiss, showSimilar: setSimilar }}>
      {!similar && (
        <div className="my-3 flex flex-wrap gap-x-5 gap-y-2">
          <PickFilters label="نوع اثر" options={TYPES} value={type} onChange={setType} />
          <PickFilters label="حال‌وهوای امشب" options={MOODS} value={genre} onChange={setGenre} />
        </div>
      )}
      {feedback && (
        <p className="mt-2 text-sm text-ink-dim">
          <span role="status">{feedback}</span>
          {undo && undo.userId === userId && (
            <button type="button" className={`${actionClass} ms-1 inline-block align-baseline`} disabled={busy} onClick={() => changeWatched(undo.choice, false)}>بازگردانی</button>
          )}
        </p>
      )}
      <div hidden={Boolean(similar)}>
        {type || genre
          ? <FilteredChoices key={`${type}:${genre}`} type={type} genre={genre} />
          : <DailyChoices fallback={fallback} groups={groups} />}
      </div>
      {similar && <SimilarChoices key={similar.id} source={similar} onBack={() => setSimilar(null)} />}
    </TonightActions.Provider>
  );
}

function SimilarChoices({ source, onBack }: { source: Choice; onBack: () => void }) {
  const { watched, dismissed } = useContext(TonightActions)!;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Choice[] | "error" | null>(null);
  useEffect(() => {
    let active = true;
    getRelatedEntities(source.id, 24).then((items) => {
      if (!active) return;
      setResult(items.flatMap((item): Choice[] => {
        const href = detailPathFor(item.entity_type, item.slug);
        if (!href || item.id === source.id || !["movie", "tv_series"].includes(item.entity_type)) return [];
        return [{
          id: item.id, href, title: item.title, title_fa: item.title_fa, year: item.year, type: item.entity_type,
          label: item.entity_type === "tv_series" ? "سریال" : "فیلم",
          reason: item.reason ? compactSimilarityReason(item.reason) : undefined,
          poster: item.poster_path ? `https://image.tmdb.org/t/p/w185${item.poster_path}` : null,
        }];
      }));
    }).catch(() => { if (active) setResult("error"); });
    return () => { active = false; };
  }, [source.id, attempt]);
  const choices = Array.isArray(result) ? result.filter((choice) => !watched.has(choice.id) && !dismissed.has(choice.id)) : [];
  choices.sort((a, b) => Number(b.type === source.type) - Number(a.type === source.type));
  return (
    <section aria-label="آثار مشابه" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 className="font-bold text-ink">شبیه «{displayTitle(source)}»</h3>
        <button type="button" className={actionClass} onClick={onBack}>بازگشت به پیشنهادها</button>
      </div>
      {result === null && <ChoiceLoading label="در حال دریافت آثار مشابه" />}
      {result === "error" && <p className="text-sm text-muted">دریافت آثار مشابه ممکن نشد. <button type="button" className={actionClass} onClick={() => {
        setResult(null);
        setAttempt((value) => value + 1);
      }}>تلاش دوباره</button></p>}
      {Array.isArray(result) && !choices.length && <p className="text-sm text-muted">اثر مشابهی برای پیشنهاد پیدا نشد.</p>}
      <ChoiceList choices={choices.slice(0, BATCH_SIZE)} compactReason />
      {Array.isArray(result) && (
        <Link href={similarRankingsHref({ id: source.id, title: displayTitle(source) })} className={`inline-flex items-center ${actionClass}`}>
          موارد بیشتر
        </Link>
      )}
    </section>
  );
}

function FilteredChoices({ type, genre }: { type: ScreenType; genre: string }) {
  const { watched, dismissed } = useContext(TonightActions)!;
  const [request, setRequest] = useState({ page: 1 });
  const [result, setResult] = useState({ choices: [] as Choice[], hasMore: true });
  const [start, setStart] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;
    const types = type ? [type] : ["movie", "tv_series"] as const;
    const { page } = request;
    Promise.all(types.map(async (kind) => {
      const { items, total } = await getRankingsPage(kind, { page, page_size: PAGE_SIZE, genre: genre || undefined }, { fresh: true });
      const choices = items.map((item): Choice => ({
        id: item.id,
        title: item.title,
        title_fa: item.title_fa,
        href: detailPathFor(kind, item.slug)!,
        poster: item.poster_path ? `https://image.tmdb.org/t/p/w185${item.poster_path}` : item.media?.image_url,
        year: item.year,
        runtime: kind === "movie" ? item.runtime : undefined,
        type: kind,
        label: kind === "movie" ? "فیلم" : "سریال",
      }));
      return { choices, hasMore: total === null ? items.length === PAGE_SIZE : page * PAGE_SIZE < total };
    })).then((pages) => {
      if (!active) return;
      const choices = Array.from({ length: PAGE_SIZE }, (_, index) =>
        pages.flatMap((entry) => entry.choices.slice(index, index + 1)),
      ).flat();
      setResult((previous) => {
        const unique = new Map(previous.choices.map((choice) => [choice.id, choice]));
        for (const choice of choices) unique.set(choice.id, choice);
        return { choices: [...unique.values()], hasMore: pages.some((entry) => entry.hasMore) };
      });
      setStatus("ready");
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [type, genre, request]);

  const remaining = result.choices.slice(start).filter((choice) => !watched.has(choice.id) && !dismissed.has(choice.id));
  const visible = remaining.slice(0, BATCH_SIZE);
  const lastVisible = visible.at(-1);
  const nextStart = lastVisible ? result.choices.indexOf(lastVisible, start) + 1 : result.choices.length;
  const canAdvance = remaining.length > BATCH_SIZE || result.hasMore;
  function advance() {
    if (remaining.length > BATCH_SIZE) {
      setStart(nextStart);
    } else {
      setStart(result.choices.length);
      setStatus("loading");
      setRequest({ page: request.page + 1 });
    }
  }

  return (
    <div aria-live="polite" aria-busy={status === "loading"}>
      <ChoiceList choices={visible} />
      {status === "loading" && <ChoiceLoading label="در حال دریافت پیشنهادها" />}
      {status === "error" && (
        <p className="my-3 text-sm text-muted">دریافت پیشنهادها ممکن نشد.{" "}
          <button type="button" className="min-h-11 font-bold text-teal" onClick={() => {
            setStatus("loading");
            setRequest({ page: request.page });
          }}>تلاش دوباره</button>
        </p>
      )}
      {status === "ready" && (
        canAdvance
          ? <button type="button" className="min-h-11 text-sm font-bold text-teal hover:underline" onClick={advance}>سه پیشنهاد دیگر</button>
          : <p className="mt-2 text-sm text-muted">{visible.length ? "به پایان پیشنهادهای این ترکیب رسیدی." : "پیشنهاد تازه‌ای برای این ترکیب پیدا نشد."}</p>
      )}
    </div>
  );
}

function DailyChoices({ fallback, groups }: { fallback: Choice[]; groups?: Choice[][] }) {
  const { watched, dismissed } = useContext(TonightActions)!;
  const [{ day, offset }, setRotation] = useState({ day: 0, offset: 0 });
  const rounds = groups ? buildRounds(groups.map((group) => group.filter((choice) => !watched.has(choice.id)))) : [];
  const roundCount = rounds.filter((choices) => choices.length === 3).length || rounds.length;
  const round = roundCount ? (day + offset) % roundCount : 0;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function updateDay() {
      const now = Date.now() + TEHRAN_OFFSET_MS;
      const day = Math.floor(now / DAY_MS);
      setRotation((current) => current.day === day ? current : { day, offset: 0 });
      timer = setTimeout(updateDay, DAY_MS - now % DAY_MS);
    }
    updateDay();
    return () => clearTimeout(timer);
  }, []);

  const personalized = (useHomePicks() ?? []).flatMap(({ entity, year, reason_genres }): Choice[] => {
    const href = detailPathFor(entity.entity_type, entity.slug);
    return href && !watched.has(entity.id) && (entity.entity_type === "movie" || entity.entity_type === "tv_series") ? [{
      id: entity.id,
      title: entity.title,
      title_fa: entity.title_fa,
      href,
      poster: entity.poster_path ? `https://image.tmdb.org/t/p/w185${entity.poster_path}` : null,
      year,
      type: entity.entity_type,
      label: "نزدیک به سلیقهٔ تو",
      reason: reason_genres?.length
        ? `ژانر مشترک با علاقه‌مندی‌هایت: ${reason_genres.slice(0, 2).map(genreLabel).join(" و ")}.`
        : "بر اساس الگوی سلیقهٔ سینمایی تو.",
    }] : [];
  });
  const themed = rounds[round] ?? fallback.filter((choice) => !watched.has(choice.id));
  const start = personalized.length ? (day + offset) % personalized.length : 0;
  const orderedPicks = [...personalized.slice(start), ...personalized.slice(0, start)];
  const reserved = themed.filter((choice) => choice.role === "short" || choice.role === "discovery");
  const tastePick = orderedPicks.find((pick) => !reserved.some((choice) => choice.id === pick.id));
  const dailyChoices = tastePick
    ? [
        tastePick,
        ...reserved,
        ...(rounds[round] ?? []),
        ...orderedPicks,
      ].filter((choice, index, picks) => picks.findIndex((pick) => pick.id === choice.id) === index).slice(0, BATCH_SIZE)
    : themed;
  const used = new Set(dailyChoices.map((choice) => choice.id));
  const alternatives = [...orderedPicks, ...rounds.slice(round + 1).flat(), ...rounds.slice(0, round).flat(), ...fallback]
    .filter((choice) => !watched.has(choice.id) && !dismissed.has(choice.id));
  const choices = dailyChoices.flatMap((choice) => {
    if (!dismissed.has(choice.id)) return [choice];
    const replacement = alternatives.find((item) => !used.has(item.id) && item.role === choice.role)
      ?? alternatives.find((item) => !used.has(item.id));
    if (!replacement) return [];
    used.add(replacement.id);
    return [replacement];
  });

  return (
    <>
      <ChoiceList choices={choices} personalized={personalized} />
      {!choices.length && <p className="mt-2 text-sm text-muted">پیشنهاد تازه‌ای برای امشب پیدا نشد.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        {tastePick && <p className="text-sm text-ink-dim">بر اساس سلیقهٔ سینمایی تو</p>}
        {roundCount > 1 && (
          <button type="button" onClick={() => setRotation((current) => ({ ...current, offset: current.offset + 1 }))} className="inline-flex min-h-11 items-center rounded-lg border border-teal/40 bg-teal/10 px-3 text-sm font-bold text-teal hover:bg-teal/20 focus-visible:outline-gold">
            {rounds[(round + 1) % roundCount].length === 3 ? "سه پیشنهاد دیگر" : "پیشنهادهای دیگر"}
          </button>
        )}
        <Link href={personalized.length > 0 ? "#taste-picks" : "/rankings"} className="ms-auto inline-flex min-h-11 items-center text-sm font-bold text-gold hover:underline focus-visible:outline-gold">
          انتخاب‌های بیشتر
        </Link>
      </div>
    </>
  );
}

function ChoiceLoading({ label }: { label: string }) {
  return (
    <>
      <span role="status" className="sr-only">{label}</span>
      <ul aria-hidden="true" className={choiceGridClass}>
        {Array.from({ length: BATCH_SIZE }, (_, index) => (
          <li key={index} className={choiceFrameClass}>
            <div className="flex gap-3 motion-safe:animate-pulse">
              <div className="aspect-[2/3] w-[84px] shrink-0 rounded-lg bg-violet-light/15 lg:w-[104px]" />
              <div className="min-w-0 flex-1 space-y-3 pt-2">
                <div className="h-4 w-4/5 rounded bg-violet-light/20" />
                <div className="h-3 w-2/5 rounded bg-violet-light/15" />
                <div className="h-3 w-3/5 rounded bg-violet-light/15" />
              </div>
            </div>
            <div className="mt-3 flex gap-2 border-t border-violet-light/15 pt-2 motion-safe:animate-pulse">
              <div className="h-11 w-20 rounded-lg bg-violet-light/15" />
              <div className="size-11 rounded-lg bg-teal/10" />
              <div className="ms-auto size-11 rounded-lg bg-violet-light/10" />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function ChoiceList({ choices, personalized = [], compactReason = false }: { choices: Choice[]; personalized?: Choice[]; compactReason?: boolean }) {
  const actions = useContext(TonightActions)!;
  if (!choices.length) return null;
  return (
    <ul className={choiceGridClass}>
      {choices.map((choice) => (
        <li key={choice.id} className={`${choiceFrameClass} transition-colors hover:border-violet-light/50`}>
          <TonightCard choice={choice} personalized={personalized.includes(choice)} compactReason={compactReason} />
          <div className="mt-3 flex items-center gap-2 border-t border-violet-light/15 pt-2">
            <button type="button" className="min-h-11 rounded-lg border border-violet-light/40 bg-violet-light/15 px-3 text-sm font-bold text-violet-light hover:bg-violet-light/25 focus-visible:outline-gold" onClick={() => actions.showSimilar(choice)}>شبیه این</button>
            <WatchLaterButton entityId={choice.id} variant="icon" inactiveLabel="بعداً ببینم" />
            <details className="relative ms-auto" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }} onKeyDown={(event) => {
              if (event.key === "Escape" && event.currentTarget.open) {
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}>
              <summary aria-label="گزینه‌های بیشتر" className="grid size-11 cursor-pointer list-none place-items-center rounded-lg text-xl text-ink-dim hover:bg-white/10 focus-visible:outline-gold [&::-webkit-details-marker]:hidden">⋯</summary>
              <div className="absolute end-0 top-full z-10 mt-1 grid w-36 rounded-xl border border-violet-light/25 bg-[#14182c] p-1 shadow-lg">
                <button type="button" className={`${actionClass} rounded-lg text-start hover:bg-white/5`} disabled={actions.busy} onClick={(event) => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  actions.markWatched(choice);
                }}>دیده ام</button>
                <button type="button" className={`${actionClass} rounded-lg text-start hover:bg-white/5`} onClick={(event) => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  actions.dismiss(choice);
                }}>امشب نه</button>
              </div>
            </details>
          </div>
        </li>
      ))}
    </ul>
  );
}

function TonightCard({ choice, personalized, compactReason }: { choice: Choice; personalized: boolean; compactReason: boolean }) {
  const { href, poster, year } = choice;
  const title = displayTitle(choice);
  return (
    <Link
      href={href}
      onClick={() => trackDiscovery("Tonight pick opened", { destination: href, placement: personalized ? "personalized" : "by-theme" })}
      aria-label={title}
      title={title}
      className="group flex min-w-0 flex-1 items-start gap-3 rounded-xl text-right focus-visible:outline-gold"
    >
      <span className="relative aspect-[2/3] w-[84px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-b from-violet-dim to-surface2 shadow-lg shadow-black/30 lg:w-[104px]">
        {poster && <Image src={poster} alt="" fill sizes="(min-width: 1024px) 104px, 84px" className="object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105" />}
      </span>
      <span className="min-w-0 flex-1">
        <CardTitle entity={choice} className="line-clamp-2 break-words text-base font-bold text-ink group-hover:text-violet-light" subClassName="line-clamp-2 text-sm text-ink-dim" />
        {(year || (choice.runtime ?? 0) > 0) && (
          <span className="mt-1 block text-xs text-muted">
            {[year ? toFaDigits(year) : null, choice.runtime && choice.runtime > 0 ? `${toFaDigits(choice.runtime)} دقیقه` : null].filter(Boolean).join(" · ")}
          </span>
        )}
        {choice.label && <span className="mt-1 block text-xs font-bold text-teal">{choice.label}</span>}
        {choice.reason && <span title={compactReason ? choice.reason : undefined} className={`mt-1 block text-xs leading-relaxed text-ink-dim ${compactReason ? "truncate" : ""}`}>{choice.reason}</span>}
      </span>
    </Link>
  );
}

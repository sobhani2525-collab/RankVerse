"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import WatchLaterButton from "@/components/entities/watch-later-button";
import { useTonightWatched } from "./useTonightWatched";
import ImdbBadge from "@/components/ImdbBadge";
import CardTitle from "@/components/entities/card-title";
import { getRankingsPage } from "@/lib/api";
import { detailPathFor } from "@/lib/entity-routes";
import { genreLabel } from "@/lib/genre-labels";
import { toFaDigits } from "@/lib/format-number";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { displayTitle } from "@/lib/title";
import type { MovieListItem } from "@/lib/types";

const moods = { family: "آرام و دلنشین", mystery: "معمایی و درگیرکننده", comedy: "خنده‌دار", action: "پرهیجان" };
const kinds = { movie: "فیلم", tv_series: "سریال" };
const origins = { persian: "ایرانی", foreign: "خارجی" };
const times = { 30: "زیر ۳۰ دقیقه", 60: "زیر یک ساعت", 90: "زیر ۹۰ دقیقه", 120: "زیر دو ساعت" };
type Answers = { mood?: keyof typeof moods | ""; kind?: keyof typeof kinds | ""; origin?: keyof typeof origins | ""; time?: keyof typeof times | 0 };
type Step = keyof Answers;
const periods = {
  all: "فرقی نداره",
  recent: "تازه‌ها",
  modern: "نسبتاً جدید",
  older: "قدیمی‌تر",
  classic: "کلاسیک",
};
type Period = keyof typeof periods;

function yearRange(period: Period) {
  const year = new Date().getFullYear();
  switch (period) {
    case "recent": return { year_from: year - 3, year_to: year };
    case "modern": return { year_from: year - 10, year_to: year - 4 };
    case "older": return { year_from: year - 25, year_to: year - 11 };
    case "classic": return { year_to: year - 26 };
    case "all": return {};
  }
}

function periodLabel(period: Period) {
  const { year_from, year_to } = yearRange(period);
  if (!year_to) return periods[period];
  const years = year_from ? `${year_from} تا ${year_to}` : `${year_to} و قبل‌تر`;
  return `${periods[period]} (${toFaDigits(years)})`;
}
const steps: Step[] = ["mood", "kind", "origin", "time"];
const limits = (kind: Answers["kind"]) => kind === "movie" ? [60, 90, 120] : kind === "tv_series" ? [30, 60, 90] : [30, 60, 90, 120];
const primary = "min-h-11 rounded-xl bg-teal px-4 text-sm font-bold text-bg disabled:opacity-40";

type Kind = keyof typeof kinds;
const pageSize = 12;
const batchSize = 3;

export async function suggestions({ mood, kind, origin, time, period = "all", imdbMin = 0 }: Answers & { period?: Period; imdbMin?: number }, page = 1,
  types: Kind[] = kind ? [kind] : ["movie", "tv_series"]) {
  const groups = await Promise.all(types.map(async (type) => {
    const { items, total } = await getRankingsPage(type, {
      ...(page > 1 ? { page } : {}),
      ...yearRange(period),
      ...(imdbMin ? { imdb_min: imdbMin } : {}),
      page_size: pageSize, genre: mood || undefined, origin: origin || undefined, runtime_under: time || undefined,
    }, { fresh: true });
    const picks = items.flatMap((item) => {
      const minutes = type === "movie" ? item.runtime : item.episode_runtime;
      const poster = item.poster_path ? `https://image.tmdb.org/t/p/w185${item.poster_path}` : item.media?.image_url;
      if (!poster || !item.slug || item.entity_type !== type) return [];
      if (imdbMin && (item.imdb_rating == null || item.imdb_rating < imdbMin)) return [];
      if (time && !(minutes && Number.isInteger(minutes) && minutes > 0 && minutes < time)) return [];
      return [{ item, type, minutes, poster }];
    });
    const more = total == null ? items.length === pageSize : items.length > 0 && page * pageSize < total;
    return { type, picks, more };
  }));
  return {
    picks: mixPicks(groups.flatMap(group => group.picks)),
    types: groups.filter(group => group.more).map(group => group.type),
    page: page + 1,
  };
}

type Pool = Awaited<ReturnType<typeof suggestions>>;

// Keep two high-ranked titles and draw a discovery from the less-voted half.
function mixPicks<T extends { item: MovieListItem }>(picks: T[]): T[] {
  const ranked = picks.sort((a, b) => (b.item.computed_score ?? -1) - (a.item.computed_score ?? -1));
  if (ranked.length <= batchSize) return ranked;
  const mixed: T[] = [];
  while (ranked.length) {
    for (let i = 0; i < 2 && ranked.length; i++) {
      const index = Math.floor(Math.random() * Math.min(5, ranked.length));
      mixed.push(...ranked.splice(index, 1));
    }
    if (ranked.length) {
      const lessVoted = [...ranked].sort((a, b) => a.item.total_votes - b.item.total_votes);
      const pick = lessVoted[Math.floor(Math.random() * Math.ceil(lessVoted.length / 2))];
      mixed.push(...ranked.splice(ranked.indexOf(pick), 1));
    }
  }
  return mixed;
}

type Filters = { answers: Answers; period: Period; imdbMin: number };
export type TonightSnapshot = Filters & { pool: Pool; limit: number; scrollY: number };
type Restriction = Step | "period" | "imdbMin";

function Results({ answers, period, imdbMin, initial, relax }: Filters & {
  initial?: TonightSnapshot;
  relax: (key: Restriction) => void;
}) {
  const { watched, busy, feedback, undo, userId, changeWatched } = useTonightWatched();
  const [pool, setPool] = useState<Pool & { checked: ReadonlySet<string> } | undefined>(
    () => initial && { ...initial.pool, checked: watched }
  );
  const [limit, setLimit] = useState(initial?.limit ?? batchSize);
  const [status, setStatus] = useState<"loading" | "error" | "ready">(initial ? "ready" : "loading");

  function remember() {
    if (!pool) return;
    const { picks, types, page } = pool;
    const tonight: TonightSnapshot = {
      answers, period, imdbMin, pool: { picks, types, page }, limit, scrollY: window.scrollY,
    };
    // Attach only to this home history entry, never to a fresh visit.
    try { history.replaceState({ ...history.state, tonight }, ""); } catch { /* Navigation still works. */ }
  }

  const available = pool?.picks.filter(({ item }) => !watched.has(item.id)) ?? [];
  const refill = pool && pool.checked !== watched && pool.types.length > 0 && available.length < limit;

  useEffect(() => {
    if (status !== "loading" && !(status === "ready" && refill)) return;
    let active = true;
    async function load() {
      const picks = [...(pool?.picks ?? [])];
      const seen = new Set(picks.map(({ item }) => item.id));
      let cursor: Pool | undefined = pool;
      let count = available.length;
      // Bound the work even if many rows lack posters or episode lengths.
      for (let i = 0; i < 2 && count < limit; i++) {
        const next = await suggestions({ ...answers, period, imdbMin }, cursor?.page, cursor?.types);
        if (!active) return;
        for (const pick of next.picks) {
          if (seen.has(pick.item.id)) continue;
          seen.add(pick.item.id);
          picks.push(pick);
          if (!watched.has(pick.item.id)) count++;
        }
        cursor = next;
        if (!next.types.length) break;
      }
      if (cursor) setPool({ ...cursor, picks, checked: watched });
      setStatus("ready");
    }
    load().catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [answers, period, imdbMin, pool, limit, status, watched, available.length, refill]);

  const results = available.slice(0, limit);
  const hasMore = pool && (available.length > limit || pool.types.length > 0);
  function showMore() {
    const target = results.length + batchSize;
    setLimit(target);
    if (pool && available.length < target && pool.types.length) setStatus("loading");
  }

  return (
    <>
      {feedback && (
        <p className="mb-3 text-sm text-ink-dim">
          <span role="status">{feedback}</span>
          {undo && undo.userId === userId && (
            <button className="ms-2 min-h-11 font-bold text-teal" disabled={busy}
              onClick={() => changeWatched(undo.choice, false)}>بازگردانی</button>
          )}
        </p>
      )}
      {status === "ready" && !refill && !results.length && (
        <div className="space-y-2">
          <p role="status">با این انتخاب‌ها چیزی پیدا نشد. {answers.time ? "فقط آثار با زمان مشخص بررسی شدند." : ""}</p>
          <div className="flex flex-wrap gap-2">
            {([
              ["time", answers.time, "بدون محدودیت زمان پیشنهاد بده"],
              ["imdbMin", imdbMin, "حذف حداقل امتیاز IMDb"],
              ["period", period !== "all", "حذف محدودیت دوره"],
              ["origin", answers.origin, "حذف محدودیت ایرانی یا خارجی"],
              ["mood", answers.mood, "هر حال‌وهوایی"],
              ["kind", answers.kind, "هم فیلم هم سریال"],
            ] as const).map(([key, enabled, label]) => enabled ? (
              <button key={key} className="min-h-11 rounded-xl border border-teal/50 px-3 text-sm text-teal hover:bg-teal/10"
                onClick={() => relax(key)}>{label}</button>
            ) : null)}
          </div>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        {results.map(({ item, type, minutes, poster }) => {
          const href = detailPathFor(type, item.slug)!;
          return (
            <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border border-violet-light/20 bg-gradient-to-bl from-[#25213d] to-[#14182c] p-3">
              <Link onNavigate={remember} href={href} prefetch={false} className="flex flex-1 items-start gap-3 hover:text-teal">
                <Image src={poster} alt="" width={84} height={126} className="shrink-0 rounded-lg" />
                <div className="min-w-0">
                  <CardTitle entity={item} className="break-words font-bold" subClassName="text-sm text-ink-dim" />
                  {item.imdb_rating != null && (
                    <div className="mt-2">
                      <ImdbBadge imdbId={null} rating={item.imdb_rating} votes={null} />
                    </div>
                  )}
                  <p className="mt-2 text-sm leading-6 text-teal">
                    {item.year && <>{toFaDigits(item.year)} · </>}{kinds[type]} {answers.mood ? genreLabel(answers.mood) : scoreReason(item)}
                    {minutes && minutes > 0 ? ` · ${type === "tv_series" ? "هر قسمت " : ""}${toFaDigits(minutes)} دقیقه` : null}
                  </p>
                </div>
              </Link>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-sm font-bold text-violet-light">
                <WatchLaterButton entityId={item.id} variant="pill" inactiveLabel="بعداً می‌بینم" />
                <button className="min-h-11 text-teal hover:underline disabled:opacity-50" disabled={busy}
                  onClick={() => changeWatched(item, true)}>دیدمش</button>
                <Link onNavigate={remember} className="inline-flex min-h-11 items-center hover:underline" prefetch={false} href={similarRankingsHref({ id: item.id, title: displayTitle(item) })}>شبیه این</Link>
              </div>
            </article>
          );
        })}
      </div>
      {(status === "loading" || (status === "ready" && refill)) && <p role="status" className="mt-3">در حال پیدا کردن پیشنهادها…</p>}
      {status === "error" && <div role="alert" className="mt-3">دریافت پیشنهادها انجام نشد. <button className="text-teal underline" onClick={() => setStatus("loading")}>تلاش دوباره</button></div>}
      {status === "ready" && !refill && hasMore && (
        <button className="mx-auto mt-4 block min-h-11 rounded-xl border border-teal/50 px-5 text-sm font-bold text-teal hover:bg-teal/10"
          onClick={showMore}>پیشنهادهای بیشتر</button>
      )}
    </>
  );
}

function scoreReason(item: MovieListItem) {
  return item.computed_score != null ? `با امتیاز سینماگُزین ${toFaDigits(item.computed_score)}` : "از صدر رتبه‌بندی";
}

export default function TonightFinder({ initial }: { initial?: TonightSnapshot }) {
  const [restored, setRestored] = useState(initial);
  const [answers, setAnswers] = useState<Answers>(initial?.answers ?? {});
  const [step, setStep] = useState<Step | "results">(initial ? "results" : "mood");
  const [imdbMin, setImdbMin] = useState(initial?.imdbMin ?? 0);
  const [period, setPeriod] = useState<Period>(initial?.period ?? "all");
  useEffect(() => {
    if (initial) window.scrollTo(0, initial.scrollY);
  }, [initial]);

  function relax(key: Restriction) {
    setRestored(undefined);
    if (key === "period") setPeriod("all");
    else if (key === "imdbMin") setImdbMin(0);
    else setAnswers({ ...answers, [key]: undefined });
  }
  const [editing, setEditing] = useState(false);
  const { mood, kind, origin, time } = answers;
  const questions = {
    mood: "امشب چه حال‌وهوایی می‌خوای؟",
    kind: "فیلم ببینیم یا سریال؟",
    origin: "ایرانی ببینیم یا خارجی؟",
    time: kind === "tv_series" ? "برای یک قسمت چقدر وقت داری؟" : kind ? "برای کل فیلم چقدر وقت داری؟" : "چقدر وقت داری؟",
  };
  function restart() {
    setRestored(undefined);
    setAnswers({});
    setPeriod("all");
    setImdbMin(0);
    setEditing(false);
    setStep("mood");
  }

  function choose(key: Step, value: string) {
    const next = { ...answers, [key]: key === "time" ? Number(value) : value };
    if (key === "kind" && time && !limits(next.kind).includes(time)) delete next.time;
    setRestored(undefined);
    setAnswers(next);
    setStep(editing ? "results" : steps[steps.indexOf(key) + 1] ?? "results");
  }
  function token(key: Step, label: string) {
    return <button className="mx-1 rounded-lg bg-violet-light/15 px-2 font-bold text-teal hover:underline" onClick={() => {
      setEditing(step === "results" || editing);
      setStep(key);
    }}>{label}</button>;
  }
  const options = step === "mood" ? Object.entries(moods) : step === "kind" ? Object.entries(kinds)
    : step === "origin" ? Object.entries(origins)
    : Object.entries(times).filter(([n]) => limits(kind).includes(Number(n)));
  return (
    <section aria-label="پیشنهاد برای امشب" className="mt-6 rounded-2xl border border-violet-light/25 bg-[#0c1022]/95 p-3 text-ink sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-3 border-b border-border pb-3">
        <div className="min-w-0 leading-10" aria-live="polite">
          امشب {kind ? <>یه {token("kind", kinds[kind])}</> : mood || origin ? "یه اثر" : "یه چیزی"}
          {" "}{mood && token("mood", moods[mood])}{" "}{origin && token("origin", origins[origin])}
          {period !== "all" && <> از بین آثار <strong className="text-teal">{periods[period]}</strong></>} می‌خوام
          {time ? <> که {kind === "tv_series" ? "هر قسمتش" : kind ? "" : "خودش یا یک قسمتش"} {token("time", times[time])} تموم شه</> : null}.
          {step === "results" && <div className="text-sm">
            {!mood && token("mood", "انتخاب حال‌وهوا")}
            {!kind && token("kind", "انتخاب نوع اثر")}
            {!origin && token("origin", "ایرانی یا خارجی")}
            {!time && token("time", "انتخاب زمان")}
          </div>}
        </div>
        {Object.keys(answers).length > 0 && (
          <button type="button" onClick={restart}
            className="min-h-11 shrink-0 text-sm font-bold text-violet-light hover:underline focus-visible:outline-gold">
            شروع دوباره
          </button>
        )}
      </div>
      {step === "results" ? (
        <>
          <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex flex-wrap items-center gap-2 text-sm text-ink-dim">
              دورهٔ زمانی
              <select className="min-h-11 max-w-full rounded-xl border border-border bg-surface2 px-3 text-ink focus:border-teal"
                value={period} onChange={(event) => { setRestored(undefined); setPeriod(event.target.value as Period); }}>
                {(Object.keys(periods) as Period[]).map(key => (
                  <option key={key} value={key}>{periodLabel(key)}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-wrap items-center gap-2 text-sm text-ink-dim">
              حداقل امتیاز IMDb
              <select className="min-h-11 rounded-xl border border-border bg-surface2 px-3 text-ink focus:border-teal"
                value={imdbMin} onChange={(event) => { setRestored(undefined); setImdbMin(Number(event.target.value)); }}>
                <option value={0}>فرقی نداره</option>
                {[6, 7, 8, 9].map(n => <option key={n} value={n}>{toFaDigits(n)} و بالاتر</option>)}
              </select>
            </label>
          </div>
          <Results key={JSON.stringify([answers, period, imdbMin])} initial={restored} relax={relax} answers={answers} period={period} imdbMin={imdbMin} />
        </>
      ) : (
        <>
          <h2 className="font-display text-xl">{questions[step]}</h2>
          {step === "time" && !kind && <p className="mt-1 text-sm text-ink-dim">مدت کل فیلم یا یک قسمت از سریال حساب می‌شه.</p>}
          <div className="my-4 flex flex-wrap gap-2">
            {[...options, ["", "فرقی نداره"]].map(([value, label]) => (
              <button key={value} aria-pressed={answers[step] === (step === "time" ? Number(value) : value)}
                className="min-h-11 rounded-xl border border-border bg-surface2 px-3 text-sm hover:border-teal aria-pressed:border-teal aria-pressed:text-teal"
                onClick={() => choose(step, value)}>{label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button disabled={!editing && step === "mood"} className="min-h-11 text-sm text-ink-dim disabled:opacity-40"
              onClick={() => setStep(editing ? "results" : steps[steps.indexOf(step) - 1] ?? "mood")}>
              {editing ? "بازگشت به نتایج" : "سؤال قبلی"}
            </button>
            <button disabled={!Object.keys(answers).length} className={primary} onClick={() => setStep("results")}>همین الان پیشنهاد بده</button>
          </div>
        </>
      )}
    </section>
  );
}

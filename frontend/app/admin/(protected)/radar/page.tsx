"use client";

import { useEffect, useState } from "react";
import { searchEntities, type RadarMovie, type SearchResult } from "@/lib/api";

type Pick = { id: string; ends_on: string | null };
type Selection = { mode: "auto" | "manual"; picks: Pick[] };
type Settings = Selection & { movies: RadarMovie[] };
const button = "min-h-11 rounded-lg border border-border px-3 text-sm text-ink hover:border-gold focus-visible:outline-gold disabled:opacity-40";

export default function RadarAdmin() {
  const [config, setConfig] = useState<Selection>();
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"movie" | "tv_series">("movie");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/radar", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error();
        const { mode, picks, movies }: Settings = (await response.json()).data;
        setTitles(Object.fromEntries(movies.map(movie => [movie.id, movie.title])));
        setConfig({ mode, picks });
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("دریافت تنظیمات ناموفق بود. صفحه را دوباره بارگذاری کنید."); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setResults([]);
    setSearchStatus("");
    if (!query.trim()) return;
    const timer = setTimeout(async () => {
      try {
        const matches = await searchEntities(query.trim(), kind, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setResults(matches);
        if (!matches.length) setSearchStatus("اثری پیدا نشد.");
      } catch {
        if (!controller.signal.aborted) setSearchStatus("جست‌وجو انجام نشد.");
      }
    }, 250);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [query, kind]);

  function update(next: Selection) {
    setStatus("تغییرات ذخیره نشده‌اند.");
    setConfig(next);
  }

  async function save() {
    setSaving(true);
    setStatus("");
    try {
      const response = await fetch("/api/admin/radar", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config),
      });
      setStatus(response.ok ? "تنظیمات ذخیره شد." : response.status === 422
        ? "اثر حذف‌شده یا بدون پوستر را از فهرست بردارید." : "ذخیره انجام نشد. دوباره تلاش کنید.");
    } catch {
      setStatus("اتصال به سرور برقرار نشد.");
    } finally {
      setSaving(false);
    }
  }

  if (!config) return <p role="status">{status || "در حال دریافت رادار…"}</p>;
  const { mode, picks } = config;
  function move(index: number, step: number) {
    const next = [...picks];
    const dest = index + step;
    [next[index], next[dest]] = [next[dest], next[index]];
    update({ mode, picks: next });
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 text-ink">
      <h1 className="font-display text-3xl">روی رادار سینماگُزین</h1>
      <fieldset disabled={saving} className="space-y-4">
        <legend className="mb-2 font-bold">شیوهٔ نمایش در صفحهٔ اصلی</legend>
        <div className="flex gap-5">
          {(["auto", "manual"] as const).map(value => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="mode" checked={mode === value} onChange={() => update({ mode: value, picks })} />
              {value === "auto" ? "خودکار با پین" : "دستی"}
            </label>
          ))}
        </div>
        <p className="text-sm leading-7 text-ink-dim">
          {mode === "auto" ? "آثار پین‌شده ابتدا نمایش داده می‌شوند. جای خالی از تازه‌ترین فیلم‌ها و سریال‌های منتشرشده، به‌صورت متعادل، پر می‌شود."
            : "فقط آثار انتخابی نمایش داده می‌شوند. اگر فهرست خالی باشد، رادار مخفی می‌شود."}
          {" "}نمایش تا پایان تاریخ انتخابی به وقت تهران ادامه دارد. برای بازگشت اثر منقضی‌شده به انتخاب خودکار، آن را از فهرست بردارید.
        </p>
        <div className="flex flex-wrap gap-2">
          <select aria-label="نوع اثر" value={kind} onChange={event => setKind(event.target.value as "movie" | "tv_series")}
            className="rounded-xl border border-border bg-bg p-3">
            <option value="movie">فیلم</option>
            <option value="tv_series">سریال</option>
          </select>
          <input type="search" maxLength={150} aria-label="جست‌وجوی اثر" placeholder="نام فیلم یا سریال را بنویسید" value={query}
            onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 rounded-xl border border-border bg-bg p-3" />
        </div>
        <p role="status">{searchStatus}</p>
        {results.map(movie => {
          const title = movie.title_fa || movie.title;
          return (
            <button type="button" className={button + " block w-full text-start"} key={movie.id}
              disabled={!movie.image_url || picks.length >= 12 || picks.some(p => p.id === movie.id)}
              onClick={() => {
                setTitles({ ...titles, [movie.id]: title });
                update({ mode, picks: [...picks, { id: movie.id, ends_on: null }] });
                setQuery("");
              }}>
              + {title} ({movie.type === "tv_series" ? "سریال" : "فیلم"}) {movie.year} {!movie.image_url && "بدون پوستر"}
            </button>
          );
        })}
        <h2 className="font-bold">{mode === "auto" ? "پین‌شده‌ها" : "آثار منتخب"} ({picks.length} از ۱۲)</h2>
        <ol className="space-y-2">
          {picks.map((pick, index) => (
            <li key={pick.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-surface p-3">
              <strong className="me-auto">{index + 1}. {titles[pick.id] || "اثر ناموجود"}</strong>
              <label className="text-xs">پایان نمایش
                <input type="date" dir="ltr" className="mx-2 min-h-11 rounded bg-bg p-1" value={pick.ends_on || ""}
                  onChange={event => update({ mode, picks: picks.map(p => p === pick ? { ...p, ends_on: event.target.value || null } : p) })} />
              </label>
              <button type="button" className={button} disabled={!index} onClick={() => move(index, -1)}>بالاتر</button>
              <button type="button" className={button} disabled={index === picks.length - 1} onClick={() => move(index, 1)}>پایین‌تر</button>
              <button type="button" className={button} onClick={() => update({ mode, picks: picks.filter(p => p !== pick) })}>حذف</button>
            </li>
          ))}
        </ol>
        <button type="button" onClick={save} className="btn-primary">{saving ? "در حال ذخیره…" : "ذخیرهٔ رادار"}</button>
      </fieldset>
      <p role="status">{status}</p>
    </section>
  );
}

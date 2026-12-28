"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { RadarMovie } from "@/lib/api";
import { detailPathFor } from "@/lib/entity-routes";
import { trackDiscovery } from "@/lib/discovery-analytics";
import styles from "./Radar.module.css";

const format = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1, useGrouping: false });

function Poster({ movie, placement }: { movie: RadarMovie; placement: "hero" | "all" }) {
  const kind = movie.entity_type ?? "movie";
  const href = detailPathFor(kind, movie.slug)!;
  return (
    <Link href={href} prefetch={false} aria-label={movie.title} className={styles.poster}
      onClick={() => trackDiscovery(kind === "tv_series" ? "Radar series clicked" : "Radar movie clicked", { destination: href, placement })}>
      <Image src={`https://image.tmdb.org/t/p/w342${movie.poster_path}`} alt="" fill
        sizes={placement === "hero"
          ? "(min-width: 1024px) 140px, (min-width: 410px) 180px, 44vw"
          : "(min-width: 640px) 152px, 46vw"} />
      <span className={styles.caption}>
        <strong className="line-clamp-2" dir="auto">{movie.title}</strong>
        <span className="flex items-center justify-between gap-1 text-gold">
          <span>{kind === "tv_series" ? "سریال" : "فیلم"}{movie.year && ` · ${format.format(movie.year)}`}</span>
          {movie.score != null && (
            <span className="inline-flex items-center gap-0.5">
              <span className="sr-only">امتیاز</span>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <path d="m12 1 3.4 7 7.6 1.1-5.5 5.4 1.3 7.5-6.8-3.6L5.2 22l1.3-7.5L1 9.1 8.6 8z" />
              </svg>
              {format.format(movie.score)}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}

export default function Radar({ movies }: { movies: RadarMovie[] }) {
  const [offset, setOffset] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [now, setNow] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  // The home page may still be in the ISR cache after a Tehran midnight.
  useEffect(() => {
    if (!movies.some(movie => movie.ends_on)) return;
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(clock);
  }, [movies]);
  const active = movies.filter(movie => !movie.ends_on || now <= Date.parse(movie.ends_on + "T23:59:59.999+03:30"));
  const count = active.length;

  useEffect(() => {
    if (paused || hover || count <= 3) return;
    const desktop = matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)");
    let timer: ReturnType<typeof setInterval> | undefined;
    function sync() {
      clearInterval(timer);
      if (desktop.matches && !document.hidden) {
        timer = setInterval(() => setOffset(value => value + 1), 7000);
      }
    }
    sync();
    desktop.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      desktop.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [paused, hover, count]);

  if (!count) return null;
  const currentIndex = ((offset % count) + count) % count;
  const current = active[currentIndex];
  const move = (delta: number) => {
    setPaused(true);
    setOffset(value => (value + delta + count) % count);
  };

  return (
    <section data-radar aria-label="تازه‌های سینماگُزین" className={styles.radar}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocusCapture={event => { if (event.target.closest("a,dialog")) setPaused(true); }}>
      <div className="flex min-w-0 items-center gap-2 py-1">
        <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="text-gold">
          <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><path d="M12 12 21 3" /><circle cx="12" cy="12" r="1" />
        </svg>
        <h2 className="min-w-0 flex-1 text-[17px] font-black text-ink sm:text-xl">تازه‌های سینماگُزین</h2>
        <span className="shrink-0 rounded-full border border-violet-light/25 bg-violet/10 px-2.5 py-1 text-[11px] font-bold text-ink-dim"><span className="num">{format.format(count)}</span> اثر</span>
        {count > 3 && (
          <button type="button" onClick={() => { setPaused(true); dialog.current?.showModal(); }} className="min-h-11 shrink-0 px-1 text-xs font-bold text-gold hover:text-ink sm:text-sm">
            همه ←
          </button>
        )}
      </div>
      <div className={styles.track}>
        {active.map((movie, index) => {
          const slot = ((index - offset) % count + count) % count;
          return (
            <div key={movie.id} className={styles.card} data-slot={count === 2 ? slot + 1 : slot}>
              <Poster movie={movie} placement="hero" />
            </div>
          );
        })}
      </div>
      <div className={styles.controls}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold text-ink" dir="auto">{current.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-dim">
            <span className="rounded-full border border-violet-light/25 bg-violet/10 px-2 py-0.5 text-violet-light">{current.entity_type === "tv_series" ? "سریال" : "فیلم"}</span>
            {current.year && <span className="num">{format.format(current.year)}</span>}
          </p>
        </div>
        {count > 3 && (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="num px-1 text-xs text-ink-dim">{format.format(currentIndex + 1)} / {format.format(count)}</span>
            <button type="button" aria-label="اثر قبلی" className={styles.prev} onClick={() => move(-1)}>→</button>
            <button type="button" aria-label="اثر بعدی" className={styles.next} onClick={() => move(1)}>←</button>
            <button type="button" className={styles.pause} aria-label={paused ? "پخش خودکار" : "توقف خودکار"}
              onClick={() => setPaused(!paused)}>
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 16 16" fill="currentColor">
                <path d={paused ? "M4 2v12l10-6Z" : "M3 2h3v12H3zm7 0h3v12h-3z"} />
              </svg>
            </button>
          </div>
        )}
      </div>
      <dialog ref={dialog} aria-label="همهٔ فیلم‌ها و سریال‌های روی رادار" className="m-auto max-h-[85dvh] w-[92%] max-w-2xl rounded-2xl border border-border bg-surface px-4 pb-5 text-ink backdrop:bg-black/75">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-surface py-2">
          <h3 className="font-display text-xl">روی رادار سینماگُزین</h3>
          <button type="button" className="min-h-11 px-3 text-gold" onClick={() => dialog.current?.close()}>بستن</button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {active.map(movie => <Poster key={movie.id} movie={movie} placement="all" />)}
        </div>
      </dialog>
    </section>
  );
}

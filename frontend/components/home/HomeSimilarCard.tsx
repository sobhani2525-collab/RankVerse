"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { similarRankingsHref } from "@/lib/similar-rankings";

type SimilarFilm = {
  id: string;
  title: string;
  description: string;
  poster: string | null;
};

const LAST_FILM_KEY = "cinemagozin.homeSimilarFilm";

export default function HomeSimilarCard({ films }: { films: SimilarFilm[] }) {
  const selected = useRef<string | null>(null);
  const [filmId, setFilmId] = useState<string | null>(null);

  useEffect(() => {
    if (films.length === 0 || films.some((film) => film.id === selected.current)) return;

    let previous: string | null = null;
    try {
      previous = localStorage.getItem(LAST_FILM_KEY);
    } catch {
      // The card still works when browser storage is unavailable.
    }
    const lastIndex = films.findIndex((film) => film.id === previous);
    const index = lastIndex < 0 ? Math.floor(Math.random() * films.length) : (lastIndex + 1) % films.length;
    const id = films[index].id;
    selected.current = id;
    setFilmId(id);

    try {
      localStorage.setItem(LAST_FILM_KEY, id);
    } catch {
      // Only consecutive-visit rotation depends on browser storage.
    }
  }, [films]);

  const film = films.find((candidate) => candidate.id === filmId);
  if (!film) return null;
  const { poster } = film;
  const href = similarRankingsHref(film);

  return (
    <section aria-labelledby="home-similar-title" className="mt-4 flex max-w-lg items-start gap-3 rounded-2xl border border-violet-light/30 bg-[#0c1022]/85 p-3 sm:gap-4 sm:p-4">
      {poster && (
        <div className="relative aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg bg-surface2 sm:w-16">
          <Image src={poster} alt="" fill sizes="(min-width: 640px) 64px, 56px" className="object-cover" />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-xs font-bold text-violet-light">شبیه این</p>
        <h2 id="home-similar-title" className="mt-1 text-base font-extrabold text-ink">از «{film.title}» خوشت اومد؟</h2>
        <p className="mt-1 text-sm leading-6 text-ink-dim">{film.description}</p>
        <Link href={href} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg border border-gold/40 bg-gold/10 px-3 py-1 text-sm font-bold text-gold hover:bg-gold/20 focus-visible:outline-gold">
          دیدن فیلم‌های شبیه {film.title}
          <span aria-hidden="true">←</span>
        </Link>
      </div>
    </section>
  );
}

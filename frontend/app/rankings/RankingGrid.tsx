"use client";

import PosterCard, { type PosterCardEntity } from "@/components/entities/poster-card";
import WatchLaterButton from "@/components/entities/watch-later-button";
import ImdbBadge from "@/components/ImdbBadge";
import { useTonightWatched } from "@/components/home/useTonightWatched";
import { toFaDigits } from "@/lib/format-number";
import { displayTitle } from "@/lib/title";
import type { MovieListItem } from "@/lib/types";

type RankedTitle = PosterCardEntity & Pick<MovieListItem, "runtime" | "episode_runtime" | "imdb_rating">;

export default function RankingGrid({ items }: { items: RankedTitle[] }) {
  const { watched, busy, changeWatched, feedback } = useTonightWatched();
  return (
    <>
      <p role="status" className="sr-only">{feedback}</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
        {items.map(item => {
          const series = item.entity_type === "tv_series";
          const minutes = series ? item.episode_runtime : item.runtime;
          const seen = watched.has(item.id);
          return (
            <article key={item.id} aria-label={displayTitle(item)} className="flex min-w-0 flex-col gap-2">
              <PosterCard entity={item} fluid />
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-dim">
                <ImdbBadge imdbId={null} rating={item.imdb_rating ?? null} votes={null} />
                {minutes != null && minutes > 0 && (
                  <span>{series && "هر قسمت "}{toFaDigits(minutes)} دقیقه</span>
                )}
              </div>
              <div className="mt-auto flex items-center justify-between gap-1">
                <button type="button" disabled={busy} aria-pressed={seen}
                  onClick={() => changeWatched(item, !seen)}
                  className="min-h-11 text-sm font-bold text-ink-dim hover:text-teal disabled:opacity-50 aria-pressed:text-teal">
                  {seen ? "دیدمش ✓" : "دیدمش"}
                </button>
                <WatchLaterButton entityId={item.id} variant="icon" inactiveLabel="بعداً می‌بینم" />
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

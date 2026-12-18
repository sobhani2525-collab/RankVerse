"use client";

import Image from "next/image";
import type { SimilarRankingSource } from "@/lib/api";
import { toFaDigits } from "@/lib/format-number";
import SearchBox from "@/components/SearchBox";
import { TransitionLink, useNavTransition } from "@/components/NavTransition";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { displayTitle } from "@/lib/title";

export default function SimilarRankingFilter({
  source,
  clearHref,
}: {
  source?: SimilarRankingSource;
  clearHref: string;
}) {
  const nav = useNavTransition();
  const title = source ? displayTitle(source) : "";

  return (
    <div role="group" aria-labelledby="similar-ranking-label" className="mt-6 max-w-lg">
      <h2 id="similar-ranking-label" className="text-sm font-bold text-ink">شبیه این</h2>
      {source && (
        <div className="mt-2 flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-2">
          {source.poster_url && (
            <div className="relative h-[72px] w-12 shrink-0 overflow-hidden rounded-md bg-surface2">
              <Image src={source.poster_url} alt="" fill sizes="48px" className="object-cover" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-bold text-gold"><bdi>{title || "اثر انتخاب‌شده"}</bdi></p>
            {source.year != null && <p className="mt-1 text-xs text-muted">{toFaDigits(source.year)}</p>}
          </div>
          <TransitionLink
            href={clearHref}
            aria-label="پاک کردن فیلتر شباهت"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface2 hover:text-ink focus-visible:outline-gold"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </TransitionLink>
        </div>
      )}
      <SearchBox className="mt-2 min-w-0" scope="screen" onSelect={(result) => {
        nav?.navigate(similarRankingsHref({ id: result.id, title: displayTitle(result) }));
      }} />
    </div>
  );
}

"use client";

import SearchBox from "@/components/SearchBox";
import { TransitionLink, useNavTransition } from "@/components/NavTransition";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { displayTitle } from "@/lib/title";

export default function SimilarRankingFilter({
  source,
  clearHref,
}: {
  source?: { id: string; title: string };
  clearHref: string;
}) {
  const nav = useNavTransition();

  return (
    <div role="group" aria-labelledby="similar-ranking-label" className="mt-6 max-w-lg">
      <div className="flex flex-wrap items-center gap-x-3">
        <h2 id="similar-ranking-label" className="text-sm font-bold text-ink">شبیه این</h2>
        {source && (
          <>
            <span className="text-sm text-gold">{source.title && `«${source.title}»`}</span>
            <TransitionLink href={clearHref} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">
              پاک کردن فیلتر شباهت
            </TransitionLink>
          </>
        )}
      </div>
      <SearchBox className="mt-2 min-w-0" scope="screen" onSelect={(result) => {
        nav?.navigate(similarRankingsHref({ id: result.id, title: displayTitle(result) }));
      }} />
    </div>
  );
}

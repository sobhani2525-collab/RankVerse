"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { TournamentSummary, tournamentApi } from "@/lib/tournament";
import TournamentCard from "@/components/tournament/TournamentCard";

type Kind = "featured" | "fresh" | "suggested" | "popular";
const KIND_LABEL: Record<Kind, string> = { popular: "محبوب", featured: "برگزیده", fresh: "تازه", suggested: "پیشنهادی" };
const KIND_STYLE: Record<Kind, string> = {
  popular: "bg-[#65e3cf] text-[#0b0d1c]",
  featured: "bg-[#f5b94a] text-[#0b0d1c]",
  fresh: "bg-[#ff9a7a] text-[#0b0d1c]",
  suggested: "bg-[#a99bff] text-[#0b0d1c]",
};

const pickRandom = <T,>(items: T[]): T | undefined => items[Math.floor(Math.random() * items.length)];

/** «برگزیده» and «تازه» battles, as the same battle cards the profile page shows. */
export default function HomeBattleRows({ exclude }: { exclude?: string }) {
  const { getToken, loading: authLoading } = useAuth();
  const [rows, setRows] = useState<{ kind: Kind; battle: TournamentSummary }[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    const token = getToken();
    Promise.all([tournamentApi.featured(token), tournamentApi.list(token, { sort: "newest" }), tournamentApi.list(token, { sort: "popular" })])
      .then(([featured, fresh, popular]) => {
        if (cancelled) return;
        const selected: { kind: Kind; battle: TournamentSummary }[] = [];
        const used = new Set([exclude]);
        const available = (b: TournamentSummary) => !used.has(b.slug) && (b.preview?.length ?? 0) >= 2;
        function add(kind: Kind, battle?: TournamentSummary) {
          if (!battle) return;
          used.add(battle.slug);
          selected.push({ kind, battle });
        }
        add("featured", pickRandom(featured.filter(available)));
        add("popular", popular.find(available));
        add("fresh", pickRandom(fresh.filter(available).slice(0, 8)));
        const rest = [...popular, ...fresh, ...featured];
        while (selected.length < 4 && rest.some(available)) {
          add("suggested", pickRandom(rest.filter(available)));
        }
        setRows(selected);
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [authLoading, getToken, exclude]);

  if (error) return <p role="alert" className="text-sm text-muted">دریافت نبردها ممکن نشد.</p>;
  if (!rows) return <div className="h-56 animate-pulse rounded-3xl bg-surface2/50" aria-busy="true" />;
  if (rows.length === 0) return null;
  return (
    <div className={`grid content-center gap-4 sm:grid-cols-2 ${exclude ? "" : "lg:grid-cols-4"}`}>
      {rows.map(({ kind, battle }) => (
        <div key={battle.slug} className="relative flex [&>a]:h-full [&>a]:w-full">
          <span className={`absolute left-3 top-3 z-20 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${KIND_STYLE[kind]}`}>{KIND_LABEL[kind]}</span>
          <TournamentCard battle={battle} home />
        </div>
      ))}
    </div>
  );
}

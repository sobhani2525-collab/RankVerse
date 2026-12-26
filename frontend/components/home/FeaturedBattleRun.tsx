"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { absoluteUrl } from "@/lib/site";
import { TournamentDetail, tournamentApi } from "@/lib/tournament";
import BattleHeader from "@/components/battle/BattleHeader";
import WinnerStaysBattle, { DONE_ACTION, Side, WinnerStaysItem } from "@/components/battle/WinnerStaysBattle";

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** An admin-featured battle played right on the home page; its picks count like picks made on its own page. */
export default function FeaturedBattleRun({ battle, compact = false }: { battle: TournamentDetail; compact?: boolean }) {
  const [current, setCurrent] = useState(battle);
  const [loading, setLoading] = useState(false);
  const { getToken } = useAuth();
  const router = useRouter();

  async function nextBattle() {
    if (loading) return;
    setLoading(true);
    try {
      const next = await tournamentApi.featuredRandom(getToken(), current.slug);
      if (next && next.slug !== current.slug && next.participants.length >= 2) setCurrent(next);
      else router.push("/battles");
    } catch {
      router.push("/battles");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full min-w-0" aria-busy={loading}>
      {loading && <p role="status" className="text-sm text-gold">در حال دریافت نبرد بعدی…</p>}
      <div inert={loading}>
        <BattleRun key={current.slug} battle={current} compact={compact} next={compact ? nextBattle : () => router.push("/battles")} />
      </div>
    </div>
  );
}

function BattleRun({ battle, compact, next }: { battle: TournamentDetail; compact: boolean; next: () => void }) {
  const { getToken, isAuthenticated, loading: authLoading } = useAuth();
  const signedIn = !authLoading && isAuthenticated;
  const [champion, setChampion] = useState<string | null>(null);

  const items: WinnerStaysItem[] = useMemo(
    () =>
      (compact ? battle.participants : shuffled(battle.participants)).map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        title_fa: p.title_fa,
        entity_type: p.entity_type,
        poster_path: p.poster_url?.startsWith("/") ? p.poster_url : null,
        image_url: p.poster_url && !p.poster_url.startsWith("/") ? p.poster_url : null,
        year: p.year ?? null,
      })),
    [battle.participants, compact]
  );

  const savePick = useCallback(
    async (championId: string, challengerId: string, winner: Side) => {
      const token = getToken();
      if (!token) return;
      await tournamentApi.pick(token, battle.slug, {
        champion_id: championId,
        challenger_id: challengerId,
        winner_id: winner === "left" ? championId : challengerId,
      });
    },
    [getToken, battle.slug]
  );

  return (
    <div>
      {compact ? (
        <>
          <div className="mb-4 flex items-center justify-center gap-3 text-xs font-bold">
            <span className="rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-gold">نبرد سریع</span>
          </div>
          <h3 className="text-xl font-extrabold text-ink sm:text-2xl">{battle.title}</h3>
        </>
      ) : (
        <BattleHeader
          battle={{
            title: battle.title,
            description: battle.description,
            creator: battle.creator,
            optionCount: battle.participants.length,
            followerCount: battle.follower_count,
          }}
          titleHref={`/battles/${battle.slug}`}
          badge={
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-gold/10 px-4 py-1.5 text-xs font-bold text-gold">
              <span aria-hidden="true">★</span>
              نبرد برگزیده
            </span>
          }
        />
      )}

      <WinnerStaysBattle
        items={items}
        category={battle.entity_type}
        signedIn={signedIn}
        reason={
          compact
            ? "روی یک پوستر بزن تا برنده با رقیب بعدی روبه‌رو بشه."
            : "هر بار برنده می‌ماند و با گزینهٔ بعدی روبه‌رو می‌شود"
        }
        compact={compact}
        share={{ url: absoluteUrl(`/battles/${battle.slug}`), topic: null, battleName: battle.title }}
        savePick={savePick}
        onDone={setChampion}
        onNext={next}
        onSkipBattle={next}
        extraDoneActions={!compact && (
          <Link
            href={`/battles/${battle.slug}?view=results${champion ? `&mine=${encodeURIComponent(champion)}` : ""}`}
            className={DONE_ACTION}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 20V10M12 20V4M19 20v-7" />
            </svg>
            نتیجهٔ جمعی این نبرد
          </Link>
        )}
      />
    </div>
  );
}

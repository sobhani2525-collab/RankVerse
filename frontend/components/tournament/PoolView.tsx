"use client";
import { useCallback, useMemo, useState } from "react";
import { distinctFa } from "@/lib/title";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import { toFaDigits } from "@/lib/format-number";
import { absoluteUrl } from "@/lib/site";
import ShareMenu from "@/components/share/ShareMenu";
import WinnerStaysBattle, { DONE_ACTION, type Side, type WinnerStaysItem } from "@/components/battle/WinnerStaysBattle";
import { detailPathFor } from "@/lib/entity-routes";
import { SectionHeading } from "@/components/list-detail/ui";
import { TournamentDetail, TournamentEntity, tournamentApi } from "@/lib/tournament";
import BattleHeader from "@/components/battle/BattleHeader";
import OwnerPanel from "./OwnerPanel";
import Poster from "./Poster";

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function EntityLink({ entity, className, children }: { entity: TournamentEntity; className?: string; children: React.ReactNode }) {
  const href = detailPathFor(entity.entity_type, entity.slug);
  return href ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

/**
 * Everyone's picks as one compact bar per entry, by win rate. It answers "do others agree
 * with me?", so the viewer's champion is marked and its place is said up front.
 */
function CommunityResults({ battle, mine }: { battle: TournamentDetail; mine: string | null }) {
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { openLoginModal } = useAuthGate();
  const board = battle.leaderboard ?? null;
  const myRow = mine ? board?.find((r) => r.entity_id === mine) : undefined;

  return (
    <section className="mx-auto mt-10 max-w-3xl">
      <SectionHeading en="EVERYONE" fa="نظر جمع" />
      {board ? (
        <>
          <p className="mb-4 mt-1 text-xs text-muted">
            نرخ پیروزی هر گزینه در {toFaDigits(battle.total_picks ?? 0)} انتخاب همهٔ کاربران
          </p>
          {myRow && (
            <p className="mb-4 rounded-xl border border-teal/40 bg-teal/[0.06] px-4 py-3 text-sm text-ink">
              <span className="font-bold text-teal">{distinctFa(myRow.entity) || myRow.entity.title}</span>،{" "}
              {myRow.rank === 1 ? (
                "برندهٔ جمع هم هست."
              ) : (
                <>
                  در نظر جمع رتبهٔ <span className="num font-bold">{toFaDigits(myRow.rank)}</span> را دارد.
                </>
              )}
            </p>
          )}
          <ol className="flex flex-col gap-2">
            {board.map((row) => {
              const pct = row.win_rate === null ? 0 : Math.round(row.win_rate * 100);
              const isMine = row.entity_id === mine;
              const first = row.rank === 1;
              return (
                <li key={row.entity_id} className="flex items-center gap-3 text-sm">
                  <span className={`num w-6 shrink-0 text-center font-bold ${first ? "text-gold" : "text-muted"}`}>{toFaDigits(row.rank)}</span>
                  <div className="relative h-9 min-w-0 flex-1 overflow-hidden rounded-lg bg-surface2">
                    <div
                      className={`absolute inset-y-0 start-0 rounded-lg ${isMine ? "bg-teal/35" : first ? "bg-gold/30" : "bg-violet-light/20"}`}
                      style={{ width: `${pct}%` }}
                      aria-hidden="true"
                    />
                    <EntityLink
                      entity={row.entity}
                      className={`relative flex h-full items-center px-3 transition hover:brightness-110 ${isMine ? "font-bold text-teal" : "text-ink"}`}
                    >
                      <span className="truncate">{distinctFa(row.entity) || row.entity.title}</span>
                      {isMine && <span className="ms-2 shrink-0 text-[11px] font-normal">· برنده نبرد تو</span>}
                    </EntityLink>
                  </div>
                  <span className="num w-12 shrink-0 text-end font-bold text-ink-dim">
                    {row.win_rate === null ? "—" : `${toFaDigits(pct)}٪`}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : !authLoading && !isAuthenticated ? (
        <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">
          برای دیدن نظر جمع باید وارد شوی.
          <div className="mt-3">
            <button type="button" onClick={openLoginModal} className="btn-primary text-sm hover:opacity-90">ورود</button>
          </div>
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">در حال بارگذاری نظر جمع…</p>
      )}
    </section>
  );
}

/** A pool battle page: play the creator's pool "winner stays" style, then see the winner. */
export default function PoolView({
  battle,
  onChange,
  onToggleFollow,
  reload,
}: {
  battle: TournamentDetail;
  onChange: (b: TournamentDetail) => void;
  onToggleFollow: () => void;
  reload: () => void;
}) {
  const { getToken, isAuthenticated, loading: authLoading } = useAuth();
  const { openLoginModal } = useAuthGate();
  const router = useRouter();
  const [myChampion, setMyChampion] = useState<string | null>(null);
  const [showCommunity, setShowCommunity] = useState(false);
  const runDone = myChampion !== null;
  const [editing, setEditing] = useState(false);
  const signedIn = !authLoading && isAuthenticated;
  // ?view=results (the home page's "نتیجهٔ جمعی" link after a run there) opens on the
  // standings instead of a fresh run; &mine= marks that run's champion.
  const params = useSearchParams();
  const [resultsFirst, setResultsFirst] = useState(() => params.get("view") === "results");
  const linkedChampion = params.get("mine");
  const linkedMine = battle.participants.some((p) => p.id === linkedChampion) ? linkedChampion : null;

  const items: WinnerStaysItem[] = useMemo(
    () =>
      shuffled(battle.participants).map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        title_fa: p.title_fa,
        entity_type: p.entity_type,
        poster_path: p.poster_url?.startsWith("/") ? p.poster_url : null,
        image_url: p.poster_url && !p.poster_url.startsWith("/") ? p.poster_url : null,
        year: p.year ?? null,
      })),
    // Shuffled once per visit, not on every poll/refresh of the battle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [battle.slug, battle.participants.length]
  );

  const onVote = useCallback(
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

  // The standings unlock once the viewer has played, so read the battle again after a run.
  const handleDone = useCallback((championId: string) => {
    setMyChampion(championId);
    reload();
  }, [reload]);

  const playable = battle.status === "active";
  // Only while there is something to show: the standings (viewer has played), or the guest's login prompt.
  const resultsOnly =
    playable && resultsFirst && !runDone && !authLoading && (battle.leaderboard != null || !isAuthenticated);

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <BattleHeader
        battle={{
          title: battle.title,
          description: battle.description,
          creator: battle.creator,
          optionCount: battle.participants.length,
          followerCount: battle.follower_count,
        }}
        badge={
          <span className="flex items-center gap-2 text-xs">
            <Link href="/battles" className="rounded-full border border-border px-4 py-1.5 font-bold text-muted transition hover:border-gold/40 hover:text-gold">
              نبردهای کاربران
            </Link>
            {battle.status === "archived" && <span className="text-muted">بایگانی‌شده</span>}
          </span>
        }
        actions={
          <>
            {battle.status !== "draft" && (
              <button
                type="button"
                onClick={onToggleFollow}
                aria-pressed={battle.is_following}
                className={`h-12 rounded-xl px-[26px] text-[15px] font-extrabold transition ${
                  battle.is_following ? "border border-teal/50 bg-teal/10 text-teal" : "bg-ink text-bg hover:bg-ink/90"
                }`}
              >
                {battle.is_following ? "دنبال می‌کنید" : "دنبال کردن"}
              </button>
            )}
            {battle.status !== "draft" && (
              <ShareMenu
                url={absoluteUrl(`/battles/${battle.slug}`)}
                title={`${battle.title} | CinemaGozin`}
                text={battle.title}
                size={48}
                shape="square"
              />
            )}
            {battle.is_owner && battle.status !== "draft" && battle.status !== "archived" && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="h-12 rounded-xl border border-border bg-surface px-4 text-sm text-muted transition hover:border-gold/40 hover:text-gold"
              >
                {editing ? "بستن ویرایش" : "ویرایش نبرد"}
              </button>
            )}
            {battle.status === "draft" && battle.is_owner && (
              <Link href={`/battles/new?slug=${battle.slug}`} className="flex h-12 items-center rounded-xl bg-gold px-5 font-bold text-bg">
                ادامهٔ ویرایش پیش‌نویس
              </Link>
            )}
          </>
        }
      />

      {battle.is_owner && editing && <OwnerPanel key={battle.status} battle={battle} onChange={onChange} />}

      {resultsOnly ? (
        <section className="mt-10">
          <CommunityResults battle={battle} mine={linkedMine} />
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={() => {
                setResultsFirst(false);
                router.replace(`/battles/${battle.slug}`, { scroll: false });
              }}
              className="btn-secondary text-sm hover:border-gold/40 hover:text-gold"
            >
              انجام دوبارهٔ این نبرد
            </button>
          </div>
        </section>
      ) : playable ? (
        <section className="mt-10">
          <WinnerStaysBattle
            items={items}
            category={battle.entity_type}
            signedIn={signedIn}
            reason="هر بار برنده می‌ماند و با گزینهٔ بعدی روبه‌رو می‌شود"
            share={{ url: absoluteUrl(`/battles/${battle.slug}`), topic: null, battleName: battle.title }}
            savePick={onVote}
            onDone={handleDone}
            onNext={() => router.push("/battles")}
            extraDoneActions={
              <button
                type="button"
                aria-expanded={showCommunity}
                onClick={() => setShowCommunity((visible) => !visible)}
                className={DONE_ACTION}
              >
                {showCommunity ? "بستن نظر جمع" : "دیدن نظر جمع"}
              </button>
            }
          />
          {!signedIn && !authLoading && !runDone && (
            <div className="mt-8 flex flex-col items-center gap-2 text-center">
              <button type="button" onClick={openLoginModal} className="btn-primary text-sm hover:opacity-90">ورود</button>
              <p className="text-xs text-muted">برای ثبت انتخاب‌هایت در نتیجهٔ نبرد باید وارد شوی.</p>
            </div>
          )}
          {runDone && showCommunity && <CommunityResults battle={battle} mine={myChampion} />}
        </section>
      ) : battle.status === "draft" ? (
        <section className="mt-8 grid grid-cols-4 gap-3 sm:grid-cols-6 md:grid-cols-8">
          {battle.participants.map((p) => (
            <div key={p.id}><Poster entity={p} size="w185" /></div>
          ))}
        </section>
      ) : (
        <section className="mt-12 max-w-2xl">
          <CommunityResults battle={battle} mine={null} />
        </section>
      )}
    </main>
  );
}

import type { ListDna } from "@/lib/types";
import { toFaDigits } from "@/lib/format-number";
import { genreLabel } from "@/lib/genre-labels";
import { entityHref, GENRE_CHIP, PEOPLE_CHIP } from "@/lib/list-constellation";
import { Chip, MonoLabel } from "./ui";
import FollowerStat from "./FollowerStat";

// Teal shades for the segmented genre bar, most common genre first.
const GENRE_SHADES = ["bg-teal", "bg-teal/75", "bg-teal/55", "bg-teal/40", "bg-teal/30", "bg-teal/20"];
const MAX_GENRES = 6;

// Persian stays out of MonoLabel: its letter-spacing breaks Persian
// letter joining.
function BlockLabel({ en, fa }: { en: string; fa: string }) {
  return (
    <div className="flex items-center gap-2">
      <MonoLabel size="text-[10px] lg:text-[11px]">{en}</MonoLabel>
      <span className="text-xs text-muted">{fa}</span>
    </div>
  );
}

function Stat({ value, label, tone = "text-ink" }: { value: React.ReactNode; label: string; tone?: string }) {
  return (
    <div className="flex flex-col gap-0.5 lg:gap-1">
      <span className={`num text-right text-2xl font-extrabold lg:text-[28px] ${tone}`}>{value}</span>
      <span className="text-xs text-muted">{label}</span>
    </div>
  );
}

function TypeStat({ counts, itemCount }: { counts: Record<string, number>; itemCount: number }) {
  const movies = counts.movie ?? 0;
  const series = counts.tv_series ?? 0;
  // Single-type list: the count would just repeat the title count.
  if (!(movies && series) && movies + series === itemCount) return null;
  if (movies && series) {
    return <Stat value={`${toFaDigits(movies)}+${toFaDigits(series)}`} label="فیلم + سریال" tone="text-gold" />;
  }
  if (movies) return <Stat value={toFaDigits(movies)} label="فیلم" tone="text-gold" />;
  if (series) return <Stat value={toFaDigits(series)} label="سریال" tone="text-gold" />;
  return null;
}

// The contributors stat only appears once more than this many people took part.
const MIN_CONTRIBUTORS = 2;

export default function ListDNA({
  dna,
  itemCount,
  contributorCount = 0,
  isActive = false,
}: {
  dna: ListDna;
  itemCount: number;
  contributorCount?: number;
  isActive?: boolean;
}) {
  const genres = dna.genres.slice(0, MAX_GENRES);
  const decades = [...dna.decades]
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .sort((a, b) => a.decade - b.decade);
  const maxDecade = Math.max(1, ...decades.map((d) => d.count));

  return (
    <aside
      aria-label="شناسنامه فهرست"
      className="flex shrink-0 flex-col gap-[18px] rounded-[18px] border border-border bg-surface/85 p-5 lg:w-[380px] lg:gap-6 lg:rounded-[20px] lg:p-7"
    >
      <div className="flex flex-col items-start gap-1 text-start">
        <MonoLabel size="text-[11px] lg:text-xs">LIST DNA</MonoLabel>
        <span className="text-[13px] text-muted lg:text-sm">شناسنامه فهرست</span>
        {isActive && (
          <span className="mt-1 rounded-full bg-teal/15 px-2.5 py-0.5 text-xs font-bold text-teal">فهرست فعال</span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 lg:gap-3">
        <Stat value={toFaDigits(itemCount)} label="عنوان" />
        <TypeStat counts={dna.type_counts} itemCount={itemCount} />
        <FollowerStat />
        {contributorCount > MIN_CONTRIBUTORS && <Stat value={toFaDigits(contributorCount)} label="مشارکت‌کننده" />}
      </div>

      {genres.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <BlockLabel en="GENRES" fa="ژانرها" />
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-md lg:h-2.5" aria-hidden="true">
            {genres.map((g, i) => (
              <div key={g.entity.id} className={GENRE_SHADES[i]} style={{ flexGrow: g.count }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {genres.map((g) => (
              <Chip key={g.entity.id} href={entityHref("genre", g.entity.slug)} tone={GENRE_CHIP}>
                {genreLabel(g.entity.title)} <span className="num mr-1">{toFaDigits(g.count)}</span>
              </Chip>
            ))}
          </div>
        </div>
      )}

      {dna.hubs.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <BlockLabel en="HUBS" fa="پرتکرارترین هنرمندان" />
          <div className="flex flex-wrap gap-1.5">
            {dna.hubs.map((h) => (
              <Chip key={h.entity.id} href={entityHref("person", h.entity.slug)} tone={PEOPLE_CHIP} ltr={!h.entity.title_fa}>
                {h.entity.title_fa ?? h.entity.title} ×{toFaDigits(h.count)}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {decades.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <BlockLabel en="DECADES" fa="دهه‌ها" />
          <div className="flex items-end gap-2">
            {decades.map((d) => (
              <div key={d.decade} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                <div
                  className={`w-full max-w-9 rounded ${d.count === maxDecade ? "bg-gold" : "bg-border"}`}
                  style={{ height: `${Math.max(6, Math.round((d.count / maxDecade) * 36))}px` }}
                  title={`${toFaDigits(d.count)} عنوان`}
                />
                <span className="text-xs text-muted">دهه {toFaDigits(d.decade)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

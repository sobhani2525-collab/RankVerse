import Link from "next/link";
import type { ReactNode } from "react";
import CountUp from "./CountUp";

export default function HomeStats({
  movieTotal,
  tvTotal,
  listTotal,
  battleTotal,
  artistTotal,
}: {
  movieTotal: number | null;
  tvTotal: number | null;
  listTotal: number | null;
  battleTotal: number | null;
  artistTotal: number | null;
}) {
  const stats = (
    [
      ["فیلم", movieTotal, "film", "/rankings"],
      ["سریال", tvTotal, "tv", "/rankings?type=tv_series"],
      ["هنرمند", artistTotal, "person", "/people"],
      ["فهرست", listTotal, "list", "/lists"],
      ["نبرد", battleTotal, "battle", "/battles"],
    ] as [string, number | null | undefined, StatIconName, string][]
  ).filter((s): s is [string, number, StatIconName, string] => typeof s[1] === "number");
  if (stats.length === 0) return null;
  return (
    <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 sm:pb-10">
      <ul aria-label="آمار سینماگزین" className="grid divide-x divide-x-reverse divide-white/15 rounded-2xl border border-white/10 bg-white/[0.06] py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] sm:py-3"
        style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}
      >
        {stats.map(([label, value, icon, href]) => (
          <li key={label} className="min-w-0">
            <Link
              href={href}
              aria-label={`${label}؛ مشاهدهٔ همه`}
              className="group flex min-h-11 flex-col items-center rounded-xl px-1 py-1 text-center transition hover:bg-white/[0.08] focus-visible:outline-gold"
            >
              <StatIcon name={icon} />
              <span className="num mt-1.5 text-sm font-extrabold text-ink sm:text-xl">
                <CountUp value={value} />
              </span>
              <span className="text-[11px] text-[#a3a8cc] transition group-hover:text-ink">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type StatIconName = "film" | "tv" | "person" | "list" | "battle";

const STAT_ICON_PATHS: Record<StatIconName, ReactNode> = {
  film: (
    <>
      <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
      <path d="m6.2 5.3 3.1 3.9" />
      <path d="m12.4 3.4 3.1 4" />
      <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </>
  ),
  tv: (
    <>
      <rect width="20" height="15" x="2" y="7" rx="2" />
      <path d="m17 2-5 5-5-5" />
    </>
  ),
  person: (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  ),
  list: (
    <>
      <path d="M8 6h13" />
      <path d="M8 12h13" />
      <path d="M8 18h13" />
      <path d="M3 6h.01" />
      <path d="M3 12h.01" />
      <path d="M3 18h.01" />
    </>
  ),
  battle: (
    <>
      <path d="M14.5 17.5 3 6V3h3l11.5 11.5" />
      <path d="m13 19 6-6" />
      <path d="m16 16 4 4" />
      <path d="m19 21 2-2" />
      <path d="M14.5 6.5 18 3h3v3l-3.5 3.5" />
      <path d="m5 14 4 4" />
      <path d="m7 17-3 3" />
      <path d="m3 19 2 2" />
    </>
  ),
};

function StatIcon({ name }: { name: StatIconName }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-[#5fd8bf]" aria-hidden="true">
      {STAT_ICON_PATHS[name]}
    </svg>
  );
}

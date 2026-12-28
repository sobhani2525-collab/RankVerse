"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SearchBox from "@/components/SearchBox";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { displayTitle } from "@/lib/title";
import { trackDiscovery } from "@/lib/discovery-analytics";
import TonightFinder, { type TonightSnapshot } from "./TonightFinder";

const paths = {
  sparkles: "M10 4Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4ZM19 2v6m-3-3h6",
  clapperboard: "M3 10 2 6l18-4 1 4-18 4v11h18V10H3M7 5l3 3m3-4 3 3",
  orbit: "M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM6 5a9 9 0 0 1 15 7M18 19A9 9 0 0 1 3 12M6 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM22 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  swords: "M3 3l4 1 12 13-2 2L4 7ZM15 21l6-6m-3 3 4 4M14 8l3-4 4-1-1 4-4 3M3 15l6 6m-7 1 8-8",
  trophy: "M7 3h10v6a5 5 0 0 1-10 0ZM7 5H2q0 7 6 7m9-7h5q0 7-6 7m-4 2v7m-5 0h10",
  list: "M3 5h17M3 11h10M3 17h7m8-4v8m-4-4h8",
  arrow: "M20 12H4m7-7-7 7 7 7",
};

function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

const shortcuts = [
  ["swords", "نبرد فیلم‌ها", "/battles"],
  ["trophy", "بهترین فیلم‌ها", "/rankings"],
  ["list", "ساخت فهرست", "/lists/new"],
] as const;

const interactive = "rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold motion-safe:transition-colors hover:bg-white/10 active:bg-white/15";
const row = interactive + " flex w-full items-center gap-2 border border-white/10 bg-surface/90 bg-gradient-to-l to-transparent px-2 py-2 text-start sm:gap-3 sm:px-4";

function Intent({ icon, title, description }: { icon: keyof typeof paths; title: string; description: string }) {
  return (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/5"><Icon name={icon} size={22} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-extrabold leading-6 text-ink sm:text-base">{title}</span>
        <span className="block text-xs leading-5 text-ink-dim sm:text-sm">{description}</span>
      </span>
      <Icon name="arrow" />
    </>
  );
}

function track(destination: string) {
  trackDiscovery("Home intent clicked", { destination, placement: "hero" });
}

export default function HomeDiscovery({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<"search" | "similar" | "tonight">("search");
  const [initial, setInitial] = useState<TonightSnapshot>();
  useEffect(() => {
    const saved = history.state?.tonight;
    if (!saved?.pool?.picks) return;
    setInitial(saved);
    setMode("tonight");
    history.replaceState({ ...history.state, tonight: null }, "");
  }, []);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const similar = mode === "similar";
  const tonight = mode === "tonight";

  return (
    <div className="relative z-30 bg-[#0b0d1c]">
      <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-8">
        <section aria-labelledby="home-discovery-title" className="group relative isolate rounded-3xl border border-violet-light/25 bg-[#101329] px-3 pt-5 pb-2 sm:px-7 sm:pt-7 sm:pb-3">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
            <div className="absolute inset-0 bg-[url('/cinema-galaxy-mobile.webp')] bg-cover bg-left bg-no-repeat opacity-25 blur-sm lg:bg-[url('/cinema-galaxy.webp')] lg:opacity-100 lg:group-has-[[data-radar]]:opacity-45 lg:blur-none lg:group-has-[[data-radar]]:bg-[length:100%_auto] lg:group-has-[[data-radar]]:bg-[position:left_0_top_-3rem] xl:group-has-[[data-radar]]:bg-[position:left_0_top_-5rem] lg:group-has-[[data-radar]]:[mask-image:linear-gradient(black_30%,transparent_58%)]" />
            <div className="absolute inset-0 bg-gradient-to-l from-[#101329] via-[#101329]/80 to-transparent" />
          </div>
          <div className="relative mx-auto max-w-xl lg:max-w-none">
            <div className="lg:w-[53%] lg:max-w-xl">
              <h1 id="home-discovery-title" className="text-balance font-display text-2xl leading-tight text-ink sm:text-4xl">دنیای سینما رو به سبک خودت کشف کن</h1>
              <p className="mt-1 text-sm leading-6 text-ink-dim sm:text-base">فیلم پیدا کن، ارتباطات سینمایی رو کشف کن و فهرست محبوب‌هات رو بساز.</p>
              <SearchBox scope={similar ? "screen" : "discovery"} className="relative z-10 mt-4 w-full rounded-lg ring-1 ring-violet-light/40"
                inputRef={input} inputId="home-discovery-search"
                placeholder={similar ? "اسم فیلم یا سریالی که دوست داشتی رو بنویس" : "نام فیلم، سریال، بازیگر یا کارگردان"}
                onSelect={similar ? (item) => router.push(similarRankingsHref({ id: item.id, title: displayTitle(item) })) : undefined}
              />
              <nav aria-label="کشف سینما" className="mt-3 grid gap-2">
                <button type="button" aria-expanded={tonight} className={row + " from-gold/10 text-gold aria-expanded:border-gold"} onClick={() => {
                  if (!tonight) track("tonight");
                  setInitial(undefined);
                  setMode(tonight ? "search" : "tonight");
                  if (!tonight) requestAnimationFrame(() => document.getElementById("tonight")?.focus());
                }}>
                  <Intent icon="sparkles" title="نمی‌دونم امشب چی ببینم" description="پیدا کردن فیلم مناسب حال‌وهوای من" />
                </button>
                <button type="button" aria-pressed={similar} className={row + " from-blue-400/10 text-blue-300 aria-pressed:border-blue-300"} onClick={() => {
                  if (!similar) track("similar");
                  setMode(similar ? "search" : "similar");
                  input.current?.focus();
                }}>
                  <Intent icon="clapperboard" title="یه فیلم دیدم، شبیهش رو می‌خوام" description={similar ? "بازگشت به جست‌وجوی عادی" : "کشف فیلم‌هایی با حال‌وهوای مشابه"} />
                </button>
                <a href="#home-galaxy" className={row + " from-violet/20 text-violet-light"} onClick={(event) => {
                  track("#home-galaxy");
                  const target = document.getElementById("home-galaxy");
                  if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  target.focus({ preventScroll: true });
                  target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                }}>
                  <Intent icon="orbit" title="می‌خوام دنیای سینما رو کشف کنم" description="از فیلم‌ها به بازیگران، کارگردانان و آثار دیگر" />
                </a>
              </nav>
              <nav aria-label="میانبرها" className="mt-2 flex justify-between border-t border-white/10 pt-1">
                {shortcuts.map(([icon, label, href]) => (
                  <Link key={href} href={href} prefetch={false} onClick={() => track(href)} className={interactive + " flex min-h-11 items-center justify-center gap-1 text-xs text-ink-dim hover:text-ink sm:gap-2 sm:px-3 sm:text-sm"}>
                    <Icon name={icon} size={16} />{label}
                  </Link>
                ))}
              </nav>
            </div>
            {children}
          </div>
          {tonight && <div id="tonight" tabIndex={-1} className="scroll-mt-24"><TonightFinder initial={initial} /></div>}
        </section>
      </div>
    </div>
  );
}

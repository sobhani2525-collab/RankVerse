"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SearchBox from "@/components/SearchBox";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { displayTitle } from "@/lib/title";
import TonightFinder, { type TonightSnapshot } from "./TonightFinder";

export default function HomeDiscovery() {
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
        <section aria-labelledby="home-discovery-title" className="relative isolate rounded-3xl border border-violet-light/25 bg-[#101329] px-3 py-5 sm:p-8 lg:p-10">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-full max-h-[21rem] rounded-3xl bg-left bg-no-repeat bg-[length:100%_100%,auto_100%] bg-[image:linear-gradient(90deg,rgba(16,19,41,0.55),#101329_95%),url('/cinema-galaxy.png')] sm:bg-[image:linear-gradient(90deg,transparent,#101329_65%),url('/cinema-galaxy.png')] lg:bg-[length:100%_100%,85%_auto]" />
          <div className="relative z-10 sm:w-2/3 lg:w-[56%]">
            <h1 id="home-discovery-title" className="text-balance font-display text-2xl leading-tight text-ink sm:text-4xl">فیلم بعدی‌ات را همین‌جا پیدا کن</h1>
            <SearchBox scope="screen" className="mt-6 w-full rounded-lg ring-1 ring-violet-light/40"
              inputRef={input}
              placeholder={similar ? "اسم فیلم یا سریالی که دوست داشتی رو بنویس" : undefined}
              onSelect={similar ? (item) => router.push(similarRankingsHref({ id: item.id, title: displayTitle(item) })) : undefined}
            />
            <div className="mt-4 flex flex-col gap-2 text-sm font-bold sm:flex-row sm:flex-wrap">
              <button aria-expanded={tonight} onClick={() => { setInitial(undefined); setMode(tonight ? "search" : "tonight"); }}
                className="min-h-11 rounded-xl bg-gradient-to-l from-violet-light to-teal px-5 text-bg hover:brightness-110">
                امشب چی ببینم؟
              </button>
              <button aria-pressed={similar} onClick={() => {
                setMode(similar ? "search" : "similar");
                input.current?.focus();
              }} className="min-h-11 rounded-xl border border-violet-light/40 bg-bg/70 px-4 text-ink hover:border-teal">
                {similar ? "بازگشت به جست‌وجوی عادی" : "شبیه فیلمی که دوست داشتم"}
              </button>
            </div>
          </div>
          {tonight && <TonightFinder initial={initial} />}
        </section>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import ListTicketCard from "@/components/lists/list-ticket-card";
import WeeklyFeaturedListCard from "@/components/home/WeeklyFeaturedListCard";
import { listSummaryToTicketCard } from "@/lib/entity-card-adapters";
import ScrollRow from "@/components/ScrollRow";
import { LIST_TABS, ListTab, shuffle, withoutFeatured } from "@/lib/home-lists";
import type { ListSummary } from "@/lib/types";

type Cache = Partial<Record<ListTab, ListSummary[]>>;

export default function HomeLists({ featured, initialPicked }: { featured: ListSummary | null; initialPicked: ListSummary[] }) {
  const [tab, setTab] = useState<ListTab>("foryou");
  const [cache, setCache] = useState<Cache>({ picked: initialPicked });
  const [failedTab, setFailedTab] = useState<ListTab | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [nearLists, setNearLists] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const items = cache[tab];

  // The server-rendered «picked» cards are ISR-cached; reshuffle them per visit (client-only, after hydration).
  useEffect(() => {
    setCache((c) => (c.picked ? { ...c, picked: shuffle(c.picked) } : c));
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || typeof IntersectionObserver === "undefined") {
      setNearLists(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNearLists(true);
      observer.disconnect();
    }, { rootMargin: "400px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!nearLists || items) return;
    const controller = new AbortController();
    setFailedTab(null);
    fetch(`/api/home-lists?tab=${tab}`, { signal: controller.signal })
      .then(async (response): Promise<ListSummary[]> => {
        if (!response.ok) throw new Error(`Home lists request failed (${response.status})`);
        return response.json();
      })
      .then((lists) => {
        if (!controller.signal.aborted) setCache((c) => ({ ...c, [tab]: shuffle(lists) }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedTab(tab);
      });
    return () => controller.abort();
  }, [tab, items, attempt, nearLists]);

  const cards = items ? withoutFeatured(items, featured?.slug ?? null, 5) : null;

  return (
    <section ref={sectionRef} className="mx-auto max-w-7xl px-6 py-14" aria-label="فهرست‌ها">
      <div className="mb-5 flex min-w-0 flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-extrabold text-ink sm:text-2xl">فهرست‌ها</h2>
        <div role="tablist" aria-label="دسته‌بندی فهرست‌ها" className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto">
          {LIST_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => {
                setNearLists(true);
                setTab(t.key);
              }}
              className={`min-h-11 min-w-0 rounded-full border px-2 text-sm font-semibold sm:px-5 focus-visible:outline-gold ${
                tab === t.key ? "border-[#a99bff] bg-[#a99bff] text-[#0b0d1c]" : "border-[#2a2f5c] text-[#c4c8e6] hover:border-[#a99bff]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {failedTab === tab ? (
        <div className="flex flex-wrap items-center gap-4 text-sm text-muted">
          <p role="alert">دریافت فهرست‌ها ممکن نشد.</p>
          <button type="button" className="min-h-11 text-teal underline" onClick={() => setAttempt((value) => value + 1)}>
            تلاش دوباره
          </button>
          {tab !== "picked" && !!cache.picked?.length && (
            <button type="button" className="min-h-11 text-teal underline" onClick={() => setTab("picked")}>
              مشاهدهٔ برگزیده‌ها
            </button>
          )}
        </div>
      ) : cards === null ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="h-72 animate-pulse rounded-3xl bg-surface2/50" />)}
        </div>
      ) : (
        <ScrollRow
          as="div"
          arrowClassName="md:hidden"
          className="no-scrollbar flex snap-x snap-mandatory scroll-px-1 gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-2 md:gap-6 md:overflow-visible lg:grid-cols-3"
        >
          {cards.map((list) => (
            <div key={list.id} className="flex w-[82%] shrink-0 snap-start md:w-auto">
              <ListTicketCard list={listSummaryToTicketCard(list)} />
            </div>
          ))}
          <Link
            href="/lists/new"
            className="flex w-[82%] shrink-0 snap-start min-h-72 md:w-auto flex-col justify-center gap-3 rounded-3xl border border-dashed border-[#a99bff]/50 p-6 hover:bg-[#a99bff]/5"
          >
            <span className="text-xs text-[#a99bff]">فهرست جدید</span>
            <span className="text-lg font-extrabold leading-8 text-ink">فهرست خودت را بساز</span>
            <span className="text-sm leading-7 text-[#a3a8cc]">عنوان فهرستت را بنویس تا فیلم‌ها و سریال‌های مرتبط پیشنهاد شوند.</span>
            <span className="text-sm leading-6 text-ink">مثلاً «فیلم‌های تیم برتون»</span>
            <span className="mt-2 inline-flex min-h-11 w-fit items-center rounded-xl bg-white px-4 text-sm font-bold text-bg">+ فهرست جدید</span>
          </Link>
        </ScrollRow>
      )}

      <div className="mt-8 text-center">
        <Link href="/lists" className="text-sm text-teal hover:underline">مشاهدهٔ همهٔ فهرست‌ها ←</Link>
      </div>
      {featured && <WeeklyFeaturedListCard list={featured} />}
    </section>
  );
}

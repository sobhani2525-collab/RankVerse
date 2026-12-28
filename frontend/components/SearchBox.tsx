"use client";

import { useState, useEffect, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { searchEntities, SearchResult } from "@/lib/api";
import { trackAnalytics } from "@/lib/ga4";
import { entityTypeLabel } from "@/lib/constants";
import { splitTitle } from "@/lib/title";
import { similarRankingsHref } from "@/lib/similar-rankings";
import { toFaDigits } from "@/lib/format-number";

// entity_type -> route, for every type this app can actually navigate to
// (movie/tv_series have their own route; the rest go through the
// polymorphic [type]/[slug] page via ENTITY_TYPE_REGISTRY). A search result
// whose type isn't in here (e.g. album, production_company) has nowhere to
// link to, so it's filtered out rather than shown as a dead end.
const ROUTE_BY_TYPE: Record<string, string> = {
  movie: "/movies",
  tv_series: "/tv-series",
  person: "/person",
  genre: "/genre",
  track: "/track",
};

export default function SearchBox({ className = "min-w-0 flex-1", scope, onSelect, inputRef, placeholder, inputId: providedInputId }: {
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  inputId?: string;
  placeholder?: string;
  scope?: "discovery" | "screen" | "galaxy";
  onSelect?: (result: SearchResult) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const generatedInputId = useId();
  const inputId = providedInputId ?? generatedInputId;
  const router = useRouter();

  useEffect(() => {
    if (!query.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await searchEntities(query.trim(), undefined, { scope: scope === "discovery" ? "galaxy" : scope, signal: controller.signal });
        if (controller.signal.aborted) return;
        setResults(data.filter((r) => scope === "galaxy" || scope === "discovery"
          ? r.type === "movie" || r.type === "tv_series" || r.type === "person"
          : r.type in ROUTE_BY_TYPE));
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, scope]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSelect(result: SearchResult) {
    if (onSelect) {
      containerRef.current?.querySelector("input")?.focus({ preventScroll: true });
    }
    setOpen(false);
    setQuery("");
    if (onSelect) {
      onSelect(result);
      return;
    }
    const basePath = ROUTE_BY_TYPE[result.type];
    if (scope === "screen" || scope === "discovery") trackAnalytics("movie_finder_start", { surface: "search" });
    router.push(`${basePath}/${result.slug}`);
  }

  return (
    <div
      ref={containerRef}
      className={`relative ${className}`}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          containerRef.current?.querySelector("input")?.focus();
          setOpen(false);
        }
      }}
    >
      {scope === "galaxy" && (
        <label htmlFor={inputId} className="mb-2 block text-sm font-semibold text-[#c4c8e6]">جست‌وجو در کهکشان</label>
      )}
      <input
        ref={inputRef}
        id={inputId}
        type="search"
        // Form-autofill extensions inject attributes (fdprocessedid) before hydration.
        suppressHydrationWarning
        value={query}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          setResults([]);
          setFailed(false);
          setLoading(Boolean(next.trim()));
          setOpen(Boolean(next.trim()));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && open && !loading && results[0] && !e.nativeEvent.isComposing) {
            e.preventDefault();
            handleSelect(results[0]);
          }
          if (e.key === "ArrowDown" && open && results.length > 0) {
            e.preventDefault();
            containerRef.current?.querySelector("button")?.focus();
          }
        }}
        onFocus={() => query.trim() && setOpen(true)}
        aria-label={scope === "discovery" ? "جست‌وجوی فیلم، سریال یا هنرمند" : scope === "galaxy" ? "جست‌وجو در کهکشان سینماگزین" : scope ? "جست‌وجوی فیلم و سریال" : "جست‌وجو در سینماگزین"}
        placeholder={placeholder ?? (scope === "galaxy" ? "نام فیلم، سریال یا هنرمند" : scope ? "نام فارسی یا انگلیسی فیلم و سریال" : "جست‌وجو در سینماگزین")}
        maxLength={150}
        autoComplete="off"
        className={`w-full rounded-lg border border-border bg-bg px-3 py-2.5 text-ink placeholder:text-muted focus:border-gold focus:outline-none ${scope ? "min-h-12 text-base max-sm:placeholder:text-xs" : "text-sm"}`}
      />

      {open && (
        <div
          className={`mt-1 overflow-y-auto rounded-lg border border-border bg-surface shadow-lg ${
            scope === "galaxy"
              ? "max-h-64 lg:absolute lg:inset-x-0 lg:top-full lg:z-20 lg:max-h-[28rem]"
              : "absolute inset-x-0 top-full z-20 max-h-[28rem]"
          }`}
        >
          {loading ? (
            <div role="status" className="px-3 py-3 text-sm text-muted">در حال جست‌وجو…</div>
          ) : failed ? (
            <div role="status" className="px-3 py-3 text-sm text-muted">جست‌وجو انجام نشد. دوباره امتحان کن.</div>
          ) : results.length > 0 ? (
            results.map((r) => {
              const { primary, secondary } = splitTitle(r);
              const showSimilar = (scope === "screen" || scope === "discovery") && !onSelect && r.type === "movie";
              const metadata = (
                <span className="num shrink-0 rounded-full border border-border bg-surface2 px-1.5 py-0.5 text-xs text-muted">
                  {entityTypeLabel(r.type)}{r.year ? ` · ${toFaDigits(r.year)}` : ""}
                </span>
              );
              return (
                <div key={r.id} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => handleSelect(r)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-right text-sm text-ink transition hover:bg-surface2 focus-visible:outline-gold"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="relative h-12 w-8 shrink-0 overflow-hidden rounded bg-surface2">
                        {r.image_url ? (
                          <Image src={r.image_url} alt="" fill sizes="32px" className="object-cover" />
                        ) : (
                          <span className="absolute inset-0 bg-gradient-brand" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="line-clamp-2" dir="auto">{primary}</span>
                        {secondary && (
                          <span className="block truncate text-xs text-muted" dir="auto">{secondary}</span>
                        )}
                        {showSimilar && metadata}
                      </span>
                    </span>
                    {!showSimilar && metadata}
                  </button>
                  {showSimilar && (
                    <Link
                      href={similarRankingsHref({ id: r.id, title: primary })}
                      prefetch={false}
                      aria-label={`آثار مشابه ${primary}${r.year ? ` · ${toFaDigits(r.year)}` : ""}`}
                      onClick={() => { setOpen(false); setQuery(""); }}
                      className="me-2 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg border border-gold/40 bg-gold/10 px-2 text-xs font-bold text-gold hover:bg-gold/20 focus-visible:outline-gold"
                    >
                      آثار مشابه
                    </Link>
                  )}
                </div>
              );
            })
          ) : (
            <div role="status" className="px-3 py-3 text-sm text-muted">نتیجه‌ای پیدا نشد. بخشی از نام فارسی یا انگلیسی را امتحان کن.</div>
          )}
        </div>
      )}
    </div>
  );
}

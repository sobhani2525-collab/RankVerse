"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ScrollRow from "@/components/ScrollRow";
import { useHomePickFeedback, useHomePicks } from "./HomePicks";
import { type PickFeedback } from "@/lib/api";
import { trackAnalytics } from "@/lib/ga4";
import CardTitle from "@/components/entities/card-title";
import PickReason from "@/components/profile/pick-reason";
import { detailPathFor } from "@/lib/entity-routes";
import { displayTitle } from "@/lib/title";

export default function TasteBand() {
  const picks = useHomePicks();
  const submitFeedback = useHomePickFeedback();
  const [openFeedbackId, setOpenFeedbackId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<(() => Promise<void>) | null>(null);
  const openFeedbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openFeedbackId) return;
    function closeOutside(event: PointerEvent) {
      if (!openFeedbackRef.current?.contains(event.target as Node)) setOpenFeedbackId(null);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [openFeedbackId]);

  async function giveFeedback(entityId: string, action: PickFeedback) {
    if (!submitFeedback || pending) return;
    setPending(true);
    setMessage("");
    try {
      const restore = await submitFeedback(entityId, action);
      setUndo(() => restore);
      setOpenFeedbackId((openId) => openId === entityId ? null : openId);
      setMessage(action === "watched" ? "در سابقهٔ تماشا ثبت شد." : "پیشنهاد کنار گذاشته شد.");
    } catch {
      setMessage("بازخورد ثبت نشد. دوباره تلاش کن.");
    } finally {
      setPending(false);
    }
  }

  async function restoreFeedback() {
    if (!undo || pending) return;
    setPending(true);
    try {
      await undo();
      setUndo(null);
      setMessage("بازخورد برگردانده شد.");
    } catch {
      setMessage("برگرداندن بازخورد ممکن نشد. دوباره تلاش کن.");
    } finally {
      setPending(false);
    }
  }

  if (!picks?.length && !message) return null;
  return (
    <section id="taste-picks" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-6 sm:px-6" aria-labelledby="taste-picks-title">
      <div className="grid grid-cols-1 gap-3 rounded-3xl border border-[#2a2f5c] bg-[#101330] p-4 sm:gap-6 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,3.4fr)]">
        <div>
          <h2 id="taste-picks-title" className="text-lg font-extrabold text-ink sm:text-xl">به سلیقه‌ات می‌خورد</h2>
          <Link
            href="/profile#my-taste"
            className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-teal hover:underline focus-visible:outline-gold sm:mt-3 sm:rounded-xl sm:bg-teal/10 sm:px-4"
          >
            سلیقهٔ سینمایی من
          </Link>
        </div>
        <ScrollRow as="ul" arrowClassName="lg:hidden" className="no-scrollbar flex snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-5 lg:overflow-visible">
          {picks?.map((pick) => {
            const { entity } = pick;
            const feedbackOpen = openFeedbackId === entity.id;
            const feedbackId = `pick-feedback-${entity.id}`;
            const feedbackLabel = `بازخورد برای ${displayTitle(entity)}`;
            return (
              <li key={entity.id} className="relative w-28 min-w-0 shrink-0 snap-start sm:w-[120px] lg:w-auto">
                <Link href={detailPathFor(entity.entity_type, entity.slug) ?? "#"} className="block" onClick={() => trackAnalytics("taste_pick_open", { surface: "home" })}>
                  <div className="relative aspect-[2/3] overflow-hidden rounded-2xl bg-surface2">
                    {entity.poster_path && (
                      <Image src={`https://image.tmdb.org/t/p/w342${entity.poster_path}`} alt="" fill sizes="(max-width: 639px) 112px, (max-width: 1023px) 120px, 200px" loading="lazy" className="object-cover" />
                    )}
                  </div>
                  <p className="mt-2 text-xs text-ink-dim"><CardTitle entity={entity} className="truncate text-ink-dim" subClassName="text-[11px] text-muted" /></p>
                </Link>
                <PickReason pick={pick} className="mt-1 text-xs leading-5 text-[#a3a8cc]" />
                <div
                  ref={feedbackOpen ? openFeedbackRef : undefined}
                  className={`pointer-events-none absolute inset-x-0 top-0 ${feedbackOpen ? "z-20" : "z-10"}`}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape" || !feedbackOpen) return;
                    event.preventDefault();
                    event.currentTarget.querySelector("button")?.focus();
                    setOpenFeedbackId(null);
                  }}
                  onBlur={(event) => {
                    if (feedbackOpen && !event.currentTarget.contains(event.relatedTarget)) setOpenFeedbackId(null);
                  }}
                >
                  <button
                    type="button"
                    aria-label={feedbackLabel}
                    aria-expanded={feedbackOpen}
                    aria-controls={feedbackOpen ? feedbackId : undefined}
                    onClick={() => setOpenFeedbackId((openId) => openId === entity.id ? null : entity.id)}
                    className="pointer-events-auto ms-auto grid h-11 w-11 place-items-center rounded-xl focus-visible:outline-gold"
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-[#080a16]/90 text-white ring-1 ring-white/25">
                      <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="currentColor">
                        <circle cx="5" cy="12" r="1.7" />
                        <circle cx="12" cy="12" r="1.7" />
                        <circle cx="19" cy="12" r="1.7" />
                      </svg>
                    </span>
                  </button>
                  {feedbackOpen && (
                    <div id={feedbackId} role="group" aria-label={feedbackLabel} className="pointer-events-auto mx-1 divide-y divide-border rounded-xl border border-border bg-[#161a34] text-xs shadow-lg">
                      <button type="button" aria-disabled={pending} onClick={() => giveFeedback(entity.id, "watched")} className="block min-h-11 w-full px-2 text-start font-semibold text-teal hover:bg-white/5 focus-visible:outline-gold aria-disabled:opacity-50">قبلاً دیدم</button>
                      <button type="button" aria-disabled={pending} onClick={() => giveFeedback(entity.id, "not_for_me")} className="block min-h-11 w-full px-2 text-start font-medium text-ink hover:bg-white/5 focus-visible:outline-gold aria-disabled:opacity-50">به سلیقه‌م نمی‌خوره</button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ScrollRow>
        {(message || undo) && (
          <div className="flex flex-wrap items-center gap-x-3 text-xs text-ink-dim lg:col-start-2">
            <p role="status">{message}</p>
            {undo && <button type="button" disabled={pending} onClick={restoreFeedback} className="min-h-11 font-bold text-teal underline underline-offset-2 disabled:opacity-50">برگرداندن</button>}
          </div>
        )}
      </div>
    </section>
  );
}

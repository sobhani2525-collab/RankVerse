"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { analyticsPath, browserOptsOut, campaignQuery, consentKey, syncAnalytics, type AnalyticsConsent } from "@/lib/ga4";

export default function GoogleAnalytics() {
  const path = usePathname();
  const [consent, setConsent] = useState<AnalyticsConsent>(null);
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false);
  const campaign = useRef("");

  useEffect(() => {
    if (browserOptsOut()) return;
    if (analyticsPath(location.pathname)) campaign.current = campaignQuery(location.search);
    function update(value: string | null) {
      setConsent(value === "accepted" || value === "declined" ? value : null);
    }
    try { update(localStorage.getItem(consentKey)); } catch { /* Session-only choice. */ }
    setReady(true);
    function onStorage(event: StorageEvent) {
      if (event.key === consentKey || event.key === null) {
        if (event.newValue === "declined") campaign.current = "";
        update(event.newValue);
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (ready && path) syncAnalytics(consent, path, campaign.current);
  }, [consent, path, ready]);

  function choose(value: Exclude<AnalyticsConsent, null>) {
    if (value === "declined") campaign.current = "";
    if (path) syncAnalytics(value, path, campaign.current);
    setConsent(value);
    setEditing(false);
    try { localStorage.setItem(consentKey, value); } catch { /* Session-only choice. */ }
  }

  if (!ready || !path || path.startsWith("/admin")) return null;
  const slot = document.getElementById("analytics-settings-slot");
  if (!slot) return null;

  return createPortal(
    <span className="relative inline-flex flex-col items-start gap-2">
      <button type="button" className="text-muted hover:text-gold" aria-expanded={editing}
        aria-controls="analytics-settings-panel" onClick={() => setEditing((value) => !value)}>
        تنظیمات آمار بازدید
      </button>
      {editing && (
        <span id="analytics-settings-panel" role="group" aria-label="آمار بازدید"
          className="w-full max-w-sm rounded-xl border border-border bg-surface2 p-3 text-sm text-ink">
          <span className="block leading-7">
            {consent === "accepted" ? "آمار بازدید با اجازهٔ تو فعال است." : consent === "declined" ? "آمار بازدید غیرفعال است." : "در حالت پیش‌فرض فقط آمار کلی بازدید بدون کوکی ارسال می‌شود."}
            {" "}می‌توانی آمار دقیق‌تر با کوکی را فعال کنی یا ارسال آمار را متوقف کنی.{" "}
            <Link href="/privacy" className="underline">حریم خصوصی</Link>
          </span>
          <span className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="rounded-lg border border-border px-3 py-2" onClick={() => choose("declined")}>رد آمار بازدید</button>
            <button type="button" className="rounded-lg border border-border px-3 py-2" onClick={() => choose("accepted")}>پذیرش آمار بازدید</button>
          </span>
        </span>
      )}
    </span>,
    slot,
  );
}

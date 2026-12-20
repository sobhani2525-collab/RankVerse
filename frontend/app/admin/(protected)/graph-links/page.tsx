"use client";

import { useEffect, useState } from "react";
import SearchBox from "@/components/SearchBox";
import { getEgoGraph } from "@/lib/api";
import { centerNodeOf } from "@/lib/hero-graph";
import { graphLink, parseGraphLink } from "@/lib/graph-link";

type Step = { slug: string; label: string };
const STORAGE_KEY = "cinemagozin.admin.graph-link";
const DEFAULT_STEPS: Step[] = [
  { slug: "the-prestige-2006", label: "پرستیژ" },
  { slug: "christian-bale-3894", label: "کریستین بیل" },
  { slug: "the-machinist-2004", label: "ماشین‌چی" },
];
const FIELDS = ["فیلم شروع", "هنرمند", "فیلم مقصد"];

export default function GraphLinksPage() {
  const [steps, setSteps] = useState(DEFAULT_STEPS);
  const [origin, setOrigin] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const currentOrigin = window.location.origin;
    setOrigin(currentOrigin);
    let initial = DEFAULT_STEPS;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (Array.isArray(saved) && saved.every((item) =>
        item && typeof item.slug === "string" && typeof item.label === "string"
      ) && parseGraphLink(saved.map((item) => item.slug).join(","))) initial = saved;
    } catch {}
    setSteps(initial);
    setLink(graphLink(currentOrigin, initial.map((step) => step.slug)));
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setStatus("");
    const slugs = parseGraphLink(steps.map((step) => step.slug).join(","));
    if (!slugs) {
      setError("سه مورد متفاوت از نتایج جست‌وجو انتخاب کن.");
      return;
    }
    setBusy(true);
    try {
      const centers = await Promise.all(slugs.map(async (slug) => centerNodeOf(await getEgoGraph(slug))));
      if (centers.some((node, i) => node?.slug !== slugs[i] ||
        node.entity_type !== (i === 1 ? "person" : "movie"))) {
        setError("مسیر باید شامل دو فیلم و یک هنرمند باشد.");
        return;
      }
      setLink(graphLink(origin, slugs));
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(steps));
        setStatus("لینک آماده است و مسیر در این مرورگر ذخیره شد.");
      } catch {
        setStatus("لینک آماده است.");
      }
    } catch {
      setError("گراف یکی از موارد دریافت نشد. دوباره امتحان کن.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-ink">لینک مسیر گراف سینما</h1>
      <p className="mt-2 text-sm text-muted">برای هر استوری یک مسیر سه‌مرحله‌ای انتخاب کن و لینک را کپی کن.</p>
      <form className="mt-6 space-y-4" onSubmit={save}>
        <fieldset disabled={busy} className="space-y-4">
          {FIELDS.map((field, index) => (
            <div key={field} className="rounded-lg border border-border p-3">
              <p className="mb-2 text-sm text-ink">{field} · <strong>{steps[index].label}</strong></p>
              <SearchBox scope="galaxy" onSelect={(result) => {
                if (result.type !== (index === 1 ? "person" : "movie")) {
                  setError(index === 1 ? "یک هنرمند انتخاب کن." : "یک فیلم سینمایی انتخاب کن.");
                  return;
                }
                setSteps((current) => current.map((step, i) => i === index
                  ? { slug: result.slug, label: result.title_fa || result.title }
                  : step));
                setLink("");
                setStatus("");
                setError("");
              }} />
            </div>
          ))}
        </fieldset>
        <button type="submit" disabled={!origin || busy} className="rounded-lg bg-gold px-4 py-2 font-bold text-bg disabled:opacity-50">
          {busy ? "در حال بررسی مسیر…" : "ذخیره مسیر و ساخت لینک"}
        </button>
      </form>
      {error && <p role="alert" className="mt-4 text-sm text-gold">{error}</p>}
      {link && (
        <div className="mt-5 space-y-3">
          <input aria-label="لینک مسیر گراف" dir="ltr" readOnly value={link}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full rounded-lg border border-border bg-bg p-2 text-sm text-ink" />
          <div className="flex flex-wrap gap-3">
            <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm text-ink" onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setStatus("لینک کپی شد.");
              } catch {
                setStatus("لینک را از کادر بالا کپی کن.");
              }
            }}>کپی لینک</button>
            <a href={link} target="_blank" rel="noopener noreferrer" className="px-3 py-2 text-sm text-gold">باز کردن گراف</a>
          </div>
        </div>
      )}
      <p role="status" className="mt-3 text-sm text-muted">{status}</p>
    </div>
  );
}

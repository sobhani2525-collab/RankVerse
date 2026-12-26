"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import { Spinner } from "@/components/Loading";
import { useFavorites } from "@/contexts/FavoritesContext";
import { getMyPredictedPicks, type SearchResult } from "@/lib/api";
import { detailPathFor } from "@/lib/entity-routes";
import { toFaDigits } from "@/lib/format-number";
import { trackAnalytics } from "@/lib/ga4";
import PickReason from "./pick-reason";
import { displayTitle } from "@/lib/title";
import type { PredictedPick } from "@/lib/types";

const STARTER_COUNT = 3;

export default function TasteStarter({ token }: { token: string }) {
  const { addStarterFavorites } = useFavorites();
  const [selected, setSelected] = useState<SearchResult[]>([]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [picks, setPicks] = useState<PredictedPick[] | null>(null);
  const [picksError, setPicksError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    getMyPredictedPicks(token, STARTER_COUNT)
      .then((items) => { if (active) setPicks(items); })
      .catch(() => {
        if (active) {
          setPicks([]);
          setPicksError(true);
        }
      });
    return () => { active = false; };
  }, [token, revision]);

  function reloadPicks() {
    setPicks(null);
    setPicksError(false);
    setRevision((value) => value + 1);
  }

  function selectTitle(result: SearchResult) {
    if (result.type !== "movie" && result.type !== "tv_series") return;
    setSelected((titles) => titles.length < STARTER_COUNT && !titles.some(({ id }) => id === result.id)
      ? [...titles, result]
      : titles);
  }

  async function save() {
    if (saving || selected.length !== STARTER_COUNT) return;
    setSaving(true);
    setSaveError(false);
    try {
      await addStarterFavorites(selected.map(({ id }) => id));
      trackAnalytics("taste_starter_complete");
      setSaved(true);
      setEditing(false);
      setSelected([]);
      reloadPicks();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <fieldset disabled={saving} className="mt-3 min-w-0 space-y-3" aria-label="انتخاب آثار محبوب">
        <p className="text-sm text-ink-dim">سه فیلم یا سریال محبوبت رو انتخاب کن.</p>
        {selected.length < STARTER_COUNT && <SearchBox scope="screen" onSelect={selectTitle} />}
        {selected.length > 0 && (
          <ul className="grid max-w-lg gap-1.5">
            {selected.map((title) => (
              <li key={title.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-surface2 px-3 text-sm text-ink">
                <span className="truncate">{displayTitle(title)}</span>
                <button type="button" className="min-h-11 shrink-0 text-xs text-muted hover:text-ink" onClick={() => setSelected((titles) => titles.filter(({ id }) => id !== title.id))} aria-label={`حذف ${displayTitle(title)}`}>حذف</button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted" role="status">{toFaDigits(selected.length)} از ۳ انتخاب</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={selected.length !== STARTER_COUNT} onClick={save} className="min-h-11 rounded-xl bg-teal px-4 text-sm font-bold text-bg disabled:opacity-50">{saving ? "در حال ثبت…" : "دیدن پیشنهادها"}</button>
          <button type="button" onClick={() => setEditing(false)} className="min-h-11 text-sm text-muted">بستن</button>
        </div>
        {saveError && <p role="alert" className="text-sm text-ink-dim">انتخاب‌ها ثبت نشدند. دوباره تلاش کن.</p>}
      </fieldset>
    );
  }

  if (!picks) return <div className="mt-3"><Spinner className="h-5 w-5" /></div>;

  if (picks.length > 0) {
    return (
      <div className="mt-3">
        <h3 className="text-sm font-bold text-ink">پیشنهاد برای تماشای بعدی</h3>
        <ul className="mt-2 grid gap-2 sm:grid-cols-3">
          {picks.map((pick) => {
            const { entity } = pick;
            const href = detailPathFor(entity.entity_type, entity.slug);
            if (!href) return null;
            return (
              <li key={entity.id} className="min-w-0 rounded-xl bg-surface2 px-3 pb-2">
                <Link href={href} onClick={() => trackAnalytics("taste_pick_open", { surface: "profile" })} className="flex min-h-11 flex-col justify-center text-sm text-ink hover:text-teal">
                  <span className="truncate">{displayTitle(entity)}</span>
                </Link>
                <PickReason pick={pick} className="text-xs text-muted" />
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2">
      {picksError && <p role="status" className="text-sm text-muted">پیشنهادها دریافت نشدند.</p>}
      {saved ? (
        <p role="status" className="text-sm text-ink-dim">انتخاب‌ها در علاقه‌مندی‌ها ثبت شدند.{!picksError && " هنوز پیشنهاد مناسبی پیدا نشد."}</p>
      ) : (
        <button type="button" onClick={() => { setEditing(true); trackAnalytics("taste_starter_start"); }} className="min-h-11 rounded-xl bg-teal/10 px-4 text-sm font-bold text-teal">۳ فیلم یا سریال محبوبت رو انتخاب کن</button>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href="/battles?mode=quick" className="inline-flex min-h-11 items-center text-xs text-muted hover:text-gold">شناخت بیشتر با نبردها</Link>
        <Link href="/" className="inline-flex min-h-11 items-center text-xs text-muted hover:text-gold">صفحهٔ اصلی</Link>
        {(saved || picksError) && <button type="button" onClick={reloadPicks} className="min-h-11 text-xs text-teal">تلاش دوباره برای پیشنهادها</button>}
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

const API = "/api/admin/short-links";
const FIELD = "w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-ink";
const BUTTON = "rounded-lg border border-border px-3 py-2 text-sm text-ink hover:border-gold";
const fields = [
  ["utm_source", "منبع (source)", "bale"],
  ["utm_medium", "رسانه (medium)", "social"],
  ["utm_campaign", "کمپین (campaign)", "robert_eggers"],
  ["utm_content", "محتوا (content)", "carousel_list"],
  ["utm_term", "کلیدواژه (term)", ""],
] as const;
type Form = { destination: string; code: string; utm_source: string; utm_medium: string; utm_campaign: string; utm_content: string; utm_term: string };
type Row = { code: string; destination: string; short_url: string; is_active: boolean; click_count: number; created_at: string };
type Result<T> = { data: T; meta?: { total?: number }; error?: { message?: string } };

async function request<T>(suffix = "", init?: RequestInit): Promise<Result<T>> {
  const response = await fetch(API + suffix, {
    cache: "no-store", ...init, headers: { "Content-Type": "application/json" },
  });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error?.message || "درخواست ناموفق بود (" + response.status + ")");
  return result;
}

export function ShortLinksManager() {
  const [form, setForm] = useState<Form>({ destination: "", code: "", utm_source: "", utm_medium: "", utm_campaign: "", utm_content: "", utm_term: "" });
  const [preview, setPreview] = useState("");
  const [created, setCreated] = useState<Row | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await request<Row[]>("?page=" + page + "&page_size=20");
      setRows(result.data);
      setTotal(result.meta?.total ?? 0);
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در دریافت لینک‌ها"); }
    finally { setLoading(false); }
  }, [page]);

  useEffect(() => { void load(); }, [load]);

  function change(key: keyof Form, value: string) {
    setForm((previous) => ({ ...previous, [key]: value }));
    setPreview("");
    setCreated(null);
    setNotice("");
  }

  function source(value: string) {
    setForm((previous) => ({ ...previous, utm_source: value, utm_medium: "social" }));
    setPreview("");
    setCreated(null);
    setNotice("");
  }

  async function generate(save: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (save) {
        const result = await request<Row>("", { method: "POST", body: JSON.stringify(form) });
        setCreated(result.data);
        setPreview(result.data.destination);
        if (page === 1) await load();
        else setPage(1);
        setNotice("لینک کوتاه ساخته شد.");
      } else {
        const result = await request<{ destination: string }>("/preview", { method: "POST", body: JSON.stringify(form) });
        setPreview(result.data.destination);
        setCreated(null);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در ساخت لینک"); }
    finally { setBusy(false); }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("لینک کپی شد.");
    } catch { setError("کپی انجام نشد؛ لینک را دستی انتخاب و کپی کنید."); }
  }

  async function toggle(row: Row) {
    setBusy(true);
    setError("");
    try {
      const result = await request<Row>("/" + encodeURIComponent(row.code), {
        method: "PATCH", body: JSON.stringify({ is_active: !row.is_active }),
      });
      setRows((previous) => previous.map((item) => item.code === row.code ? result.data : item));
      setNotice(result.data.is_active ? "لینک فعال شد." : "لینک غیرفعال شد.");
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در تغییر وضعیت"); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void generate(true);
  }

  return (
    <div className="mt-6 space-y-6">
      <form onSubmit={submit} className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <label className="block space-y-1 text-sm text-ink">
          آدرس مقصد روی سینماگُزین
          <input required maxLength={4096} dir="ltr" className={FIELD} value={form.destination}
            placeholder="https://cinemagozin.ir/lists/..." onChange={(e) => change("destination", e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">انتخاب سریع منبع:</span>
          {[["bale", "بله"], ["instagram", "اینستاگرام"], ["telegram", "تلگرام"], ["eitaa", "ایتا"]].map(([value, label]) => (
            <button key={value} type="button" className={BUTTON + (form.utm_source === value ? " border-gold text-gold" : "")} onClick={() => source(value)}>{label}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map(([key, label, placeholder]) => (
            <label key={key} className="block space-y-1 text-sm text-ink">
              {label}
              <input dir="ltr" maxLength={200} className={FIELD} value={form[key]} placeholder={placeholder} onChange={(e) => change(key, e.target.value)} />
            </label>
          ))}
          <label className="block space-y-1 text-sm text-ink">
            نام کوتاه (اختیاری)
            <input dir="ltr" maxLength={40} className={FIELD} placeholder="eggers-bale" value={form.code} onChange={(e) => change("code", e.target.value)} />
            <span className="block text-xs text-muted" dir="ltr">cinemagozin.ir/s/{form.code || "..."}</span>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !form.destination.trim()} className={BUTTON + " disabled:opacity-50"} onClick={() => void generate(false)}>ساخت لینک UTM</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-gold px-4 py-2 text-sm font-bold text-black disabled:opacity-50">ساخت و ذخیره لینک کوتاه</button>
        </div>
        {preview && (
          <div className="space-y-2 rounded-lg border border-border bg-bg p-3">
            <p className="text-xs text-muted">لینک کامل</p>
            <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 break-all text-xs text-ink">{preview}</code>
              <button type="button" className={BUTTON} onClick={() => void copy(preview)}>کپی UTM</button>
            </div>
            {created && <div className="flex flex-wrap items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 break-all text-sm font-bold text-gold">{created.short_url}</code>
              <button type="button" className={BUTTON} onClick={() => void copy(created.short_url)}>کپی لینک کوتاه</button>
            </div>}
          </div>
        )}
      </form>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
      {notice && <p role="status" className="text-sm text-teal">{notice}</p>}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-ink">لینک‌های ذخیره‌شده ({total.toLocaleString("fa-IR")})</h2>
          <button className={BUTTON} type="button" disabled={loading} onClick={() => void load()}>به‌روزرسانی</button>
        </div>
        <p className="text-xs text-muted">شمارنده، تعداد درخواست‌های ریدایرکت است؛ ممکن است شامل ربات و پیش‌نمایش شبکه‌های اجتماعی باشد.</p>
        {loading ? <p className="text-sm text-muted">در حال دریافت…</p> : !rows.length ? <p className="text-sm text-muted">لینکی ثبت نشده است.</p> : rows.map((row) => (
          <article key={row.code} className="space-y-2 rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <code dir="ltr" className="break-all text-sm font-bold text-gold">{row.short_url}</code>
              <span className="text-xs text-muted">{row.is_active ? "فعال" : "غیرفعال"} · {row.click_count.toLocaleString("fa-IR")} ریدایرکت</span>
            </div>
            <p dir="ltr" className="break-all text-xs text-muted">{row.destination}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} onClick={() => void copy(row.short_url)}>کپی کوتاه</button>
              <button type="button" className={BUTTON} onClick={() => void copy(row.destination)}>کپی کامل</button>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => void toggle(row)}>{row.is_active ? "غیرفعال کردن" : "فعال کردن"}</button>
            </div>
          </article>
        ))}
        <div className="flex items-center gap-3">
          <button className={BUTTON} disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>قبلی</button>
          <span className="text-sm text-muted">صفحه {page.toLocaleString("fa-IR")}</span>
          <button className={BUTTON} disabled={page * 20 >= total || loading} onClick={() => setPage((p) => p + 1)}>بعدی</button>
        </div>
      </section>
    </div>
  );
}

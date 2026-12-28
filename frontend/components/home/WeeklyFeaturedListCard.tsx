import Image from "next/image";
import Link from "next/link";
import { useId } from "react";
import { AuthorAvatar } from "@/components/lists/list-card";
import { entityPosterUrl } from "@/lib/list-constellation";
import { listHref } from "@/lib/list-url";
import { toFaDigits } from "@/lib/format-number";
import type { ListSummary } from "@/lib/types";

/** The editorial weekly selection is a distinct, responsive cover card. */
export default function WeeklyFeaturedListCard({ list }: { list: ListSummary }) {
  const headingId = useId();
  const username = list.owner_username;
  const href = listHref(list.slug);
  const posters = list.preview_items.flatMap((item) => {
    const src = entityPosterUrl(item, "w342");
    return src ? [{ id: item.id, src }] : [];
  }).slice(0, 3);
  // The first item is the hero, flanked by the other previews when present.
  const ordered = posters.length === 3 ? [posters[1], posters[0], posters[2]] : posters;

  return (
    <article
      data-weekly-featured-list
      aria-labelledby={headingId}
      className="relative isolate mt-8 min-w-0 overflow-hidden rounded-[26px] border border-gold/25 bg-[#14192c] shadow-[0_16px_44px_-28px_rgba(0,0,0,.8)]"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_18%_52%,rgba(145,99,245,.25),transparent_52%),radial-gradient(ellipse_at_92%_0%,rgba(232,179,74,.11),transparent_44%)]" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-gold/65 to-transparent" />
      <div className={`grid items-center gap-x-8 gap-y-5 p-5 sm:p-8 lg:gap-x-14 lg:p-10 ${posters.length ? "md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" : ""}`}>
        <div className="min-w-0 self-end md:col-start-1 md:row-start-1">
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1.5 text-xs font-bold text-gold sm:text-sm">
            <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/></svg>
            فهرست منتخب هفته
          </span>
          <h3 id={headingId} className="mt-4 break-words text-[1.4rem] font-black leading-[1.65] text-ink sm:text-[1.8rem] lg:text-[2rem]">{list.title}</h3>
        </div>
        {ordered.length > 0 && (
          <div className="relative flex min-w-0 items-center justify-center gap-2.5 py-3 sm:gap-4 sm:py-4 md:col-start-2 md:row-span-2 md:row-start-1" aria-hidden="true">
            <span className="pointer-events-none absolute inset-x-4 bottom-3 h-24 rounded-[50%] bg-violet/20 blur-3xl" />
            {ordered.map(({ id, src }) => {
              const hero = id === posters[0].id;
              return (
                <div key={id} className={`relative aspect-[2/3] min-w-0 overflow-hidden rounded-xl border bg-bg shadow-[0_16px_28px_rgba(0,0,0,.45)] sm:rounded-2xl ${hero ? "z-10 w-[36%] max-w-[174px] border-gold/75 ring-1 ring-gold/15" : "w-[29%] max-w-[140px] border-white/15"}`}>
                  <Image src={src} alt="" fill sizes={hero ? "(min-width: 1024px) 174px, (min-width: 768px) 20vw, 36vw" : "(min-width: 1024px) 140px, (min-width: 768px) 17vw, 29vw"} className="object-cover" />
                  <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-white/[.04]" />
                </div>
              );
            })}
          </div>
        )}
        <div className="min-w-0 self-start md:col-start-1 md:row-start-2">
          {(username || list.item_count != null) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-dim">
              {username && (
                <Link href={`/profile/${encodeURIComponent(username)}`} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold hover:text-gold">
                  <AuthorAvatar author={{ username, avatarKey: list.owner_avatar_key }} sizeClassName="h-8 w-8" textClassName="text-xs" />
                  <span className="shrink-0 text-muted">ساختهٔ</span>
                  <bdi className="min-w-0 break-words font-bold text-ink">{list.owner_display_name || `@${username}`}</bdi>
                </Link>
              )}
              {list.item_count != null && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[.04] px-3 py-1.5 text-xs font-semibold text-ink-dim sm:text-sm">
                  <svg aria-hidden="true" className="h-4 w-4 text-violet-light" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 6h14M5 12h14M5 18h14"/></svg>
                  <span className="num">{toFaDigits(list.item_count)}</span> عنوان
                </span>
              )}
            </div>
          )}
          <Link href={href} className="group mt-5 inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-xl bg-gold px-5 py-3 text-sm font-extrabold text-bg shadow-[0_8px_24px_-12px_rgba(232,179,74,.8)] transition hover:bg-[#f3c768] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold motion-reduce:transition-none sm:w-auto">
            دیدن فهرست کامل
            <svg aria-hidden="true" className="h-4 w-4 transition-transform group-hover:-translate-x-1 motion-reduce:transform-none motion-reduce:transition-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
          </Link>
        </div>
      </div>
    </article>
  );
}

import Link from "next/link";
import { SectionHeading } from "@/components/list-detail/ui";
import { recoveryGuide } from "@/lib/seo-recovery-guides";
import { graphLink } from "@/lib/graph-link";
import { SITE_URL } from "@/lib/site";
import { displayTitle, distinctFa } from "@/lib/title";
import { entityHref } from "@/lib/list-constellation";
import type { MovieDetail, MovieListItem } from "@/lib/types";

/** Server-rendered, opt-in and read-only; reuses page data, makes no API calls. */
export default function SeoRecoveryGuide({ movie, directorWorks }: { movie: MovieDetail; directorWorks: MovieListItem[] }) {
  const guide = recoveryGuide(movie.slug);
  if (!guide) return null;
  const director = movie.directors[0];
  const next = directorWorks.find(work => work.slug !== movie.slug && work.slug !== director?.slug);
  const directorHref = director ? entityHref("person", director.slug) : null;
  const nextHref = next ? entityHref(next.entity_type, next.slug) : null;
  return (
    <section aria-label="راهنمای تماشا و کشف فیلم" data-seo-recovery-guide="v1" dir="rtl"
      className="mt-10 rounded-2xl border border-white/10 bg-[#0A0F18]/80 p-5 sm:p-7">
      <SectionHeading en="VIEWING GUIDE" fa="راهنمای تماشای فیلم" tone="text-gold" />
      <p className="mt-4 leading-[2.05] text-ink/90">{guide.lens}</p>
      <h3 className="mt-5 text-base font-bold text-gold">برای چه سلیقه‌ای؟</h3>
      <p className="mt-2 leading-[2] text-muted">{guide.audience}</p>
      <h3 className="mt-5 text-base font-bold text-gold">بعد از این چی ببینم؟</h3>
      <p className="mt-2 leading-[2] text-muted">
        <Link href={`/movies/${guide.related.slug}`} className="font-bold text-teal underline-offset-4 hover:underline">{guide.related.title}</Link>
        {"؛ "}{guide.related.reason}
      </p>
      {director && directorHref && (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4 text-sm">
          <Link className="rounded-full border border-white/15 px-3 py-2 text-teal hover:border-teal" href={directorHref}>
            کارنامهٔ {distinctFa(director) ?? director.title}
          </Link>
          {next && nextHref && (
            <>
              <Link className="rounded-full border border-white/15 px-3 py-2 text-teal hover:border-teal" href={nextHref}>{displayTitle(next)}، اثر دیگر کارگردان</Link>
              <Link className="rounded-full border border-gold/40 px-3 py-2 text-gold hover:bg-gold/10" href={graphLink(SITE_URL, [movie.slug, director.slug, next.slug])}>
                کشف این مسیر در گراف سینما
              </Link>
            </>
          )}
        </div>
      )}
    </section>
  );
}

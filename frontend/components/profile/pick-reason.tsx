import Link from "next/link";
import { genreLabel } from "@/lib/genre-labels";
import { similarRankingsHref } from "@/lib/similar-rankings";
import type { PredictedPick } from "@/lib/types";

export default function PickReason({ pick, className }: { pick: PredictedPick; className: string }) {
  const source = pick.reason_title;
  const genre = pick.reason_genres?.[0];
  if (!source) {
    return <p className={className}>{genre ? `به خاطر ژانر ${genreLabel(genre)}` : "بر اساس سلیقه‌ات"}</p>;
  }
  const title = source.title_fa?.trim() || source.title;
  return (
    <p className={className}>
      چون <Link href={similarRankingsHref({ id: source.id, title })} aria-label={`آثار شبیه ${title}`} className="font-semibold text-teal underline decoration-teal/50 underline-offset-2 focus-visible:outline-gold"><bdi>{title}</bdi></Link> رو دوست داشتی
    </p>
  );
}

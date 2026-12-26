import PosterImage from "@/components/battle/PosterImage";
import { displayTitle } from "@/lib/title";
import { posterSrc, TournamentEntity } from "@/lib/tournament";

/** A poster tile (2:3) with the title as a fallback when there is no image. */
export default function Poster({
  entity,
  className = "",
  size = "w342",
}: {
  entity: Pick<TournamentEntity, "title" | "title_fa" | "poster_url">;
  className?: string;
  size?: "w185" | "w342";
}) {
  const src = posterSrc(entity, size);
  return (
    <div className={`relative aspect-[2/3] overflow-hidden rounded-lg border border-border bg-surface2 ${className}`}>
      <PosterImage src={src} alt={displayTitle(entity)} sizes={size === "w185" ? "120px" : "210px"} zoom />
    </div>
  );
}

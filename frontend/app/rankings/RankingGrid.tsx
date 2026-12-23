import PosterCard, { type PosterCardEntity } from "@/components/entities/poster-card";

export default function RankingGrid({ items }: { items: PosterCardEntity[] }) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
      {items.map(item => <PosterCard key={item.id} entity={item} fluid posterAction="watchLater" />)}
    </div>
  );
}

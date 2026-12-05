export function similarRankingsHref(source: { id: string; title: string }): string {
  const params = new URLSearchParams({ similar_to: source.id, similar_title: source.title });
  return `/rankings?${params}`;
}

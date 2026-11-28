"use client";

import ConstellationExplorer from "@/components/graph/ConstellationExplorer";
import { SectionHeading } from "@/components/list-detail/ui";
import type { EgoGraph, EgoNode } from "@/lib/api";
import { GenreSummary, PersonSummary } from "@/lib/types";

type Credit = "directed_by" | "creator" | "acted_in";

export interface OverviewPerson {
  person: PersonSummary;
  credits: Credit[];
}

// Outer-ring stars at most: past this the labels start to collide.
const MAX_OUTER = 10;
const MAX_GENRES = 2;

/**
 * The page's own sky, filled out with what the page already knows: the
 * ego graph only carries a few of the title's people, so the rest of the
 * credited cast (and the genres, when the graph has none) join the outer
 * ring, linked straight to the centre.
 */
function withPageCredits(graph: EgoGraph, people: OverviewPerson[], genres: GenreSummary[]): EgoGraph {
  const nodes = [...graph.nodes];
  const edges = [...graph.edges];
  const have = new Set(nodes.map((n) => n.id));
  let outer = nodes.filter((n) => n.role === "person" || n.role === "genre").length;

  if (!nodes.some((n) => n.role === "genre")) {
    for (const g of genres.slice(0, MAX_GENRES)) {
      if (have.has(g.id) || outer >= MAX_OUTER) continue;
      nodes.push({ id: g.id, slug: g.slug, title: g.title, title_fa: null, entity_type: "genre", year: null, score: null, image_url: null, role: "genre" });
      edges.push({ source: graph.center_id, target: g.id, kind: "genre" });
      have.add(g.id);
      outer++;
    }
  }
  for (const { person, credits } of people) {
    if (outer >= MAX_OUTER) break;
    if (have.has(person.id)) continue;
    nodes.push({
      id: person.id,
      slug: person.slug,
      title: person.title,
      title_fa: person.title_fa ?? null,
      entity_type: "person",
      year: null,
      score: null,
      image_url: person.image_url ?? null,
      role: "person",
      credits,
    });
    edges.push({ source: graph.center_id, target: person.id, kind: "credit" });
    have.add(person.id);
    outer++;
  }
  return { ...graph, nodes, edges };
}

/** Starts the shared constellation explorer at the title on this page. */
export default function EntityOverviewGraph({
  self,
  initial,
  people,
  genres,
}: {
  self: EgoNode;
  initial: EgoGraph | null;
  people: OverviewPerson[];
  genres: GenreSummary[];
}) {
  const graph = withPageCredits(initial ?? { center_id: self.id, nodes: [self], edges: [] }, people, genres);

  const typeFa = self.entity_type === "tv_series" ? "سریال" : "فیلم";

  return (
    <div>
      <SectionHeading en="OVERVIEW" fa={`نمای کلی ${typeFa}`} tone="text-gold" />
      <ConstellationExplorer key={self.id} initialGraph={graph} />
    </div>
  );
}

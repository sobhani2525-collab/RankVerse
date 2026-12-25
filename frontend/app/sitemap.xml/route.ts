import { getEntitySitemapCounts } from "@/lib/api";
import { SITEMAP_CHUNK, SITEMAP_ENTITY_TYPES, sitemapIndex, xmlResponse } from "@/lib/sitemap";

export const revalidate = 3600;

/** Sitemap index: static pages, lists, battles, then one file per SITEMAP_CHUNK entities of each type. */
export async function GET() {
  const files = ["static.xml", "lists.xml", "battles.xml"];
  try {
    const counts = await getEntitySitemapCounts();
    for (const type of SITEMAP_ENTITY_TYPES) {
      const chunks = Math.ceil((counts[type] ?? 0) / SITEMAP_CHUNK);
      for (let i = 1; i <= chunks; i++) files.push(`${type}-${i}.xml`);
    }
  } catch {
    // Do not cache a valid-looking sitemap that silently drops all entity chunks.
    return new Response("Sitemap temporarily unavailable", { status: 503, headers: { "Retry-After": "300", "Cache-Control": "no-store" } });
  }
  return xmlResponse(sitemapIndex(files));
}

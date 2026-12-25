import { describe, it, expect } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import SeoRecoveryGuide from "@/components/entities/seo-recovery-guide";
import { RECOVERY_GUIDES, recoveryGuide } from "@/lib/seo-recovery-guides";
import type { MovieDetail, MovieListItem } from "@/lib/types";

afterEach(cleanup);

const movie = (slug: string) => ({
  id: slug, slug, title: "Test", title_fa: null,
  directors: [{ id: "p", slug: "director", title: "Director" }],
}) as unknown as MovieDetail;

describe("SEO recovery editorial pilot", () => {
  it("only enables precisely 30 curated titles with non-self editorial comparisons", () => {
    const guides = Object.entries(RECOVERY_GUIDES);
    expect(guides).toHaveLength(30);
    expect(new Set(guides.map(([, guide]) => guide.lens)).size).toBe(30);
    for (const [slug, guide] of guides) {
      expect(guide.lens.length).toBeGreaterThan(80);
      expect(guide.audience.length).toBeGreaterThan(50);
      expect(guide.related.slug).not.toBe(slug);
      expect(recoveryGuide(guide.related.slug)).toBeDefined();
    }
  });
  it("does not alter controls or prototype names", () => {
    expect(recoveryGuide("zodiac-2007")).toBeUndefined();
    expect(recoveryGuide("constructor")).toBeUndefined();
    const { container } = render(<SeoRecoveryGuide movie={movie("zodiac-2007")} directorWorks={[]} />);
    expect(container.textContent).toBe("");
  });
  it("renders a readable guide and a graph route based on existing director credits", () => {
    const next = { id: "nw", slug: "other-film", title: "Other", entity_type: "movie" } as MovieListItem;
    render(<SeoRecoveryGuide movie={movie("the-400-blows-1959")} directorWorks={[next]} />);
    expect(screen.getByText("راهنمای تماشای فیلم")).toBeDefined();
    expect(screen.getByRole("link", { name: "چشم‌انداز در مه" }).getAttribute("href")).toBe("/movies/landscape-in-the-mist-1988");
    const graph = new URL(screen.getByRole("link", { name: "کشف این مسیر در گراف سینما" }).getAttribute("href")!);
    expect(graph.searchParams.get("graph")).toBe("the-400-blows-1959,director,other-film");
    expect(graph.hash).toBe("#universe");
  });
  it("keeps the guide visible without a director or further credits", () => {
    render(<SeoRecoveryGuide movie={{ ...movie("the-400-blows-1959"), directors: [] }} directorWorks={[]} />);
    expect(screen.getByText("راهنمای تماشای فیلم")).toBeDefined();
    expect(screen.queryByText("کشف این مسیر در گراف سینما")).toBeNull();
  });
});

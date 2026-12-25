import { describe, it, expect, vi } from "vitest";
import { GET } from "@/app/sitemap.xml/route";
import { getEntitySitemapCounts } from "@/lib/api";

vi.mock("@/lib/api", () => ({ getEntitySitemapCounts: vi.fn() }));

describe("sitemap index outages", () => {
  it("does not publish an incomplete 200 sitemap when counts failed", async () => {
    vi.mocked(getEntitySitemapCounts).mockRejectedValueOnce(new Error("timeout"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
  it("returns all exact chunks on a healthy response", async () => {
    vi.mocked(getEntitySitemapCounts).mockResolvedValueOnce({ movie: 10001, tv_series: 123, person: 20000, genre: 10 });
    const response = await GET();
    const xml = await response.text();
    expect(response.status).toBe(200);
    expect(xml).toContain("movie-2.xml");
    expect(xml).toContain("person-2.xml");
    expect(xml).not.toContain("person-3.xml");
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/s/[code]/route";

const request = new Request("https://cinemagozin.ir/s/eggers-bale");
const context = { params: Promise.resolve({ code: "eggers-bale" }) };
afterEach(() => vi.unstubAllGlobals());

describe("branded short link", () => {
  it("forwards a temporary redirect without losing UTM or the fragment", async () => {
    const location = "https://cinemagozin.ir/lists/eggers?utm_source=bale&utm_medium=social#top";
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location } }));
    vi.stubGlobal("fetch", fetcher);
    const response = await GET(request, context);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(location);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/short-links/eggers-bale"), expect.objectContaining({ redirect: "manual" }));
  });

  it("handles missing and invalid destinations", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetcher);
    expect((await GET(request, context)).status).toBe(404);
    fetcher.mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://evil.test/" } }));
    expect((await GET(request, context)).status).toBe(503);
  });
});

import { describe, expect, it } from "vitest";
import { LIST_TABS, discoverQueryFor, weeklyFeaturedList, withoutFeatured } from "@/lib/home-lists";
import type { FeaturedListSummary, ListSummary } from "@/lib/types";

const l = (slug: string) => ({ slug }) as ListSummary;

describe("discoverQueryFor", () => {
  it("labels the three public tabs accurately rather than implying personalization", () => {
    expect(LIST_TABS).toEqual([
      { key: "foryou", label: "محبوب‌ها" },
      { key: "fresh", label: "تازه‌ها" },
      { key: "picked", label: "برگزیده‌ها" },
    ]);
  });
  it("uses a smaller popular pool for homepage recommendations", () => {
    expect(discoverQueryFor("fresh")).toEqual({ sort: "newest", page_size: 20 });
    expect(discoverQueryFor("foryou")).toEqual({ sort: "popular", page_size: 8 });
    expect(discoverQueryFor("picked")).toBeNull();
  });
});

describe("withoutFeatured", () => {
  it("drops the featured list and caps the count", () => {
    expect(withoutFeatured([l("a"), l("b"), l("c")], "b", 5).map((x) => x.slug)).toEqual(["a", "c"]);
    expect(withoutFeatured([l("a"), l("b"), l("c")], null, 2)).toHaveLength(2);
  });
});

describe("weeklyFeaturedList", () => {
  const saturday = "2026-12-18T20:30:00Z"; // Saturday 00:00 in Tehran
  const now = new Date("2026-12-21T09:00:00Z");
  const pick = (slug: string, overrides: Partial<FeaturedListSummary> = {}): FeaturedListSummary => ({
    ...l(slug),
    visibility: "public",
    owner_username: "tester",
    item_count: 3,
    featured_at: saturday,
    ...overrides,
  });

  it("uses admin order among eligible picks and accepts the start of Saturday", () => {
    const first = pick("first");
    const recent = pick("recent", { featured_at: "2026-12-20T08:00:00Z" });
    expect(weeklyFeaturedList([first, recent], now)).toBe(first);
  });

  it("hides the spotlight when there is no eligible current pick", () => {
    expect(weeklyFeaturedList([
      pick("old", { featured_at: "2026-12-18T20:29:59Z" }),
      pick("future", { featured_at: "2026-12-21T09:00:01Z" }),
      pick("private", { visibility: "private" }),
      pick("empty", { item_count: 0 }),
      pick("no-author", { owner_username: null }),
      pick("legacy", { featured_at: undefined }),
    ], now)).toBeNull();
  });
});

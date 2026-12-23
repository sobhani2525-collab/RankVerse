import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import RankingsPage, { generateMetadata } from "@/app/rankings/page";

const { rankings, push } = vi.hoisted(() => ({ rankings: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/api", () => ({ getRankingsPage: rankings }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/SimilarRankingFilter", () => ({ default: () => null }));
vi.mock("@/components/entities/poster-card", () => ({ default: () => null }));
vi.mock("@/contexts/WatchLaterContext", () => ({
  useWatchLater: () => ({ isWatchLater: () => false, toggleWatchLater: vi.fn() }),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));

it("keeps compatible filters in pagination and type links and renders episode metadata", async () => {
  const searchParams = Promise.resolve({
    type: "tv_series", origin: "foreign", genre: "mystery", period: "modern", runtime_under: "60", imdb_min: "8",
  });
  rankings.mockResolvedValue({ items: [{
    id: "1", title: "Test", slug: "test", entity_type: "tv_series", imdb_rating: 8.3, runtime: 120, episode_runtime: 45,
  }], total: 60 });
  render(await RankingsPage({ searchParams }));
  const year = new Date().getFullYear();
  expect(rankings).toHaveBeenLastCalledWith("tv_series", expect.objectContaining({
    genre: "mystery", year_from: year - 10, year_to: year - 4, imdb_min: 8, runtime_under: 60, origin: "foreign",
  }));
  expect(screen.getByText("هر قسمت ۴۵ دقیقه")).toBeVisible();
  expect(screen.getByText("۸.۳")).toBeVisible();
  expect(screen.getByRole("link", { name: "صفحهٔ ۲" })).toHaveAttribute("href",
    "/rankings?type=tv_series&genre=mystery&origin=foreign&period=modern&imdb_min=8&runtime_under=60&page=2");
  expect(screen.getByRole("tab", { name: "فیلم" })).toHaveAttribute("href",
    "/rankings?genre=mystery&origin=foreign&period=modern&imdb_min=8&runtime_under=60");
  expect((await generateMetadata({ searchParams })).robots).toMatchObject({ index: false });
  fireEvent.click(screen.getByText("دیدمش"));
  expect(screen.getByRole("button", { name: "دیدمش ✓" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByText("دیدمش ✓"));
});

it("drops incompatible time on type change and clears one constraint in empty results", async () => {
  rankings.mockResolvedValue({ items: [], total: 0 });
  render(await RankingsPage({ searchParams: Promise.resolve({ runtime_under: "120", imdb_min: "9", decade: "1990" }) }));
  expect(screen.getByRole("tab", { name: "سریال" })).toHaveAttribute("href", "/rankings?type=tv_series&decade=1990&imdb_min=9");
  expect(screen.getByText("بدون حداقل امتیاز")).toHaveAttribute("href", "/rankings?decade=1990&runtime_under=120");
  expect(screen.getByText("پاک کردن فیلترها")).toHaveAttribute("href", "/rankings");
  fireEvent.click(screen.getByRole("button", { name: /دورهٔ زمانی/ }));
  fireEvent.click(screen.getByRole("option", { name: /کلاسیک/ }));
  expect(push).toHaveBeenCalledWith("/rankings?period=classic&imdb_min=9&runtime_under=120", { scroll: false });
});

it("combines mood with genre and can relax only the mood", async () => {
  rankings.mockResolvedValue({ items: [], total: 0 });
  render(await RankingsPage({ searchParams: Promise.resolve({
    type: "tv_series", genre: "crime", mood: "mystery", imdb_min: "7", page: "2",
  }) }));
  expect(rankings).toHaveBeenLastCalledWith("tv_series", expect.objectContaining({
    genre: "crime", mood: "mystery", imdb_min: 7, page: 2,
  }));
  expect(screen.getByText("بدون محدودیت حس و حال")).toHaveAttribute("href", "/rankings?type=tv_series&genre=crime&imdb_min=7");
  fireEvent.click(screen.getByRole("button", { name: /حس و حال/ }));
  fireEvent.click(screen.getByRole("option", { name: "خنده‌دار" }));
  expect(push).toHaveBeenCalledWith("/rankings?type=tv_series&mood=comedy&genre=crime&imdb_min=7", { scroll: false });
});

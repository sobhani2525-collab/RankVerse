import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import RankingsPage, { generateMetadata } from "@/app/rankings/page";

const { rankings, push, saveLater } = vi.hoisted(() => ({ rankings: vi.fn(), push: vi.fn(), saveLater: vi.fn() }));
vi.mock("@/lib/api", () => ({ getRankingsPage: rankings }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/SimilarRankingFilter", () => ({ default: () => null }));
vi.mock("@/contexts/WatchLaterContext", () => ({
  useWatchLater: () => ({ isWatchLater: () => false, toggleWatchLater: saveLater }),
}));
vi.mock("@/contexts/FavoritesContext", () => ({
  useFavorites: () => ({ isFavorite: () => false, toggleFavorite: vi.fn() }),
}));

it("keeps compatible filters in pagination and type links without extra card details", async () => {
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
  expect(screen.queryByText("هر قسمت ۴۵ دقیقه")).toBeNull();
  expect(screen.queryByText("۸.۳")).toBeNull();
  expect(screen.getByRole("link", { name: "صفحهٔ ۲" })).toHaveAttribute("href",
    "/rankings?type=tv_series&genre=mystery&origin=foreign&period=modern&imdb_min=8&runtime_under=60&page=2");
  expect(screen.getByRole("tab", { name: "فیلم" })).toHaveAttribute("href",
    "/rankings?genre=mystery&origin=foreign&period=modern&imdb_min=8&runtime_under=60");
  expect((await generateMetadata({ searchParams })).robots).toMatchObject({ index: false });
  expect(screen.getByText("Test")).toBeVisible();
  expect(screen.queryByText("دیدمش")).toBeNull();
  expect(screen.queryByRole("button", { name: /علاقه‌مندی/ })).toBeNull();
  const bookmark = screen.getByRole("button", { name: "بعداً می‌بینم" });
  expect(bookmark).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(bookmark);
  expect(saveLater).toHaveBeenCalledWith("1");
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

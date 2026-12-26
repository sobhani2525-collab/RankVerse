import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import TasteStarter from "@/components/profile/taste-starter";
import SimilarTasters from "@/components/profile/similar-tasters";

const { addFavorites, getPicks, searchTitles, getSimilar, toggleFollow, track } = vi.hoisted(() => ({
  addFavorites: vi.fn(), getPicks: vi.fn(), searchTitles: vi.fn(), getSimilar: vi.fn(), toggleFollow: vi.fn(), track: vi.fn(),
}));
vi.mock("@/contexts/FavoritesContext", () => ({ useFavorites: () => ({ addStarterFavorites: addFavorites }) }));
vi.mock("@/lib/api", () => ({ getMyPredictedPicks: getPicks, searchEntities: searchTitles, getSimilarUsers: getSimilar, toggleUserFollow: toggleFollow }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false, getToken }) }));
vi.mock("@/lib/ga4", () => ({ trackAnalytics: track }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const getToken = () => "test-token";

beforeEach(() => { vi.resetAllMocks(); });

it("keeps three distinct titles through a failed save and shows the first recommendations", async () => {
  getPicks.mockResolvedValueOnce([]).mockResolvedValueOnce([
    { entity: { id: "pick", entity_type: "movie", title: "First Suggestion", slug: "first-suggestion" }, reason_genres: ["mystery"] },
  ]);
  searchTitles.mockImplementation(async (title: string) => [{
    id: title, slug: title, title, type: title === "Series" ? "tv_series" : "movie", title_fa: null, image_url: null,
  }]);
  addFavorites.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(undefined);
  render(<TasteStarter token="test-token" />);

  fireEvent.click(await screen.findByRole("button", { name: /۳ فیلم یا سریال محبوبت/ }));
  const save = screen.getByRole("button", { name: "دیدن پیشنهادها" });
  expect(save).toBeDisabled();
  for (const title of ["First", "First", "Series", "Third"]) {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: title } });
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${title}`) }));
  }
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent(/انتخاب‌ها ثبت نشدند/);
  fireEvent.click(save);
  expect(await screen.findByRole("link", { name: "First Suggestion" })).toHaveAttribute("href", "/movies/first-suggestion");
  expect(screen.getByText("به خاطر ژانر معمایی")).toBeInTheDocument();
  expect(addFavorites).toHaveBeenLastCalledWith(["First", "Series", "Third"]);
  expect(track).toHaveBeenCalledWith("taste_starter_complete");
});

it("shows the overlap and links to public lists while keeping follow available", async () => {
  getSimilar.mockResolvedValue([{ id: "match", username: "filmfan", display_name: "Film Fan", match_percent: 88, common_count: 12, following: false }]);
  toggleFollow.mockResolvedValue({ following: true });
  render(<SimilarTasters />);
  expect(await screen.findByText("۸۸٪ توافق روی ۱۲ اثر")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "فهرست‌های عمومی Film Fan" })).toHaveAttribute("href", "/profile/filmfan#public-lists");
  fireEvent.click(screen.getByRole("button", { name: "دنبال‌کردن filmfan" }));
  expect(await screen.findByRole("button", { name: "لغو دنبال‌کردن filmfan" })).toHaveAttribute("aria-pressed", "true");
  expect(toggleFollow).toHaveBeenCalledWith("test-token", "match");
});

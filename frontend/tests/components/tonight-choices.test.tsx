import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { HomePicksProvider } from "@/components/home/HomePicks";
import TonightChoices from "@/components/home/TonightChoices";
import TasteBand from "@/components/home/TasteBand";

const { auth, getPicks, favorites, getRankings, getRelated, getWatched, saveWatched, savePickFeedback, undoPickFeedback } = vi.hoisted(() => ({
  auth: vi.fn(),
  getPicks: vi.fn(),
  favorites: vi.fn(),
  getRankings: vi.fn(),
  getRelated: vi.fn(),
  getWatched: vi.fn(),
  saveWatched: vi.fn(),
  savePickFeedback: vi.fn(),
  undoPickFeedback: vi.fn(),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: auth }));
vi.mock("@/lib/api", () => ({
  getMyPredictedPicks: getPicks, getRankingsPage: getRankings, getRelatedEntities: getRelated,
  getWatchedEntityIds: getWatched, toggleWatched: saveWatched, savePickFeedback, undoPickFeedback,
}));
vi.mock("@/contexts/FavoritesContext", () => ({ useFavorites: favorites }));
vi.mock("@/contexts/WatchLaterContext", () => ({
  useWatchLater: () => ({ isWatchLater: () => false, toggleWatchLater: vi.fn() }),
}));

const getToken = () => "viewer-token";
const visitor = { user: null, loading: false, isAuthenticated: false, getToken };
const viewer = { ...visitor, user: { id: "viewer" }, isAuthenticated: true };
const fallback = [{ id: "popular", title: "Popular Film", href: "/movies/popular" }];
const tree = () => (
  <HomePicksProvider><TonightChoices fallback={fallback} /></HomePicksProvider>
);

beforeEach(() => {
  auth.mockReset();
  auth.mockReturnValue(visitor);
  getPicks.mockReset();
  getRankings.mockReset();
  getRelated.mockReset();
  getWatched.mockReset().mockResolvedValue([]);
  saveWatched.mockReset().mockResolvedValue({ watched: true });
  savePickFeedback.mockReset();
  undoPickFeedback.mockReset().mockResolvedValue(null);
  localStorage.clear();
  favorites.mockReturnValue({ screenFavoritesRevision: 0 });
});

it.each([
  ["قبلاً دیدم", "watched"],
  ["به سلیقه‌م نمی‌خوره", "not_for_me"],
])("saves %s before replacing the suggestion", async (label, action) => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  try {
    auth.mockReturnValue(viewer);
    getPicks.mockResolvedValueOnce([
      { entity: { id: "old", entity_type: "movie", slug: "old", title: "First Film" } },
    ]).mockResolvedValueOnce([
      { entity: { id: "replacement", entity_type: "tv_series", slug: "replacement", title: "Next Series" } },
    ]).mockResolvedValueOnce([
      { entity: { id: "old", entity_type: "movie", slug: "old", title: "First Film" } },
    ]);
    savePickFeedback.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ action, undo_id: "saved-feedback" });
    render(<HomePicksProvider><TasteBand /></HomePicksProvider>);
    const card = (await screen.findByRole("link", { name: /First Film/ })).closest("li")!;
    const controls = within(card);
    const trigger = controls.getByRole("button", { name: "بازخورد برای First Film" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(controls.queryByRole("button", { name: label })).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(controls.getByRole("group")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByRole("heading", { name: "به سلیقه‌ات می‌خورد" }));
    expect(controls.queryByRole("group")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(within(controls.getByRole("group")).getAllByRole("button")).toHaveLength(2);
    const button = controls.getByRole("button", { name: label });
    fireEvent.click(button);
    expect(await screen.findByText(/بازخورد ثبت نشد/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /First Film/ })).toBeInTheDocument();
    fireEvent.click(button);
    expect(await screen.findByRole("link", { name: /Next Series/ })).toBeInTheDocument();
    expect(savePickFeedback).toHaveBeenLastCalledWith("viewer-token", "old", action);
    expect(screen.queryByRole("link", { name: /First Film/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "برگرداندن" }));
    expect(await screen.findByRole("link", { name: /First Film/ })).toBeInTheDocument();
    expect(undoPickFeedback).toHaveBeenCalledWith("viewer-token", "old", action, "saved-feedback");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("shows only screen titles from related results and remembers watched picks for guests", async () => {
  getRelated.mockResolvedValue([
    { id: "person", entity_type: "person", slug: "actor", title: "Actor" },
    { id: "related", entity_type: "movie", slug: "related", title: "Related Film", reason: "David Attenborough در هر دو بازی کرده • ژانر مشترک: Documentary, Family" },
  ]);
  const { unmount } = render(<TonightChoices fallback={fallback} />);
  fireEvent.click(screen.getByRole("button", { name: "شبیه این" }));
  expect(await screen.findByRole("link", { name: "Related Film" })).toHaveAttribute("href", "/movies/related");
  expect(screen.getByRole("link", { name: "موارد بیشتر" })).toHaveAttribute("href", "/rankings?similar_to=popular&similar_title=Popular+Film");
  expect(screen.getByText("مستند · ژانر مشترک · بازیگر مشترک")).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "نوع اثر" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Actor" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "بازگشت به پیشنهادها" }));
  expect(screen.getByRole("group", { name: "نوع اثر" })).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("گزینه‌های بیشتر"));
  fireEvent.click(screen.getByRole("button", { name: "دیده ام" }));
  expect(screen.queryByRole("link", { name: "Popular Film" })).not.toBeInTheDocument();
  unmount();
  render(<TonightChoices fallback={fallback} />);
  expect(screen.queryByRole("link", { name: "Popular Film" })).not.toBeInTheDocument();
});

it("records an account's watched mark and hides the title", async () => {
  auth.mockReturnValue({ ...viewer, token: "viewer-token" });
  render(<TonightChoices fallback={fallback} />);
  fireEvent.click(screen.getByLabelText("گزینه‌های بیشتر"));
  fireEvent.click(screen.getByRole("button", { name: "دیده ام" }));
  expect(await screen.findByText(/در سابقهٔ تماشا ثبت شد/)).toBeInTheDocument();
  expect(saveWatched).toHaveBeenCalledWith("viewer-token", "popular");
  expect(screen.queryByRole("link", { name: "Popular Film" })).not.toBeInTheDocument();
});

it("replaces only the dismissed daily card and allows undoing a watched mark", () => {
  const choice = (id: string) => ({ id, title: id, href: `/movies/${id}` });
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-29T12:00:00+03:30"));
  try {
    render(<TonightChoices fallback={[]} groups={[
      ["A", "A2"].map(choice), ["B", "B2"].map(choice), ["C", "C2"].map(choice),
    ]} />);
    const firstCard = screen.getByRole("link", { name: "A" }).closest("li")!;
    fireEvent.click(within(firstCard).getByLabelText("گزینه‌های بیشتر"));
    fireEvent.click(within(firstCard).getByRole("button", { name: "امشب نه" }));
    expect(screen.queryByRole("link", { name: "A" })).not.toBeInTheDocument();
    const replacement = screen.getByRole("link", { name: "A2" }).closest("li")!;
    expect(screen.getByRole("link", { name: "B" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "C" })).toBeInTheDocument();
    fireEvent.click(within(replacement).getByLabelText("گزینه‌های بیشتر"));
    fireEvent.click(within(replacement).getByRole("button", { name: "دیده ام" }));
    expect(screen.queryByRole("link", { name: "A2" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "بازگردانی" }));
    expect(screen.getByRole("link", { name: "A2" })).toBeInTheDocument();
  } finally {
    clock.mockRestore();
  }
});

it("combines the TV and mystery filters and advances through the catalog without repeats", async () => {
  getRankings.mockImplementation((type: string, { page, genre }: { page: number; genre?: string }) => {
    if (type !== "tv_series" || genre !== "mystery") return Promise.resolve({ items: [], total: 0 });
    const first = (page - 1) * 12 + 1;
    const items = Array.from({ length: page === 1 ? 12 : 1 }, (_, index) => {
      const id = String(first + index);
      return { id, slug: id, title: `Mystery ${id}` };
    });
    return Promise.resolve({ items, total: 13 });
  });
  render(<TonightChoices fallback={fallback} />);
  fireEvent.click(screen.getByRole("button", { name: "سریال" }));
  fireEvent.click(screen.getByRole("button", { name: "معمایی" }));
  expect(await screen.findByRole("link", { name: "Mystery 1" })).toHaveAttribute("href", "/tv-series/1");
  for (let index = 0; index < 4; index++) {
    fireEvent.click(screen.getByRole("button", { name: "سه پیشنهاد دیگر" }));
  }
  expect(await screen.findByRole("link", { name: "Mystery 13" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Mystery 1" })).not.toBeInTheDocument();
  expect(getRankings).toHaveBeenLastCalledWith("tv_series", { page: 2, page_size: 12, genre: "mystery" }, { fresh: true });
});

it.each([
  { day: "2026-11-28", initial: ["D", "E", "F"], next: ["A", "B", "C"] },
  { day: "2026-11-29", initial: ["A", "B", "C"], next: ["D", "E", "F"] },
])("starts from the Tehran day's round and rotates three distinct picks ($day)", ({ day, initial, next }) => {
  auth.mockReturnValue(visitor);
  const choice = (id: string) => ({ id, title: id, href: `/movies/${id}` });
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(`${day}T00:00:00+03:30`));
  try {
    render(<HomePicksProvider><TonightChoices fallback={[]} groups={[
      ["A", "D"].map(choice), ["A", "B", "E"].map(choice), ["C", "F"].map(choice),
    ]} /></HomePicksProvider>);
  } finally {
    clock.mockRestore();
  }

  for (const title of initial) expect(screen.getByRole("link", { name: title })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "سه پیشنهاد دیگر" }));
  for (const title of next) expect(screen.getByRole("link", { name: title })).toBeInTheDocument();
});

it("replaces the popular picks with the signed-in viewer's film and TV recommendations", async () => {
  auth.mockReturnValue(viewer);
  getPicks.mockResolvedValue([
    { entity: { id: "film", entity_type: "movie", slug: "personal-film", title: "Personal Film", title_fa: "فیلم شخصی" } },
    { entity: { id: "series", entity_type: "tv_series", slug: "personal-series", title: "Personal Series" } },
  ]);
  const { rerender } = render(tree());

  const film = await screen.findByRole("link", { name: "فیلم شخصی (Personal Film)" });
  expect(film).toHaveAttribute("href", "/movies/personal-film");
  expect(within(film).getByText("فیلم شخصی")).toBeInTheDocument();
  expect(within(film).getByText("Personal Film")).toHaveAttribute("dir", "ltr");
  expect(screen.getByRole("link", { name: "Personal Series" })).toHaveAttribute("href", "/tv-series/personal-series");
  expect(screen.queryByRole("link", { name: "Popular Film" })).not.toBeInTheDocument();
  expect(getPicks).toHaveBeenCalledWith("viewer-token", 5);

  auth.mockReturnValue(visitor);
  rerender(tree());
  expect(screen.queryByRole("link", { name: "فیلم شخصی (Personal Film)" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Popular Film" })).toBeInTheDocument();
});

it("updates an open page at Tehran midnight and includes a series in each round", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T23:59:59+03:30"));
  try {
    const groups = [
      [{ id: "a", title: "Film A", href: "/movies/a" }, { id: "b", title: "Film B", href: "/movies/b" }],
      [{ id: "c", title: "Film C", href: "/movies/c" }, { id: "d", title: "Film D", href: "/movies/d" }],
      [{ id: "e", title: "Series E", href: "/tv-series/e" }, { id: "f", title: "Series F", href: "/tv-series/f" }],
    ];
    render(<TonightChoices fallback={[]} groups={groups} />);
    expect(screen.getByRole("link", { name: "Series F" })).toHaveAttribute("href", "/tv-series/f");
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("link", { name: "Series E" })).toHaveAttribute("href", "/tv-series/e");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps popular picks when the viewer has no taste recommendations", async () => {
  auth.mockReturnValue(viewer);
  getPicks.mockResolvedValue([]);
  render(tree());

  expect(await screen.findByRole("link", { name: "Popular Film" })).toBeInTheDocument();
  expect(screen.queryByText("بر اساس سلیقهٔ سینمایی تو")).not.toBeInTheDocument();
});

it("replaces the general daily pick with a taste match while retaining the short film and series", async () => {
  auth.mockReturnValue(viewer);
  getPicks.mockResolvedValue([
    { entity: { id: "short", entity_type: "movie", slug: "short", title: "Short Film" } },
    { entity: { id: "taste", entity_type: "movie", slug: "taste", title: "Taste Match" }, reason_genres: ["mystery"] },
  ]);
  render(<HomePicksProvider><TonightChoices fallback={[]} groups={[
    [{ id: "general", title: "Family Film", href: "/movies/family", role: "general" }],
    [{ id: "short", title: "Short Film", href: "/movies/short", role: "short" }],
    [{ id: "series", title: "Discover Series", href: "/tv-series/discover", role: "discovery" }],
  ]} /></HomePicksProvider>);

  const match = await screen.findByRole("link", { name: "Taste Match" });
  expect(within(match).getByText(/معمایی/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Short Film" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Discover Series" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Family Film" })).not.toBeInTheDocument();
});

it("refreshes tonight's picks after a confirmed favorite change", async () => {
  auth.mockReturnValue(viewer);
  getPicks.mockResolvedValueOnce([]).mockResolvedValueOnce([
    { entity: { id: "film", entity_type: "movie", slug: "new-pick", title: "New Pick" } },
  ]);
  const { rerender } = render(tree());
  favorites.mockReturnValue({ screenFavoritesRevision: 1 });
  rerender(tree());

  expect(await screen.findByRole("link", { name: "New Pick" })).toBeInTheDocument();
  expect(getPicks).toHaveBeenCalledTimes(2);
});

it("hydrates anonymous server markup before showing signed-in recommendations", async () => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  auth.mockReturnValue(visitor);
  const page = (
    <HomePicksProvider>
      <TonightChoices fallback={fallback} />
      <TasteBand />
    </HomePicksProvider>
  );
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  expect(container.querySelector("#taste-picks")).toBeNull();

  auth.mockReturnValue(viewer);
  getPicks.mockResolvedValue([
    { entity: { id: "film", entity_type: "movie", slug: "personal-film", title: "Personal Film" }, reason_genres: ["mystery", "drama"], reason_title: { id: "favorite-id", title: "Favorite Film" } },
    { entity: { id: "series", entity_type: "tv_series", slug: "personal-series", title: "Personal Series" }, reason_genres: ["comedy"] },
    { entity: { id: "fallback", entity_type: "movie", slug: "fallback-film", title: "Fallback Film" } },
  ]);
  const onRecoverableError = vi.fn();
  const root = hydrateRoot(container, page, { onRecoverableError });
  try {
    await act(async () => {});
    const tasteBand = within(container.querySelector<HTMLElement>("#taste-picks")!);
    expect(tasteBand.getByRole("link", { name: "سلیقهٔ سینمایی من" })).toHaveAttribute("href", "/profile#my-taste");
    expect(tasteBand.getByRole("link", { name: "آثار شبیه Favorite Film" })).toHaveAttribute("href", "/rankings?similar_to=favorite-id&similar_title=Favorite+Film");
    expect(container).toContainElement(tasteBand.getByText("به خاطر ژانر کمدی"));
    expect(container).toContainElement(tasteBand.getByText("بر اساس سلیقه‌ات"));
    expect(onRecoverableError).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

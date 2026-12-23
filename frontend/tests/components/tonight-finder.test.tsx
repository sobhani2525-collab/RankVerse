import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import TonightFinder, { suggestions } from "@/components/home/TonightFinder";

const saveLater = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/contexts/WatchLaterContext", () => ({
  useWatchLater: () => ({ isWatchLater: () => false, toggleWatchLater: saveLater }),
}));
const rankings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ getRankingsPage: rankings }));

const movie = { id: "1", title: "Test", slug: "test", poster_path: "/test.jpg", entity_type: "movie" };
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("uses the episode length only and rejects unknown, invalid and boundary lengths", async () => {
  rankings.mockResolvedValueOnce({ items: [null, 0, -1, 60, 45].map(episode_runtime => ({
    ...movie, entity_type: "tv_series", runtime: 20, episode_runtime,
  })) });
  expect((await suggestions({ kind: "tv_series", time: 60 })).picks).toMatchObject([{ minutes: 45 }]);
  rankings.mockResolvedValueOnce({ items: [{ ...movie, episode_runtime: 20 }] });
  expect((await suggestions({ kind: "movie", time: 90 })).picks).toEqual([]);
});

it("keeps compatible limits across edits, and ignores a late first response", async () => {
  let finish!: (value: unknown) => void;
  rankings.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ items: [] });
  render(<TonightFinder />);
  expect(screen.getByText("همین الان پیشنهاد بده")).toBeDisabled();
  click("فرقی نداره");
  expect(screen.getByText("همین الان پیشنهاد بده")).toBeEnabled();
  click("فیلم");
  click("فرقی نداره");
  click("زیر ۹۰ دقیقه");
  click("فیلم");
  click("سریال");
  await screen.findByText(/چیزی پیدا نشد/);
  expect(rankings).toHaveBeenLastCalledWith("tv_series", { mood: undefined, runtime_under: 90, page_size: 12 }, { fresh: true });
  await act(async () => finish({ items: [{ ...movie, runtime: 80 }] }));
  expect(screen.queryByRole("article")).toBeNull();
});

it("preserves answers on back and retries a failed request", async () => {
  rankings.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ items: [] });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("سؤال قبلی");
  expect(screen.getByText("فیلم", { selector: "[aria-pressed]" })).toHaveAttribute("aria-pressed", "true");
  click("همین الان پیشنهاد بده");
  await screen.findByRole("alert");
  click("تلاش دوباره");
  await screen.findByText(/چیزی پیدا نشد/);
});

it("changes or clears origin without losing genre, type or time", async () => {
  rankings.mockResolvedValue({ items: [] });
  render(<TonightFinder />);
  click("معمایی و درگیرکننده");
  click("فیلم");
  click("ایرانی");
  click("زیر دو ساعت");
  const filters = { mood: "mystery", runtime_under: 120, page_size: 12 };
  for (const [label, origin] of [["ایرانی", "persian"], ["خارجی", "foreign"]] as const) {
    await screen.findByText(/چیزی پیدا نشد/);
    expect(rankings).toHaveBeenLastCalledWith("movie", { ...filters, origin }, { fresh: true });
    click(label);
    click(origin === "persian" ? "خارجی" : "فرقی نداره");
  }
  await screen.findByText(/چیزی پیدا نشد/);
  expect(rankings).toHaveBeenLastCalledWith("movie", { ...filters, origin: undefined }, { fresh: true });
  expect(screen.getByRole("button", { name: "ایرانی یا خارجی" })).toBeVisible();
});

it("appends three at a time, retries without losing cards and skips duplicates across pages", async () => {
  const title = (id: number) => ({ ...movie, id: String(id), title: "Movie " + id, slug: "movie-" + id });
  rankings.mockClear().mockResolvedValueOnce({ items: Array.from({ length: 12 }, (_, i) => title(i)), total: 15 })
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ items: [title(11), title(12), title(13)], total: 15 });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("همین الان پیشنهاد بده");
  await screen.findByText("پیشنهادهای بیشتر");
  for (const count of [3, 6, 9, 12]) {
    expect(screen.getAllByRole("article")).toHaveLength(count);
    expect(rankings).toHaveBeenCalledTimes(1);
    click("پیشنهادهای بیشتر");
  }
  await screen.findByRole("alert");
  expect(screen.getAllByRole("article")).toHaveLength(12);
  click("تلاش دوباره");
  await screen.findByText("Movie 13");
  expect(screen.getAllByRole("article")).toHaveLength(14);
  expect(screen.queryByText("پیشنهادهای بیشتر")).toBeNull();
  expect(rankings).toHaveBeenLastCalledWith("movie", expect.objectContaining({ page: 2, mood: "comedy" }), { fresh: true });
});

it("filters by release period only on results and resets pagination without losing preferences", async () => {
  const items = Array.from({ length: 6 }, (_, id) => ({ ...movie, runtime: 80, id: String(id) }));
  rankings.mockResolvedValue({ items, total: 6 });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("ایرانی");
  expect(screen.queryByRole("combobox")).toBeNull();
  click("زیر ۹۰ دقیقه");
  await screen.findByText("پیشنهادهای بیشتر");
  click("پیشنهادهای بیشتر");
  expect(screen.getAllByRole("article")).toHaveLength(6);
  const select = screen.getByRole("combobox", { name: /دورهٔ زمانی/ });
  const year = new Date().getFullYear();
  const ranges = {
    recent: { year_from: year - 3, year_to: year },
    modern: { year_from: year - 10, year_to: year - 4 },
    older: { year_from: year - 25, year_to: year - 11 },
    classic: { year_to: year - 26 },
    all: {},
  };
  for (const [value, range] of Object.entries(ranges)) {
    fireEvent.change(select, { target: { value } });
    await screen.findByText("پیشنهادهای بیشتر");
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(rankings).toHaveBeenLastCalledWith("movie", {
      page_size: 12, mood: "comedy", origin: "persian", runtime_under: 90, ...range,
    }, { fresh: true });
  }
});

it("shows only actual IMDb ratings for both movies and series, including appended cards", async () => {
  rankings.mockResolvedValueOnce({ items: [
    { ...movie, imdb_rating: 8.2 },
    { ...movie, id: "2", computed_score: 9.5 },
    { ...movie, id: "3", imdb_rating: null },
  ] }).mockResolvedValueOnce({ items: [
    { ...movie, id: "4", entity_type: "tv_series", imdb_rating: 9 },
  ] });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("همین الان پیشنهاد بده");
  await screen.findByText("پیشنهادهای بیشتر");
  click("پیشنهادهای بیشتر");
  expect(screen.getByText("۸.۲")).toBeVisible();
  expect(screen.getByText("۹.۰")).toBeVisible();
  expect(screen.getAllByText("IMDb")).toHaveLength(2);
});

it("filters by inclusive IMDb score and excludes missing ratings", async () => {
  rankings.mockResolvedValue({ items: [null, 7.9, 8, 8.5].map((imdb_rating, i) => ({
    ...movie, id: String(i), title: "Pick " + i, imdb_rating,
  })) });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("همین الان پیشنهاد بده");
  await screen.findByText("پیشنهادهای بیشتر");
  fireEvent.change(screen.getByRole("combobox", { name: /IMDb/ }), { target: { value: "8" } });
  await screen.findByText("Pick 3");
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.getByText("Pick 2")).toBeVisible();
  expect(rankings).toHaveBeenLastCalledWith("movie", expect.objectContaining({ imdb_min: 8 }), { fresh: true });
});

it("saves the correct item, replaces a guest's watched pick across pages and supports undo", async () => {
  const items = [1, 2, 3, 4].map(id => ({ ...movie, id: String(id), title: "Pick " + id }));
  rankings.mockResolvedValueOnce({ items: items.slice(0, 3), total: 13 })
    .mockResolvedValueOnce({ items: items.slice(3), total: 13 });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("همین الان پیشنهاد بده");
  await screen.findByText("Pick 1");
  fireEvent.click(screen.getAllByText("بعداً می‌بینم")[0]);
  expect(saveLater).toHaveBeenCalledWith("1");
  fireEvent.click(screen.getAllByText("دیدمش")[0]);
  await screen.findByText("Pick 4");
  expect(screen.queryByText("Pick 1")).toBeNull();
  expect(screen.getAllByRole("article")).toHaveLength(3);
  expect(localStorage.getItem("cinemagozin:tonight-watched")).toBe('["1"]');
  click("بازگردانی");
  expect(screen.getByText("Pick 1")).toBeVisible();
  expect(screen.queryByText("Pick 4")).toBeNull();
  localStorage.removeItem("cinemagozin:tonight-watched");
});

it("restarts from results or editing and clears all answers and optional filters", async () => {
  rankings.mockResolvedValue({ items: [] });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("ایرانی");
  click("زیر ۹۰ دقیقه");
  const period = () => screen.getByRole("combobox", { name: "دورهٔ زمانی" });
  const rating = () => screen.getByRole("combobox", { name: /IMDb/ });
  fireEvent.change(period(), { target: { value: "classic" } });
  fireEvent.change(rating(), { target: { value: "8" } });
  click("شروع دوباره");
  expect(screen.getByText("همین الان پیشنهاد بده")).toBeDisabled();
  expect(screen.queryByRole("combobox")).toBeNull();
  click("فرقی نداره");
  click("همین الان پیشنهاد بده");
  expect(period()).toHaveValue("all");
  expect(rating()).toHaveValue("0");
  for (const label of ["انتخاب حال‌وهوا", "انتخاب نوع اثر", "ایرانی یا خارجی", "انتخاب زمان"]) {
    expect(screen.getByText(label)).toBeVisible();
  }
  click("انتخاب نوع اثر");
  click("شروع دوباره");
  click("خنده‌دار");
  expect(screen.getByText("فیلم ببینیم یا سریال؟")).toBeVisible();
});

it("removes just the requested restriction from an empty search", async () => {
  rankings.mockResolvedValue({ items: [] });
  render(<TonightFinder />);
  click("خنده‌دار");
  click("فیلم");
  click("ایرانی");
  click("زیر ۹۰ دقیقه");
  fireEvent.change(screen.getByRole("combobox", { name: /IMDb/ }), { target: { value: "8" } });
  await screen.findByText(/چیزی پیدا نشد/);
  click("بدون محدودیت زمان پیشنهاد بده");
  await screen.findByText(/چیزی پیدا نشد/);
  expect(rankings).toHaveBeenLastCalledWith("movie", {
    mood: "comedy", origin: "persian", page_size: 12, imdb_min: 8, runtime_under: undefined,
  }, { fresh: true });
  click("حذف حداقل امتیاز IMDb");
  await screen.findByText(/چیزی پیدا نشد/);
  expect(screen.getByRole("combobox", { name: /IMDb/ })).toHaveValue("0");
  expect(screen.getByText("انتخاب زمان")).toBeVisible();
});

it("varies the selection while keeping the full pool and favoring a less-voted third pick", async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    ...movie, id: String(i), computed_score: 10 - i / 2, total_votes: 100 - i,
  }));
  rankings.mockResolvedValue({ items });
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  try {
    const first = await suggestions({ kind: "movie" });
    random.mockReturnValue(0.9);
    const second = await suggestions({ kind: "movie" });
    expect(first.picks[2].item.id).toBe("11");
    expect(first.picks.slice(0, 3)).not.toEqual(second.picks.slice(0, 3));
    expect(new Set(second.picks.map(p => p.item.id)).size).toBe(12);
  } finally {
    random.mockRestore();
  }
});

it("requests a mood and describes The Frog by its matching crime genre", async () => {
  rankings.mockResolvedValue({ items: [{
    ...movie, title: "The Frog", slug: "the-frog-2020", entity_type: "tv_series",
    matched_genre: "crime", imdb_rating: 8.1,
  }], total: 1 });
  render(<TonightFinder />);
  click("معمایی و درگیرکننده");
  click("سریال");
  click("ایرانی");
  click("همین الان پیشنهاد بده");
  fireEvent.change(screen.getByRole("combobox", { name: /IMDb/ }), { target: { value: "6" } });
  await screen.findByText("The Frog");
  expect(screen.getByRole("article")).toHaveTextContent("سریال جنایی");
  expect(rankings).toHaveBeenLastCalledWith("tv_series", {
    mood: "mystery", origin: "persian", imdb_min: 6, page_size: 12, runtime_under: undefined,
  }, { fresh: true });
});

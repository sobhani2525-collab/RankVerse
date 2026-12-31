import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import FeaturedBattleRun from "@/components/home/FeaturedBattleRun";
import type { TournamentDetail } from "@/lib/tournament";

const { getToken, pick, featuredRandom } = vi.hoisted(() => ({ featuredRandom: vi.fn(), getToken: vi.fn(), pick: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ getToken, isAuthenticated: Boolean(getToken()), loading: false }),
}));
vi.mock("@/lib/tournament", () => ({ tournamentApi: { pick, featuredRandom } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const battle = {
  slug: "2V0JqzO2",
  title: "کدوم فیلم معمایی بهتره؟",
  entity_type: "movie",
  participants: ["Se7en", "Prisoners", "Shutter Island"].map((title, index) => ({
    id: String(index),
    slug: String(index),
    title,
    title_fa: null,
    entity_type: "movie",
    poster_url: null,
  })),
} as TournamentDetail;


it.each([null, "viewer-token"])("keeps the selected poster for the next round (token: %s)", async (token) => {
  getToken.mockReturnValue(token);
  pick.mockReset().mockResolvedValue({ recorded: true, champion_votes: 1, challenger_votes: 3 });

  render(<FeaturedBattleRun battle={battle} compact />);

  expect(screen.getAllByRole("button", { name: /^انتخاب / })).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "انتخاب Prisoners" }));

  expect(await screen.findByRole("button", { name: "انتخاب Shutter Island" }, { timeout: 2500 })).toBeVisible();
  expect(screen.getByRole("button", { name: "انتخاب Prisoners" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "انتخاب Se7en" })).not.toBeInTheDocument();

  expect(screen.queryByText(/٪|درصد|نتیجهٔ جفت|رأی‌دهنده| برد$/)).not.toBeInTheDocument();
  expect(screen.queryByText("برنده")).not.toBeInTheDocument();
  if (token) {
    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith(token, battle.slug, {
      champion_id: "0",
      challenger_id: "1",
      winner_id: "1",
    });
  } else {
    expect(pick).not.toHaveBeenCalled();
  }
});

it("skips a pair and switches battles without submitting any votes", async () => {
  getToken.mockReturnValue(null);
  pick.mockClear();
  featuredRandom.mockResolvedValue({ ...battle, slug: "another", title: "نبرد تازه" });
  render(<FeaturedBattleRun battle={battle} compact />);
  fireEvent.click(screen.getByRole("button", { name: "رد کردن این جفت" }));
  expect(screen.getByRole("button", { name: "انتخاب Shutter Island" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /نبرد بعدی/ }));
  expect(await screen.findByText("نبرد تازه")).toBeVisible();
  expect(featuredRandom).toHaveBeenCalledWith(null, battle.slug);
  expect(screen.getByRole("button", { name: "انتخاب Prisoners" })).toBeVisible();
  expect(pick).not.toHaveBeenCalled();
});

it("shows the winner inside the existing play area and hides vote controls", async () => {
  getToken.mockReturnValue(null);
  render(<FeaturedBattleRun battle={{ ...battle, participants: battle.participants.slice(0, 2) }} compact />);
  const choice = screen.getByRole("button", { name: "انتخاب Prisoners" });
  fireEvent.click(choice);
  const badge = await screen.findByText("برنده", {}, { timeout: 3000 });
  expect(badge).toBeVisible();
  expect(screen.queryByText(/نتیجهٔ جمعی|٪|درصد/)).not.toBeInTheDocument();
  expect(badge.closest(".absolute.inset-0")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^انتخاب / })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "نبرد بعدی" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "اشتراک نتیجه" }));
  expect(screen.getByRole("dialog", { name: "اشتراک نتیجه" })).toBeVisible();
  expect(screen.getByRole("button", { name: "کپی لینک" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "بستن" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("plays five pairings for a six-entry mixed pool and finishes on a series", async () => {
  getToken.mockReturnValue("viewer-token");
  pick.mockReset().mockResolvedValue({ recorded: true, champion_votes: 0, challenger_votes: 1 });
  const entrants = ["Jumanji", "Squid Game", "Alice in Borderland", "Hunger Games", "Escape Room", "Maze Runner"];
  const participants = entrants.map((title, index) => ({
    id: String(index), slug: String(index), title, title_fa: null,
    entity_type: index === 1 || index === 2 ? "tv_series" : "movie", poster_url: null,
  }));
  render(<FeaturedBattleRun battle={{ ...battle, entity_type: "mixed", bracket_size: 6, participants }} compact />);
  fireEvent.click(screen.getByRole("button", { name: "انتخاب Squid Game" }));
  for (const challenger of entrants.slice(2)) {
    expect(await screen.findByRole("button", { name: `انتخاب ${challenger}` }, { timeout: 2500 })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "انتخاب Squid Game" }));
  }
  expect(await screen.findByText("برنده", {}, { timeout: 3000 })).toBeVisible();
  expect(pick).toHaveBeenCalledTimes(5);
  expect(pick).toHaveBeenLastCalledWith("viewer-token", battle.slug, {
    champion_id: "1", challenger_id: "5", winner_id: "1",
  });
}, 20000);

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import BattleWizard from "@/components/tournament/BattleWizard";

const { create, setEntries, publish, push, getToken } = vi.hoisted(() => ({
  create: vi.fn().mockResolvedValue({ slug: "mixed123" }),
  setEntries: vi.fn().mockResolvedValue({}),
  publish: vi.fn().mockResolvedValue({}),
  push: vi.fn(),
  getToken: vi.fn().mockReturnValue("viewer-token"),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ getToken, isAuthenticated: true, loading: false }) }));
vi.mock("@/contexts/AuthGateContext", () => ({ useAuthGate: () => ({ openLoginModal: vi.fn() }) }));
vi.mock("@/lib/tournament", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tournament")>()),
  tournamentApi: { create, setEntries, publish },
}));
vi.mock("@/components/tournament/EntryPicker", () => ({
  default: ({ entityType, onAddMany }: { entityType: string; onAddMany: (items: unknown[]) => void }) => (
    <button onClick={() => onAddMany([
      ...["Jumanji", "Squid Game", "Alice in Borderland", "Hunger Games", "Escape Room", "Maze Runner", "Excluded artist"].map((title, i) => ({
        id: String(i), slug: String(i), title, title_fa: null, poster_url: null, entity_type: i === 6 ? "person" : i === 1 || i === 2 ? "tv_series" : "movie",
      })),
    ])}>افزودن موارد {entityType}</button>
  ),
}));

it("creates, selects exactly six mixed screen titles, and publishes the pool", async () => {
  render(<BattleWizard />);
  fireEvent.change(screen.getByPlaceholderText("مثلاً: بهترین کمدی‌های دههٔ ۹۰"), { target: { value: "فقط یه جون داری!" } });
  fireEvent.click(screen.getByRole("button", { name: "فیلم و سریال" }));
  fireEvent.click(screen.getByRole("button", { name: "۶ گزینه" }));
  fireEvent.click(screen.getByRole("button", { name: "مرحلهٔ بعد" }));
  expect(await screen.findByRole("button", { name: "افزودن موارد mixed" })).toBeVisible();
  expect(create).toHaveBeenCalledWith("viewer-token", expect.objectContaining({ entity_type: "mixed", bracket_size: 6 }));
  fireEvent.click(screen.getByRole("button", { name: "افزودن موارد mixed" }));
  expect(screen.getByText("۶/۶")).toBeVisible();
  expect(screen.getByText("Squid Game")).toBeVisible();
  expect(screen.queryByText("Excluded artist")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "انتشار نبرد" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/battles/mixed123"));
  expect(setEntries).toHaveBeenCalledWith("viewer-token", "mixed123", ["0", "1", "2", "3", "4", "5"]);
  expect(publish).toHaveBeenCalledWith("viewer-token", "mixed123", { visibility: "public" });
});

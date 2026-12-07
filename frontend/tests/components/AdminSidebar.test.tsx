import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminSidebar } from "../../app/admin/(protected)/_components/AdminSidebar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

afterEach(cleanup);

describe("admin content studio", () => {
  it("places the configured external link immediately after the dashboard", () => {
    const url = "https://studio.example.com/";
    render(<AdminSidebar adminEmail="admin@example.com" contentStudioUrl={url} />);

    const nav = within(screen.getByRole("navigation"));
    const links = nav.getAllByRole("link");
    expect(links[0]).toHaveAccessibleName("داشبورد");
    expect(links[1]).toHaveAccessibleName("استودیو محتوای سینماگُزین");
    expect(links[1]).toHaveAttribute("href", url);
    expect(links[1]).toHaveAttribute("target", "_blank");
    expect(links[1]).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("does not display an empty link when no studio is configured", () => {
    render(<AdminSidebar adminEmail="admin@example.com" />);
    expect(screen.queryByRole("link", { name: "استودیو محتوای سینماگُزین" })).not.toBeInTheDocument();
  });
});

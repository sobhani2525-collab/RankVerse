import { render, screen, within, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Header from "@/components/Header";

const state = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, token: null, isAuthenticated: false, loading: false, logout: vi.fn() }) }));
vi.mock("@/contexts/AuthGateContext", () => ({ useAuthGate: () => ({ openLoginModal: vi.fn() }) }));
vi.mock("@/components/SearchBox", () => ({ default: () => null }));
vi.mock("@/components/UserMenu", () => ({ default: () => null }));
vi.mock("@/components/NotificationBell", () => ({ default: () => null }));
vi.mock("next/image", () => ({ default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }));

it("uses the same inactive link styling for Battles in both navigation menus", () => {
  state.pathname = "/";
  render(<Header />);
  const desktop = screen.getByRole("navigation", { name: "ناوبری اصلی" });
  expect(within(desktop).getByRole("link", { name: "نبرد فیلم‌ها" }).className).toEqual(within(desktop).getByRole("link", { name: "فهرست‌ها" }).className);
  fireEvent.click(screen.getByRole("button", { name: "باز کردن منو" }));
  const mobile = document.getElementById("mobile-nav")!;
  expect(within(mobile).getByRole("link", { name: "نبرد فیلم‌ها" }).className).toEqual(within(mobile).getByRole("link", { name: "فهرست‌ها" }).className);
});

it("uses the standard active gold state when visiting battles", () => {
  state.pathname = "/battles";
  render(<Header />);
  const link = screen.getByRole("link", { name: "نبرد فیلم‌ها" });
  expect(link).toHaveAttribute("aria-current", "page");
  expect(link).toHaveClass("bg-gold/10", "text-gold");
});

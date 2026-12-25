import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import { consentKey, syncAnalytics } from "@/lib/ga4";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/lib/ga4", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ga4")>(),
  syncAnalytics: vi.fn(),
}));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(syncAnalytics).mockClear();
});
afterEach(() => { localStorage.clear(); });

it("shows only a footer settings link on first visit, with no saved grant", () => {
  render(<><footer><span id="analytics-settings-slot" /></footer><GoogleAnalytics /></>);
  expect(screen.queryByRole("group", { name: "آمار بازدید" })).not.toBeInTheDocument();
  const link = screen.getByRole("button", { name: "تنظیمات آمار بازدید" });
  expect(link.closest("footer")).not.toBeNull();
  expect(localStorage.getItem(consentKey)).toBeNull();
  expect(syncAnalytics).toHaveBeenCalledWith(null, "/", "");
  fireEvent.click(link);
  expect(screen.getByRole("group", { name: "آمار بازدید" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "رد آمار بازدید" }));
  expect(localStorage.getItem(consentKey)).toBe("declined");
  expect(syncAnalytics).toHaveBeenLastCalledWith("declined", "/", "");
  expect(screen.queryByRole("group", { name: "آمار بازدید" })).not.toBeInTheDocument();
  fireEvent.click(link);
  fireEvent.click(screen.getByRole("button", { name: "پذیرش آمار بازدید" }));
  expect(localStorage.getItem(consentKey)).toBe("accepted");
  expect(syncAnalytics).toHaveBeenLastCalledWith("accepted", "/", "");
});

it("retains a saved refusal and still offers footer settings", () => {
  localStorage.setItem(consentKey, "declined");
  render(<><footer><span id="analytics-settings-slot" /></footer><GoogleAnalytics /></>);
  expect(syncAnalytics).toHaveBeenCalledWith("declined", "/", "");
  expect(syncAnalytics).not.toHaveBeenCalledWith(null, "/", "");
  expect(screen.getByRole("button", { name: "تنظیمات آمار بازدید" })).toBeVisible();
});

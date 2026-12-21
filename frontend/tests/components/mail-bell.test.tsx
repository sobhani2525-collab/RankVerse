import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import NotificationBell from "@/components/NotificationBell";

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "test" }) }));
vi.mock("@/lib/notifications", () => ({
  fetchUnreadCount: async () => 2,
  fetchNotifications: async () => ({ items: [] }),
  markAllNotificationsRead: async () => {},
}));

it("keeps mail unread when clearing other alerts and removes it after reading", async () => {
  const view = render(<NotificationBell unreadMail={3} />);
  fireEvent.click(await screen.findByRole("button", { name: /۵ خوانده/ }));
  expect(screen.getByRole("link", { name: /۳ پیام/ }).getAttribute("href")).toBe("/messages");
  fireEvent.click(screen.getByText("خواندن سایر اعلان‌ها"));
  await screen.findByRole("button", { name: /۳ خوانده/ });
  view.rerender(<NotificationBell unreadMail={0} />);
  expect(screen.queryByRole("link", { name: /پیام/ })).toBeNull();
  expect(screen.getByRole("button", { name: "اعلان‌ها" })).toBeTruthy();
});

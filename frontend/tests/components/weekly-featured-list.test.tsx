import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import WeeklyFeaturedListCard from "@/components/home/WeeklyFeaturedListCard";
import type { EntityMini, ListSummary } from "@/lib/types";

vi.mock("next/image", () => ({ default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }));

const item = (id: string, poster: boolean): EntityMini => ({
  id, slug: `movie-${id}`, title: `Film ${id}`, entity_type: "movie",
  poster_path: poster ? `/${id}.jpg` : null,
} as EntityMini);
const list = (overrides: Partial<ListSummary> = {}): ListSummary => ({
  id: "weekly-id", slug: "weekly-list", title: "بهترین فیلم‌ها با پایان غافلگیرکننده",
  owner_username: "mr.tafreshi", owner_display_name: null, item_count: 12,
  preview_items: [item("first", true), item("missing", false), item("second", true), item("third", true), item("fourth", true)],
  ...overrides,
} as ListSummary);

it("retains the weekly editorial title, owner profile and complete-list action", () => {
  const { container } = render(<WeeklyFeaturedListCard list={list()} />);
  const card = screen.getByRole("article", { name: list().title });
  expect(within(card).getByText("فهرست منتخب هفته")).toBeVisible();
  expect(within(card).getByRole("link", { name: /mr.tafreshi/ })).toHaveAttribute("href", "/profile/mr.tafreshi");
  expect(within(card).getByRole("link", { name: "دیدن فهرست کامل" })).toHaveAttribute("href", "/lists/weekly-list");
  expect(within(card).getByText("۱۲")).toBeVisible();
  const posters = Array.from(container.querySelectorAll("img"));
  expect(posters).toHaveLength(3);
  expect(posters.map((p) => p.getAttribute("src"))).toEqual(["https://image.tmdb.org/t/p/w342/second.jpg", "https://image.tmdb.org/t/p/w342/first.jpg", "https://image.tmdb.org/t/p/w342/third.jpg"]);
  expect(posters.every((p) => p.alt === "")).toBe(true);
});

it("preserves the link and title when no images or author are available", () => {
  const { container } = render(<WeeklyFeaturedListCard list={list({ owner_username: null, item_count: undefined, preview_items: [item("missing", false)] })} />);
  expect(screen.getByRole("heading", { name: list().title })).toBeVisible();
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "دیدن فهرست کامل" })).toHaveAttribute("href", "/lists/weekly-list");
  expect(container.querySelectorAll("img")).toHaveLength(0);
});

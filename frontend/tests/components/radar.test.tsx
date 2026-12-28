import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Radar from "@/components/home/Radar";

const movies = Array.from({ length: 5 }, (_, i) => ({
  id: String(i), title: "Movie " + i, slug: "movie-" + i, score: 8,
  poster_path: "/poster.jpg", year: 2026,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(rotate: boolean) {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: rotate, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const { container } = render(<Radar movies={movies} />);
  return () => container.querySelector('[data-slot="0"] a')?.getAttribute("href");
}

it("rotates every seven seconds, pauses on hover and respects manual navigation", () => {
  const center = mount(true);
  expect(center()).toBe("/movies/movie-0");
  act(() => vi.advanceTimersByTime(7000));
  expect(center()).toBe("/movies/movie-1");
  const region = screen.getByRole("region");
  fireEvent.mouseEnter(region);
  act(() => vi.advanceTimersByTime(7000));
  expect(center()).toBe("/movies/movie-1");
  fireEvent.mouseLeave(region);
  fireEvent.click(screen.getByRole("button", { name: "اثر قبلی" }));
  act(() => vi.advanceTimersByTime(7000));
  expect(center()).toBe("/movies/movie-0");
  fireEvent.click(screen.getByRole("button", { name: "اثر قبلی" }));
  expect(center()).toBe("/movies/movie-4");
});

it("does not rotate on small screens or with reduced motion", () => {
  const center = mount(false);
  act(() => vi.advanceTimersByTime(21000));
  expect(center()).toBe("/movies/movie-0");
});

it("does not leave an empty heading for a disabled selection", () => {
  const { container } = render(<Radar movies={[]} />);
  expect(container).toBeEmptyDOMElement();
});

it("shows both type labels and routes each poster to the right detail page", () => {
  render(<Radar movies={[
    { ...movies[0], entity_type: "movie" },
    { ...movies[1], entity_type: "tv_series" },
  ]} />);
  expect(screen.getByRole("link", { name: "Movie 0" })).toHaveAttribute("href", "/movies/movie-0");
  expect(screen.getByRole("link", { name: "Movie 1" })).toHaveAttribute("href", "/tv-series/movie-1");
  expect(within(screen.getByRole("link", { name: "Movie 0" })).getByText(/^فیلم ·/)).toBeInTheDocument();
  expect(within(screen.getByRole("link", { name: "Movie 1" })).getByText(/^سریال ·/)).toBeInTheDocument();
});

it("updates the centered film metadata and position with manual navigation", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  render(<Radar movies={movies} />);
  expect(screen.getByText("Movie 0", { selector: "p" })).toBeInTheDocument();
  expect(screen.getByText("۱ / ۵")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "اثر بعدی" }));
  expect(screen.getByText("Movie 1", { selector: "p" })).toBeInTheDocument();
  expect(screen.getByText("۲ / ۵")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "اثر قبلی" }));
  expect(screen.getByText("Movie 0", { selector: "p" })).toBeInTheDocument();
});

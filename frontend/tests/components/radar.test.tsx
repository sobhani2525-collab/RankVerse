import { act, fireEvent, render, screen } from "@testing-library/react";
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
  fireEvent.click(screen.getByRole("button", { name: "فیلم قبلی" }));
  act(() => vi.advanceTimersByTime(7000));
  expect(center()).toBe("/movies/movie-0");
  fireEvent.click(screen.getByRole("button", { name: "فیلم قبلی" }));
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

import { describe, expect, it } from "vitest";
import { acceptsBattleEntry, ENTITY_TYPE_LABELS } from "@/lib/tournament";

describe("mixed battle selection", () => {
  it("accepts film and series, not artists or genres", () => {
    expect(ENTITY_TYPE_LABELS.mixed).toBe("فیلم و سریال");
    expect(acceptsBattleEntry("mixed", "movie")).toBe(true);
    expect(acceptsBattleEntry("mixed", "tv_series")).toBe(true);
    expect(acceptsBattleEntry("mixed", "person")).toBe(false);
    expect(acceptsBattleEntry("movie", "tv_series")).toBe(false);
    expect(acceptsBattleEntry("tv_series", "movie")).toBe(false);
  });
});

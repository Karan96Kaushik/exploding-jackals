import { describe, expect, it } from "vitest";
import { canDropToPlay, gestureFromMove } from "./touch-gestures.ts";

describe("touch gestures", () => {
  it("treats a small move as pending, an upward move as a drag, and a sideways move as scrolling", () => {
    expect(gestureFromMove(2, -4)).toBe("pending");
    expect(gestureFromMove(0, -12)).toBe("drag");
    expect(gestureFromMove(-4, -18)).toBe("drag");
    expect(gestureFromMove(20, -4)).toBe("scroll");
    expect(gestureFromMove(8, 30)).toBe("scroll");
  });

  it("lets a lone action card drop on the discard and keeps combos and Nope on the Play button", () => {
    expect(canDropToPlay("skip")).toBe(true);
    expect(canDropToPlay("attack")).toBe(true);
    expect(canDropToPlay("shuffle")).toBe(true);
    expect(canDropToPlay("see_the_future")).toBe(true);
    expect(canDropToPlay("favor")).toBe(false);
    expect(canDropToPlay("nope")).toBe(false);
    expect(canDropToPlay("defuse")).toBe(false);
    expect(canDropToPlay("tacocat")).toBe(false);
  });
});

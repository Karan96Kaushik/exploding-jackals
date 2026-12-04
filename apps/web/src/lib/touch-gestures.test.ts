import { describe, expect, it } from "vitest";
import { canDropToPlay, gestureFromMove, resolveDrop } from "./touch-gestures.ts";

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

  it("sends Favor to a seat, a cat onto its match, and a mismatch back to the hand", () => {
    expect(resolveDrop("favor", { kind: "seat", playerId: "computer" })).toBe("seat");
    expect(resolveDrop("favor", { kind: "play" })).toBe("snap");
    expect(resolveDrop("favor", null)).toBe("snap");
    expect(resolveDrop("tacocat", { kind: "card", cardId: "card-a", sameCat: true })).toBe("pair");
    expect(resolveDrop("tacocat", { kind: "card", cardId: "card-b", sameCat: false })).toBe("snap");
    expect(resolveDrop("beard_cat", { kind: "play" })).toBe("snap");
    expect(resolveDrop("skip", { kind: "play" })).toBe("play");
    expect(resolveDrop("skip", { kind: "seat", playerId: "computer" })).toBe("snap");
  });
});

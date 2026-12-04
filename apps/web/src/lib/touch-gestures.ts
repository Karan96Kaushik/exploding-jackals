import { describeSelection, isCat, type CardType } from "@jackals/engine";

export const DRAG_THRESHOLD_PX = 10;
export const LONG_PRESS_MS = 350;
export const DRAW_PULL_PX = 28;

export type MoveIntent = "pending" | "drag" | "scroll";

/** Upward movement past the threshold is a play-drag. A sideways move is the hand scrolling. */
export function gestureFromMove(dx: number, dy: number): MoveIntent {
  if (Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) return "pending";
  if (dy < -DRAG_THRESHOLD_PX && Math.abs(dy) >= Math.abs(dx)) return "drag";
  return "scroll";
}

/** A single card can be dropped on the discard only when Play would accept it with no target. */
export function canDropToPlay(type: CardType): boolean {
  const reading = describeSelection([type]);
  return reading.valid && !reading.needsTarget && !reading.needsNamedCard;
}

export const TABLET_MEDIA = "(pointer: coarse) and (min-width: 701px), (min-width: 701px) and (max-width: 1366px)";

export type DropSpot =
  | { kind: "play" }
  | { kind: "seat"; playerId: string }
  | { kind: "card"; cardId: string; sameCat: boolean }
  | null;

/** Favor lands on a seat, a cat lands on a matching cat, and a lone action card lands on the discard. */
export function resolveDrop(type: CardType, spot: DropSpot): "play" | "seat" | "pair" | "snap" {
  if (type === "favor") return spot?.kind === "seat" ? "seat" : "snap";
  if (isCat(type)) return spot?.kind === "card" && spot.sameCat ? "pair" : "snap";
  if (spot?.kind === "play" && canDropToPlay(type)) return "play";
  return "snap";
}

export function buzz(): void {
  const vibrate = navigator.vibrate?.bind(navigator);
  if (vibrate) vibrate(10);
}

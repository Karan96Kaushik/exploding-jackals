import { describeSelection, type CardType } from "@jackals/engine";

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

export function buzz(): void {
  const vibrate = navigator.vibrate?.bind(navigator);
  if (vibrate) vibrate(10);
}

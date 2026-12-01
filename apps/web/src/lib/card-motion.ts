import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "./types.ts";

export interface CardMotion {
  popIds: ReadonlySet<string>;
  nope: boolean;
  shuffle: boolean;
  rumble: boolean;
  peek: boolean;
  punchId: string | null;
  whooshId: string | null;
}

const EMPTY: CardMotion = {
  popIds: new Set(),
  nope: false,
  shuffle: false,
  rumble: false,
  peek: false,
  punchId: null,
  whooshId: null,
};

function phaseIds(view: PlayerView): string[] {
  const phase = view.game?.public.phase;
  if (!phase || phase.type !== "nope") return [];
  return [...phase.cards.map((card) => card.id), ...phase.nopes.map((entry) => entry.card.id)];
}

/** Short flags for the latest deal, play, Nope, draw, or peek. Cleared after the thwack. */
export function useCardMotion(view: PlayerView): CardMotion {
  const [motion, setMotion] = useState<CardMotion>(EMPTY);
  const prev = useRef<{ log: string[]; hand: string[]; phase: string[]; peek: number } | null>(null);
  const timer = useRef(0);
  const hand = view.game?.private.hand ?? [];
  const log = view.game?.public.log ?? [];
  const peekCount = view.game?.private.peek?.length ?? 0;
  const onTable = phaseIds(view);
  const players = view.game?.public.players ?? [];
  const currentId = view.game?.public.currentPlayerId ?? null;
  const signature = `${log.map((entry) => entry.id).join(",")}|${hand.map((card) => card.id).join(",")}|${onTable.join(",")}|${peekCount}|${currentId ?? ""}`;

  useEffect(() => {
    const logIds = log.map((entry) => entry.id);
    const handIds = hand.map((card) => card.id);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!prev.current || reduced) {
      prev.current = { log: logIds, hand: handIds, phase: onTable, peek: peekCount };
      return;
    }
    const fresh = log.filter((entry) => !prev.current!.log.includes(entry.id));
    const text = fresh.map((entry) => entry.text).join(" ");
    const entered = handIds.filter((id) => !prev.current!.hand.includes(id));
    const arrived = onTable.filter((id) => !prev.current!.phase.includes(id));
    const drew = /drew a card|drew an Exploding|gave a card|stole a card/i.test(text);
    prev.current = { log: logIds, hand: handIds, phase: onTable, peek: peekCount };
    if (fresh.length > 3) return;
    const popIds = new Set<string>([...arrived, ...(drew ? entered : [])]);
    const next: CardMotion = {
      popIds,
      nope: /played Nope/i.test(text),
      shuffle: /shuffled the deck/i.test(text),
      rumble: /Exploding Kitten/i.test(text),
      peek: peekCount > 0 && /looked at the top/i.test(text),
      punchId: /must take/.test(text) ? currentId : null,
      whooshId: players.find((player) => text.includes(`${player.name} skipped`))?.id ?? null,
    };
    const active =
      popIds.size > 0 || next.nope || next.shuffle || next.rumble || next.peek || next.punchId || next.whooshId;
    if (!active) return;
    setMotion(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMotion(EMPTY), 480);
    // signature is the only trigger; the view fields are read from this render.
  }, [signature, currentId, hand, log, onTable, peekCount, players]);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  return motion;
}

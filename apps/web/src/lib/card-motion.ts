import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardType } from "@jackals/engine";
import type { PlayerView } from "./types.ts";

export interface Spot {
  x: number;
  y: number;
}

export interface CardTransfer {
  kind: "favor" | "steal";
  fromName: string;
  toName: string;
  card: { id: string; type: CardType } | null;
  from: Spot;
  to: Spot;
}

export interface CardMotion {
  popIds: ReadonlySet<string>;
  nope: boolean;
  shuffle: boolean;
  peek: boolean;
  punchId: string | null;
  whooshId: string | null;
  /** Heat while Defuse is still possible, then a cool-down or a cartoon pop. */
  kitten: "heat" | "cool" | "boom" | null;
  transfer: CardTransfer | null;
}

interface DealtCard {
  id: string;
  type: CardType;
}

const EMPTY: CardMotion = {
  popIds: new Set(),
  nope: false,
  shuffle: false,
  peek: false,
  punchId: null,
  whooshId: null,
  kitten: null,
  transfer: null,
};

function phaseIds(view: PlayerView): string[] {
  const phase = view.game?.public.phase;
  if (!phase || phase.type !== "nope") return [];
  return [...phase.cards.map((card) => card.id), ...phase.nopes.map((entry) => entry.card.id)];
}

function captureSpots(): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  document.querySelectorAll<HTMLElement>("[data-seat]").forEach((el) => {
    if (el.dataset.seat) map.set(`seat:${el.dataset.seat}`, el.getBoundingClientRect());
  });
  document.querySelectorAll<HTMLElement>("[data-card]").forEach((el) => {
    if (el.dataset.card) map.set(`card:${el.dataset.card}`, el.getBoundingClientRect());
  });
  return map;
}

function prefersStill(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Short flags for the latest play. A hot kitten stays until Defuse or the boom finishes. */
export function useCardMotion(view: PlayerView): CardMotion {
  const [motion, setMotion] = useState<CardMotion>(EMPTY);
  const prev = useRef<{ log: string[]; hand: DealtCard[]; phase: string[]; peek: number } | null>(null);
  const spots = useRef<{ previous: Map<string, DOMRect>; current: Map<string, DOMRect> }>({
    previous: new Map(),
    current: new Map(),
  });
  const timer = useRef(0);
  const hand = view.game?.private.hand ?? [];
  const log = view.game?.public.log ?? [];
  const peekCount = view.game?.private.peek?.length ?? 0;
  const onTable = phaseIds(view);
  const players = view.game?.public.players ?? [];
  const currentId = view.game?.public.currentPlayerId ?? null;
  const phaseType = view.game?.public.phase.type ?? null;
  const youId = view.you.id;
  const signature = `${log.map((entry) => entry.id).join(",")}|${hand.map((card) => card.id).join(",")}|${onTable.join(",")}|${peekCount}|${currentId ?? ""}|${phaseType ?? ""}`;

  useLayoutEffect(() => {
    spots.current.previous = spots.current.current;
    spots.current.current = captureSpots();
  });

  useEffect(() => {
    const logIds = log.map((entry) => entry.id);
    const handCards = hand.map((card) => ({ id: card.id, type: card.type }));
    const handIds = handCards.map((card) => card.id);
    if (!prev.current || prefersStill()) {
      prev.current = { log: logIds, hand: handCards, phase: onTable, peek: peekCount };
      if (prefersStill()) setMotion((current) => (current.kitten || current.transfer ? EMPTY : current));
      return;
    }
    const fresh = log.filter((entry) => !prev.current!.log.includes(entry.id));
    const text = fresh.map((entry) => entry.text).join(" ");
    const entered = handCards.filter((card) => !prev.current!.hand.some((item) => item.id === card.id));
    const left = prev.current.hand.filter((card) => !handIds.includes(card.id));
    const arrived = onTable.filter((id) => !prev.current!.phase.includes(id));
    prev.current = { log: logIds, hand: handCards, phase: onTable, peek: peekCount };
    if (fresh.length === 0 && entered.length === 0 && arrived.length === 0) return;

    const transfer = fresh.length > 4 ? null : transferFrom(fresh.map((entry) => entry.text), players, entered, left, youId, spots.current);
    const received = transfer?.toName === players.find((player) => player.id === youId)?.name;
    const popIds = new Set<string>(
      fresh.length > 3
        ? arrived
        : [...arrived, ...(/drew a card\./i.test(text) || received ? entered.map((card) => card.id) : [])],
    );
    const kitten = fresh.some((entry) => /defused it/.test(entry.text))
      ? "cool"
      : fresh.some((entry) => /exploded and is out/.test(entry.text))
        ? "boom"
        : null;
    const next: CardMotion = {
      popIds,
      nope: /played Nope/i.test(text),
      shuffle: /shuffled the deck/i.test(text),
      peek: peekCount > 0 && /looked at the top/i.test(text),
      punchId: /must take/.test(text) ? currentId : null,
      whooshId: players.find((player) => text.includes(`${player.name} skipped`))?.id ?? null,
      kitten,
      transfer,
    };
    const active =
      popIds.size > 0 || next.nope || next.shuffle || next.peek || next.punchId || next.whooshId || next.kitten || next.transfer;
    if (!active) return;
    setMotion(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMotion(EMPTY), next.kitten || next.transfer ? 880 : 480);
  }, [currentId, hand, log, onTable, peekCount, phaseType, players, signature, youId]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (prefersStill()) return EMPTY;
  if (phaseType === "defuse") return { ...motion, kitten: "heat", transfer: motion.transfer };
  return motion;
}

function transferFrom(
  lines: string[],
  roster: { id: string; name: string }[],
  entered: DealtCard[],
  left: DealtCard[],
  selfId: string,
  maps: { previous: Map<string, DOMRect>; current: Map<string, DOMRect> },
): CardTransfer | null {
  for (const line of lines) {
    const gave = /^(.+) gave a card to (.+)\.$/.exec(line);
    const stole = /^(.+) stole a card from (.+)\.$/.exec(line);
    if (!gave && !stole) continue;
    const fromName = gave ? gave[1]! : stole![2]!;
    const toName = gave ? gave[2]! : stole![1]!;
    const from = roster.find((player) => player.name === fromName);
    const to = roster.find((player) => player.name === toName);
    if (!from || !to) continue;
    const known = to.id === selfId ? entered[0] ?? null : from.id === selfId ? left[0] ?? null : null;
    const fromSpot = clampSpot(locate(maps.previous, from.id, known?.id, from.id === selfId));
    const toSpot = clampSpot(locate(maps.current, to.id, known?.id, to.id === selfId));
    if (!fromSpot || !toSpot) continue;
    return { kind: gave ? "favor" : "steal", fromName, toName, card: known, from: fromSpot, to: toSpot };
  }
  return null;
}

function clampSpot(spot: Spot | null): Spot | null {
  if (!spot) return null;
  const padX = 108;
  const padTop = 64;
  const padBottom = 96;
  return {
    x: Math.min(window.innerWidth - padX, Math.max(padX, spot.x)),
    y: Math.min(window.innerHeight - padBottom, Math.max(padTop, spot.y)),
  };
}

function locate(map: Map<string, DOMRect>, playerId: string, cardId: string | undefined, preferCard: boolean): Spot | null {
  const card = preferCard && cardId ? map.get(`card:${cardId}`) : undefined;
  const seat = map.get(`seat:${playerId}`);
  const rect = card ?? seat;
  return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
}

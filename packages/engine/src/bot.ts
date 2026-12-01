import { isCat } from "./catalog.ts";
import type { Rng } from "./rng.ts";
import type { Card, CardType, EngineCommand, GameState } from "./types.ts";

export const COMPUTER_ID = "computer";
export const COMPUTER_NAME = "Computer";

export interface BotOptions {
  nowMs: number;
  nopeWindowMs: number;
  rng: Rng;
  /** Nope is delayed so a person can answer first. Pass false for ordinary turns. */
  answerNope: boolean;
}

const GIVE_ORDER: readonly CardType[] = [
  "tacocat",
  "cattermelon",
  "hairy_potato_cat",
  "beard_cat",
  "rainbow_ralphing_cat",
  "see_the_future",
  "shuffle",
  "favor",
  "skip",
  "attack",
  "nope",
  "defuse",
];

const TAKE_ORDER: readonly CardType[] = [
  "defuse",
  "nope",
  "attack",
  "skip",
  "shuffle",
  "see_the_future",
  "favor",
  "tacocat",
  "cattermelon",
  "hairy_potato_cat",
  "beard_cat",
  "rainbow_ralphing_cat",
];

/**
 * Obvious priorities, not a search.
 * Defuse buries the kitten on the bottom. A known kitten on top is answered
 * with Skip, then Attack, then Shuffle. A known safe top card is drawn.
 * Otherwise: a cat pair to steal, See the Future about half the time,
 * then Attack, Skip, Favor, and finally a draw.
 * Nope stops an Attack or anything aimed at the computer while it would
 * still resolve, and answers a Nope that cancelled the computer's own card.
 */
export function chooseBotAction(state: GameState, botId: string, options: BotOptions): EngineCommand | null {
  if (state.phase.type === "game_over") return null;
  const player = state.players.find((candidate) => candidate.id === botId);
  if (!player?.alive) return null;

  if (state.phase.type === "defuse") {
    if (state.phase.playerId !== botId) return null;
    const defuse = find(player.hand, "defuse");
    if (!defuse) return { type: "decline_defuse", playerId: botId };
    return { type: "defuse", playerId: botId, defuseCardId: defuse.id, insertIndex: state.deck.length };
  }

  if (state.phase.type === "favor") {
    if (state.phase.targetId !== botId) return null;
    const card = cardToGive(player.hand);
    if (!card) return null;
    return { type: "give", playerId: botId, cardId: card.id };
  }

  if (state.phase.type === "pick_discard") {
    if (state.phase.playerId !== botId) return null;
    const card = bestDiscard(state.discard);
    if (!card) return null;
    return { type: "pick_discard", playerId: botId, cardId: card.id };
  }

  if (state.phase.type === "nope") {
    if (!options.answerNope || options.nowMs >= state.phase.deadlineMs) return null;
    if ((state.phase.passedIds ?? []).includes(botId)) return null;
    const nope = shouldNope(state, botId) ? find(player.hand, "nope") : undefined;
    if (nope) {
      return { type: "nope", playerId: botId, cardId: nope.id, nowMs: options.nowMs, nopeWindowMs: options.nopeWindowMs };
    }
    return { type: "pass_nope", playerId: botId, nowMs: options.nowMs };
  }

  const current = state.players[state.currentPlayerIndex];
  if (current?.id !== botId) return null;

  const opponent = state.players.find((candidate) => candidate.alive && candidate.id !== botId);
  const top = state.peeks[botId]?.[0];
  if (top?.type === "exploding_kitten") {
    const escape = find(player.hand, "skip") ?? find(player.hand, "attack") ?? find(player.hand, "shuffle");
    if (escape) return playOne(botId, escape.id, options);
    return { type: "draw", playerId: botId };
  }
  if (top) return { type: "draw", playerId: botId };

  const pair = matchingPair(player.hand);
  if (pair && opponent && opponent.hand.length > 0) {
    return {
      type: "play",
      playerId: botId,
      cardIds: pair.map((card) => card.id),
      targetId: opponent.id,
      nowMs: options.nowMs,
      nopeWindowMs: options.nopeWindowMs,
    };
  }

  const future = find(player.hand, "see_the_future");
  if (future && options.rng() < 0.5) return playOne(botId, future.id, options);
  const attack = find(player.hand, "attack");
  if (attack) return playOne(botId, attack.id, options);
  const skip = find(player.hand, "skip");
  if (skip) return playOne(botId, skip.id, options);
  const favor = find(player.hand, "favor");
  if (favor && opponent && opponent.hand.length > 0) {
    return {
      type: "play",
      playerId: botId,
      cardIds: [favor.id],
      targetId: opponent.id,
      nowMs: options.nowMs,
      nopeWindowMs: options.nopeWindowMs,
    };
  }
  return { type: "draw", playerId: botId };
}

function shouldNope(state: GameState, botId: string): boolean {
  if (state.phase.type !== "nope") return false;
  const { pending, nopes } = state.phase;
  const resolves = nopes.length % 2 === 0;
  if (pending.actorId === botId) return !resolves;
  if (!resolves) return false;
  if (pending.targetId === botId) return true;
  return pending.kind === "attack";
}

function cardToGive(hand: Card[]): Card | undefined {
  const counts = new Map<string, number>();
  for (const card of hand) {
    if (isCat(card.type)) counts.set(card.type, (counts.get(card.type) ?? 0) + 1);
  }
  const spare = hand.find((card) => isCat(card.type) && (counts.get(card.type) ?? 0) >= 2);
  if (spare) return spare;
  for (const type of GIVE_ORDER) {
    const card = find(hand, type);
    if (card) return card;
  }
  return hand[0];
}

function bestDiscard(discard: Card[]): Card | undefined {
  for (const type of TAKE_ORDER) {
    const card = discard.find((entry) => entry.type === type);
    if (card) return card;
  }
  return discard.find((card) => card.type !== "exploding_kitten");
}

function matchingPair(hand: Card[]): [Card, Card] | null {
  const grouped = new Map<string, Card[]>();
  for (const card of hand) {
    if (!isCat(card.type)) continue;
    const list = grouped.get(card.type) ?? [];
    list.push(card);
    grouped.set(card.type, list);
  }
  for (const list of grouped.values()) {
    if (list.length >= 2) return [list[0]!, list[1]!];
  }
  return null;
}

function find(hand: Card[], type: CardType): Card | undefined {
  return hand.find((card) => card.type === type);
}

function playOne(botId: string, cardId: string, options: BotOptions): EngineCommand {
  return { type: "play", playerId: botId, cardIds: [cardId], nowMs: options.nowMs, nopeWindowMs: options.nopeWindowMs };
}

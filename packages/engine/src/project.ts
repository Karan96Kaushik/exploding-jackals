import { cardName } from "./catalog.ts";
import type { CardType, GameState, PendingKind, PrivateState, PublicPhase, PublicState } from "./types.ts";

export function projectPublic(state: GameState): PublicState {
  const current = state.players[state.currentPlayerIndex];
  return {
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      alive: player.alive,
      handCount: player.hand.length,
    })),
    currentPlayerId: current?.id ?? "",
    turnsRemaining: state.turnsRemaining,
    inAttackStack: state.inAttackStack,
    deckCount: state.deck.length,
    discard: state.discard.map(copyCard),
    phase: projectPhase(state),
    log: state.log.map((entry) => ({ ...entry })),
    winnerId: state.phase.type === "game_over" ? state.phase.winnerId : null,
  };
}

export function projectPrivate(state: GameState, playerId: string): PrivateState {
  const player = state.players.find((candidate) => candidate.id === playerId);
  const peek = state.peeks[playerId];
  return {
    hand: player ? player.hand.map(copyCard) : [],
    peek: peek ? peek.map(copyCard) : null,
  };
}

function projectPhase(state: GameState): PublicPhase {
  const phase = state.phase;
  switch (phase.type) {
    case "play":
      return { type: "play" };
    case "nope":
      return {
        type: "nope",
        actorId: phase.pending.actorId,
        kind: phase.pending.kind,
        targetId: phase.pending.targetId,
        namedCard: phase.pending.namedCard,
        cards: phase.pending.cards.map(copyCard),
        nopes: phase.nopes.map((entry) => ({ playerId: entry.playerId, card: copyCard(entry.card) })),
        passedIds: [...(phase.passedIds ?? [])],
        deadlineMs: phase.deadlineMs,
        summary: summarize(state, phase.pending.kind, phase.pending.actorId, phase.pending.targetId, phase.pending.namedCard),
      };
    case "favor":
      return { type: "favor", actorId: phase.actorId, targetId: phase.targetId };
    case "defuse":
      return { type: "defuse", playerId: phase.playerId, kitten: copyCard(phase.kitten) };
    case "pick_discard":
      return {
        type: "pick_discard",
        playerId: phase.playerId,
        played: phase.comboCards.map(copyCard),
      };
    case "game_over":
      return { type: "game_over", winnerId: phase.winnerId };
    default: {
      const unreachable: never = phase;
      return unreachable;
    }
  }
}

function summarize(
  state: GameState,
  kind: PendingKind,
  actorId: string,
  targetId?: string,
  namedCard?: CardType,
): string {
  const actor = state.players.find((player) => player.id === actorId)?.name ?? "Someone";
  const target = state.players.find((player) => player.id === targetId)?.name ?? "someone";
  switch (kind) {
    case "skip":
      return `${actor} played Skip.`;
    case "attack":
      return `${actor} played Attack.`;
    case "shuffle":
      return `${actor} played Shuffle.`;
    case "see_the_future":
      return `${actor} played See the Future.`;
    case "favor":
      return `${actor} played Favor on ${target}.`;
    case "steal":
      return `${actor} is trying to steal a card from ${target}.`;
    case "demand":
      return `${actor} asked ${target} for ${namedCard ? cardName(namedCard) : "a card"}.`;
    case "take_discard":
      return `${actor} wants a card from the discard pile.`;
    default: {
      const unreachable: never = kind;
      return String(unreachable);
    }
  }
}

function copyCard<T extends { id: string; type: string }>(card: T): T {
  return { ...card };
}

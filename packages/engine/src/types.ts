export const CARD_TYPES = [
  "exploding_kitten",
  "defuse",
  "nope",
  "attack",
  "skip",
  "favor",
  "shuffle",
  "see_the_future",
  "tacocat",
  "cattermelon",
  "hairy_potato_cat",
  "beard_cat",
  "rainbow_ralphing_cat",
] as const;

export type CardType = (typeof CARD_TYPES)[number];

export const CAT_TYPES = [
  "tacocat",
  "cattermelon",
  "hairy_potato_cat",
  "beard_cat",
  "rainbow_ralphing_cat",
] as const satisfies readonly CardType[];

export type CatType = (typeof CAT_TYPES)[number];

export interface Card {
  id: string;
  type: CardType;
}

export interface PlayerState {
  id: string;
  name: string;
  hand: Card[];
  alive: boolean;
}

export type PendingKind =
  | "skip"
  | "attack"
  | "shuffle"
  | "see_the_future"
  | "favor"
  | "steal"
  | "demand"
  | "take_discard";

export interface PendingAction {
  kind: PendingKind;
  actorId: string;
  cards: Card[];
  targetId?: string;
  namedCard?: CardType;
}

export interface NopePlay {
  playerId: string;
  card: Card;
}

export type Phase =
  | { type: "play" }
  | {
      type: "nope";
      pending: PendingAction;
      nopes: NopePlay[];
      /** Alive players who have passed on this window. Missing on older saved games. */
      passedIds?: string[];
      deadlineMs: number;
    }
  | { type: "favor"; actorId: string; targetId: string }
  | { type: "defuse"; playerId: string; kitten: Card }
  | { type: "pick_discard"; playerId: string; comboCards: Card[] }
  | { type: "game_over"; winnerId: string };

export interface LogEntry {
  id: string;
  text: string;
}

/**
 * Authoritative game. `deck[0]` is the top (the next card drawn).
 * `discard` is oldest-first; the last entry is the top of the pile.
 * `peeks` and `removed` are server-only.
 */
export interface GameState {
  players: PlayerState[];
  deck: Card[];
  discard: Card[];
  removed: Card[];
  currentPlayerIndex: number;
  turnsRemaining: number;
  /** True when the current turn streak was forced by Attack. */
  inAttackStack: boolean;
  phase: Phase;
  peeks: Record<string, Card[]>;
  log: LogEntry[];
  seq: number;
}

export type EngineCommand =
  | {
      type: "play";
      playerId: string;
      cardIds: string[];
      targetId?: string;
      namedCard?: CardType;
      nowMs: number;
      nopeWindowMs: number;
    }
  | { type: "draw"; playerId: string }
  | {
      type: "nope";
      playerId: string;
      cardId: string;
      nowMs: number;
      nopeWindowMs: number;
    }
  | { type: "pass_nope"; playerId: string; nowMs: number }
  | { type: "resolve_nope"; nowMs: number }
  | { type: "give"; playerId: string; cardId: string }
  | {
      type: "defuse";
      playerId: string;
      defuseCardId: string;
      insertIndex: number;
    }
  | { type: "decline_defuse"; playerId: string }
  | { type: "pick_discard"; playerId: string; cardId: string };

export interface PublicPlayer {
  id: string;
  name: string;
  alive: boolean;
  handCount: number;
}

export type PublicPhase =
  | { type: "play" }
  | {
      type: "nope";
      actorId: string;
      kind: PendingKind;
      targetId?: string;
      namedCard?: CardType;
      cards: Card[];
      nopes: NopePlay[];
      passedIds: string[];
      deadlineMs: number;
      summary: string;
    }
  | { type: "favor"; actorId: string; targetId: string }
  | { type: "defuse"; playerId: string; kitten: { id: string; type: CardType } }
  | { type: "pick_discard"; playerId: string; played: Card[] }
  | { type: "game_over"; winnerId: string };

export interface PublicState {
  players: PublicPlayer[];
  currentPlayerId: string;
  turnsRemaining: number;
  inAttackStack: boolean;
  deckCount: number;
  discard: Card[];
  phase: PublicPhase;
  log: LogEntry[];
  winnerId: string | null;
}

export interface PrivateState {
  hand: Card[];
  /** Top of the deck, in draw order, only after this player successfully played See the Future. */
  peek: Card[] | null;
}

export class RuleError extends Error {
  readonly code = "rule" as const;

  constructor(message: string) {
    super(message);
    this.name = "RuleError";
  }
}

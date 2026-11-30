import { DECK_RECIPE, PLAYER_MAX, PLAYER_MIN } from "./catalog.ts";
import { shuffle, type Rng } from "./rng.ts";
import { CARD_TYPES, RuleError, type Card, type CardType, type GameState, type PlayerState } from "./types.ts";

export interface SeatedPlayer {
  id: string;
  name: string;
}

export interface CreateGameOptions {
  /** Skip the random starter and seat this index first. */
  startingPlayerIndex?: number;
}

/**
 * Base-game setup:
 * 1. Take out every Exploding Kitten and Defuse.
 * 2. Give each player one Defuse.
 * 3. Put extra Defuses back. With 2 or 3 players, only two extras go back;
 *    the rest leave the game. With 4 or 5, every extra goes back.
 * 4. Shuffle and deal 7 more cards to each player (8 total).
 * 5. Put in one fewer Exploding Kitten than there are players. Extras leave the game.
 * 6. Shuffle again. A random player goes first.
 */
export function createGame(seated: SeatedPlayer[], rng: Rng, options: CreateGameOptions = {}): GameState {
  if (seated.length < PLAYER_MIN || seated.length > PLAYER_MAX) {
    throw new RuleError(`The base game is ${PLAYER_MIN} to ${PLAYER_MAX} players.`);
  }
  const ids = new Set<string>();
  for (const player of seated) {
    if (!player.id || ids.has(player.id)) throw new RuleError("Every player needs a unique id.");
    if (!player.name.trim()) throw new RuleError("Every player needs a name.");
    ids.add(player.id);
  }

  let serial = 0;
  const make = (type: CardType, count: number): Card[] => {
    const cards: Card[] = [];
    for (let i = 0; i < count; i += 1) {
      serial += 1;
      cards.push({ id: `card-${serial}`, type });
    }
    return cards;
  };

  const kittens = make("exploding_kitten", DECK_RECIPE.exploding_kitten);
  const defuses = make("defuse", DECK_RECIPE.defuse);
  let deck: Card[] = [];
  for (const type of CARD_TYPES) {
    if (type === "exploding_kitten" || type === "defuse") continue;
    deck.push(...make(type, DECK_RECIPE[type]));
  }

  const players: PlayerState[] = seated.map((player) => ({
    id: player.id,
    name: player.name,
    hand: [defuses.pop()!],
    alive: true,
  }));

  const removed: Card[] = [];
  const extras = defuses.length;
  const defusesReturned = seated.length <= 3 ? Math.min(2, extras) : extras;
  deck.push(...defuses.splice(0, defusesReturned));
  removed.push(...defuses);

  deck = shuffle(deck, rng);
  for (let round = 0; round < 7; round += 1) {
    for (const player of players) {
      const card = deck.shift();
      if (!card) throw new RuleError("The deck ran out during the deal. That should not happen.");
      player.hand.push(card);
    }
  }

  const kittensInPlay = seated.length - 1;
  deck.push(...kittens.splice(0, kittensInPlay));
  removed.push(...kittens);
  deck = shuffle(deck, rng);

  let starter = options.startingPlayerIndex;
  if (starter === undefined) starter = Math.floor(rng() * players.length);
  if (!Number.isInteger(starter) || starter < 0 || starter >= players.length) {
    throw new RuleError("The starting player is not at the table.");
  }

  const state: GameState = {
    players,
    deck,
    discard: [],
    removed,
    currentPlayerIndex: starter,
    turnsRemaining: 1,
    inAttackStack: false,
    phase: { type: "play" },
    peeks: {},
    log: [],
    seq: 0,
  };
  pushLog(state, `${players[starter]!.name} goes first.`);
  return state;
}

export function pushLog(state: GameState, text: string): void {
  state.seq += 1;
  state.log.push({ id: `log-${state.seq}`, text });
}

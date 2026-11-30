import { applyCommand, type Card, type CardType, type GameState, type Rng } from "@jackals/engine";

const ADA: CardType[] = ["attack", "skip", "see_the_future", "nope", "tacocat", "tacocat", "defuse", "beard_cat"];
const BEA: CardType[] = ["nope", "favor", "cattermelon", "cattermelon", "defuse", "shuffle"];
const CY: CardType[] = ["skip", "attack", "hairy_potato_cat", "rainbow_ralphing_cat", "defuse", "see_the_future"];

/**
 * Rebuilds a just-dealt game into a legal mid-table position for the local demo:
 * Ada is about to act, with a readable hand, and then peeks at the top three cards.
 * Every card still in the game is reused. Nothing is invented.
 */
export function arrangeDemo(state: GameState, rng: Rng, nowMs: number): GameState {
  if (state.players.length < 3) return state;
  const pool: Card[] = [...state.deck, ...state.discard, ...state.players.flatMap((player) => player.hand)];
  const pull = (type: CardType): Card => {
    const index = pool.findIndex((card) => card.type === type);
    if (index < 0) throw new Error(`Demo deck is missing ${type}.`);
    return pool.splice(index, 1)[0]!;
  };

  for (const player of state.players) player.hand = [];
  state.deck = [];
  state.discard = [];
  state.players[0]!.hand = ADA.map(pull);
  state.players[1]!.hand = BEA.map(pull);
  state.players[2]!.hand = CY.map(pull);

  const kittens: Card[] = [];
  const rest: Card[] = [];
  for (const card of pool) {
    if (card.type === "exploding_kitten") kittens.push(card);
    else rest.push(card);
  }
  state.deck = [...rest, ...kittens];
  state.currentPlayerIndex = 0;
  state.turnsRemaining = 1;
  state.inAttackStack = false;
  state.phase = { type: "play" };
  state.peeks = {};
  state.seq = 0;
  state.log = [];
  state.seq = 1;
  state.log = [{ id: "log-1", text: `${state.players[0]!.name} goes first.` }];

  const future = state.players[0]!.hand.find((card) => card.type === "see_the_future");
  if (!future) return state;
  return applyCommand(
    state,
    {
      type: "play",
      playerId: state.players[0]!.id,
      cardIds: [future.id],
      nowMs,
      nopeWindowMs: 0,
    },
    rng,
  );
}

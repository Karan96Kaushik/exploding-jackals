import { describe, expect, it } from "vitest";
import {
  DECK_RECIPE,
  FULL_DECK_SIZE,
  applyCommand,
  createGame,
  mulberry32,
  projectPrivate,
  projectPublic,
  type Card,
  type CardType,
  type EngineCommand,
  type GameState,
  type Rng,
} from "../src/index.ts";

const SEATS = [
  { id: "ada", name: "Ada" },
  { id: "bea", name: "Bea" },
  { id: "cy", name: "Cy" },
];

const rng: Rng = mulberry32(1);

function game(count = 3, seed = 1): GameState {
  return createGame(SEATS.slice(0, count), mulberry32(seed), { startingPlayerIndex: 0 });
}

function zones(state: GameState): Card[] {
  const cards: Card[] = [
    ...state.deck,
    ...state.discard,
    ...state.removed,
    ...state.players.flatMap((player) => player.hand),
  ];
  if (state.phase.type === "defuse") cards.push(state.phase.kitten);
  if (state.phase.type === "nope") {
    cards.push(...state.phase.pending.cards, ...state.phase.nopes.map((entry) => entry.card));
  }
  if (state.phase.type === "pick_discard") cards.push(...state.phase.comboCards);
  return cards;
}

function expectConserved(state: GameState): void {
  const cards = zones(state);
  expect(cards).toHaveLength(FULL_DECK_SIZE);
  expect(new Set(cards.map((card) => card.id)).size).toBe(FULL_DECK_SIZE);
  for (const type of Object.keys(DECK_RECIPE) as CardType[]) {
    expect(cards.filter((card) => card.type === type)).toHaveLength(DECK_RECIPE[type]);
  }
}

function take(state: GameState, type: CardType): Card {
  const pools = [state.deck, state.discard, state.removed, ...state.players.map((player) => player.hand)];
  for (const pool of pools) {
    const index = pool.findIndex((card) => card.type === type);
    if (index >= 0) return pool.splice(index, 1)[0]!;
  }
  throw new Error(`no ${type} left to rig`);
}

function setHand(state: GameState, playerId: string, types: CardType[]): Card[] {
  const player = state.players.find((candidate) => candidate.id === playerId)!;
  state.deck.push(...player.hand);
  player.hand = [];
  player.hand = types.map((type) => take(state, type));
  return player.hand;
}

function setDeckTop(state: GameState, types: CardType[]): void {
  const top = types.map((type) => take(state, type));
  state.deck = [...top, ...state.deck];
}

function play(
  state: GameState,
  playerId: string,
  cardIds: string[],
  extra: Partial<Extract<EngineCommand, { type: "play" }>> = {},
  window = 0,
): GameState {
  return applyCommand(
    state,
    {
      type: "play",
      playerId,
      cardIds,
      nowMs: 0,
      nopeWindowMs: window,
      ...extra,
    },
    rng,
  );
}

function hand(state: GameState, playerId: string): Card[] {
  return state.players.find((player) => player.id === playerId)!.hand;
}

function idOf(cards: Card[], type: CardType): string {
  const card = cards.find((candidate) => candidate.type === type);
  if (!card) throw new Error(`missing ${type}`);
  return card.id;
}

describe("setup", () => {
  it("builds a 56-card base deck", () => {
    expect(FULL_DECK_SIZE).toBe(56);
    expect(Object.values(DECK_RECIPE).reduce((sum, count) => sum + count, 0)).toBe(56);
  });

  it("rejects tables outside 2 to 5", () => {
    expect(() => createGame(SEATS.slice(0, 1), rng)).toThrow(/2 to 5/);
    expect(() =>
      createGame(
        [...SEATS, { id: "d", name: "Dee" }, { id: "e", name: "Eve" }, { id: "f", name: "Fay" }],
        rng,
      ),
    ).toThrow(/2 to 5/);
  });

  it("deals 8 cards including a Defuse and inserts players-minus-one kittens", () => {
    for (const count of [2, 3, 4, 5]) {
      const seats = Array.from({ length: count }, (_, index) => ({
        id: `p${index}`,
        name: `P${index}`,
      }));
      const state = createGame(seats, mulberry32(count + 3), { startingPlayerIndex: 0 });
      expectConserved(state);
      for (const player of state.players) {
        expect(player.hand).toHaveLength(8);
        expect(player.hand.some((card) => card.type === "defuse")).toBe(true);
        expect(player.hand.some((card) => card.type === "exploding_kitten")).toBe(false);
      }
      expect(state.deck.filter((card) => card.type === "exploding_kitten")).toHaveLength(count - 1);
      expect(state.removed.filter((card) => card.type === "exploding_kitten")).toHaveLength(5 - count);
      const defusesRemoved = count <= 3 ? (count === 2 ? 2 : 1) : 0;
      expect(state.removed.filter((card) => card.type === "defuse")).toHaveLength(defusesRemoved);
      expect(state.currentPlayerIndex).toBe(0);
      expect(state.turnsRemaining).toBe(1);
      expect(state.inAttackStack).toBe(false);
    }
  });

  it("is deterministic for a seed and can choose who starts", () => {
    const a = createGame(SEATS, mulberry32(9));
    const b = createGame(SEATS, mulberry32(9));
    expect(a.deck.map((card) => card.id)).toEqual(b.deck.map((card) => card.id));
    expect(a.currentPlayerIndex).toBe(b.currentPlayerIndex);
    const forced = createGame(SEATS, mulberry32(9), { startingPlayerIndex: 2 });
    expect(forced.currentPlayerIndex).toBe(2);
    expect(forced.log[0]?.text).toContain("Cy");
  });
});

describe("turns, attack, and skip", () => {
  it("draws a safe card and passes a normal turn", () => {
    const state = game();
    setDeckTop(state, ["shuffle"]);
    const before = structuredClone(state);
    const next = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    expect(state).toEqual(before);
    expect(hand(next, "ada").some((card) => card.type === "shuffle")).toBe(true);
    expect(next.currentPlayerIndex).toBe(1);
    expect(next.turnsRemaining).toBe(1);
    expect(next.log.at(-1)?.text).toMatch(/drew a card/);
    expectConserved(next);
  });

  it("refuses draws and plays out of turn", () => {
    const state = game();
    expect(() => applyCommand(state, { type: "draw", playerId: "bea" }, rng)).toThrow(/not your turn/);
    const ada = setHand(state, "ada", ["skip"]);
    expect(() => play(state, "bea", [ada[0]!.id])).toThrow(/not your turn/);
  });

  it("skip ends one turn without drawing", () => {
    const state = game();
    const cards = setHand(state, "ada", ["skip", "defuse"]);
    const next = play(state, "ada", [idOf(cards, "skip")]);
    expect(hand(next, "ada").some((card) => card.type === "skip")).toBe(false);
    expect(next.discard.at(-1)?.type).toBe("skip");
    expect(next.currentPlayerIndex).toBe(1);
    expect(next.deck).toHaveLength(state.deck.length);
  });

  it("a normal attack gives the next player exactly two turns", () => {
    const state = game();
    const cards = setHand(state, "ada", ["attack"]);
    const next = play(state, "ada", [cards[0]!.id]);
    expect(next.players[next.currentPlayerIndex]!.id).toBe("bea");
    expect(next.turnsRemaining).toBe(2);
    expect(next.inAttackStack).toBe(true);
    expect(next.log.map((entry) => entry.text).join(" ")).toMatch(/Bea must take 2 turns/);
  });

  it("immediate re-attacks stack 2, then 4, then 6", () => {
    let state = game();
    state = play(state, "ada", [setHand(state, "ada", ["attack"])[0]!.id]);
    expect(state.turnsRemaining).toBe(2);
    state = play(state, "bea", [setHand(state, "bea", ["attack"])[0]!.id]);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("cy");
    expect(state.turnsRemaining).toBe(4);
    state = play(state, "cy", [setHand(state, "cy", ["attack"])[0]!.id]);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("ada");
    expect(state.turnsRemaining).toBe(6);
    expect(state.inAttackStack).toBe(true);
  });

  it("attack on the last stacked turn passes that remaining turn plus two", () => {
    const state = game();
    state.inAttackStack = true;
    state.turnsRemaining = 1;
    const cards = setHand(state, "ada", ["attack"]);
    const next = play(state, "ada", [cards[0]!.id]);
    expect(next.players[next.currentPlayerIndex]!.id).toBe("bea");
    expect(next.turnsRemaining).toBe(3);
  });

  it("skip ends only one turn of an attack", () => {
    let state = game();
    state = play(state, "ada", [setHand(state, "ada", ["attack"])[0]!.id]);
    const skips = setHand(state, "bea", ["skip", "skip"]);
    state = play(state, "bea", [skips[0]!.id]);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("bea");
    expect(state.turnsRemaining).toBe(1);
    expect(state.inAttackStack).toBe(true);
    state = play(state, "bea", [skips[1]!.id]);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("cy");
    expect(state.turnsRemaining).toBe(1);
    expect(state.inAttackStack).toBe(false);
  });

  it("a safe draw consumes one attack turn and leaves the rest", () => {
    let state = game();
    state = play(state, "ada", [setHand(state, "ada", ["attack"])[0]!.id]);
    setDeckTop(state, ["favor", "shuffle"]);
    state = applyCommand(state, { type: "draw", playerId: "bea" }, rng);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("bea");
    expect(state.turnsRemaining).toBe(1);
    expect(hand(state, "bea").some((card) => card.type === "favor")).toBe(true);
    state = applyCommand(state, { type: "draw", playerId: "bea" }, rng);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("cy");
    expect(hand(state, "bea").some((card) => card.type === "shuffle")).toBe(true);
  });
});

describe("exploding kittens and defuse", () => {
  it("eliminates a player with no defuse and discards their hand", () => {
    const state = game();
    setHand(state, "ada", ["skip", "attack"]);
    setDeckTop(state, ["exploding_kitten"]);
    const next = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    expect(next.players[0]!.alive).toBe(false);
    expect(next.players[0]!.hand).toHaveLength(0);
    expect(next.discard.map((card) => card.type)).toEqual(expect.arrayContaining(["skip", "attack", "exploding_kitten"]));
    expect(next.players[next.currentPlayerIndex]!.id).toBe("bea");
    expect(next.turnsRemaining).toBe(1);
    expect(next.inAttackStack).toBe(false);
    expect(next.phase.type).toBe("play");
    expectConserved(next);
  });

  it("a death during attack cancels the turns still owed", () => {
    let state = game();
    state = play(state, "ada", [setHand(state, "ada", ["attack"])[0]!.id]);
    setHand(state, "bea", ["skip"]);
    setDeckTop(state, ["exploding_kitten"]);
    state = applyCommand(state, { type: "draw", playerId: "bea" }, rng);
    expect(state.players.find((player) => player.id === "bea")!.alive).toBe(false);
    expect(state.players[state.currentPlayerIndex]!.id).toBe("cy");
    expect(state.turnsRemaining).toBe(1);
  });

  it("the last kitten standing wins", () => {
    const state = game(2);
    setHand(state, "ada", ["nope"]);
    setDeckTop(state, ["exploding_kitten"]);
    const next = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    expect(next.phase).toEqual({ type: "game_over", winnerId: "bea" });
    expect(next.log.at(-1)?.text).toMatch(/Bea wins/);
    expect(() => applyCommand(next, { type: "draw", playerId: "bea" }, rng)).toThrow(/over/);
  });

  it("defuse lets the player hide the kitten, and the index stays secret", () => {
    const state = game();
    const cards = setHand(state, "ada", ["defuse", "skip"]);
    setDeckTop(state, ["exploding_kitten", "favor", "shuffle"]);
    const drawn = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    expect(drawn.phase.type).toBe("defuse");
    if (drawn.phase.type !== "defuse") return;
    const kittenId = drawn.phase.kitten.id;
    expect(() =>
      applyCommand(drawn, { type: "nope", playerId: "bea", cardId: "nope", nowMs: 0, nopeWindowMs: 1000 }, rng),
    ).toThrow(/Nothing to Nope/);

    const hidden = applyCommand(
      drawn,
      { type: "defuse", playerId: "ada", defuseCardId: idOf(cards, "defuse"), insertIndex: 0 },
      rng,
    );
    expect(hidden.deck[0]!.id).toBe(kittenId);
    expect(hidden.deck[1]!.type).toBe("favor");
    expect(hidden.discard.at(-1)?.type).toBe("defuse");
    expect(hidden.currentPlayerIndex).toBe(1);
    expect(hidden.log.map((entry) => entry.text).join(" ")).toMatch(/hid the kitten/);
    expect(hidden.log.map((entry) => entry.text).join(" ")).not.toMatch(/position|index/i);

    const pub = JSON.stringify(projectPublic(hidden));
    expect(pub).not.toContain(`"${kittenId}"`);
    expect(projectPublic(hidden).deckCount).toBe(hidden.deck.length);
    expectConserved(hidden);
  });

  it("places the kitten at the bottom or the middle without showing the spot", () => {
    const state = game();
    const cards = setHand(state, "ada", ["defuse"]);
    setDeckTop(state, ["exploding_kitten", "favor", "shuffle", "attack"]);
    const drawn = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    const bottom = applyCommand(
      drawn,
      { type: "defuse", playerId: "ada", defuseCardId: idOf(cards, "defuse"), insertIndex: drawn.deck.length },
      rng,
    );
    expect(bottom.deck.slice(0, 3).map((card) => card.type)).toEqual(["favor", "shuffle", "attack"]);
    expect(bottom.deck.at(-1)?.type).toBe("exploding_kitten");

    const again = game();
    const defuse = setHand(again, "ada", ["defuse"]);
    setDeckTop(again, ["exploding_kitten", "favor", "shuffle", "attack"]);
    const midDraw = applyCommand(again, { type: "draw", playerId: "ada" }, rng);
    const mid = applyCommand(
      midDraw,
      { type: "defuse", playerId: "ada", defuseCardId: defuse[0]!.id, insertIndex: 1 },
      rng,
    );
    expect(mid.deck.map((card) => card.type).slice(0, 3)).toEqual(["favor", "exploding_kitten", "shuffle"]);
    expect(() =>
      applyCommand(midDraw, { type: "defuse", playerId: "ada", defuseCardId: defuse[0]!.id, insertIndex: 99 }, rng),
    ).toThrow(/somewhere in the deck/);
  });

  it("defusing consumes one attack turn and leaves the rest", () => {
    let state = game();
    state = play(state, "ada", [setHand(state, "ada", ["attack"])[0]!.id]);
    const cards = setHand(state, "bea", ["defuse"]);
    setDeckTop(state, ["exploding_kitten", "favor"]);
    state = applyCommand(state, { type: "draw", playerId: "bea" }, rng);
    state = applyCommand(
      state,
      { type: "defuse", playerId: "bea", defuseCardId: cards[0]!.id, insertIndex: 1 },
      rng,
    );
    expect(state.players[state.currentPlayerIndex]!.id).toBe("bea");
    expect(state.turnsRemaining).toBe(1);
    expect(state.deck[0]!.type).toBe("favor");
  });

  it("a player may decline to defuse", () => {
    const state = game();
    setHand(state, "ada", ["defuse"]);
    setDeckTop(state, ["exploding_kitten"]);
    const drawn = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    const next = applyCommand(drawn, { type: "decline_defuse", playerId: "ada" }, rng);
    expect(next.players[0]!.alive).toBe(false);
    expect(next.discard.some((card) => card.type === "defuse")).toBe(true);
    expect(next.discard.some((card) => card.type === "exploding_kitten")).toBe(true);
  });

  it("the next draw is the kitten that was put on top", () => {
    const state = game(2);
    const cards = setHand(state, "ada", ["defuse"]);
    setHand(state, "bea", ["skip"]);
    setDeckTop(state, ["exploding_kitten", "favor"]);
    let next = applyCommand(state, { type: "draw", playerId: "ada" }, rng);
    next = applyCommand(next, { type: "defuse", playerId: "ada", defuseCardId: cards[0]!.id, insertIndex: 0 }, rng);
    expect(next.players[next.currentPlayerIndex]!.id).toBe("bea");
    next = applyCommand(next, { type: "draw", playerId: "bea" }, rng);
    expect(next.players.find((player) => player.id === "bea")!.alive).toBe(false);
    expect(next.phase).toMatchObject({ type: "game_over", winnerId: "ada" });
  });
});

describe("nope chains", () => {
  it("one nope cancels skip and discards both cards", () => {
    const state = game();
    const ada = setHand(state, "ada", ["skip", "defuse"]);
    const bea = setHand(state, "bea", ["nope"]);
    const pending = play(state, "ada", [idOf(ada, "skip")], {}, 5_000);
    expect(pending.phase.type).toBe("nope");
    if (pending.phase.type !== "nope") return;
    expect(pending.phase.deadlineMs).toBe(5_000);
    expect(hand(pending, "ada").some((card) => card.type === "skip")).toBe(false);
    const noped = applyCommand(
      pending,
      { type: "nope", playerId: "bea", cardId: bea[0]!.id, nowMs: 1_000, nopeWindowMs: 5_000 },
      rng,
    );
    expect(noped.phase.type).toBe("nope");
    if (noped.phase.type !== "nope") return;
    expect(noped.phase.nopes).toHaveLength(1);
    expect(noped.phase.deadlineMs).toBe(6_000);
    const early = applyCommand(noped, { type: "resolve_nope", nowMs: 5_999 }, rng);
    expect(early).toBe(noped);
    const onePass = applyCommand(noped, { type: "pass_nope", playerId: "ada", nowMs: 1_500 }, rng);
    expect(onePass.phase.type).toBe("nope");
    const twoPass = applyCommand(onePass, { type: "pass_nope", playerId: "bea", nowMs: 1_550 }, rng);
    expect(twoPass.phase.type).toBe("nope");
    const closed = applyCommand(twoPass, { type: "pass_nope", playerId: "cy", nowMs: 1_600 }, rng);
    expect(closed.phase.type).toBe("play");
    expect(closed.log.map((entry) => entry.text).join(" ")).toMatch(/never happens/);
    const resolved = applyCommand(noped, { type: "resolve_nope", nowMs: 6_000 }, rng);
    expect(resolved.phase.type).toBe("play");
    expect(resolved.currentPlayerIndex).toBe(0);
    expect(resolved.discard.map((card) => card.type)).toEqual(expect.arrayContaining(["skip", "nope"]));
    expect(resolved.log.map((entry) => entry.text).join(" ")).toMatch(/never happens/);
  });

  it("two nopes restore the action and three cancel it", () => {
    const state = game();
    const ada = setHand(state, "ada", ["shuffle", "nope"]);
    const bea = setHand(state, "bea", ["nope"]);
    const cy = setHand(state, "cy", ["nope"]);
    let pending = play(state, "ada", [idOf(ada, "shuffle")], {}, 1_000);
    pending = applyCommand(pending, { type: "nope", playerId: "bea", cardId: bea[0]!.id, nowMs: 10, nopeWindowMs: 1_000 }, rng);
    pending = applyCommand(pending, { type: "nope", playerId: "ada", cardId: idOf(ada, "nope"), nowMs: 20, nopeWindowMs: 1_000 }, rng);
    const restored = applyCommand(pending, { type: "resolve_nope", nowMs: 2_000 }, rng);
    expect(restored.phase.type).toBe("play");
    expect(restored.currentPlayerIndex).toBe(0);
    expect(restored.log.map((entry) => entry.text).join(" ")).toMatch(/action stands/);

    const again = game();
    const ada2 = setHand(again, "ada", ["skip", "nope"]);
    const bea2 = setHand(again, "bea", ["nope"]);
    const cy2 = setHand(again, "cy", ["nope"]);
    let chain = play(again, "ada", [idOf(ada2, "skip")], {}, 1_000);
    chain = applyCommand(chain, { type: "nope", playerId: "bea", cardId: bea2[0]!.id, nowMs: 10, nopeWindowMs: 1_000 }, rng);
    chain = applyCommand(chain, { type: "nope", playerId: "cy", cardId: cy2[0]!.id, nowMs: 20, nopeWindowMs: 1_000 }, rng);
    chain = applyCommand(chain, { type: "nope", playerId: "ada", cardId: idOf(ada2, "nope"), nowMs: 30, nopeWindowMs: 1_000 }, rng);
    const cancelled = applyCommand(chain, { type: "resolve_nope", nowMs: 2_000 }, rng);
    expect(cancelled.currentPlayerIndex).toBe(0);
    expect(cancelled.discard.filter((card) => card.type === "nope")).toHaveLength(3);
    expect(cancelled.log.at(-1)?.text).toMatch(/never happens/);
    void cy;
  });

  it("rejects a late nope, a nope from a dead player, and anything but a nope card", () => {
    const state = game();
    const ada = setHand(state, "ada", ["skip"]);
    const bea = setHand(state, "bea", ["favor"]);
    const pending = play(state, "ada", [ada[0]!.id], {}, 100);
    expect(() =>
      applyCommand(pending, { type: "nope", playerId: "bea", cardId: bea[0]!.id, nowMs: 10, nopeWindowMs: 100 }, rng),
    ).toThrow(/Only a Nope/);
    expect(() =>
      applyCommand(pending, { type: "nope", playerId: "bea", cardId: bea[0]!.id, nowMs: 100, nopeWindowMs: 100 }, rng),
    ).toThrow(/already closed/);
    const dead = game();
    dead.players[1]!.alive = false;
    const skip = setHand(dead, "ada", ["skip"]);
    const nope = setHand(dead, "bea", ["nope"]);
    const open = play(dead, "ada", [skip[0]!.id], {}, 100);
    expect(() =>
      applyCommand(open, { type: "nope", playerId: "bea", cardId: nope[0]!.id, nowMs: 1, nopeWindowMs: 100 }, rng),
    ).toThrow(/out of the game/);
  });

  it("a noped pair does not steal", () => {
    const state = game();
    const ada = setHand(state, "ada", ["tacocat", "tacocat"]);
    const beaCards = setHand(state, "bea", ["nope", "defuse", "attack"]);
    const before = hand(state, "bea").map((card) => card.id);
    let next = play(state, "ada", ada.map((card) => card.id), { targetId: "bea" }, 100);
    next = applyCommand(
      next,
      { type: "nope", playerId: "bea", cardId: idOf(beaCards, "nope"), nowMs: 1, nopeWindowMs: 100 },
      rng,
    );
    next = applyCommand(next, { type: "resolve_nope", nowMs: 200 }, rng);
    expect(hand(next, "bea").map((card) => card.id)).toEqual(before.filter((id) => id !== idOf(beaCards, "nope")));
    expect(hand(next, "ada")).toHaveLength(0);
  });
});

describe("single cards", () => {
  it("favor asks the target to choose, and an empty hand fizzles", () => {
    const state = game();
    const ada = setHand(state, "ada", ["favor"]);
    const bea = setHand(state, "bea", ["defuse", "skip"]);
    const asked = play(state, "ada", [ada[0]!.id], { targetId: "bea" });
    expect(asked.phase).toEqual({ type: "favor", actorId: "ada", targetId: "bea" });
    expect(() => applyCommand(asked, { type: "give", playerId: "ada", cardId: bea[0]!.id }, rng)).toThrow(/don't choose/);
    const given = applyCommand(asked, { type: "give", playerId: "bea", cardId: idOf(bea, "defuse") }, rng);
    expect(hand(given, "ada").map((card) => card.type)).toEqual(["defuse"]);
    expect(hand(given, "bea").map((card) => card.type)).toEqual(["skip"]);
    expect(given.phase.type).toBe("play");
    expect(given.currentPlayerIndex).toBe(0);
    expect(given.log.at(-1)?.text).toBe("Bea gave a card to Ada.");
    expect(given.log.at(-1)?.text).not.toMatch(/Defuse/);

    const empty = game();
    const favor = setHand(empty, "ada", ["favor"]);
    setHand(empty, "cy", []);
    const fizzle = play(empty, "ada", [favor[0]!.id], { targetId: "cy" });
    expect(fizzle.phase.type).toBe("play");
    expect(fizzle.log.at(-1)?.text).toMatch(/no cards/);
  });

  it("shuffle keeps the same cards and clears a peek", () => {
    const state = game();
    const ada = setHand(state, "ada", ["see_the_future", "shuffle"]);
    let next = play(state, "ada", [idOf(ada, "see_the_future")]);
    expect(projectPrivate(next, "ada").peek).toHaveLength(3);
    const order = next.deck.map((card) => card.id);
    next = play(next, "ada", [idOf(hand(next, "ada"), "shuffle")]);
    expect(next.deck.map((card) => card.id).slice().sort()).toEqual(order.slice().sort());
    expect(next.deck.map((card) => card.id)).not.toEqual(order);
    expect(projectPrivate(next, "ada").peek).toBeNull();
    expectConserved(next);
  });

  it("see the future is private, shows at most three, and survives a skip", () => {
    const state = game();
    setDeckTop(state, ["attack", "favor", "nope", "skip"]);
    const ada = setHand(state, "ada", ["see_the_future", "skip"]);
    const peeked = play(state, "ada", [idOf(ada, "see_the_future")]);
    const mine = projectPrivate(peeked, "ada");
    const theirs = projectPrivate(peeked, "bea");
    expect(mine.peek?.map((card) => card.type)).toEqual(["attack", "favor", "nope"]);
    expect(theirs.peek).toBeNull();
    expect(JSON.stringify(projectPublic(peeked))).not.toContain(`"${peeked.deck[0]!.id}"`);
    const skipped = play(peeked, "ada", [idOf(hand(peeked, "ada"), "skip")]);
    expect(projectPrivate(skipped, "ada").peek?.map((card) => card.type)).toEqual(["attack", "favor", "nope"]);

    const short = game();
    const see = setHand(short, "ada", ["see_the_future"]);
    const top = [take(short, "attack"), take(short, "favor")];
    short.removed.push(...short.deck);
    short.deck = top;
    const looked = play(short, "ada", [see[0]!.id]);
    expect(projectPrivate(looked, "ada").peek?.map((card) => card.type)).toEqual(["attack", "favor"]);
  });

  it("a noped see the future reveals nothing", () => {
    const state = game();
    const ada = setHand(state, "ada", ["see_the_future"]);
    const bea = setHand(state, "bea", ["nope"]);
    let next = play(state, "ada", [ada[0]!.id], {}, 50);
    next = applyCommand(next, { type: "nope", playerId: "bea", cardId: bea[0]!.id, nowMs: 1, nopeWindowMs: 50 }, rng);
    next = applyCommand(next, { type: "resolve_nope", nowMs: 100 }, rng);
    expect(projectPrivate(next, "ada").peek).toBeNull();
  });

  it("rejects playing nope, defuse, a lone cat, or a kitten as a turn action", () => {
    const state = game();
    const nope = setHand(state, "ada", ["nope"]);
    expect(() => play(state, "ada", [nope[0]!.id])).toThrow(/Nope waits/);
    const defuse = setHand(state, "ada", ["defuse"]);
    expect(() => play(state, "ada", [defuse[0]!.id])).toThrow(/only played on an Exploding Kitten/);
    const cat = setHand(state, "ada", ["beard_cat"]);
    expect(() => play(state, "ada", [cat[0]!.id])).toThrow(/do nothing alone/);
    const kitten = setHand(state, "ada", ["exploding_kitten"]);
    expect(() => play(state, "ada", [kitten[0]!.id])).toThrow(/can't play/i);
  });
});

describe("combos", () => {
  it("a pair steals a random card and does not name it", () => {
    const state = game();
    const ada = setHand(state, "ada", ["cattermelon", "cattermelon"]);
    const bea = setHand(state, "bea", ["defuse", "attack", "skip"]);
    const zero = mulberry32(0);
    const next = applyCommand(
      state,
      { type: "play", playerId: "ada", cardIds: ada.map((card) => card.id), targetId: "bea", nowMs: 0, nopeWindowMs: 0 },
      () => 0,
    );
    expect(hand(next, "ada").map((card) => card.id)).toEqual([bea[0]!.id]);
    expect(hand(next, "bea").map((card) => card.id)).toEqual([bea[1]!.id, bea[2]!.id]);
    expect(next.log.at(-1)?.text).toBe("Ada stole a card from Bea.");
    expect(next.currentPlayerIndex).toBe(0);
    expectConserved(next);
    void zero;
  });

  it("three of a kind takes the named card, or nothing", () => {
    const state = game();
    const ada = setHand(state, "ada", ["hairy_potato_cat", "hairy_potato_cat", "hairy_potato_cat"]);
    setHand(state, "bea", ["defuse", "nope"]);
    const hit = play(state, "ada", ada.map((card) => card.id), { targetId: "bea", namedCard: "defuse" });
    expect(hand(hit, "ada").map((card) => card.type)).toEqual(["defuse"]);
    expect(hand(hit, "bea").map((card) => card.type)).toEqual(["nope"]);
    expect(hit.log.at(-1)?.text).toMatch(/handed Defuse/);

    const missState = game();
    const cats = setHand(missState, "ada", ["beard_cat", "beard_cat", "beard_cat"]);
    setHand(missState, "cy", ["skip"]);
    const miss = play(missState, "ada", cats.map((card) => card.id), { targetId: "cy", namedCard: "shuffle" });
    expect(hand(miss, "ada")).toHaveLength(0);
    expect(hand(miss, "cy").map((card) => card.type)).toEqual(["skip"]);
    expect(miss.log.at(-1)?.text).toMatch(/does not have Shuffle/);
  });

  it("rejects bad pairs, bad triples, self targets, and dead targets", () => {
    const state = game();
    const mixed = setHand(state, "ada", ["tacocat", "beard_cat"]);
    expect(() => play(state, "ada", mixed.map((card) => card.id), { targetId: "bea" })).toThrow(/matching cat/);
    const skips = setHand(state, "ada", ["skip", "skip"]);
    expect(() => play(state, "ada", skips.map((card) => card.id), { targetId: "bea" })).toThrow(/matching cat/);
    const cats = setHand(state, "ada", ["tacocat", "tacocat", "tacocat"]);
    expect(() => play(state, "ada", cats.map((card) => card.id), { targetId: "ada", namedCard: "skip" })).toThrow(/someone else/);
    expect(() => play(state, "ada", cats.map((card) => card.id), { targetId: "bea", namedCard: "exploding_kitten" })).toThrow(/holding an Exploding Kitten/);
    state.players[2]!.alive = false;
    expect(() => play(state, "ada", cats.map((card) => card.id), { targetId: "cy", namedCard: "skip" })).toThrow(/already out/);
  });

  it("five different cards take a chosen discard and cannot take a kitten", () => {
    const state = game();
    const ada = setHand(state, "ada", ["skip", "attack", "favor", "tacocat", "defuse"]);
    state.discard.push(take(state, "shuffle"), take(state, "exploding_kitten"));
    const pending = play(state, "ada", ada.map((card) => card.id));
    expect(pending.phase.type).toBe("pick_discard");
    if (pending.phase.type !== "pick_discard") return;
    expect(pending.phase.comboCards).toHaveLength(5);
    const shuffleId = pending.discard.find((card) => card.type === "shuffle")!.id;
    const kittenId = pending.discard.find((card) => card.type === "exploding_kitten")!.id;
    expect(() => applyCommand(pending, { type: "pick_discard", playerId: "bea", cardId: shuffleId }, rng)).toThrow(/Only the player/);
    expect(() => applyCommand(pending, { type: "pick_discard", playerId: "ada", cardId: kittenId }, rng)).toThrow(/can't take an Exploding Kitten/);
    const taken = applyCommand(pending, { type: "pick_discard", playerId: "ada", cardId: shuffleId }, rng);
    expect(hand(taken, "ada").map((card) => card.type)).toEqual(["shuffle"]);
    expect(taken.discard.some((card) => card.type === "exploding_kitten")).toBe(true);
    expect(taken.discard).toHaveLength(6);
    expect(taken.phase.type).toBe("play");
    expect(taken.currentPlayerIndex).toBe(0);
    expectConserved(taken);
  });

  it("fizzles the five-card combo when the discard has nothing legal", () => {
    const state = game();
    const ada = setHand(state, "ada", ["skip", "attack", "favor", "tacocat", "nope"]);
    state.discard.push(take(state, "exploding_kitten"));
    const next = play(state, "ada", ada.map((card) => card.id));
    expect(next.phase.type).toBe("play");
    expect(next.discard.filter((card) => card.type !== "exploding_kitten")).toHaveLength(5);
    expect(next.log.at(-1)?.text).toMatch(/nothing/);
    expect(hand(next, "ada")).toHaveLength(0);
  });

  it("a noped five-card combo bins the cards and takes nothing", () => {
    const state = game();
    const ada = setHand(state, "ada", ["skip", "attack", "favor", "tacocat", "shuffle"]);
    const bea = setHand(state, "bea", ["nope"]);
    state.discard.push(take(state, "defuse"));
    let next = play(state, "ada", ada.map((card) => card.id), {}, 40);
    next = applyCommand(next, { type: "nope", playerId: "bea", cardId: bea[0]!.id, nowMs: 1, nopeWindowMs: 40 }, rng);
    next = applyCommand(next, { type: "resolve_nope", nowMs: 50 }, rng);
    expect(next.phase.type).toBe("play");
    expect(hand(next, "ada")).toHaveLength(0);
    expect(next.discard.some((card) => card.type === "defuse")).toBe(true);
    expect(hand(next, "ada").some((card) => card.type === "defuse")).toBe(false);
  });
});

describe("hidden information", () => {
  it("public state has counts, the discard, and no deck order or hands", () => {
    const state = game();
    setHand(state, "ada", ["see_the_future", "defuse"]);
    setDeckTop(state, ["attack", "favor", "nope"]);
    const peeked = play(state, "ada", [idOf(hand(state, "ada"), "see_the_future")]);
    const pub = projectPublic(peeked);
    expect(pub).not.toHaveProperty("deck");
    expect(pub).not.toHaveProperty("peeks");
    expect(pub).not.toHaveProperty("removed");
    expect(pub.players[0]).not.toHaveProperty("hand");
    expect(pub.deckCount).toBe(peeked.deck.length);
    expect(pub.players.map((player) => player.handCount)).toEqual(peeked.players.map((player) => player.hand.length));

    const visible = new Set<string>();
    for (const card of pub.discard) visible.add(card.id);
    const serialized = JSON.stringify(pub);
    for (const card of peeked.deck) expect(serialized).not.toContain(`"${card.id}"`);
    for (const card of peeked.removed) expect(serialized).not.toContain(`"${card.id}"`);
    for (const player of peeked.players) {
      for (const card of player.hand) {
        if (!visible.has(card.id)) expect(serialized).not.toContain(`"${card.id}"`);
      }
    }
    expect(projectPrivate(peeked, "ada").hand.map((card) => card.id)).toEqual(hand(peeked, "ada").map((card) => card.id));
    expect(JSON.stringify(projectPrivate(peeked, "bea"))).not.toContain(`"${hand(peeked, "ada")[0]!.id}"`);
  });

  it("shows played cards during the nope window, but not the rest of the deck", () => {
    const state = game();
    const ada = setHand(state, "ada", ["attack", "defuse"]);
    const pending = play(state, "ada", [idOf(ada, "attack")], {}, 1_000);
    const pub = projectPublic(pending);
    expect(pub.phase.type).toBe("nope");
    if (pub.phase.type !== "nope") return;
    expect(pub.phase.cards.map((card) => card.type)).toEqual(["attack"]);
    expect(pub.phase.summary).toMatch(/Ada played Attack/);
    const serialized = JSON.stringify(pub);
    for (const card of pending.deck) expect(serialized).not.toContain(`"${card.id}"`);
    expect(serialized).not.toContain(`"${idOf(hand(pending, "ada"), "defuse")}"`);
  });

  it("a draw clears stale future knowledge", () => {
    const state = game();
    setDeckTop(state, ["attack", "favor", "nope", "skip"]);
    const ada = setHand(state, "ada", ["see_the_future"]);
    let next = play(state, "ada", [ada[0]!.id]);
    expect(projectPrivate(next, "ada").peek).toHaveLength(3);
    next = applyCommand(next, { type: "draw", playerId: "ada" }, rng);
    expect(projectPrivate(next, "ada").peek).toBeNull();
    expect(hand(next, "ada").some((card) => card.type === "attack")).toBe(true);
  });
});

describe("guard rails", () => {
  it("does not accept duplicate card ids or cards from another hand", () => {
    const state = game();
    const ada = setHand(state, "ada", ["skip", "attack"]);
    const bea = setHand(state, "bea", ["favor"]);
    expect(() => play(state, "ada", [ada[0]!.id, ada[0]!.id])).toThrow(/twice/);
    expect(() => play(state, "ada", [bea[0]!.id])).toThrow(/not in your hand/);
  });

  it("refuses to act in the middle of a favor or a discard pick", () => {
    const state = game();
    const ada = setHand(state, "ada", ["favor"]);
    setHand(state, "bea", ["skip"]);
    const asked = play(state, "ada", [ada[0]!.id], { targetId: "bea" });
    expect(() => applyCommand(asked, { type: "draw", playerId: "ada" }, rng)).toThrow(/Resolve the current action/);
  });
});

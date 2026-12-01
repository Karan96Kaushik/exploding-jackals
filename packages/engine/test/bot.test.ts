import { describe, expect, it } from "vitest";
import { chooseBotAction, COMPUTER_ID, COMPUTER_NAME, type BotOptions } from "../src/bot.ts";
import { applyCommand } from "../src/engine.ts";
import { mulberry32, type Rng } from "../src/rng.ts";
import { createGame } from "../src/setup.ts";
import type { Card, CardType, EngineCommand, GameState } from "../src/types.ts";

function options(rng: Rng, answerNope = false, nowMs = 1_000): BotOptions {
  return { nowMs, nopeWindowMs: 5_000, rng, answerNope };
}

function dealt(seed = 1): { state: GameState; rng: Rng } {
  const rng = mulberry32(seed);
  const state = createGame(
    [
      { id: "human", name: "Ada" },
      { id: COMPUTER_ID, name: COMPUTER_NAME },
    ],
    rng,
  );
  return { state, rng };
}

function pull(state: GameState, type: CardType): Card {
  const pools = [state.deck, state.discard, state.removed, ...state.players.map((player) => player.hand)];
  for (const pool of pools) {
    const index = pool.findIndex((card) => card.type === type);
    if (index >= 0) return pool.splice(index, 1)[0]!;
  }
  throw new Error(`Missing ${type}`);
}

function seat(state: GameState, playerId: string): void {
  state.currentPlayerIndex = state.players.findIndex((player) => player.id === playerId);
  state.phase = { type: "play" };
  state.turnsRemaining = 1;
  state.inAttackStack = false;
  state.peeks = {};
}

describe("computer priorities", () => {
  it("buries a kitten on the bottom and gives away a spare cat", () => {
    const { state } = dealt();
    const bot = state.players.find((player) => player.id === COMPUTER_ID)!;
    const defuse = pull(state, "defuse");
    const kitten = pull(state, "exploding_kitten");
    const cat = pull(state, "tacocat");
    bot.hand = [defuse, cat];
    state.phase = { type: "defuse", playerId: COMPUTER_ID, kitten };
    const buried = chooseBotAction(state, COMPUTER_ID, options(() => 0));
    expect(buried).toEqual({
      type: "defuse",
      playerId: COMPUTER_ID,
      defuseCardId: defuse.id,
      insertIndex: state.deck.length,
    });

    state.phase = { type: "favor", actorId: "human", targetId: COMPUTER_ID };
    const gift = chooseBotAction(state, COMPUTER_ID, options(() => 0));
    expect(gift).toEqual({ type: "give", playerId: COMPUTER_ID, cardId: cat.id });
  });

  it("skips a known kitten, draws a known safe card, and steals with a pair", () => {
    const { state } = dealt();
    const bot = state.players.find((player) => player.id === COMPUTER_ID)!;
    const human = state.players.find((player) => player.id === "human")!;
    seat(state, COMPUTER_ID);
    const skip = pull(state, "skip");
    const attack = pull(state, "attack");
    bot.hand = [skip, attack];
    state.peeks[COMPUTER_ID] = [{ id: "top-kitten", type: "exploding_kitten" }];
    expect(chooseBotAction(state, COMPUTER_ID, options(() => 0))?.type).toBe("play");
    expect((chooseBotAction(state, COMPUTER_ID, options(() => 0)) as { cardIds: string[] }).cardIds).toEqual([skip.id]);

    state.peeks[COMPUTER_ID] = [{ id: "top-safe", type: "favor" }];
    expect(chooseBotAction(state, COMPUTER_ID, options(() => 0))).toEqual({ type: "draw", playerId: COMPUTER_ID });

    state.peeks = {};
    const [first, second] = [pull(state, "tacocat"), pull(state, "tacocat")];
    bot.hand = [attack, first!, second!];
    human.hand.push(pull(state, "nope"));
    const steal = chooseBotAction(state, COMPUTER_ID, options(() => 0));
    expect(steal).toMatchObject({ type: "play", cardIds: [first!.id, second!.id], targetId: "human" });
  });

  it("looks ahead about half the time and otherwise attacks", () => {
    const { state } = dealt();
    const bot = state.players.find((player) => player.id === COMPUTER_ID)!;
    seat(state, COMPUTER_ID);
    const future = pull(state, "see_the_future");
    const attack = pull(state, "attack");
    bot.hand = [future, attack];
    const looked = chooseBotAction(state, COMPUTER_ID, options(() => 0));
    expect(looked).toMatchObject({ type: "play", cardIds: [future.id] });
    const swung = chooseBotAction(state, COMPUTER_ID, options(() => 0.9));
    expect(swung).toMatchObject({ type: "play", cardIds: [attack.id] });
  });

  it("nopes an attack and answers a nope that cancelled its own card", () => {
    const { state, rng } = dealt();
    const human = state.players.find((player) => player.id === "human")!;
    const bot = state.players.find((player) => player.id === COMPUTER_ID)!;
    seat(state, "human");
    const attack = pull(state, "attack");
    human.hand = [attack];
    const nope = pull(state, "nope");
    bot.hand = [nope];
    let next = applyCommand(
      state,
      { type: "play", playerId: "human", cardIds: [attack.id], nowMs: 1_000, nopeWindowMs: 5_000 },
      rng,
    );
    const answer = chooseBotAction(next, COMPUTER_ID, options(() => 0, true, 1_100));
    expect(answer).toMatchObject({ type: "nope", cardId: nope.id });
    expect(chooseBotAction(next, COMPUTER_ID, options(() => 0, false, 1_100))).toBeNull();

    next = applyCommand(next, answer as EngineCommand, rng);
    expect(chooseBotAction(next, COMPUTER_ID, options(() => 0, true, 1_200))).toMatchObject({
      type: "pass_nope",
      playerId: COMPUTER_ID,
    });

    seat(next, COMPUTER_ID);
    const skip = pull(next, "skip");
    next.players.find((player) => player.id === COMPUTER_ID)!.hand = [skip];
    next = applyCommand(
      next,
      { type: "play", playerId: COMPUTER_ID, cardIds: [skip.id], nowMs: 2_000, nopeWindowMs: 5_000 },
      rng,
    );
    const counter = pull(next, "nope");
    next.players.find((player) => player.id === "human")!.hand.push(counter);
    next = applyCommand(
      next,
      { type: "nope", playerId: "human", cardId: counter.id, nowMs: 2_100, nopeWindowMs: 5_000 },
      rng,
    );
    const reply = pull(next, "nope");
    next.players.find((player) => player.id === COMPUTER_ID)!.hand.push(reply);
    expect(chooseBotAction(next, COMPUTER_ID, options(() => 0, true, 2_200))).toMatchObject({
      type: "nope",
      playerId: COMPUTER_ID,
      cardId: reply.id,
    });
  });

  it("plays legal turns until somebody wins", () => {
    for (const seed of [1, 2, 3, 9, 11]) {
      const rng = mulberry32(seed);
      let state = createGame(
        [
          { id: "human", name: "Ada" },
          { id: COMPUTER_ID, name: COMPUTER_NAME },
        ],
        rng,
      );
      let now = 1_000_000;
      for (let step = 0; step < 600 && state.phase.type !== "game_over"; step += 1) {
        const command = scripted(state, rng, now);
        if (!command) throw new Error(`seed ${seed} stuck on ${state.phase.type} after ${state.log.at(-1)?.text}`);
        if (command.type === "resolve_nope" && state.phase.type === "nope") command.nowMs = state.phase.deadlineMs;
        state = applyCommand(state, command, rng);
        now += 10;
      }
      expect(state.phase.type, `seed ${seed}`).toBe("game_over");
      expect(state.log.length).toBeGreaterThan(2);
    }
  });
});

function scripted(state: GameState, rng: Rng, now: number): EngineCommand | null {
  const current = state.players[state.currentPlayerIndex];
  if (state.phase.type === "play") {
    if (current?.id === COMPUTER_ID) return chooseBotAction(state, COMPUTER_ID, options(rng, false, now));
    return { type: "draw", playerId: "human" };
  }
  if (state.phase.type === "nope") {
    return (
      chooseBotAction(state, COMPUTER_ID, options(rng, true, now)) ?? { type: "resolve_nope", nowMs: state.phase.deadlineMs }
    );
  }
  if (state.phase.type === "defuse") {
    if (state.phase.playerId === COMPUTER_ID) return chooseBotAction(state, COMPUTER_ID, options(rng, false, now));
    const human = state.players.find((player) => player.id === "human")!;
    const defuse = human.hand.find((card) => card.type === "defuse");
    if (!defuse) return { type: "decline_defuse", playerId: "human" };
    return { type: "defuse", playerId: "human", defuseCardId: defuse.id, insertIndex: 0 };
  }
  if (state.phase.type === "favor") {
    if (state.phase.targetId === COMPUTER_ID) return chooseBotAction(state, COMPUTER_ID, options(rng, false, now));
    const human = state.players.find((player) => player.id === "human")!;
    const card = human.hand[0];
    if (!card) return null;
    return { type: "give", playerId: "human", cardId: card.id };
  }
  if (state.phase.type === "pick_discard") {
    if (state.phase.playerId === COMPUTER_ID) return chooseBotAction(state, COMPUTER_ID, options(rng, false, now));
    const card = state.discard.find((entry) => entry.type !== "exploding_kitten");
    if (!card) return null;
    return { type: "pick_discard", playerId: "human", cardId: card.id };
  }
  return null;
}

import { cardName, describeSelection } from "./catalog.ts";
import { pushLog } from "./setup.ts";
import { shuffle, type Rng } from "./rng.ts";
import {
  RuleError,
  type Card,
  type EngineCommand,
  type GameState,
  type PendingAction,
  type PlayerState,
} from "./types.ts";

/**
 * Rules notes baked into this machine, in our own words:
 * - A normal Attack gives the next player 2 turns and ends yours with no draw.
 * - If you are already on turns forced by Attack, playing Attack passes every
 *   turn you still owe, plus 2. Immediate re-attacks run 2, then 4, then 6.
 *   An Attack on the last of those turns passes that 1 remaining turn plus 2.
 * - Skip ends only the current turn. Two Skips end both turns of an Attack.
 * - Drawing an Exploding Kitten and defusing it finishes that one turn.
 *   Extra Attack turns, if any, still have to be taken.
 * - Dying cancels any turns you still owed.
 * - Nope can stop any played card or combo, including another Nope, and cannot
 *   stop an Exploding Kitten or a Defuse. An odd Nope count cancels the action.
 *   Noped cards are discarded.
 * - Cat pairs steal a random card. Three matching cats name a card. Five cards
 *   with different names let you take one card from the discard pile.
 * - The player who drew a kitten chooses the reinsertion index. 0 is the top.
 */
export function applyCommand(state: GameState, command: EngineCommand, rng: Rng): GameState {
  if (command.type === "resolve_nope") {
    if (state.phase.type !== "nope") return state;
    if (command.nowMs < state.phase.deadlineMs) return state;
  }

  const next = structuredClone(state);
  switch (command.type) {
    case "play":
      playCards(next, command, rng);
      break;
    case "draw":
      drawCard(next, command.playerId);
      break;
    case "nope":
      playNope(next, command);
      break;
    case "pass_nope":
      passNope(next, command, rng);
      break;
    case "resolve_nope":
      resolvePending(next, rng);
      break;
    case "give":
      giveFavor(next, command.playerId, command.cardId);
      break;
    case "defuse":
      defuseKitten(next, command.playerId, command.defuseCardId, command.insertIndex);
      break;
    case "decline_defuse":
      declineDefuse(next, command.playerId);
      break;
    case "pick_discard":
      pickFromDiscard(next, command.playerId, command.cardId);
      break;
    default: {
      const unreachable: never = command;
      throw new RuleError(`Unknown command: ${JSON.stringify(unreachable)}`);
    }
  }
  return next;
}

function playCards(state: GameState, command: Extract<EngineCommand, { type: "play" }>, rng: Rng): void {
  assertPlayPhase(state, command.playerId);
  const player = mustPlayer(state, command.playerId);
  const cards = takeCards(player, command.cardIds);
  const reading = describeSelection(cards.map((card) => card.type));
  if (!reading.valid) throw new RuleError(reading.label);

  let pending: PendingAction;
  if (cards.length === 1) {
    const card = cards[0]!;
    if (card.type === "favor") {
      const target = livingTarget(state, command.playerId, command.targetId);
      pending = { kind: "favor", actorId: player.id, targetId: target.id, cards };
    } else if (card.type === "attack" || card.type === "skip" || card.type === "shuffle" || card.type === "see_the_future") {
      pending = { kind: card.type, actorId: player.id, cards };
    } else {
      throw new RuleError(reading.label);
    }
  } else if (cards.length === 2) {
    const target = livingTarget(state, command.playerId, command.targetId);
    pending = { kind: "steal", actorId: player.id, targetId: target.id, cards };
  } else if (cards.length === 3) {
    const target = livingTarget(state, command.playerId, command.targetId);
    if (!command.namedCard) throw new RuleError("Name the card you want.");
    if (command.namedCard === "exploding_kitten") {
      throw new RuleError("Nobody is holding an Exploding Kitten.");
    }
    pending = {
      kind: "demand",
      actorId: player.id,
      targetId: target.id,
      namedCard: command.namedCard,
      cards,
    };
  } else if (cards.length === 5) {
    pending = { kind: "take_discard", actorId: player.id, cards };
  } else {
    throw new RuleError(reading.label);
  }

  beginPending(state, pending, command.nowMs, command.nopeWindowMs, rng);
}

function drawCard(state: GameState, playerId: string): void {
  assertPlayPhase(state, playerId);
  const player = mustPlayer(state, playerId);
  const card = state.deck.shift();
  if (!card) throw new RuleError("The draw pile is empty.");
  invalidatePeeks(state);

  if (card.type === "exploding_kitten") {
    pushLog(state, `${player.name} drew an Exploding Kitten!`);
    if (player.hand.some((held) => held.type === "defuse")) {
      state.phase = { type: "defuse", playerId: player.id, kitten: card };
      return;
    }
    eliminate(state, player.id, card);
    return;
  }

  player.hand.push(card);
  pushLog(state, `${player.name} drew a card.`);
  finishOneTurn(state);
}

function playNope(state: GameState, command: Extract<EngineCommand, { type: "nope" }>): void {
  if (state.phase.type !== "nope") throw new RuleError("Nothing to Nope right now.");
  if (command.nowMs >= state.phase.deadlineMs) throw new RuleError("The Nope window already closed.");
  const player = mustPlayer(state, command.playerId);
  if (!player.alive) throw new RuleError("You are out of the game.");
  const index = player.hand.findIndex((card) => card.id === command.cardId);
  if (index < 0) throw new RuleError("That card is not in your hand.");
  const card = player.hand[index]!;
  if (card.type !== "nope") throw new RuleError("Only a Nope can be played right now.");
  player.hand.splice(index, 1);
  state.phase.nopes.push({ playerId: player.id, card });
  state.phase.passedIds = [];
  state.phase.deadlineMs = command.nowMs + command.nopeWindowMs;
  pushLog(state, `${player.name} played Nope.`);
}

function passNope(state: GameState, command: Extract<EngineCommand, { type: "pass_nope" }>, rng: Rng): void {
  if (state.phase.type !== "nope") return;
  if (command.nowMs >= state.phase.deadlineMs) return;
  const player = mustPlayer(state, command.playerId);
  if (!player.alive) throw new RuleError("You are out of the game.");
  const passed = state.phase.passedIds ?? [];
  state.phase.passedIds = passed;
  if (!passed.includes(player.id)) passed.push(player.id);
  const alive = state.players.filter((candidate) => candidate.alive).map((candidate) => candidate.id);
  if (alive.every((id) => passed.includes(id))) {
    state.phase.deadlineMs = command.nowMs;
    resolvePending(state, rng);
  }
}

function giveFavor(state: GameState, playerId: string, cardId: string): void {
  if (state.phase.type !== "favor") throw new RuleError("Nobody is owed a Favor.");
  if (state.phase.targetId !== playerId) throw new RuleError("You don't choose the Favor card.");
  const giver = mustPlayer(state, playerId);
  const receiver = mustPlayer(state, state.phase.actorId);
  const index = giver.hand.findIndex((card) => card.id === cardId);
  if (index < 0) throw new RuleError("That card is not in your hand.");
  const [card] = giver.hand.splice(index, 1);
  receiver.hand.push(card!);
  pushLog(state, `${giver.name} gave a card to ${receiver.name}.`);
  state.phase = { type: "play" };
}

function defuseKitten(state: GameState, playerId: string, defuseCardId: string, insertIndex: number): void {
  if (state.phase.type !== "defuse") throw new RuleError("You are not defusing a kitten.");
  if (state.phase.playerId !== playerId) throw new RuleError("It is not your kitten.");
  const player = mustPlayer(state, playerId);
  const index = player.hand.findIndex((card) => card.id === defuseCardId);
  if (index < 0) throw new RuleError("That card is not in your hand.");
  const defuse = player.hand[index]!;
  if (defuse.type !== "defuse") throw new RuleError("Play a Defuse to survive.");
  if (!Number.isInteger(insertIndex) || insertIndex < 0 || insertIndex > state.deck.length) {
    throw new RuleError("Put the kitten somewhere in the deck.");
  }
  player.hand.splice(index, 1);
  state.discard.push(defuse);
  state.deck.splice(insertIndex, 0, state.phase.kitten);
  invalidatePeeks(state);
  pushLog(state, `${player.name} defused it and hid the kitten back in the deck.`);
  finishOneTurn(state);
}

function declineDefuse(state: GameState, playerId: string): void {
  if (state.phase.type !== "defuse") throw new RuleError("You are not defusing a kitten.");
  if (state.phase.playerId !== playerId) throw new RuleError("It is not your kitten.");
  const kitten = state.phase.kitten;
  eliminate(state, playerId, kitten);
}

function pickFromDiscard(state: GameState, playerId: string, cardId: string): void {
  if (state.phase.type !== "pick_discard") throw new RuleError("You are not taking a discard.");
  if (state.phase.playerId !== playerId) throw new RuleError("Only the player who played the combo can take a card.");
  const player = mustPlayer(state, playerId);
  const index = state.discard.findIndex((card) => card.id === cardId);
  if (index < 0) throw new RuleError("That card is not in the discard pile.");
  const card = state.discard[index]!;
  if (card.type === "exploding_kitten") throw new RuleError("You can't take an Exploding Kitten from the discard.");
  state.discard.splice(index, 1);
  player.hand.push(card);
  state.discard.push(...state.phase.comboCards);
  pushLog(state, `${player.name} took ${cardName(card.type)} from the discard pile.`);
  state.phase = { type: "play" };
}

function beginPending(state: GameState, pending: PendingAction, nowMs: number, windowMs: number, rng: Rng): void {
  state.phase = {
    type: "nope",
    pending,
    nopes: [],
    passedIds: [],
    deadlineMs: nowMs + Math.max(0, windowMs),
  };
  pushLog(state, describePending(state, pending));
  if (windowMs <= 0 || nowMs >= state.phase.deadlineMs) resolvePending(state, rng);
}

function resolvePending(state: GameState, rng: Rng): void {
  if (state.phase.type !== "nope") return;
  const { pending, nopes } = state.phase;
  const cancelled = nopes.length % 2 === 1;
  state.discard.push(...pending.cards, ...nopes.map((entry) => entry.card));
  state.phase = { type: "play" };

  if (cancelled) {
    pushLog(state, "Nope. The action never happens.");
    return;
  }
  if (nopes.length > 0) pushLog(state, "The Nopes cancel out. The action stands.");

  switch (pending.kind) {
    case "skip":
      applySkip(state, pending.actorId);
      break;
    case "attack":
      applyAttack(state, pending.actorId);
      break;
    case "shuffle":
      state.deck = shuffle(state.deck, rng);
      invalidatePeeks(state);
      pushLog(state, `${nameOf(state, pending.actorId)} shuffled the deck.`);
      break;
    case "see_the_future": {
      const peek = state.deck.slice(0, 3).map((card) => ({ ...card }));
      state.peeks[pending.actorId] = peek;
      const count = peek.length;
      pushLog(
        state,
        `${nameOf(state, pending.actorId)} privately looked at the top ${count} ${count === 1 ? "card" : "cards"}.`,
      );
      break;
    }
    case "favor":
      applyFavor(state, pending);
      break;
    case "steal":
      applySteal(state, pending, rng);
      break;
    case "demand":
      applyDemand(state, pending);
      break;
    case "take_discard":
      applyTakeDiscard(state, pending);
      break;
    default: {
      const unreachable: never = pending.kind;
      throw new RuleError(`Unknown pending action: ${String(unreachable)}`);
    }
  }
}

function applySkip(state: GameState, actorId: string): void {
  const actor = mustPlayer(state, actorId);
  state.turnsRemaining -= 1;
  if (state.turnsRemaining > 0) {
    pushLog(state, `${actor.name} skipped a turn. ${turnsPhrase(state.turnsRemaining)} still owed.`);
    state.phase = { type: "play" };
    return;
  }
  pushLog(state, `${actor.name} skipped and the turn passes.`);
  passToNext(state);
}

function applyAttack(state: GameState, actorId: string): void {
  const actor = mustPlayer(state, actorId);
  const nextTurns = state.inAttackStack ? state.turnsRemaining + 2 : 2;
  const nextIndex = nextAliveIndex(state, state.currentPlayerIndex);
  state.currentPlayerIndex = nextIndex;
  state.turnsRemaining = nextTurns;
  state.inAttackStack = true;
  state.phase = { type: "play" };
  const victim = state.players[nextIndex]!;
  pushLog(state, `${actor.name} is done. ${victim.name} must take ${nextTurns} turns.`);
}

function applyFavor(state: GameState, pending: PendingAction): void {
  const target = mustPlayer(state, pending.targetId!);
  const actor = mustPlayer(state, pending.actorId);
  if (target.hand.length === 0) {
    pushLog(state, `${target.name} has no cards to give ${actor.name}.`);
    state.phase = { type: "play" };
    return;
  }
  state.phase = { type: "favor", actorId: actor.id, targetId: target.id };
  pushLog(state, `${target.name} has to give ${actor.name} a card.`);
}

function applySteal(state: GameState, pending: PendingAction, rng: Rng): void {
  const target = mustPlayer(state, pending.targetId!);
  const actor = mustPlayer(state, pending.actorId);
  if (target.hand.length === 0) {
    pushLog(state, `${target.name} had nothing for ${actor.name} to steal.`);
    return;
  }
  const index = Math.floor(rng() * target.hand.length);
  const [card] = target.hand.splice(index, 1);
  actor.hand.push(card!);
  pushLog(state, `${actor.name} stole a card from ${target.name}.`);
}

function applyDemand(state: GameState, pending: PendingAction): void {
  const target = mustPlayer(state, pending.targetId!);
  const actor = mustPlayer(state, pending.actorId);
  const named = pending.namedCard!;
  const index = target.hand.findIndex((card) => card.type === named);
  if (index < 0) {
    pushLog(state, `${target.name} does not have ${cardName(named)}.`);
    return;
  }
  const [card] = target.hand.splice(index, 1);
  actor.hand.push(card!);
  pushLog(state, `${target.name} handed ${cardName(named)} to ${actor.name}.`);
}

function applyTakeDiscard(state: GameState, pending: PendingAction): void {
  // The combo was dropped on the discard so a Nope could still bin it.
  // Pull those five back out: the player takes from what was already there.
  const comboIds = new Set(pending.cards.map((card) => card.id));
  const comboCards: Card[] = [];
  state.discard = state.discard.filter((card) => {
    if (!comboIds.has(card.id)) return true;
    comboCards.push(card);
    return false;
  });
  const actor = mustPlayer(state, pending.actorId);
  const canTake = state.discard.some((card) => card.type !== "exploding_kitten");
  if (!canTake) {
    state.discard.push(...comboCards);
    pushLog(state, `The discard pile had nothing ${actor.name} could take.`);
    state.phase = { type: "play" };
    return;
  }
  state.phase = { type: "pick_discard", playerId: actor.id, comboCards };
  pushLog(state, `${actor.name} may take a card from the discard pile.`);
}

function eliminate(state: GameState, playerId: string, kitten: Card): void {
  const player = mustPlayer(state, playerId);
  player.alive = false;
  state.discard.push(...player.hand, kitten);
  player.hand = [];
  delete state.peeks[playerId];
  pushLog(state, `${player.name} exploded and is out.`);

  const alive = state.players.filter((candidate) => candidate.alive);
  if (alive.length <= 1) {
    const winner = alive[0];
    state.turnsRemaining = 0;
    state.inAttackStack = false;
    state.phase = { type: "game_over", winnerId: winner?.id ?? playerId };
    if (winner) pushLog(state, `${winner.name} wins.`);
    return;
  }

  if (!state.players[state.currentPlayerIndex]?.alive) {
    state.currentPlayerIndex = nextAliveIndex(state, state.currentPlayerIndex);
  }
  state.turnsRemaining = 1;
  state.inAttackStack = false;
  state.phase = { type: "play" };
}

function finishOneTurn(state: GameState): void {
  state.turnsRemaining -= 1;
  if (state.turnsRemaining > 0 && state.players[state.currentPlayerIndex]?.alive) {
    state.phase = { type: "play" };
    return;
  }
  passToNext(state);
}

function passToNext(state: GameState): void {
  state.currentPlayerIndex = nextAliveIndex(state, state.currentPlayerIndex);
  state.turnsRemaining = 1;
  state.inAttackStack = false;
  state.phase = { type: "play" };
}

function nextAliveIndex(state: GameState, fromIndex: number): number {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const index = (fromIndex + step) % count;
    if (state.players[index]?.alive) return index;
  }
  return fromIndex;
}

function assertPlayPhase(state: GameState, playerId: string): void {
  if (state.phase.type === "game_over") throw new RuleError("The game is over.");
  if (state.phase.type !== "play") throw new RuleError("Resolve the current action first.");
  const current = state.players[state.currentPlayerIndex];
  if (!current || current.id !== playerId) throw new RuleError("It is not your turn.");
  if (!current.alive) throw new RuleError("You are out of the game.");
}

function livingTarget(state: GameState, actorId: string, targetId: string | undefined): PlayerState {
  if (!targetId) throw new RuleError("Choose a player.");
  if (targetId === actorId) throw new RuleError("Choose someone else.");
  const target = state.players.find((player) => player.id === targetId);
  if (!target) throw new RuleError("That player is not in this game.");
  if (!target.alive) throw new RuleError(`${target.name} is already out.`);
  return target;
}

function takeCards(player: PlayerState, cardIds: string[]): Card[] {
  if (cardIds.length === 0) throw new RuleError("Choose at least one card.");
  if (new Set(cardIds).size !== cardIds.length) throw new RuleError("You listed the same card twice.");
  const cards: Card[] = [];
  for (const cardId of cardIds) {
    const index = player.hand.findIndex((card) => card.id === cardId);
    if (index < 0) throw new RuleError("That card is not in your hand.");
    const [card] = player.hand.splice(index, 1);
    cards.push(card!);
  }
  return cards;
}

function mustPlayer(state: GameState, playerId: string): PlayerState {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (!player) throw new RuleError("That player is not in this game.");
  return player;
}

function nameOf(state: GameState, playerId: string): string {
  return mustPlayer(state, playerId).name;
}

function invalidatePeeks(state: GameState): void {
  state.peeks = {};
}

function turnsPhrase(count: number): string {
  return count === 1 ? "1 turn" : `${count} turns`;
}

function describePending(state: GameState, pending: PendingAction): string {
  const actor = nameOf(state, pending.actorId);
  const target = pending.targetId ? nameOf(state, pending.targetId) : "";
  switch (pending.kind) {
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
      return `${actor} played a pair of ${cardName(pending.cards[0]!.type)} to steal from ${target}.`;
    case "demand":
      return `${actor} played three ${cardName(pending.cards[0]!.type)} and asked ${target} for ${cardName(pending.namedCard!)}.`;
    case "take_discard":
      return `${actor} played five different cards.`;
    default: {
      const unreachable: never = pending.kind;
      return String(unreachable);
    }
  }
}

export function playerIsCurrent(state: GameState, playerId: string): boolean {
  return state.players[state.currentPlayerIndex]?.id === playerId;
}

export function livingPlayers(state: GameState): PlayerState[] {
  return state.players.filter((player) => player.alive);
}

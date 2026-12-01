import {
  applyCommand,
  CARD_TYPES,
  createGame,
  projectPrivate,
  projectPublic,
  RuleError,
  type CardType,
  type EngineCommand,
  type GameState,
  type Rng,
} from "@jackals/engine";
import { arrangeDemo } from "./demo.ts";
import { HttpError } from "./errors.ts";
import type { PlayerView, RoomRecord, Store, User } from "./model.ts";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface ClientAction {
  type: "play" | "draw" | "nope" | "pass_nope" | "resolve" | "give" | "defuse" | "decline_defuse" | "pick_discard";
  cardIds?: string[];
  cardId?: string;
  targetId?: string;
  namedCard?: string;
  insertIndex?: number;
}

export interface ServiceOptions {
  now: () => number;
  rng: Rng;
  nopeWindowMs: number;
  allowDevAuth: boolean;
}

export class GameService {
  constructor(
    private readonly store: Store,
    private readonly options: ServiceOptions,
  ) {}

  async devLogin(displayName: string): Promise<{ token: string; user: User }> {
    this.assertDev();
    return this.store.createDevUser(displayName);
  }

  async rename(user: User, displayName: string): Promise<User> {
    await this.store.updateDisplayName(user.id, displayName);
    for (const code of await this.store.lobbyCodesFor(user.id)) {
      await this.mutate(code, (room) => {
        for (const seat of room.seats) {
          if (seat.userId === user.id) seat.displayName = displayName;
        }
      });
    }
    return { ...user, displayName };
  }

  async createRoom(user: User): Promise<PlayerView> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const room: RoomRecord = {
        id: crypto.randomUUID(),
        code: this.makeCode(),
        hostId: user.id,
        status: "lobby",
        version: 1,
        seats: [{ userId: user.id, displayName: user.displayName, seat: 0 }],
        game: null,
      };
      try {
        await this.store.insertRoom(room);
        return this.present(room, user);
      } catch (error) {
        if (isRoomCodeConflict(error)) continue;
        const message = publicInsertError(error);
        console.error("createRoom failed:", message);
        throw new HttpError(500, message);
      }
    }
    console.error("createRoom failed: room code conflict");
    throw new HttpError(500, "Could not deal a room code. Try again.");
  }

  async join(user: User, rawCode: string): Promise<PlayerView> {
    const room = await this.mutate(normalizeCode(rawCode), (draft) => {
      const already = draft.seats.find((seat) => seat.userId === user.id);
      if (already) {
        already.displayName = user.displayName;
        return;
      }
      if (draft.status !== "lobby") throw new HttpError(400, "That game has already started.");
      if (draft.seats.length >= 5) throw new HttpError(400, "This room is full (5 players).");
      draft.seats.push({ userId: user.id, displayName: user.displayName, seat: draft.seats.length });
    });
    return this.present(room, user);
  }

  async leave(user: User, rawCode: string): Promise<{ deleted: boolean }> {
    const code = normalizeCode(rawCode);
    const existing = await this.requireRoom(code);
    if (!existing.seats.some((seat) => seat.userId === user.id)) throw new HttpError(404, "Room not found.");
    if (existing.status !== "lobby") throw new HttpError(400, "You can't leave after the cards are dealt.");
    if (existing.seats.length === 1) {
      await this.store.deleteRoom(existing.id);
      return { deleted: true };
    }
    await this.mutate(code, (draft) => {
      draft.seats = draft.seats.filter((seat) => seat.userId !== user.id);
      draft.seats.forEach((seat, index) => {
        seat.seat = index;
      });
      if (draft.hostId === user.id) draft.hostId = draft.seats[0]!.userId;
    });
    return { deleted: false };
  }

  async getView(user: User, rawCode: string): Promise<PlayerView> {
    const code = normalizeCode(rawCode);
    const room = await this.requireRoom(code);
    const phase = room.game?.state.phase;
    if (phase?.type === "nope" && this.options.now() >= phase.deadlineMs) {
      return this.act(user, code, { type: "resolve" });
    }
    return this.present(room, user);
  }

  async start(user: User, rawCode: string): Promise<PlayerView> {
    const room = await this.mutate(normalizeCode(rawCode), (draft) => {
      this.assertMember(draft, user.id);
      this.assertHost(draft, user.id);
      if (draft.status !== "lobby" || draft.game) throw new HttpError(400, "This room already has a game going.");
      if (draft.seats.length < 2) throw new HttpError(400, "Wait for at least one more player.");
      draft.status = "playing";
      draft.game = {
        id: crypto.randomUUID(),
        version: 1,
        state: createGame(
          draft.seats.map((seat) => ({ id: seat.userId, name: seat.displayName })),
          this.options.rng,
        ),
      };
    });
    return this.present(room, user);
  }

  async act(user: User, rawCode: string, action: ClientAction): Promise<PlayerView> {
    const now = this.options.now();
    const room = await this.mutate(normalizeCode(rawCode), (draft) => {
      this.assertMember(draft, user.id);
      if (!draft.game || draft.status === "lobby") throw new HttpError(400, "The game hasn't started.");
      if (draft.game.state.phase.type === "game_over") throw new HttpError(400, "The game is over.");
      let state = sweep(draft.game.state, now, this.options.rng);
      if (action.type !== "resolve") {
        state = run(state, toCommand(user.id, action, now, this.options.nopeWindowMs), this.options.rng);
      }
      draft.game.state = state;
      if (state.phase.type === "game_over") draft.status = "finished";
    });
    return this.present(room, user);
  }

  async rematch(user: User, rawCode: string): Promise<PlayerView> {
    const room = await this.mutate(normalizeCode(rawCode), (draft) => {
      this.assertMember(draft, user.id);
      this.assertHost(draft, user.id);
      if (draft.status !== "finished") throw new HttpError(400, "Finish this game before a rematch.");
      if (draft.seats.length < 2) throw new HttpError(400, "You need two players for a rematch.");
      draft.status = "playing";
      draft.game = {
        id: crypto.randomUUID(),
        version: 1,
        state: createGame(
          draft.seats.map((seat) => ({ id: seat.userId, name: seat.displayName })),
          this.options.rng,
        ),
      };
    });
    return this.present(room, user);
  }

  async returnToLobby(user: User, rawCode: string): Promise<PlayerView> {
    const room = await this.mutate(normalizeCode(rawCode), (draft) => {
      this.assertMember(draft, user.id);
      this.assertHost(draft, user.id);
      if (draft.status === "playing") throw new HttpError(400, "The game is still going.");
      draft.status = "lobby";
      draft.game = null;
    });
    return this.present(room, user);
  }

  async seed(mode: "lobby" | "game"): Promise<{ code: string; seats: { userId: string; displayName: string; token: string }[] }> {
    this.assertDev();
    const names = ["Ada", "Bea", "Cy"];
    const seated: { user: User; token: string }[] = [];
    for (const name of names) seated.push(await this.store.createDevUser(name));
    const host = seated[0]!;
    let view = await this.createRoom(host.user);
    for (const player of seated.slice(1)) view = await this.join(player.user, view.room.code);
    if (mode === "game") {
      await this.start(host.user, view.room.code);
      await this.mutate(view.room.code, (draft) => {
        if (!draft.game) throw new HttpError(500, "Demo game was not dealt.");
        draft.game.state = arrangeDemo(draft.game.state, this.options.rng, this.options.now());
        draft.status = "playing";
      });
    }
    return {
      code: view.room.code,
      seats: seated.map(({ user, token }) => ({ userId: user.id, displayName: user.displayName, token })),
    };
  }

  private async mutate(code: string, change: (room: RoomRecord) => void): Promise<RoomRecord> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const room = await this.requireRoom(code);
      const draft = structuredClone(room);
      change(draft);
      if (JSON.stringify(draft) === JSON.stringify(room)) return room;
      draft.version = room.version + 1;
      if (draft.game) {
        if (!room.game || room.game.id !== draft.game.id) draft.game.version = 1;
        else draft.game.version = room.game.version + 1;
      }
      if (await this.store.commitRoom(draft, room.version)) return draft;
    }
    throw new HttpError(409, "Someone else moved first. Try that again.");
  }

  private present(room: RoomRecord, user: User): PlayerView {
    this.assertMember(room, user.id);
    return {
      you: { id: user.id, displayName: user.displayName },
      room: {
        id: room.id,
        code: room.code,
        status: room.status,
        hostId: room.hostId,
        version: room.version,
        seats: room.seats.map((seat) => ({ ...seat })),
      },
      game: room.game
        ? {
            public: projectPublic(room.game.state),
            private: projectPrivate(room.game.state, user.id),
          }
        : null,
      serverNow: this.options.now(),
    };
  }

  private async requireRoom(code: string): Promise<RoomRecord> {
    const room = await this.store.loadRoom(code);
    if (!room) throw new HttpError(404, "No room with that code.");
    return room;
  }

  private assertMember(room: RoomRecord, userId: string): void {
    if (!room.seats.some((seat) => seat.userId === userId)) throw new HttpError(404, "Room not found.");
  }

  private assertHost(room: RoomRecord, userId: string): void {
    if (room.hostId !== userId) throw new HttpError(403, "Only the host can do that.");
  }

  private assertDev(): void {
    if (!this.options.allowDevAuth) throw new HttpError(404, "Not found.");
  }

  private makeCode(): string {
    let code = "";
    for (let i = 0; i < 4; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    return code;
  }
}

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function cleanName(input: string): string {
  const name = input.replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 20) {
    throw new HttpError(400, "Use a display name between 1 and 20 characters.");
  }
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u.test(name)) {
    throw new HttpError(400, "That display name has characters we can't put on a card.");
  }
  return name;
}

function isRoomCodeConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  if (message === "That room code is taken.") return true;
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  if (/rooms_code_key/.test(message) || /Key \(code\)=/.test(message)) return true;
  return code === "23505" && /duplicate key value violates unique constraint/.test(message) && /code/i.test(message);
}

function publicInsertError(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  const redacted = raw
    .replace(/bearer\s+\S+/gi, "bearer [redacted]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/\b(sb_secret|sb_publishable|service_role)_[A-Za-z0-9._-]+\b/gi, "[redacted]");
  const message = redacted.replace(/\s+/g, " ").trim();
  if (!message) return "Could not open a room.";
  return message.length > 400 ? `${message.slice(0, 400)}…` : message;
}

function sweep(state: GameState, now: number, rng: Rng): GameState {
  return run(state, { type: "resolve_nope", nowMs: now }, rng);
}

function run(state: GameState, command: EngineCommand, rng: Rng): GameState {
  try {
    return applyCommand(state, command, rng);
  } catch (error) {
    if (error instanceof RuleError) throw new HttpError(400, error.message);
    throw error;
  }
}

function toCommand(userId: string, action: ClientAction, now: number, nopeWindowMs: number): EngineCommand {
  switch (action.type) {
    case "play":
      if (!action.cardIds?.length) throw new HttpError(400, "Choose cards to play.");
      return {
        type: "play",
        playerId: userId,
        cardIds: action.cardIds,
        targetId: action.targetId,
        namedCard: asCardType(action.namedCard),
        nowMs: now,
        nopeWindowMs,
      };
    case "draw":
      return { type: "draw", playerId: userId };
    case "nope":
      if (!action.cardId) throw new HttpError(400, "Choose a Nope.");
      return { type: "nope", playerId: userId, cardId: action.cardId, nowMs: now, nopeWindowMs };
    case "pass_nope":
      return { type: "pass_nope", playerId: userId, nowMs: now };
    case "give":
      if (!action.cardId) throw new HttpError(400, "Choose a card to give.");
      return { type: "give", playerId: userId, cardId: action.cardId };
    case "defuse":
      if (!action.cardId || action.insertIndex === undefined) {
        throw new HttpError(400, "Choose a Defuse and where the kitten goes.");
      }
      return { type: "defuse", playerId: userId, defuseCardId: action.cardId, insertIndex: action.insertIndex };
    case "decline_defuse":
      return { type: "decline_defuse", playerId: userId };
    case "pick_discard":
      if (!action.cardId) throw new HttpError(400, "Choose a card from the discard pile.");
      return { type: "pick_discard", playerId: userId, cardId: action.cardId };
    case "resolve":
      return { type: "resolve_nope", nowMs: now };
    default: {
      const unreachable: never = action.type;
      throw new HttpError(400, `Unknown action: ${String(unreachable)}`);
    }
  }
}

function asCardType(value: string | undefined): CardType | undefined {
  if (!value) return undefined;
  if ((CARD_TYPES as readonly string[]).includes(value)) return value as CardType;
  throw new HttpError(400, "That is not a card in this deck.");
}

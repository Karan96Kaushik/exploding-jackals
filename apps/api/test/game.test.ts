import { DECK_RECIPE, FULL_DECK_SIZE, mulberry32, type Card, type CardType, type GameState } from "@jackals/engine";
import { describe, expect, it, vi } from "vitest";
import { loadEnv, readEnv } from "../src/env.ts";

type SsmCall = { Name?: string; WithDecryption?: boolean };

vi.mock("@aws-sdk/client-ssm", () => {
  const calls: SsmCall[] = [];
  (globalThis as { __ssmCalls?: SsmCall[] }).__ssmCalls = calls;
  class GetParameterCommand {
    input: SsmCall;
    constructor(input: SsmCall) {
      this.input = input;
    }
  }
  class SSMClient {
    send(command: GetParameterCommand) {
      calls.push(command.input);
      return Promise.resolve({ Parameter: { Value: "  from-ssm  " } });
    }
  }
  return { GetParameterCommand, SSMClient };
});

function ssmCalls(): SsmCall[] {
  return (globalThis as { __ssmCalls?: SsmCall[] }).__ssmCalls ?? [];
}
import { buildAuthenticator, createApp, type HttpRequest } from "../src/http.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { GameService } from "../src/service.ts";
import type { PlayerView, RoomRecord, Store, User } from "../src/model.ts";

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

function setup(nopeWindowMs = 0) {
  let now = 1_000_000;
  const store = new MemoryStore();
  const env = readEnv({
    DATA_STORE: "memory",
    ALLOW_DEV_AUTH: "true",
    ALLOWED_ORIGIN: "*",
    NOPE_WINDOW_MS: String(nopeWindowMs),
  });
  const service = new GameService(store, {
    now: () => now,
    rng: mulberry32(7),
    nopeWindowMs,
    allowDevAuth: true,
  });
  const app = createApp(service, buildAuthenticator(env, store), env);
  return {
    app,
    service,
    store,
    env,
    setNow(value: number) {
      now = value;
    },
    now: () => now,
  };
}

async function call(
  app: ReturnType<typeof createApp>,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
) {
  const request: HttpRequest = {
    method,
    path,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body ?? null,
  };
  const response = await app(request);
  return response;
}

function userOf(seat: { userId: string; displayName: string }): User {
  return { id: seat.userId, displayName: seat.displayName };
}

function serviceWith(onInsert: (attempt: number) => void): GameService {
  let attempt = 0;
  const store = {
    async insertRoom(_room: RoomRecord) {
      attempt += 1;
      onInsert(attempt);
    },
  } as Store;
  return new GameService(store, { now: () => 0, rng: () => 0, nopeWindowMs: 0, allowDevAuth: false });
}

describe("rooms and secrecy", () => {
  it("deals a private hand to each player and keeps the deck off the wire", async () => {
    const { app } = setup();
    const health = await call(app, "GET", "/health");
    expect(health.status).toBe(200);

    const ada = await call(app, "POST", "/dev/session", { displayName: "Ada" });
    const bea = await call(app, "POST", "/dev/session", { displayName: "Bea" });
    const adaToken = (ada.body as { token: string; user: User }).token;
    const beaToken = (bea.body as { token: string; user: User }).token;
    const adaId = (ada.body as { user: User }).user.id;
    const beaId = (bea.body as { user: User }).user.id;

    const created = await call(app, "POST", "/rooms", null, adaToken);
    expect(created.status).toBe(200);
    const code = (created.body as { view: PlayerView }).view.room.code;
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);

    const outsider = await call(app, "POST", "/dev/session", { displayName: "Cy" });
    const outsiderToken = (outsider.body as { token: string }).token;
    expect((await call(app, "GET", `/rooms/${code}`, null, outsiderToken)).status).toBe(404);

    const joined = await call(app, "POST", "/rooms/join", { code: code.toLowerCase() }, beaToken);
    expect(joined.status).toBe(200);
    expect((await call(app, "POST", `/rooms/${code}/start`, null, beaToken)).status).toBe(403);
    expect((await call(app, "POST", `/rooms/${code}/start`, null, adaToken)).status).toBe(200);

    const adaView = (await call(app, "GET", `/rooms/${code}`, null, adaToken)).body as { view: PlayerView };
    const beaView = (await call(app, "GET", `/rooms/${code}`, null, beaToken)).body as { view: PlayerView };
    expect(adaView.view.game?.private.hand).toHaveLength(8);
    expect(beaView.view.game?.private.hand).toHaveLength(8);
    const beaJson = JSON.stringify(beaView.view);
    for (const card of adaView.view.game!.private.hand) {
      expect(beaJson).not.toContain(`"${card.id}"`);
    }
    expect(beaView.view.game?.public.deckCount).toBeGreaterThan(0);
    expect(beaView.view.game?.public).not.toHaveProperty("deck");
    const current = adaView.view.game!.public.currentPlayerId;
    const waitingToken = current === adaId ? beaToken : adaToken;
    expect(current === adaId || current === beaId).toBe(true);
    expect((await call(app, "POST", `/rooms/${code}/actions`, { type: "draw" }, waitingToken)).status).toBe(400);
  });

  it("seeds a demo game, stacks an attack, and lets a nope cancel it", async () => {
    const ctx = setup(4_000);
    const seeded = await ctx.service.seed("game");
    const room = await ctx.store.loadRoom(seeded.code);
    expectConserved(room!.game!.state);

    const ada = userOf(seeded.seats[0]!);
    const bea = userOf(seeded.seats[1]!);
    const adaView = await ctx.service.getView(ada, seeded.code);
    const beaView = await ctx.service.getView(bea, seeded.code);
    expect(adaView.game?.private.peek).toHaveLength(3);
    expect(adaView.game?.public.currentPlayerId).toBe(ada.id);
    const beaJson = JSON.stringify(beaView);
    const publicJson = JSON.stringify(adaView.game?.public);
    for (const card of adaView.game!.private.hand) expect(beaJson).not.toContain(`"${card.id}"`);
    for (const card of adaView.game!.private.peek ?? []) {
      expect(beaJson).not.toContain(`"${card.id}"`);
      expect(publicJson).not.toContain(`"${card.id}"`);
    }

    const attack = adaView.game!.private.hand.find((card) => card.type === "attack");
    expect(attack).toBeTruthy();
    const pending = await ctx.service.act(ada, seeded.code, { type: "play", cardIds: [attack!.id] });
    expect(pending.game?.public.phase.type).toBe("nope");

    const nope = (await ctx.service.getView(bea, seeded.code)).game!.private.hand.find((card) => card.type === "nope");
    expect(nope).toBeTruthy();
    await ctx.service.act(bea, seeded.code, { type: "nope", cardId: nope!.id });
    ctx.setNow(ctx.now() + 4_000);
    const resolved = await ctx.service.getView(ada, seeded.code);
    expect(resolved.game?.public.phase.type).toBe("play");
    expect(resolved.game?.public.currentPlayerId).toBe(ada.id);
    expect(resolved.game?.public.log.map((entry) => entry.text).join(" ")).toMatch(/never happens/);
  });

  it("promotes a new host, rejects a sixth player, and rematches", async () => {
    const { service } = setup();
    const names = ["Ada", "Bea", "Cy", "Dee", "Eve", "Fay"];
    const users = [];
    for (const name of names) users.push((await service.devLogin(name)).user);
    let view = await service.createRoom(users[0]!);
    for (const user of users.slice(1, 5)) view = await service.join(user, view.room.code);
    await expect(service.join(users[5]!, view.room.code)).rejects.toThrow(/full/);
    await service.leave(users[0]!, view.room.code);
    const after = await service.getView(users[1]!, view.room.code);
    expect(after.room.hostId).toBe(users[1]!.id);
    expect(after.room.seats).toHaveLength(4);

    await service.leave(users[2]!, view.room.code);
    const lobby = await service.getView(users[1]!, view.room.code);
    expect(lobby.room.seats).toHaveLength(3);
    const started = await service.start(users[1]!, view.room.code);
    expect(started.room.status).toBe("playing");
    expect(started.game?.private.hand).toHaveLength(8);

    const again = setup();
    const host = (await again.service.devLogin("Ada")).user;
    const other = (await again.service.devLogin("Bea")).user;
    const room = await again.service.createRoom(host);
    await again.service.join(other, room.room.code);
    await again.service.start(host, room.room.code);
    const loaded = await again.store.loadRoom(room.room.code);
    loaded!.status = "finished";
    loaded!.game!.state.phase = { type: "game_over", winnerId: host.id };
    loaded!.game!.state.players[1]!.alive = false;
    loaded!.version += 1;
    loaded!.game!.version += 1;
    expect(await again.store.commitRoom(loaded!, loaded!.version - 1)).toBe(true);
    const rematch = await again.service.rematch(host, room.room.code);
    expect(rematch.room.status).toBe("playing");
    expect(rematch.game?.private.hand).toHaveLength(8);
    expect(rematch.game?.public.phase.type).toBe("play");
    await expect(again.service.rematch(other, room.room.code)).rejects.toThrow(/host/);
  });

  it("keeps dev auth off unless ALLOW_DEV_AUTH is true", async () => {
    ssmCalls().length = 0;
    const direct = await loadEnv({
      DATA_STORE: "supabase",
      SUPABASE_URL: "http://example.test",
      SUPABASE_SERVICE_ROLE_KEY: "direct-key",
      SUPABASE_SERVICE_ROLE_KEY_SSM: "/amplify/shared/d39wubvkwqyv0x/SupabaseServiceRoleKey",
    });
    expect(direct.supabaseServiceRoleKey).toBe("direct-key");
    expect(direct.allowDevAuth).toBe(false);
    expect(ssmCalls()).toEqual([]);

    const fromSsm = await loadEnv({
      DATA_STORE: "supabase",
      SUPABASE_URL: "http://example.test",
      SUPABASE_SERVICE_ROLE_KEY_SSM: "/amplify/shared/d39wubvkwqyv0x/SupabaseServiceRoleKey",
    });
    expect(fromSsm.supabaseServiceRoleKey).toBe("from-ssm");
    expect(fromSsm.allowDevAuth).toBe(false);
    expect(ssmCalls()).toEqual([
      { Name: "/amplify/shared/d39wubvkwqyv0x/SupabaseServiceRoleKey", WithDecryption: true },
    ]);

    const enabled = await loadEnv({
      DATA_STORE: "memory",
      ALLOW_DEV_AUTH: "true",
    });
    expect(enabled.allowDevAuth).toBe(true);
    await expect(loadEnv({ DATA_STORE: "supabase", SUPABASE_URL: "http://example.test" })).rejects.toThrow(
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
  });

  it("retries opening a den only when the room code collides", async () => {
    const user = { id: crypto.randomUUID(), displayName: "Ada" };
    let calls = 0;
    const colliding = serviceWith((attempt) => {
      calls = attempt;
      if (attempt < 3) throw new Error("That room code is taken.");
    });
    const opened = await colliding.createRoom(user);
    expect(opened.room.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    expect(calls).toBe(3);

    let uniqueCalls = 0;
    const unique = serviceWith(() => {
      uniqueCalls += 1;
      if (uniqueCalls === 1) {
        throw Object.assign(new Error('duplicate key value violates unique constraint "rooms_code_key"'), {
          code: "23505",
        });
      }
    });
    await expect(unique.createRoom(user)).resolves.toMatchObject({ you: { id: user.id } });
    expect(uniqueCalls).toBe(2);

    let otherCalls = 0;
    const otherUnique = serviceWith(() => {
      otherCalls += 1;
      throw Object.assign(new Error('duplicate key value violates unique constraint "room_players_pkey"'), {
        code: "23505",
      });
    });
    await expect(otherUnique.createRoom(user)).rejects.toThrow(/room_players_pkey/);
    expect(otherCalls).toBe(1);
  });

  it("surfaces the real insert error when opening a den fails", async () => {
    const user = { id: crypto.randomUUID(), displayName: "Ada" };
    const logged: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
    let calls = 0;
    const service = serviceWith(() => {
      calls += 1;
      throw new Error(
        "operator does not exist: integer ->> unknown bearer eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature",
      );
    });
    await expect(service.createRoom(user)).rejects.toThrow(
      /operator does not exist: integer ->> unknown bearer \[redacted\]/,
    );
    expect(calls).toBe(1);
    expect(logged.some((line) => line.join(" ").includes("operator does not exist"))).toBe(true);
    expect(logged.some((line) => line.join(" ").includes("eyJ"))).toBe(false);
    spy.mockRestore();
  });

  it("hides dev login when dev auth is off", async () => {
    const store = new MemoryStore();
    const env = readEnv({ DATA_STORE: "supabase", SUPABASE_URL: "http://example.test", SUPABASE_SERVICE_ROLE_KEY: "key", ALLOW_DEV_AUTH: "false" });
    const service = new GameService(store, { now: () => 0, rng: () => 0, nopeWindowMs: 0, allowDevAuth: false });
    const app = createApp(service, buildAuthenticator(env, store), env);
    expect((await call(app, "POST", "/dev/session", { displayName: "Ada" })).status).toBe(404);
    expect((await call(app, "POST", "/dev/seed", { mode: "lobby" })).status).toBe(404);
  });
});

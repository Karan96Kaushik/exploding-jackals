import { projectPrivate, projectPublic } from "@jackals/engine";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "./env.ts";
import { HttpError } from "./errors.ts";
import { cleanName } from "./service.ts";
import type { GameRecord, RoomRecord, Seat, Store, User } from "./model.ts";

interface RoomRow {
  id: string;
  code: string;
  host_id: string;
  status: RoomRecord["status"];
  version: number;
}

interface SeatRow {
  user_id: string;
  display_name: string;
  seat: number;
}

interface GameRow {
  game_id: string;
  version: number;
  full_state: GameRecord["state"];
}

/**
 * Service-role access to Postgres. Reads and writes bypass RLS.
 * Clients never use this key; they subscribe with their own session.
 */
export class SupabaseStore implements Store {
  private readonly client: SupabaseClient;

  constructor(env: Env) {
    this.client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async userFromAccessToken(token: string): Promise<User> {
    const { data, error } = await this.client.auth.getUser(token);
    if (error || !data.user) throw new HttpError(401, "Sign in again.");
    const existing = await this.getProfile(data.user.id);
    if (existing) return existing;
    const raw = String(data.user.user_metadata?.display_name ?? "").trim();
    let displayName = "Player";
    if (raw) {
      try {
        displayName = cleanName(raw);
      } catch {
        displayName = "Player";
      }
    }
    const user = { id: data.user.id, displayName };
    await this.upsertProfile(user);
    return user;
  }

  async createDevUser(displayName: string): Promise<{ user: User; token: string }> {
    const email = `dev-${crypto.randomUUID()}@players.invalid`;
    const { data, error } = await this.client.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (error || !data.user) throw new Error(error?.message ?? "Could not create a dev player.");
    const user = { id: data.user.id, displayName };
    await this.upsertProfile(user);
    const token = `dev_${crypto.randomUUID().replaceAll("-", "")}`;
    const { error: tokenError } = await this.client.from("dev_tokens").insert({ token, user_id: user.id });
    if (tokenError) throw new Error(tokenError.message);
    return { user, token };
  }

  async findDevUser(token: string): Promise<User | null> {
    const { data, error } = await this.client.from("dev_tokens").select("user_id").eq("token", token).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data?.user_id) return null;
    return this.getProfile(String(data.user_id));
  }

  async getProfile(id: string): Promise<User | null> {
    const { data, error } = await this.client.from("profiles").select("id, display_name").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return { id: String(data.id), displayName: String(data.display_name) };
  }

  async upsertProfile(user: User): Promise<void> {
    const { error } = await this.client.from("profiles").upsert({ id: user.id, display_name: user.displayName });
    if (error) throw new Error(error.message);
  }

  async updateDisplayName(id: string, displayName: string): Promise<void> {
    const { error } = await this.client.from("profiles").update({ display_name: displayName }).eq("id", id);
    if (error) throw new Error(error.message);
  }

  async lobbyCodesFor(userId: string): Promise<string[]> {
    const { data, error } = await this.client
      .from("room_players")
      .select("room_id, rooms!inner(code, status)")
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    const codes: string[] = [];
    for (const row of data ?? []) {
      const rooms = row.rooms as { code?: string; status?: string } | { code?: string; status?: string }[] | null;
      const room = Array.isArray(rooms) ? rooms[0] : rooms;
      if (room?.status === "lobby" && room.code) codes.push(room.code);
    }
    return codes;
  }

  async insertRoom(room: RoomRecord): Promise<void> {
    const version = await this.writeBundle(room, 0);
    if (version < 0) throw new Error("That room code is taken.");
  }

  async loadRoom(code: string): Promise<RoomRecord | null> {
    const { data: room, error } = await this.client
      .from("rooms")
      .select("id, code, host_id, status, version")
      .eq("code", code)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!room) return null;
    const row = room as RoomRow;
    const { data: seatRows, error: seatError } = await this.client
      .from("room_players")
      .select("user_id, display_name, seat")
      .eq("room_id", row.id)
      .order("seat");
    if (seatError) throw new Error(seatError.message);
    const { data: gameRows, error: gameError } = await this.client
      .from("game_states")
      .select("game_id, version, full_state")
      .eq("room_id", row.id)
      .order("updated_at", { ascending: false })
      .limit(1);
    if (gameError) throw new Error(gameError.message);
    const gameRow = (gameRows?.[0] as GameRow | undefined) ?? null;
    const seats: Seat[] = ((seatRows ?? []) as SeatRow[]).map((seat) => ({
      userId: seat.user_id,
      displayName: seat.display_name,
      seat: seat.seat,
    }));
    return {
      id: row.id,
      code: row.code,
      hostId: row.host_id,
      status: row.status,
      version: row.version,
      seats,
      game: gameRow
        ? { id: gameRow.game_id, version: gameRow.version, state: gameRow.full_state }
        : null,
    };
  }

  async commitRoom(room: RoomRecord, expectedVersion: number): Promise<boolean> {
    const version = await this.writeBundle(room, expectedVersion);
    return version >= 0;
  }

  async deleteRoom(roomId: string): Promise<void> {
    const { error } = await this.client.from("rooms").delete().eq("id", roomId);
    if (error) throw new Error(error.message);
  }

  private async writeBundle(room: RoomRecord, expectedVersion: number): Promise<number> {
    const game = room.game
      ? {
          id: room.game.id,
          version: room.game.version,
          full: room.game.state,
          public: projectPublic(room.game.state),
          private: room.game.state.players.map((player) => {
            const view = projectPrivate(room.game!.state, player.id);
            return { userId: player.id, hand: view.hand, secret: { peek: view.peek } };
          }),
        }
      : null;
    const { data, error } = await this.client.rpc("save_room_bundle", {
      p_bundle: {
        id: room.id,
        code: room.code,
        hostId: room.hostId,
        status: room.status,
        version: room.version,
        seats: room.seats,
        game,
      },
      p_expected_version: expectedVersion,
    });
    if (error) throw databaseFailure(error);
    return Number(data);
  }
}

function databaseFailure(error: { message: string; details?: string | null; code?: string }): Error {
  const message = error.message.trim();
  const details = error.details?.trim() ?? "";
  const text = details && details !== message ? `${message} ${details}` : message;
  const failure = new Error(text || "Database request failed.");
  if (error.code) Object.assign(failure, { code: error.code });
  return failure;
}

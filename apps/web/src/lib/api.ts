import type { CardType } from "@jackals/engine";
import type { DemoSeat, PlayerView, SessionUser } from "./types.ts";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8787";

export interface ClientAction {
  type: "play" | "draw" | "nope" | "pass_nope" | "resolve" | "give" | "defuse" | "decline_defuse" | "pick_discard";
  cardIds?: string[];
  cardId?: string;
  targetId?: string;
  namedCard?: CardType;
  insertIndex?: number;
}

async function request<T>(path: string, token: string | null, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

export const api = {
  devSession(displayName: string) {
    return request<{ token: string; user: SessionUser }>("/dev/session", null, {
      method: "POST",
      body: { displayName },
    });
  },
  seed(mode: "lobby" | "game") {
    return request<{ code: string; seats: DemoSeat[] }>("/dev/seed", null, {
      method: "POST",
      body: { mode },
    });
  },
  rename(token: string, displayName: string) {
    return request<{ user: SessionUser }>("/me", token, { method: "POST", body: { displayName } });
  },
  createRoom(token: string) {
    return request<{ view: PlayerView }>("/rooms", token, { method: "POST", body: {} });
  },
  join(token: string, code: string) {
    return request<{ view: PlayerView }>("/rooms/join", token, { method: "POST", body: { code } });
  },
  getRoom(token: string, code: string) {
    return request<{ view: PlayerView }>(`/rooms/${code}`, token);
  },
  start(token: string, code: string) {
    return request<{ view: PlayerView }>(`/rooms/${code}/start`, token, { method: "POST", body: {} });
  },
  leave(token: string, code: string) {
    return request<{ deleted: boolean }>(`/rooms/${code}/leave`, token, { method: "POST", body: {} });
  },
  rematch(token: string, code: string) {
    return request<{ view: PlayerView }>(`/rooms/${code}/rematch`, token, { method: "POST", body: {} });
  },
  lobby(token: string, code: string) {
    return request<{ view: PlayerView }>(`/rooms/${code}/lobby`, token, { method: "POST", body: {} });
  },
  act(token: string, code: string, action: ClientAction) {
    return request<{ view: PlayerView }>(`/rooms/${code}/actions`, token, { method: "POST", body: action });
  },
};

import type { GameState, PrivateState, PublicState } from "@jackals/engine";

export interface User {
  id: string;
  displayName: string;
}

export interface Seat {
  userId: string;
  displayName: string;
  seat: number;
}

export interface GameRecord {
  id: string;
  version: number;
  state: GameState;
}

export interface RoomRecord {
  id: string;
  code: string;
  hostId: string;
  status: "lobby" | "playing" | "finished";
  version: number;
  seats: Seat[];
  game: GameRecord | null;
}

export interface PlayerView {
  you: { id: string; displayName: string };
  room: {
    id: string;
    code: string;
    status: RoomRecord["status"];
    hostId: string;
    version: number;
    seats: Seat[];
  };
  game: null | {
    public: PublicState;
    private: PrivateState;
  };
  serverNow: number;
}

export interface Store {
  createDevUser(displayName: string): Promise<{ user: User; token: string }>;
  findDevUser(token: string): Promise<User | null>;
  getProfile(id: string): Promise<User | null>;
  upsertProfile(user: User): Promise<void>;
  updateDisplayName(id: string, displayName: string): Promise<void>;
  lobbyCodesFor(userId: string): Promise<string[]>;
  insertRoom(room: RoomRecord): Promise<void>;
  loadRoom(code: string): Promise<RoomRecord | null>;
  commitRoom(room: RoomRecord, expectedVersion: number): Promise<boolean>;
  deleteRoom(roomId: string): Promise<void>;
}

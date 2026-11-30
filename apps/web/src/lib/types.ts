import type { PrivateState, PublicState } from "@jackals/engine";

export interface Seat {
  userId: string;
  displayName: string;
  seat: number;
}

export interface PlayerView {
  you: { id: string; displayName: string };
  room: {
    id: string;
    code: string;
    status: "lobby" | "playing" | "finished";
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

export interface SessionUser {
  id: string;
  displayName: string;
}

export interface DemoSeat {
  userId: string;
  displayName: string;
  token: string;
}

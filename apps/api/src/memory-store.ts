import type { RoomRecord, Store, User } from "./model.ts";

export class MemoryStore implements Store {
  private readonly users = new Map<string, User>();
  private readonly tokens = new Map<string, string>();
  private readonly rooms = new Map<string, RoomRecord>();

  async createDevUser(displayName: string): Promise<{ user: User; token: string }> {
    const user = { id: crypto.randomUUID(), displayName };
    const token = `dev_${crypto.randomUUID().replaceAll("-", "")}`;
    this.users.set(user.id, user);
    this.tokens.set(token, user.id);
    return { user, token };
  }

  async findDevUser(token: string): Promise<User | null> {
    const id = this.tokens.get(token);
    if (!id) return null;
    return this.users.get(id) ?? null;
  }

  async getProfile(id: string): Promise<User | null> {
    return this.users.get(id) ?? null;
  }

  async upsertProfile(user: User): Promise<void> {
    this.users.set(user.id, { ...user });
  }

  async updateDisplayName(id: string, displayName: string): Promise<void> {
    const user = this.users.get(id);
    if (!user) return;
    user.displayName = displayName;
  }

  async lobbyCodesFor(userId: string): Promise<string[]> {
    const codes: string[] = [];
    for (const room of this.rooms.values()) {
      if (room.status === "lobby" && room.seats.some((seat) => seat.userId === userId)) codes.push(room.code);
    }
    return codes;
  }

  async insertRoom(room: RoomRecord): Promise<void> {
    if (this.rooms.has(room.code)) throw new Error("That room code is taken.");
    this.rooms.set(room.code, structuredClone(room));
  }

  async loadRoom(code: string): Promise<RoomRecord | null> {
    const room = this.rooms.get(code);
    return room ? structuredClone(room) : null;
  }

  async commitRoom(room: RoomRecord, expectedVersion: number): Promise<boolean> {
    const current = this.rooms.get(room.code);
    if (!current || current.version !== expectedVersion) return false;
    this.rooms.set(room.code, structuredClone(room));
    return true;
  }

  async deleteRoom(roomId: string): Promise<void> {
    for (const [code, room] of this.rooms) {
      if (room.id === roomId) this.rooms.delete(code);
    }
  }
}

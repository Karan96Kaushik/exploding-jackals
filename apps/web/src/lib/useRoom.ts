import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ClientAction } from "./api.ts";
import { supabase } from "./supabase.ts";
import type { PlayerView } from "./types.ts";

export function useRoom(code: string, token: string | null) {
  const [view, setView] = useState<PlayerView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);

  const accept = useCallback((next: PlayerView) => {
    setView((current) => {
      if (!current) return next;
      if (current.you.id !== next.you.id) return next;
      if (next.room.version >= current.room.version) return next;
      return current;
    });
  }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    const ticket = ++request.current;
    try {
      const { view: next } = await api.getRoom(token, code);
      if (ticket !== request.current) return;
      accept(next);
      setError(null);
    } catch (err) {
      if (ticket !== request.current) return;
      setError(err instanceof Error ? err.message : "Could not load the room.");
    } finally {
      if (ticket === request.current) setLoading(false);
    }
  }, [accept, code, token]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    void refresh();
  }, [refresh, token]);

  useEffect(() => {
    if (!token || !view) return;
    if (!supabase) {
      const id = window.setInterval(() => void refresh(), 900);
      return () => window.clearInterval(id);
    }
    const channel = supabase
      .channel(`room-${view.room.id}-${view.you.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${view.room.id}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${view.room.id}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "game_public", filter: `room_id=eq.${view.room.id}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "game_private", filter: `user_id=eq.${view.you.id}` }, () => void refresh())
      .subscribe();
    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [refresh, token, view?.room.id, view?.you.id]);

  const run = useCallback(
    async (work: () => Promise<{ view: PlayerView } | PlayerView>) => {
      if (!token) return;
      setBusy(true);
      const ticket = ++request.current;
      try {
        const result = await work();
        const next = "view" in result ? result.view : result;
        if (ticket === request.current) {
          accept(next);
          setError(null);
        }
      } catch (err) {
        if (ticket === request.current) setError(err instanceof Error ? err.message : "That did not work.");
      } finally {
        if (ticket === request.current) setBusy(false);
      }
    },
    [accept, token],
  );

  return {
    view,
    error,
    loading,
    busy,
    refresh,
    start: () => run(() => api.start(token!, code)),
    leave: () => (token ? api.leave(token, code) : Promise.resolve({ deleted: true })),
    rematch: () => run(() => api.rematch(token!, code)),
    backToLobby: () => run(() => api.lobby(token!, code)),
    act: (action: ClientAction) => run(() => api.act(token!, code, action)),
  };
}

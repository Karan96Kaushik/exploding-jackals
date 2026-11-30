import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api.ts";
import { supabase } from "./supabase.ts";
import type { SessionUser } from "./types.ts";

type Session =
  | { status: "loading" }
  | { status: "signed_out" }
  | { status: "ready"; token: string; user: SessionUser; mode: "dev" | "supabase" };

interface AuthValue {
  session: Session;
  devLogin: (displayName: string) => Promise<void>;
  guest: (displayName: string) => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  adopt: (token: string, user: SessionUser) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);
const STORAGE_KEY = "jackals.dev";

function nameFromMetadata(metadata: Record<string, unknown> | undefined, fallback: string): string {
  const raw = metadata?.display_name;
  return typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: "loading" });

  useEffect(() => {
    if (supabase) {
      let active = true;
      void supabase.auth.getSession().then(({ data }) => {
        if (!active) return;
        const next = data.session;
        if (!next) setSession({ status: "signed_out" });
        else {
          setSession({
            status: "ready",
            mode: "supabase",
            token: next.access_token,
            user: {
              id: next.user.id,
              displayName: nameFromMetadata(next.user.user_metadata, "Player"),
            },
          });
        }
      });
      const { data } = supabase.auth.onAuthStateChange((_event, next) => {
        if (!next) setSession({ status: "signed_out" });
        else {
          setSession({
            status: "ready",
            mode: "supabase",
            token: next.access_token,
            user: {
              id: next.user.id,
              displayName: nameFromMetadata(next.user.user_metadata, "Player"),
            },
          });
        }
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      setSession({ status: "signed_out" });
      return;
    }
    try {
      const saved = JSON.parse(raw) as { token: string; user: SessionUser };
      setSession({ status: "ready", mode: "dev", token: saved.token, user: saved.user });
    } catch {
      setSession({ status: "signed_out" });
    }
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      session,
      async devLogin(displayName) {
        const result = await api.devSession(displayName);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(result));
        setSession({ status: "ready", mode: "dev", token: result.token, user: result.user });
      },
      async guest(displayName) {
        if (!supabase) {
          const result = await api.devSession(displayName);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(result));
          setSession({ status: "ready", mode: "dev", token: result.token, user: result.user });
          return;
        }
        const { data, error } = await supabase.auth.signInAnonymously({
          options: { data: { display_name: displayName } },
        });
        if (error) throw error;
        const token = data.session?.access_token;
        if (token) await api.rename(token, displayName);
      },
      async sendMagicLink(email) {
        if (!supabase) throw new Error("Email sign-in needs Supabase.");
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
      },
      adopt(token, user) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
        setSession({ status: "ready", mode: "dev", token, user });
      },
      async signOut() {
        localStorage.removeItem(STORAGE_KEY);
        if (supabase) await supabase.auth.signOut();
        setSession({ status: "signed_out" });
      },
    }),
    [session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("Auth is missing.");
  return value;
}


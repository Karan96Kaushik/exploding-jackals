export interface Env {
  dataStore: "memory" | "supabase";
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  allowedOrigin: string;
  nopeWindowMs: number;
  allowDevAuth: boolean;
  port: number;
}

export function readEnv(source: NodeJS.ProcessEnv): Env {
  const dataStore = source.DATA_STORE === "memory" ? "memory" : "supabase";
  const allowDevAuth = source.ALLOW_DEV_AUTH === "true";
  const nopeWindowMs = Number(source.NOPE_WINDOW_MS ?? 8000);
  if (!Number.isFinite(nopeWindowMs) || nopeWindowMs < 0 || nopeWindowMs > 60_000) {
    throw new Error("NOPE_WINDOW_MS must be a number from 0 to 60000.");
  }
  const supabaseUrl = source.SUPABASE_URL?.trim() ?? "";
  const supabaseServiceRoleKey = source.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (dataStore === "supabase" && (!supabaseUrl || !supabaseServiceRoleKey)) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when DATA_STORE=supabase.");
  }
  if (dataStore === "memory" && !allowDevAuth) {
    throw new Error("The memory store is local-only. Set DATA_STORE=supabase for a real deploy.");
  }
  return {
    dataStore,
    supabaseUrl,
    supabaseServiceRoleKey,
    allowedOrigin: source.ALLOWED_ORIGIN?.trim() || "*",
    nopeWindowMs,
    allowDevAuth,
    port: Number(source.PORT ?? 8787),
  };
}

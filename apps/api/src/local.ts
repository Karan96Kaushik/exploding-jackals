import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readEnv } from "./env.ts";
import { buildAuthenticator, corsHeaders, createApp } from "./http.ts";
import { MemoryStore } from "./memory-store.ts";
import { GameService } from "./service.ts";
import { SupabaseStore } from "./supabase-store.ts";
import type { Store } from "./model.ts";

process.env.DATA_STORE ??= "memory";
process.env.ALLOW_DEV_AUTH ??= "true";
process.env.ALLOWED_ORIGIN ??= "*";
process.env.NOPE_WINDOW_MS ??= "8000";
process.env.PORT ??= "8787";

const env = readEnv(process.env);
const store: Store = env.dataStore === "memory" ? new MemoryStore() : new SupabaseStore(env);
const service = new GameService(store, {
  now: () => Date.now(),
  rng: () => Math.random(),
  nopeWindowMs: env.nopeWindowMs,
  allowDevAuth: env.allowDevAuth,
});
const app = createApp(service, buildAuthenticator(env, store), env);

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const headers = lowerHeaders(req.headers);
  const cors = corsHeaders(headers.origin, env.allowedOrigin);
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  try {
    const response = await app({
      method: req.method || "GET",
      path: url.pathname,
      headers,
      body: await readJson(req),
    });
    send(res, response.status, response.body, { "content-type": "application/json; charset=utf-8", ...cors });
  } catch (error) {
    console.error(error);
    send(res, 500, { error: "Something went wrong." }, { "content-type": "application/json; charset=utf-8", ...cors });
  }
});

server.listen(env.port, "127.0.0.1", () => {
  console.log(`Game API on http://127.0.0.1:${env.port} (${env.dataStore})`);
});

function lowerHeaders(headers: IncomingMessage["headers"]): Record<string, string | undefined> {
  const next: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (Array.isArray(value)) next[key.toLowerCase()] = value.join(",");
    else next[key.toLowerCase()] = value;
  }
  return next;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return null;
  return JSON.parse(text) as unknown;
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string>): void {
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

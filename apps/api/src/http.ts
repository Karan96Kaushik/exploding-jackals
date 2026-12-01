import { z, ZodError } from "zod";
import type { Env } from "./env.ts";
import { HttpError } from "./errors.ts";
import { SupabaseStore } from "./supabase-store.ts";
import { cleanName, GameService, normalizeCode, type ClientAction } from "./service.ts";
import type { Store, User } from "./model.ts";

export interface HttpRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: unknown;
}

export interface HttpResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("play"),
    cardIds: z.array(z.string().min(1)).min(1).max(5),
    targetId: z.string().min(1).optional(),
    namedCard: z.string().min(1).optional(),
  }),
  z.object({ type: z.literal("draw") }),
  z.object({ type: z.literal("nope"), cardId: z.string().min(1) }),
  z.object({ type: z.literal("pass_nope") }),
  z.object({ type: z.literal("resolve") }),
  z.object({ type: z.literal("give"), cardId: z.string().min(1) }),
  z.object({
    type: z.literal("defuse"),
    cardId: z.string().min(1),
    insertIndex: z.number().int().min(0).max(56),
  }),
  z.object({ type: z.literal("decline_defuse") }),
  z.object({ type: z.literal("pick_discard"), cardId: z.string().min(1) }),
]);

const CODE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/;

export interface Authenticator {
  authenticate(authorization: string | undefined): Promise<User>;
}

export function buildAuthenticator(env: Env, store: Store): Authenticator {
  return {
    async authenticate(authorization) {
      const token = bearer(authorization);
      if (env.allowDevAuth && token.startsWith("dev_")) {
        const user = await store.findDevUser(token);
        if (!user) throw new HttpError(401, "That session expired. Sit down again.");
        return user;
      }
      if (store instanceof SupabaseStore) return store.userFromAccessToken(token);
      throw new HttpError(401, "Sign in first.");
    },
  };
}

export function createApp(service: GameService, auth: Authenticator, env: Env) {
  return async function app(request: HttpRequest): Promise<HttpResponse> {
    try {
      return await route(service, auth, env, request);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

async function route(service: GameService, auth: Authenticator, env: Env, request: HttpRequest): Promise<HttpResponse> {
  const method = request.method.toUpperCase();
  const path = request.path.replace(/\/+$/, "") || "/";

  if (method === "GET" && path === "/health") return json(200, { ok: true });

  if (method === "POST" && path === "/dev/session") {
    if (!env.allowDevAuth) return json(404, { error: "Not found." });
    const body = z.object({ displayName: z.string() }).parse(request.body);
    const session = await service.devLogin(cleanName(body.displayName));
    return json(200, session);
  }

  if (method === "POST" && path === "/dev/seed") {
    if (!env.allowDevAuth) return json(404, { error: "Not found." });
    const body = z.object({ mode: z.enum(["lobby", "game"]) }).parse(request.body ?? { mode: "game" });
    return json(200, await service.seed(body.mode));
  }

  const user = await auth.authenticate(request.headers.authorization ?? request.headers.Authorization);

  if (method === "GET" && path === "/me") return json(200, { user });
  if (method === "POST" && path === "/me") {
    const body = z.object({ displayName: z.string() }).parse(request.body);
    return json(200, { user: await service.rename(user, cleanName(body.displayName)) });
  }
  if (method === "POST" && path === "/rooms") return json(200, { view: await service.createRoom(user) });
  if (method === "POST" && path === "/rooms/join") {
    const body = z.object({ code: z.string() }).parse(request.body);
    return json(200, { view: await service.join(user, requireCode(body.code)) });
  }

  const match = path.match(/^\/rooms\/([^/]+)(?:\/(start|leave|rematch|lobby|actions))?$/);
  if (!match) return json(404, { error: "Not found." });
  const code = requireCode(decodeURIComponent(match[1] ?? ""));
  const action = match[2];

  if (method === "GET" && !action) return json(200, { view: await service.getView(user, code) });
  if (method === "POST" && action === "start") return json(200, { view: await service.start(user, code) });
  if (method === "POST" && action === "leave") return json(200, await service.leave(user, code));
  if (method === "POST" && action === "rematch") return json(200, { view: await service.rematch(user, code) });
  if (method === "POST" && action === "lobby") return json(200, { view: await service.returnToLobby(user, code) });
  if (method === "POST" && action === "actions") {
    const parsed = actionSchema.parse(request.body) as ClientAction;
    return json(200, { view: await service.act(user, code, parsed) });
  }
  return json(404, { error: "Not found." });
}

function requireCode(raw: string): string {
  const code = normalizeCode(raw);
  if (!CODE.test(code)) throw new HttpError(400, "Room codes are 4 characters.");
  return code;
}

function bearer(authorization: string | undefined): string {
  if (!authorization?.toLowerCase().startsWith("bearer ")) throw new HttpError(401, "Sign in first.");
  return authorization.slice(7).trim();
}

function json(status: number, body: unknown): HttpResponse {
  return { status, body };
}

export function errorResponse(error: unknown): HttpResponse {
  if (error instanceof HttpError) return json(error.status, { error: error.message });
  if (error instanceof ZodError) {
    return json(400, { error: error.issues[0]?.message ?? "Check that request." });
  }
  console.error(error);
  return json(500, { error: "Something went wrong." });
}

export function corsHeaders(requestOrigin: string | undefined, allowedOrigin: string): Record<string, string> {
  let allow = "*";
  if (allowedOrigin !== "*") {
    const list = allowedOrigin.split(",").map((origin) => origin.trim()).filter(Boolean);
    allow = requestOrigin && list.includes(requestOrigin) ? requestOrigin : list[0] ?? "*";
  }
  return {
    "access-control-allow-origin": allow,
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

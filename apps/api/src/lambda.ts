import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { loadEnv } from "./env.ts";
import { buildAuthenticator, corsHeaders, createApp, type HttpResponse } from "./http.ts";
import { GameService } from "./service.ts";
import { SupabaseStore } from "./supabase-store.ts";

type App = ReturnType<typeof createApp>;

let ready: Promise<{ env: Awaited<ReturnType<typeof loadEnv>>; app: App }> | undefined;

function getReady() {
  ready ??= (async () => {
    const env = await loadEnv({
      ...process.env,
      DATA_STORE: "supabase",
      ALLOW_DEV_AUTH: process.env.ALLOW_DEV_AUTH ?? "false",
    });
    const store = new SupabaseStore(env);
    const service = new GameService(store, {
      now: () => Date.now(),
      rng: () => Math.random(),
      nopeWindowMs: env.nopeWindowMs,
      allowDevAuth: env.allowDevAuth,
    });
    const app = createApp(service, buildAuthenticator(env, store), env);
    return { env, app };
  })();
  return ready;
}

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const { env, app } = await getReady();
  const headers = lowerHeaders(event.headers ?? {});
  const cors = corsHeaders(headers.origin, env.allowedOrigin);
  if (event.requestContext.http.method === "OPTIONS") {
    return { statusCode: 204, headers: cors, body: "" };
  }
  const response = await app({
    method: event.requestContext.http.method,
    path: event.rawPath || "/",
    headers,
    body: decodeBody(event.body, event.isBase64Encoded),
  });
  return {
    statusCode: response.status,
    headers: { "content-type": "application/json; charset=utf-8", ...cors, ...response.headers },
    body: JSON.stringify(response.body satisfies HttpResponse["body"]),
  };
}

function lowerHeaders(headers: Record<string, string | undefined>): Record<string, string | undefined> {
  const next: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) next[key.toLowerCase()] = value;
  return next;
}

function decodeBody(body: string | undefined, isBase64Encoded: boolean | undefined): unknown {
  if (!body) return null;
  const text = isBase64Encoded ? Buffer.from(body, "base64").toString("utf8") : body;
  if (!text) return null;
  return JSON.parse(text) as unknown;
}

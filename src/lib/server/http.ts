import { randomUUID } from "node:crypto";
import { z } from "zod";
import { uuid, type Role } from "../contracts";
import { pool } from "../db";
import { checkOrigin, session } from "./auth";
import {
  ApiError,
  digest,
  fail,
  json,
  stable,
  transaction,
  type Actor,
  type Db,
} from "./db";

type Context = {
  db: Db;
  request: Request;
  actor: Actor;
  params: Record<string, string>;
};
type Route = {
  method: "GET" | "POST" | "PATCH";
  parts: string[];
  role?: "public" | "both" | Role;
  status?: number;
  snapshot?: boolean;
  run: (context: Context) => Promise<unknown>;
  parse?: (request: Request) => Promise<unknown>;
  prepare?: (context: Context, input: unknown) => Promise<unknown>;
  mutate?: (
    context: Context,
    input: unknown,
    prepared: unknown,
  ) => Promise<unknown>;
};
const routes: Route[] = [];
const pieces = (value: string) => value.split("/").filter(Boolean);
const headers = { "Cache-Control": "no-store" };
export const sendJson = (value: unknown, status = 200, extra?: HeadersInit) =>
  Response.json(value, { status, headers: { ...headers, ...extra } });
export function parse<S extends z.ZodType>(
  schema: S,
  value: unknown,
): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    fail("VALIDATION_ERROR", {
      fields: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    });
  return parsed.data;
}
export function query<S extends z.ZodType>(
  req: Request,
  schema: S,
): z.output<S> {
  const params = new URL(req.url).searchParams;
  if (new Set(params.keys()).size !== [...params].length)
    fail("VALIDATION_ERROR", {
      fields: [{ path: "query", message: "查询参数重复" }],
    });
  return parse(schema, Object.fromEntries(params));
}
export async function body<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<z.output<S>> {
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    fail("BAD_JSON");
  const maximum = 256 * 1024;
  if (Number(req.headers.get("content-length")) > maximum)
    fail("PAYLOAD_TOO_LARGE");
  const reader = req.body?.getReader();
  if (!reader) fail("BAD_JSON");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maximum) {
        await reader.cancel();
        fail("PAYLOAD_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    fail("BAD_JSON");
  }
  return parse(schema, value);
}
export function read(
  path: string,
  role: Route["role"],
  run: Route["run"],
  snapshot = false,
) {
  routes.push({ method: "GET", parts: pieces(path), role, run, snapshot });
}
export function authWrite(
  path: string,
  role: Route["role"],
  run: Route["run"],
) {
  routes.push({ method: "POST", parts: pieces(path), role, run });
}
export function write<S extends z.ZodType, P = undefined>(
  method: "POST" | "PATCH",
  path: string,
  role: Route["role"],
  schema: S,
  status: number,
  run: (context: Context, input: z.output<S>, prepared: P) => Promise<unknown>,
  prepare?: (context: Context, input: z.output<S>) => Promise<P>,
) {
  routes.push({
    method,
    parts: pieces(path),
    role,
    status,
    run: async () => undefined,
    parse: (req) => body(req, schema),
    prepare: prepare
      ? (context, input) => prepare(context, input as z.output<S>)
      : undefined,
    mutate: (context, input, prepared) =>
      run(context, input as z.output<S>, prepared as P),
  });
}
function match(parts: string[], actual: string[]) {
  if (parts.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of parts.entries()) {
    if (part.startsWith(":")) params[part.slice(1)] = actual[index];
    else if (part !== actual[index]) return null;
  }
  return params;
}
async function mutate(route: Route, context: Context) {
  const result = uuid.safeParse(context.request.headers.get("idempotency-key"));
  if (!result.success) fail("IDEMPOTENCY_KEY_REQUIRED");
  const key = result.data.toLowerCase();
  const operation =
    route.method +
    " " +
    route.parts
      .map((part) =>
        part.startsWith(":") ? context.params[part.slice(1)] : part,
      )
      .join("/");
  const input = await route.parse!(context.request);
  const hash = digest(stable(input));
  const lock = "idempotency:" + context.actor.id + ":" + operation + ":" + key;
  const db = await pool.connect();
  let locked = false;
  let started = false;
  let discard = false;
  try {
    await db.query("select pg_advisory_lock(hashtextextended($1,0))", [lock]);
    locked = true;
    const args = [context.actor.id, operation, key];
    const {
      rows: [prior],
    } = await db.query(
      `select request_hash,response_body,response_status from idempotency_keys
   where actor_id=$1 and operation=$2 and key=$3 and created_at>=now()-interval '7 days'`,
      args,
    );
    if (prior) {
      if (prior.request_hash !== hash) fail("IDEMPOTENCY_KEY_REUSED");
      return sendJson(prior.response_body, prior.response_status);
    }
    const prepared = await route.prepare?.({ ...context, db }, input);
    await db.query("begin");
    started = true;
    const value = await route.mutate!({ ...context, db }, input, prepared);
    const status = route.status ?? 200;
    await db.query(
      `insert into idempotency_keys(actor_id,operation,key,request_hash,response_status,response_body)
   values($1,$2,$3,$4,$5,$6)
   on conflict(actor_id,operation,key) do update set request_hash=excluded.request_hash,response_status=excluded.response_status,
    response_body=excluded.response_body,created_at=now()`,
      [...args, hash, status, json(value)],
    );
    await db.query("commit");
    started = false;
    return sendJson(value, status);
  } finally {
    if (started)
      await db.query("rollback").catch(() => {
        discard = true;
      });
    if (locked && !discard)
      await db
        .query("select pg_advisory_unlock(hashtextextended($1,0))", [lock])
        .catch(() => {
          discard = true;
        });
    db.release(discard);
  }
}
export async function handle(request: Request, actual: string[]) {
  const requestId = randomUUID();
  try {
    const method = request.method;
    for (const route of routes) {
      if (route.method !== method) continue;
      const params = match(route.parts, actual);
      if (!params) continue;
      if (method !== "GET") checkOrigin(request);
      const user =
        route.role === "public"
          ? null
          : await session(
              request,
              route.role === "both" ? undefined : route.role,
            );
      for (const [name, value] of Object.entries(params)) {
        if (name.endsWith("Id") && !uuid.safeParse(value).success)
          fail("VALIDATION_ERROR", {
            fields: [{ path: name, message: "无效的 UUID" }],
          });
      }
      for (const name of Object.keys(params))
        if (name.endsWith("Id")) params[name] = params[name].toLowerCase();
      const context = {
        request,
        db: pool,
        actor: { id: user?.id ?? "", requestId },
        params,
      };
      if (route.mutate) return await mutate(route, context);
      const value = route.snapshot
        ? await transaction(async (db) => {
            await db.query(
              "set transaction isolation level repeatable read read only",
            );
            return route.run({ ...context, db });
          })
        : await route.run(context);
      return value instanceof Response ? value : sendJson(value);
    }
    fail("NOT_FOUND");
  } catch (error) {
    if (!(error instanceof ApiError))
      console.error(
        "[api]",
        requestId,
        error instanceof Error ? error.stack : error,
      );
    const failure =
      error instanceof ApiError ? error : new ApiError("INTERNAL_ERROR");
    const retry = failure.details as { retryAfter?: number } | undefined;
    return sendJson(
      {
        error: {
          code: failure.code,
          message: failure.message,
          requestId,
          ...(failure.details ? { details: failure.details } : {}),
        },
      },
      failure.status,
      retry?.retryAfter
        ? { "Retry-After": String(retry.retryAfter) }
        : undefined,
    );
  }
}

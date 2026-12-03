import { createHash } from "node:crypto";
import type { PoolClient, QueryResultRow } from "pg";
import { pool } from "../db";
import { errorStatuses, type ErrorCode, type Page } from "../contracts";

export type Db = Pick<PoolClient, "query">;
export class ApiError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    readonly details?: object,
    message = code as string,
  ) {
    super(message);
    this.status = errorStatuses[code];
  }
}
export function fail(code: ErrorCode, details?: object): never {
  throw new ApiError(code, details);
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const json = (value: unknown) => JSON.stringify(value);
export function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => json(k) + ":" + stable(v))
        .join(",") +
      "}"
    );
  return json(value);
}
export async function transaction<T>(
  work: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
export async function first<T extends QueryResultRow>(
  db: Db,
  sql: string,
  args: unknown[] = [],
): Promise<T> {
  const { rows } = await db.query<T>(sql, args);
  return rows[0] ?? fail("NOT_FOUND");
}
export async function advisory(db: Db, key: string) {
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
}
export function checkRevision(expected: number, current: number) {
  if (expected !== current)
    fail("STALE_REVISION", { currentRevision: current });
}
export function camel<T>(row: QueryResultRow): T {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      value instanceof Date ? value.toISOString() : value,
    ]),
  ) as T;
}
export type Actor = { id: string; requestId: string };
export async function event(
  db: Db,
  actor: Actor | null,
  entity: string,
  id: string,
  action: string,
  detail: object = {},
) {
  await db.query(
    "insert into audit_events(entity_type,entity_id,action,actor_id,request_id,detail) values($1,$2,$3,$4,$5,$6)",
    [
      entity,
      id,
      action,
      actor?.id ?? null,
      actor?.requestId ?? "worker",
      json(detail),
    ],
  );
}
export class Sql {
  readonly values: unknown[] = [];
  readonly clauses: string[] = [];
  add(value: unknown) {
    this.values.push(value);
    return "$" + this.values.length;
  }
  where(fragment: string) {
    this.clauses.push(fragment);
    return this;
  }
  equal(column: string, value: unknown) {
    if (value !== undefined) this.where(column + "=" + this.add(value));
  }
  contains(column: string, value: string | undefined) {
    if (value !== undefined)
      this.where(
        "strpos(lower(" + column + "),lower(" + this.add(value) + "))>0",
      );
  }
  dateRange(
    column: string,
    query: { createdFrom?: string; createdTo?: string },
  ) {
    if (query.createdFrom)
      this.where(column + ">=" + this.add(query.createdFrom));
    if (query.createdTo) this.where(column + "<" + this.add(query.createdTo));
  }
  get whereSql() {
    return this.clauses.length ? "where " + this.clauses.join(" and ") : "";
  }
}
type PageInput = { limit?: number; cursor?: string };
export async function paginate<T>(
  db: Db,
  select: string,
  sql: Sql,
  q: PageInput,
  scope: string,
  order: {
    key: string;
    type: "text" | "timestamptz" | "integer";
    ascending: boolean;
  },
  map: (row: QueryResultRow) => T,
): Promise<Page<T>> {
  const { limit = 30, cursor, ...filters } = q;
  const signature = digest(stable({ scope, filters }));
  const dir = order.ascending ? "asc" : "desc";
  if (cursor !== undefined) {
    try {
      if (!/^[\w-]{1,2048}$/.test(cursor)) fail("INVALID_CURSOR");
      const data = JSON.parse(Buffer.from(cursor, "base64url").toString());
      if (
        data.v !== 1 ||
        data.signature !== signature ||
        typeof data.key !== "string" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data.id)
      )
        fail("INVALID_CURSOR");
      if (order.type === "integer" && !/^\d{1,9}$/.test(data.key))
        fail("INVALID_CURSOR");
      if (
        order.type === "timestamptz" &&
        (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(data.key) ||
          !Number.isFinite(Date.parse(data.key)))
      )
        fail("INVALID_CURSOR");
      sql.where(
        "(page." +
          order.key +
          ",page.id) " +
          (order.ascending ? ">" : "<") +
          " (" +
          sql.add(data.key) +
          "::" +
          order.type +
          "," +
          sql.add(data.id) +
          "::uuid)",
      );
    } catch {
      fail("INVALID_CURSOR");
    }
  }
  const cursorKey =
    order.type === "timestamptz"
      ? `to_char(page.${order.key} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
      : "page." + order.key + "::text";
  const result = await db.query(
    "select page.*, " +
      cursorKey +
      " as cursor_key from (" +
      select +
      ") page " +
      sql.whereSql +
      " order by page." +
      order.key +
      " " +
      dir +
      ",page.id " +
      dir +
      " limit " +
      sql.add(limit + 1),
    sql.values,
  );
  const rows = result.rows.slice(0, limit);
  const last = rows.at(-1);
  return {
    items: rows.map(({ cursor_key: _, ...row }) => map(row)),
    nextCursor:
      result.rows.length > limit && last
        ? Buffer.from(
            json({ v: 1, signature, key: last.cursor_key, id: last.id }),
          ).toString("base64url")
        : null,
  };
}
export const recent = {
  key: "created_at",
  type: "timestamptz",
  ascending: false,
} as const;

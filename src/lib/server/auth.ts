import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { pool } from "../db";
import type { Role, User } from "../contracts";
import { ApiError, digest, fail, transaction } from "./db";

const cookieName = "collection_session";
const lifetime = 43200;
const secure = () =>
  process.env.NODE_ENV === "production" ||
  process.env.SESSION_SECURE === "true";
const cookie = (token: string, age: number) =>
  [
    cookieName + "=" + token,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + age,
    ...(secure() ? ["Secure"] : []),
  ].join("; ");
const tokenHash = (token: string) => Buffer.from(digest(token), "hex");
const dummyHash =
  "$argon2id$v=19$m=19456,t=2,p=1$Y29sbGVjdGlvbi1jZW50ZXI$e8OOdVdPYpbS5TuT049KAj17ncCvXwbqWsI5gjZlz8E";

export const hashPassword = (password: string) =>
  hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
function token(req: Request) {
  const value = req.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)collection_session=([0-9a-f]{64})(?:;|$)/);
  return value?.[1];
}
export function checkOrigin(req: Request) {
  const allowed = process.env.APP_ORIGIN || new URL(req.url).origin;
  if (req.headers.get("origin") !== allowed) fail("FORBIDDEN");
}
export async function session(req: Request, allowed?: Role) {
  const credential = token(req);
  if (!credential) fail("AUTH_REQUIRED");
  const {
    rows: [user],
  } = await pool.query<User>(
    `select u.id,u.username,u.role from user_sessions s
  join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now() and u.enabled`,
    [tokenHash(credential)],
  );
  if (!user) fail("AUTH_REQUIRED");
  if (allowed && allowed !== user.role) fail("FORBIDDEN");
  return user;
}
export async function login(
  req: Request,
  input: { username: string; password: string },
) {
  const username = input.username.toLowerCase();
  const ip =
    process.env.TRUST_PROXY === "true"
      ? req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
        "unknown"
      : "local";
  const buckets = [
    { name: "ip:" + digest(ip), limit: 50 },
    { name: "user:" + digest(username), limit: 8 },
  ];
  await transaction(async (db) => {
    await db.query(
      "delete from login_rate_limits where expires_at<now()-interval '1 hour'",
    );
    for (const bucket of buckets) {
      const {
        rows: [row],
      } = await db.query<{ attempts: number; retry: number }>(
        `insert into login_rate_limits(bucket,attempts,expires_at) values($1,1,now()+interval '5 minutes')
    on conflict(bucket) do update set attempts=case when login_rate_limits.expires_at<=now() then 1 else login_rate_limits.attempts+1 end,
    expires_at=case when login_rate_limits.expires_at<=now() then excluded.expires_at else login_rate_limits.expires_at end
    returning attempts,ceil(extract(epoch from expires_at-now()))::int retry`,
        [bucket.name],
      );
      if (row.attempts > bucket.limit)
        throw new ApiError("RATE_LIMITED", { retryAfter: row.retry });
    }
  });
  const {
    rows: [row],
  } = await pool.query<User & { password_hash: string; enabled: boolean }>(
    "select id,username,role,password_hash,enabled from users where username=$1",
    [username],
  );
  const valid = await verify(
    row?.password_hash ?? dummyHash,
    input.password,
  ).catch(() => false);
  if (!valid || !row?.enabled) fail("INVALID_CREDENTIALS");
  const credential = randomBytes(32).toString("hex");
  await transaction(async (db) => {
    await db.query("delete from login_rate_limits where bucket=$1", [
      buckets[1].name,
    ]);
    await db.query("delete from user_sessions where expires_at<=now()");
    await db.query(
      "insert into user_sessions(token_hash,user_id,expires_at) values($1,$2,now()+interval '12 hours')",
      [tokenHash(credential), row.id],
    );
  });
  return {
    user: { id: row.id, username: row.username, role: row.role },
    cookie: cookie(credential, lifetime),
  };
}
export async function logout(req: Request) {
  const credential = token(req);
  if (credential)
    await pool.query("delete from user_sessions where token_hash=$1", [
      tokenHash(credential),
    ]);
  return cookie("", 0);
}

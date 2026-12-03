import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

const migrationsDir = path.join(process.cwd(), "db", "migrations");

async function main() {
  const reset = process.argv.includes("--reset");
  if (reset && process.env.NODE_ENV === "production") {
    throw new Error("refusing to reset a production database");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set; copy .env.example to .env first");
  }

  if (reset) {
    const target = new URL(process.env.DATABASE_URL);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
      !/^\/collection_center(?:_[a-z0-9_]*test)?$/.test(target.pathname)
    ) {
      throw new Error(
        "refusing to reset a database outside the local collection_center development and test databases",
      );
    }
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    if (reset) {
      console.warn("[db] resetting schema public");
      await pool.query(
        "drop schema if exists pgboss cascade; drop schema public cascade; create schema public;",
      );
    }

    await pool.query(`
      create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `);

    const result = await pool.query<{ is_legacy: boolean }>(`select exists(
      select 1 from schema_migrations where name='0001_init.sql'
    ) and to_regclass('public.categories') is null as is_legacy`);
    if (result.rows[0].is_legacy) {
      throw new Error(
        "legacy schema detected; use a fresh database or the documented migration path",
      );
    }

    const files = (await readdir(migrationsDir))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of files) {
      const { rowCount } = await pool.query(
        "select 1 from schema_migrations where name = $1",
        [file],
      );
      if (rowCount) continue;

      const sql = await readFile(path.join(migrationsDir, file), "utf8");
      console.log(`[db] applying ${file}`);
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into schema_migrations (name) values ($1)", [
          file,
        ]);
        await client.query("commit");
      } catch (err) {
        await client.query("rollback");
        throw err;
      } finally {
        client.release();
      }
    }
    console.log("[db] up to date");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

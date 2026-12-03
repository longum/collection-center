import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { rows } = await pool.query<{ version: string }>("select version()");
    const ext = await pool.query<{ extname: string }>(
      "select extname from pg_extension where extname in ('vector','pg_trgm') order by extname",
    );
    return NextResponse.json({
      status: "ok",
      database: rows[0]?.version,
      extensions: ext.rows.map((r) => r.extname),
    });
  } catch (err) {
    return NextResponse.json(
      { status: "error", message: err instanceof Error ? err.message : String(err) },
      { status: 503 },
    );
  }
}

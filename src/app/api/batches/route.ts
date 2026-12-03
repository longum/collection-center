import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getBoss, GENERATE_BATCH_QUEUE } from "@/lib/queue";
import { createBatchSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const { rows } = await pool.query(
    `select b.id, b.name, b.category, b.status, b.planned_count, b.succeeded_count,
            b.failed_count, b.error, b.created_at, b.started_at, b.finished_at,
            r.version as rule_version
       from batches b
       left join rule_versions r on r.id = b.rule_version_id
      order by b.created_at desc
      limit 50`,
  );
  return NextResponse.json({ batches: rows });
}

export async function POST(request: Request) {
  const parsed = createBatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const input = parsed.data;

  const client = await pool.connect();
  let batchId: string;
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string }>(
      `insert into batches (name, category, rule_version_id, params, planned_count, created_by)
       values ($1, $2, $3, $4, $5, $6)
       returning id`,
      [input.name, input.category ?? null, input.ruleVersionId ?? null, input.params, input.count, input.createdBy ?? null],
    );
    batchId = rows[0].id;
    await client.query(
      `insert into batch_items (batch_id, seq)
       select $1, generate_series(1, $2)`,
      [batchId, input.count],
    );
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }

  try {
    const boss = await getBoss();
    await boss.send(GENERATE_BATCH_QUEUE, { batchId });
  } catch (err) {
    await pool.query(
      `update batches set status = 'failed', error = $2, finished_at = now() where id = $1`,
      [batchId, err instanceof Error ? err.message : String(err)],
    );
    return NextResponse.json({ error: "enqueue failed", batchId }, { status: 502 });
  }

  return NextResponse.json({ batchId }, { status: 201 });
}

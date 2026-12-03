import { pool } from "@/lib/db";

/**
 * Runs one generation batch.
 *
 * Skeleton only: the generation agent (OpenCode 2 runtime + dedupe / material
 * tools) is not wired yet. The batch is failed with an explicit reason so the
 * queue, status and per-item error flow can be exercised end to end.
 */
export async function runBatch(batchId: string): Promise<void> {
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ status: string }>(
      "select status from batches where id = $1 for update",
      [batchId],
    );
    if (rows.length === 0) throw new Error(`batch ${batchId} not found`);
    if (rows[0].status === "cancelled") return;

    await client.query(
      `update batches set status = 'running', started_at = now() where id = $1`,
      [batchId],
    );

    throw new Error("generation agent not implemented yet");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await client.query(
      `update batches
          set status = 'failed',
              error = $2,
              failed_count = planned_count,
              finished_at = now()
        where id = $1`,
      [batchId, message],
    ).catch(() => undefined);
    await client.query(
      `update batch_items set status = 'failed', error = $2, finished_at = now()
        where batch_id = $1 and status in ('pending','running')`,
      [batchId, message],
    ).catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

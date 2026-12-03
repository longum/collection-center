import PgBoss from "pg-boss";
import { ApiError, type Db } from "./server/db";

export const GENERATE_BATCH_QUEUE = "generate-batch";
export const RULE_BATCH_QUEUE = "update-rules";
export type BatchJob = { batchId: string; epoch: number };
const globalQueue = globalThis as typeof globalThis & {
  collectionBoss?: Promise<PgBoss>;
};

export function getBoss(): Promise<PgBoss> {
  if (!process.env.DATABASE_URL) throw new ApiError("QUEUE_UNAVAILABLE");
  return (globalQueue.collectionBoss ??= (async () => {
    const boss = new PgBoss({
      connectionString: process.env.DATABASE_URL,
      schema: "pgboss",
    });
    boss.on("error", (error) => console.error("[pg-boss]", error.message));
    await boss.start();
    try {
      await boss.createQueue(GENERATE_BATCH_QUEUE);
      await boss.createQueue(RULE_BATCH_QUEUE);
      return boss;
    } catch (error) {
      await boss.stop().catch(() => undefined);
      throw error;
    }
  })().catch(() => {
    globalQueue.collectionBoss = undefined;
    throw new ApiError("QUEUE_UNAVAILABLE");
  }));
}
export async function enqueue(
  db: Db,
  queue: string,
  data: BatchJob,
  position: string,
) {
  try {
    const boss = await getBoss();
    const id = await boss.send(
      queue,
      { batchId: data.batchId, epoch: data.epoch },
      {
        db: { executeSql: (sql, values) => db.query(sql, values) },
        singletonKey: [data.batchId, data.epoch, position].join(":"),
        expireInSeconds: 900,
        retryLimit: 2,
        retryDelay: 15,
        retryBackoff: true,
      },
    );
    if (!id) throw new Error("Missing job ID");
    await db.query(
      "update batches set active_job_id=$2,updated_at=now() where id=$1",
      [data.batchId, id],
    );
  } catch {
    throw new ApiError("QUEUE_UNAVAILABLE");
  }
}

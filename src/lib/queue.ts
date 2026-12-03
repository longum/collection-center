import PgBoss from "pg-boss";

export const GENERATE_BATCH_QUEUE = "generate-batch";

const globalForQueue = globalThis as unknown as { boss?: Promise<PgBoss> };

export function getBoss(): Promise<PgBoss> {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set");
  }
  if (!globalForQueue.boss) {
    globalForQueue.boss = (async () => {
      const boss = new PgBoss({
        connectionString: process.env.DATABASE_URL,
        schema: "pgboss",
      });
      boss.on("error", (err) => console.error("[pg-boss]", err));
      await boss.start();
      await boss.createQueue(GENERATE_BATCH_QUEUE);
      return boss;
    })().catch((err) => {
      globalForQueue.boss = undefined;
      throw err;
    });
  }
  return globalForQueue.boss;
}

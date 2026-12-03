import "dotenv/config";
import { getBoss, GENERATE_BATCH_QUEUE } from "@/lib/queue";
import { runBatch } from "@/worker/run-batch";

async function main() {
  const boss = await getBoss();
  await boss.work(GENERATE_BATCH_QUEUE, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      const { batchId } = job.data as { batchId: string };
      console.log(`[worker] batch ${batchId} started (job ${job.id})`);
      try {
        await runBatch(batchId);
        console.log(`[worker] batch ${batchId} done`);
      } catch (err) {
        console.error(`[worker] batch ${batchId} failed`, err);
      }
    }
  });
  console.log(`[worker] listening on ${GENERATE_BATCH_QUEUE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

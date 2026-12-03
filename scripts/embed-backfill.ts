import "dotenv/config";
import { pool } from "../src/lib/db";
import { transaction, first } from "../src/lib/server/db";
import {
  contentHash,
  embedMany,
  embeddingText,
  embeddingVersion,
  saveEmbedding,
} from "../src/lib/server/embedding";

type Item = {
  id: string;
  name: string;
  steps: string[];
  current_content_hash: string;
};
const size = 32;
async function main() {
  const max = await first<{ id: string | null }>(
    pool,
    "select (select id from tasks order by id desc limit 1) id",
  );
  if (!max.id) {
    console.log("已更新 0 条向量");
    return;
  }
  let cursor: string | null = null;
  let updated = 0;
  const errors: string[] = [];
  async function processGroup(items: Item[]) {
    if (!items.length) return;
    try {
      const tasks = items.map((item) => ({
        name: item.name,
        steps: item.steps.map((text) => ({ text })),
      }));
      const vectors = await embedMany(tasks.map(embeddingText));
      await transaction(async (db) => {
        for (const [index, item] of items.entries()) {
          const value = await first<{ current_content_hash: string }>(
            db,
            "select current_content_hash from tasks where id=$1 for update",
            [item.id],
          );
          const hash = contentHash(tasks[index]);
          if (value.current_content_hash !== item.current_content_hash)
            continue;
          if (hash !== value.current_content_hash) {
            errors.push(item.id);
            continue;
          }
          await saveEmbedding(db, item.id, hash, vectors[index]);
          updated++;
        }
      });
    } catch {
      errors.push(...items.map((item) => item.id));
    }
  }
  while (true) {
    const result: { rows: Item[] } = await pool.query<Item>(
      `select t.id,t.name,t.current_content_hash,array(select action from task_steps where task_id=t.id order by seq) steps
   from tasks t where status in ('approved','pending_review','human_rejected') and ($1::uuid is null or t.id>$1) and t.id<=$2
   and not exists(select 1 from task_embeddings e where e.task_id=t.id and e.model_version=$3 and e.content_hash=t.current_content_hash)
   order by t.id limit $4`,
      [cursor, max.id, embeddingVersion(), size * 2],
    );
    if (!result.rows.length) break;
    cursor = result.rows.at(-1)!.id;
    await Promise.all([
      processGroup(result.rows.slice(0, size)),
      processGroup(result.rows.slice(size)),
    ]);
  }
  console.log("已更新 " + updated + " 条向量");
  if (errors.length) {
    console.error("未完成的任务 ID " + [...new Set(errors)].join(", "));
    process.exitCode = 1;
  }
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

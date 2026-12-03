import "dotenv/config";
import { pool } from "../src/lib/db";
import type { TaskInput } from "../src/lib/contracts";
import {
  createCategory,
  lockCategory,
  publishRule,
} from "../src/lib/server/categories";
import { pipelineVersions } from "../src/lib/server/batches";
import { advisory, json, transaction, type Db } from "../src/lib/server/db";
import {
  contentHash,
  embedTask,
  saveEmbedding,
} from "../src/lib/server/embedding";
import {
  candidates,
  evaluate,
  saveDecision,
  skipped,
} from "../src/lib/server/filter";
import { createMaterial, searchMaterial } from "../src/lib/server/materials";
import { resolveNames, writeContent } from "../src/lib/server/tasks";

const stableId = (number: number) =>
  "10000000-0000-4000-8000-" + String(number).padStart(12, "0");
const actor = { id: stableId(1), requestId: "seed:smoke" };
const categories = [
  { id: stableId(2), versionId: stableId(4), name: "示例工作台整理" },
  { id: stableId(3), versionId: stableId(5), name: "示例餐具归位" },
];
const batchId = stableId(6);
const imported = stableId(7);
const rejected = stableId(8);
const discarded = stableId(9);
function input(name: string, object: string, text: string): TaskInput {
  return {
    name,
    materials: [object],
    steps: [{ text, materialNames: [object] }],
  };
}
const approvedTask = input(
  "将托盘放入置物架",
  "示例塑料托盘",
  "手臂将托盘放入置物架",
);
const badTask = input("悬空倒置高脚杯", "示例高脚杯", "手臂倒置高脚杯");
const reason = "悬空倒置玻璃器皿容易滑落";

async function seedMaterial(
  db: Db,
  id: string,
  name: string,
  aliases: string[],
  purchased: boolean,
) {
  const {
    rows: [existing],
  } = await db.query<{ canonical_id: string }>(
    "select coalesce(merged_into_id,id) canonical_id from materials where id=$1",
    [id],
  );
  if (existing) return existing.canonical_id;
  const match = await searchMaterial(db, name);
  if (match.resolution === "matched" && match.candidates[0].score === 1)
    return match.candidates[0].materialId;
  return (
    await createMaterial(
      db,
      {
        name,
        aliases,
        purchaseStatus: purchased ? "purchased" : "unpurchased",
        availableQuantity: purchased ? 4 : 0,
      },
      actor,
      id,
    )
  ).id;
}
async function main() {
  if (process.argv.slice(2).join(" ") !== "--fixture smoke")
    throw new Error("用法 pnpm db:seed --fixture smoke");
  if (pipelineVersions().generator !== "fixture-generator@1")
    throw new Error("smoke seed requires MODEL_MODE=fixture");
  const [approvedVector, rejectedVector] = await Promise.all([
    embedTask(approvedTask),
    embedTask(badTask),
  ]);
  await transaction(async (db) => {
    await advisory(db, "seed:smoke");
    await db.query(
      `insert into users(id,username,password_hash,role,enabled) values($1,'__smoke_fixture__','disabled','task_operations',false) on conflict(id) do nothing`,
      [actor.id],
    );
    const tray = await seedMaterial(
      db,
      stableId(10),
      "示例塑料托盘",
      ["烟测托盘"],
      true,
    );
    const glass = await seedMaterial(
      db,
      stableId(11),
      "示例高脚杯",
      ["烟测杯具"],
      false,
    );
    for (const [index, category] of categories.entries()) {
      const exists = await db.query("select 1 from categories where id=$1", [
        category.id,
      ]);
      if (!exists.rowCount)
        await createCategory(
          db,
          {
            name: category.name,
            sceneDescription: "本地 smoke 样例",
            materialIds: [index ? glass : tray],
          },
          actor,
          category,
        );
    }
    const created = await db.query(
      `insert into tasks(id,category_id,source,import_key,name,status,current_content_hash)
   values($1,$2,'imported','smoke:approved',$3,'approved',$4) on conflict(id) do nothing`,
      [
        imported,
        categories[0].id,
        approvedTask.name,
        contentHash(approvedTask),
      ],
    );
    if (created.rowCount) {
      await writeContent(
        db,
        imported,
        approvedTask,
        await resolveNames(db, approvedTask, actor),
      );
      await saveEmbedding(
        db,
        imported,
        contentHash(approvedTask),
        approvedVector,
      );
    }
    const exists = await db.query("select 1 from batches where id=$1", [
      batchId,
    ]);
    if (exists.rowCount) return;
    const current = await lockCategory(db, categories[1].id);
    if (current.activeBatchId) throw new Error("smoke 分类有活动批次");
    const versions = pipelineVersions();
    await db.query(
      `insert into batches(id,category_id,created_by,status,rule_version_id,requested_count,config_snapshot,pipeline_versions,
   started_at,review_ready_at,submitted_at,submitted_by) values($1,$2,$3,'updating_rules',$4,2,'{}',$5,now(),now(),now(),$3)`,
      [
        batchId,
        current.id,
        actor.id,
        current.activeRuleVersionId,
        json(versions),
      ],
    );
    await db.query(
      "insert into batch_chunks(batch_id,first_seq,slot_count,attempts,accepted_at) values($1,1,2,1,now())",
      [batchId],
    );
    for (const [slot, id, task, status, vector] of [
      [1, rejected, badTask, "human_rejected", rejectedVector],
      [2, discarded, approvedTask, "machine_discarded", approvedVector],
    ] as const) {
      await db.query(
        "insert into batch_items(batch_id,seq,chunk_first_seq,candidate,generation_model_version) values($1,$2,1,$3,$4)",
        [batchId, slot, json(task), versions.generator],
      );
      await db.query(
        `insert into tasks(id,category_id,batch_id,batch_seq,rule_version_id,generation_model_version,source,name,status,negative_reason,current_content_hash)
   values($1,$2,$3,$4,$5,$6,'generated',$7,$8,$9,$10)`,
        [
          id,
          current.id,
          batchId,
          slot,
          current.activeRuleVersionId,
          versions.generator,
          task.name,
          status,
          slot === 1 ? reason : null,
          contentHash(task),
        ],
      );
      await writeContent(db, id, task, await resolveNames(db, task, actor));
      await saveEmbedding(db, id, contentHash(task), vector);
      if (slot === 1) {
        await saveDecision(
          db,
          batchId,
          slot,
          id,
          "seed:" + slot,
          {
            ...skipped("duplicate", task),
            outcome: "clear",
            evidence: "无重复",
          },
          versions,
        );
        await saveDecision(
          db,
          batchId,
          slot,
          id,
          "seed:" + slot,
          {
            ...skipped("negative_reason", task),
            outcome: "clear",
            evidence: "无历史否定依据",
          },
          versions,
        );
      } else {
        const hits = await candidates(
          db,
          "duplicate",
          vector,
          versions.embedding,
        );
        const duplicate = await evaluate(
          db,
          "duplicate",
          task,
          versions,
          vector,
        );
        if (
          !hits.some((hit) => hit.taskId === imported) ||
          duplicate.outcome !== "matched"
        )
          throw new Error("smoke 查重未命中");
        await saveDecision(
          db,
          batchId,
          slot,
          id,
          "seed:" + slot,
          duplicate,
          versions,
        );
        await saveDecision(
          db,
          batchId,
          slot,
          id,
          "seed:" + slot,
          skipped("negative_reason", task),
          versions,
        );
      }
    }
    const next = await publishRule(
      db,
      current,
      [{ key: "smoke-glass", prohibition: "禁止在悬空时倒置玻璃器皿", reason }],
      {
        type: "agent",
        batchId,
        modelVersion: versions.rules,
        promptVersion: versions.rulePrompt,
        noNewInput: false,
      },
    );
    await db.query(
      "update batches set status='completed',resulting_rule_version_id=$2,completed_at=now() where id=$1",
      [batchId, next.id],
    );
  });
  console.log("smoke fixture 已就绪");
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

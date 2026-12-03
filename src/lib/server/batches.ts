import type { z } from "zod";
import type {
  Batch,
  RuleEntry,
  TaskInput,
  listBatchesSchema,
} from "../contracts";
import { GENERATE_BATCH_QUEUE, RULE_BATCH_QUEUE, enqueue } from "../queue";
import { lockCategory, requireIdle, rule } from "./categories";
import {
  camel,
  event,
  fail,
  first,
  json,
  paginate,
  recent,
  Sql,
  type Actor,
  type Db,
} from "./db";
import { embeddingVersion, fixtureMode, requireIndex } from "./embedding";

export type CatalogEntry = { id: string; name: string; aliases: string[] };
export type BatchConfig = {
  name: string;
  sceneDescription: string;
  positiveGuidance: string;
  examples: TaskInput[];
  catalog: CatalogEntry[];
  rules: RuleEntry[];
};
export const pipelineVersions = () => ({
  generator: fixtureMode()
    ? "fixture-generator@1"
    : (process.env.OPENCODE_MODEL_VERSION ??
      process.env.OPENCODE_MODEL ??
      "opencode-go/deepseek-v4.1-flash"),
  rules: fixtureMode()
    ? "fixture-rules@1"
    : (process.env.OPENCODE_RULE_MODEL_VERSION ??
      process.env.OPENCODE_RULE_MODEL ??
      process.env.OPENCODE_MODEL ??
      "opencode-go/deepseek-v4.1-flash"),
  generatorModel: fixtureMode()
    ? null
    : (process.env.OPENCODE_MODEL ?? "opencode-go/deepseek-v4.1-flash"),
  ruleModel: fixtureMode()
    ? null
    : (process.env.OPENCODE_RULE_MODEL ??
      process.env.OPENCODE_MODEL ??
      "opencode-go/deepseek-v4.1-flash"),
  judgeModel: fixtureMode()
    ? null
    : (process.env.JUDGE_MODEL ?? "Qwen/Qwen3-32B"),
  embedding: embeddingVersion(),
  judge: fixtureMode()
    ? "fixture-judge@1"
    : (process.env.JUDGE_VERSION ?? "Qwen/Qwen3-32B@local"),
  generationPrompt: "task-generation-v1",
  rulePrompt: "rule-update-v1",
  judgePrompt: "task-filter-v1",
  policy: "cosine-top10-0.90-v1",
});
export type PipelineVersions = ReturnType<typeof pipelineVersions>;
const selectBatch = `select b.id,b.category_id,b.created_by,b.status,b.rule_version_id,b.resulting_rule_version_id,b.requested_count,b.created_at,b.started_at,
 b.review_ready_at,b.submitted_at,b.submitted_by,b.completed_at,b.updated_at,
 case when b.last_error_code is not null then jsonb_build_object('code',b.last_error_code,'failedItemSeq',b.failed_item_seq,'retryable',true) end error,
 jsonb_build_object('generatedCount',i.valid,'invalidCount',i.invalid,'filteredCount',t.total,
 'filterPassedCount',t.total-t.discarded,'machineDiscardedCount',t.discarded,'pendingReviewCount',t.pending,
 'reviewApprovedCount',t.approved,'humanRejectedCount',t.rejected,'restoredCount',t.restored,
 'reviewApprovalRate',t.approved::float8/nullif(t.approved+t.rejected,0)) progress
 from batches b
 cross join lateral(select count(*) filter(where candidate is not null) valid,count(*) filter(where invalid_code is not null) invalid from batch_items where batch_id=b.id) i
 cross join lateral(select count(*) total,count(*) filter(where d.discarded is true) discarded,count(*) filter(where t.status='pending_review') pending,
 count(*) filter(where t.status='approved' and d.discarded is null) approved,count(*) filter(where t.status='human_rejected') rejected,
 count(*) filter(where t.status='approved' and d.discarded is true) restored from tasks t
 left join lateral(select true discarded from filter_decisions f where f.task_id=t.id and f.phase='final' and f.outcome='matched' limit 1) d on true
 where t.batch_id=b.id) t`;
export async function batch(db: Db, id: string) {
  return camel<Batch>(await first(db, selectBatch + " where b.id=$1", [id]));
}
export async function listBatches(
  db: Db,
  q: z.infer<typeof listBatchesSchema>,
) {
  const sql = new Sql();
  sql.equal("category_id", q.categoryId);
  sql.equal("status", q.status);
  return paginate(db, selectBatch, sql, q, "batches", recent, camel<Batch>);
}
export async function lockBatch(db: Db, id: string) {
  const { category_id } = await first<{ category_id: string }>(
    db,
    "select category_id from batches where id=$1",
    [id],
  );
  await lockCategory(db, category_id);
  return first<{
    id: string;
    category_id: string;
    status: Batch["status"];
    run_epoch: number;
    active_job_id: string | null;
    config_snapshot: BatchConfig;
    pipeline_versions: PipelineVersions;
    rule_version_id: string;
    requested_count: number;
  }>(db, "select * from batches where id=$1 for update", [id]);
}
export async function createBatch(
  db: Db,
  input: { categoryId: string; count: number },
  actor: Actor,
) {
  const current = await lockCategory(db, input.categoryId);
  requireIdle(current);
  if (!current.enabled) fail("CATEGORY_DISABLED");
  await requireIndex(db);
  const active = await rule(db, current.id, current.activeRuleVersionId);
  const { rows: catalog } = await db.query<CatalogEntry>(
    `select cm.material_id id,n.name,array(select a.name from material_names a where a.material_id=cm.material_id and not a.is_primary order by a.name_key) aliases
 from category_materials cm join material_names n on n.material_id=cm.material_id and n.is_primary where cm.category_id=$1 order by n.name_key`,
    [current.id],
  );
  const config: BatchConfig = {
    name: current.name,
    sceneDescription: current.sceneDescription,
    positiveGuidance: current.positiveGuidance,
    examples: current.examples,
    catalog,
    rules: active.content,
  };
  const { id } = await first<{ id: string }>(
    db,
    `insert into batches(category_id,created_by,rule_version_id,requested_count,config_snapshot,pipeline_versions)
 values($1,$2,$3,$4,$5,$6) returning id`,
    [
      current.id,
      actor.id,
      active.id,
      input.count,
      json(config),
      json(pipelineVersions()),
    ],
  );
  await db.query(
    `insert into batch_chunks(batch_id,first_seq,slot_count) select $1,seq,least(20,$2-seq+1) from generate_series(1,$2::int,20) seq`,
    [id, input.count],
  );
  await enqueue(db, GENERATE_BATCH_QUEUE, { batchId: id, epoch: 1 }, "start");
  await event(db, actor, "batch", id, "create", {
    categoryId: current.id,
    ruleVersionId: active.id,
    requestedCount: input.count,
  });
  return batch(db, id);
}
export async function retryBatch(db: Db, id: string, actor: Actor) {
  const current = await lockBatch(db, id);
  if (
    current.status !== "rules_failed" &&
    current.status !== "generation_failed"
  )
    fail("BATCH_STATE_CONFLICT", { status: current.status });
  const rules = current.status === "rules_failed";
  const epoch = current.run_epoch + 1;
  await db.query(
    "update batches set status=$2,run_epoch=$3,last_error_code=null,failed_item_seq=null where id=$1",
    [id, rules ? "updating_rules" : "generating", epoch],
  );
  await enqueue(
    db,
    rules ? RULE_BATCH_QUEUE : GENERATE_BATCH_QUEUE,
    { batchId: id, epoch },
    "retry",
  );
  await event(db, actor, "batch", id, "retry", {
    before: current.status,
    epoch,
  });
  return batch(db, id);
}
export async function submitBatch(db: Db, id: string, actor: Actor) {
  const current = await lockBatch(db, id);
  if (current.status !== "reviewing")
    fail("BATCH_STATE_CONFLICT", { status: current.status });
  const { count } = await first<{ count: number }>(
    db,
    "select count(*)::int from tasks where batch_id=$1 and status='pending_review'",
    [id],
  );
  if (count) fail("REVIEW_INCOMPLETE", { pendingCount: count });
  await db.query(
    "update batches set status='updating_rules',submitted_by=$2,submitted_at=now() where id=$1",
    [id, actor.id],
  );
  await enqueue(
    db,
    RULE_BATCH_QUEUE,
    { batchId: id, epoch: current.run_epoch },
    "start",
  );
  await event(db, actor, "batch", id, "submit", {
    before: current.status,
    after: "updating_rules",
  });
  return batch(db, id);
}

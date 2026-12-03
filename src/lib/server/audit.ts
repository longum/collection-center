import type { z } from "zod";
import type {
  AuditSummary,
  DecisionLog,
  TaskDetail,
  labelAuditSchema,
  listAuditSchema,
  restoreTaskSchema,
  sampleAuditSchema,
} from "../contracts";
import {
  camel,
  event,
  fail,
  first,
  json,
  paginate,
  Sql,
  type Actor,
  type Db,
} from "./db";
import { contentHash, saveEmbedding } from "./embedding";
import {
  auditSelect,
  decisionSelect,
  hasEmbedding,
  lockTask,
  requireTaskMaterials,
  taskDetail,
  taskInput,
  taskSummary,
} from "./tasks";

const selectQueue = `select a.* from (${auditSelect}) a join tasks t on t.id=a.task_id`;
export async function auditDetail(db: Db, id: string) {
  const audit = camel<AuditSummary>(
    await first(db, auditSelect + " where id=$1", [id]),
  );
  const task = await taskSummary(db, audit.taskId);
  const decision = camel<DecisionLog>(
    await first(db, decisionSelect + " where id=$1", [audit.decisionId]),
  );
  return { ...audit, task, decision };
}
export async function listAudit(db: Db, q: z.infer<typeof listAuditSchema>) {
  const sql = new Sql();
  if (q.categoryId || q.batchId) {
    const related = new Sql();
    if (q.categoryId) related.where("t.category_id=" + sql.add(q.categoryId));
    if (q.batchId) related.where("t.batch_id=" + sql.add(q.batchId));
    sql.where(
      "exists(select 1 from tasks t where t.id=page.task_id and " +
        related.clauses.join(" and ") +
        ")",
    );
  }
  if (q.checkType)
    sql.where(
      "exists(select 1 from filter_decisions d where d.id=page.decision_id and d.check_type=" +
        sql.add(q.checkType) +
        ")",
    );
  if (!q.label || q.label === "pending") sql.where("label is null");
  else sql.equal("label", q.label);
  return paginate(
    db,
    selectQueue,
    sql,
    q,
    "audit",
    { key: "sampled_at", type: "timestamptz", ascending: true },
    camel<AuditSummary>,
  );
}
export async function sampleAudit(
  db: Db,
  q: z.infer<typeof sampleAuditSchema>,
  actor: Actor,
) {
  const sql = new Sql();
  sql.where("t.status='machine_discarded'");
  sql.where("not exists(select 1 from audit_samples a where a.task_id=t.id)");
  sql.equal("t.category_id", q.categoryId);
  sql.equal("t.batch_id", q.batchId);
  sql.equal("d.check_type", q.checkType);
  const actorParam = sql.add(actor.id);
  const capped = sql.add(q.count);
  const { rows } = await db.query(
    `insert into audit_samples(task_id,decision_id,sampled_by)
 select selected.id,selected.decision_id,${actorParam} from(
  select t.id,d.id decision_id from tasks t
  join filter_decisions d on d.task_id=t.id and d.phase='final' and d.outcome='matched'
  ${sql.whereSql} order by random() limit ${capped} for update of t skip locked
 ) selected on conflict(task_id) do nothing returning *`,
    sql.values,
  );
  const items = rows.map(camel<AuditSummary>);
  for (const item of items)
    await event(db, actor, "audit_sample", item.id, "sample", { after: item });
  return { items, requestedCount: q.count, actualCount: items.length };
}
async function recordLabel(
  db: Db,
  id: string,
  input: z.infer<typeof labelAuditSchema>,
  actor: Actor,
) {
  const before = camel<AuditSummary>(
    await first(db, auditSelect + " where id=$1 for update", [id]),
  );
  if (before.label) fail("AUDIT_ALREADY_LABELED", { label: before.label });
  await db.query(
    "update audit_samples set label=$2,label_note=$3,labeled_by=$4,labeled_at=now() where id=$1",
    [id, input.label, input.note ?? null, actor.id],
  );
  const after = await auditDetail(db, id);
  const d = after.decision;
  await db.query(
    `insert into evaluation_examples(task_id,audit_sample_id,source,check_type,expected_match,labeled_by,snapshot)
 values($1,$2,'audit',$3,$4,$5,$6)`,
    [
      after.taskId,
      id,
      d.checkType,
      input.label === "correct_discard",
      actor.id,
      json({
        target: d.targetSnapshot,
        candidates: d.candidates,
        policyVersion: d.policyVersion,
        originalDecision: d,
        humanReason: input.note ?? null,
      }),
    ],
  );
  await event(db, actor, "audit_sample", id, "label", { before, after });
  return after;
}
export const labelAudit = recordLabel;
export async function restoreTask(
  db: Db,
  id: string,
  input: z.infer<typeof restoreTaskSchema>,
  actor: Actor,
  vector?: number[],
): Promise<TaskDetail> {
  const before = await lockTask(db, id, input.revision, "restore");
  requireTaskMaterials(before);
  const decision = before.decisionLogs.find((log) => log.outcome === "matched");
  if (!decision) fail("TASK_STATE_CONFLICT");
  await db.query(
    "insert into audit_samples(task_id,decision_id,sampled_by) values($1,$2,$3) on conflict(task_id) do nothing",
    [id, decision.id, actor.id],
  );
  const sample = camel<AuditSummary>(
    await first(db, auditSelect + " where task_id=$1 for update", [id]),
  );
  if (sample.label === "correct_discard")
    fail("AUDIT_NOT_FALSE_POSITIVE", { auditId: sample.id });
  if (!sample.label)
    await recordLabel(
      db,
      sample.id,
      { label: "false_positive", note: input.note },
      actor,
    );
  if (!(await hasEmbedding(db, id))) {
    if (!vector) fail("EMBEDDING_UNAVAILABLE");
    await saveEmbedding(db, id, contentHash(taskInput(before)), vector);
  }
  await db.query(
    "update audit_samples set restored_at=now(),restored_by=$2 where id=$1",
    [sample.id, actor.id],
  );
  await db.query(
    "update tasks set status='approved',revision=revision+1,updated_at=now() where id=$1",
    [id],
  );
  const after = await taskDetail(db, id);
  await event(db, actor, "task", id, "restore", { before, after });
  return after;
}

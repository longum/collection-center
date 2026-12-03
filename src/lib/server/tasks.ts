import type { z } from "zod";
import { normalizeName } from "../contracts";
import type {
  AuditSummary,
  DecisionLog,
  MaterialChoice,
  MaterialHit,
  MaterialRef,
  TaskDetail,
  TaskInput,
  TaskLibrary,
  TaskSummary,
  ReviewDecision,
  TaskExportRow,
  confirmMaterialSchema,
  listReviewTasksSchema,
  listTasksSchema,
} from "../contracts";
import { lockBatch } from "./batches";
import {
  camel,
  checkRevision,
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
import {
  activeMaterial,
  createMaterial,
  lockMaterials,
  searchMaterial,
} from "./materials";
import { contentHash, embeddingVersion, saveEmbedding } from "./embedding";

export const taskSelect = `select t.id,t.name,t.category_id,t.batch_id,t.batch_seq,t.status,t.source,t.revision,t.created_at,t.updated_at,t.negative_reason,t.missed_check,
 (select count(*)::int from task_materials m where m.task_id=t.id and m.material_id is null) pending_material_count,
 (select d.check_type from filter_decisions d where d.task_id=t.id and d.phase='final' and d.outcome='matched' order by d.created_at,d.id limit 1) discard_check
 from tasks t`;
export const decisionSelect = `select id,check_type,outcome,evidence,target_snapshot,candidates,matched_candidate_key,embedding_version,judge_version,prompt_version,policy_version,created_at,latency_ms,failure_code from filter_decisions`;
export const auditSelect = `select id,task_id,decision_id,sampled_by,sampled_at,label,label_note,labeled_by,labeled_at,restored_by,restored_at from audit_samples`;
const stepSelect = `select s.seq,s.action text,array(select a.task_material_id from task_step_materials a where a.task_id=s.task_id and a.step_seq=s.seq order by a.task_material_id) material_ref_ids
 from task_steps s where s.task_id=$1 order by s.seq`;
export async function taskSummary(db: Db, id: string) {
  return camel<TaskSummary>(
    await first(db, taskSelect + " where t.id=$1", [id]),
  );
}
export async function taskDetail(db: Db, id: string): Promise<TaskDetail> {
  const row = await first(
    db,
    `select summary.*,t.rule_version_id,t.generation_model_version from (${taskSelect}) summary join tasks t on t.id=summary.id where t.id=$1`,
    [id],
  );
  const { rows: materials } = await db.query(
    `select tm.id ref_id,tm.input_name,tm.resolution,tm.candidate_snapshot candidates,
 case when m.id is not null then jsonb_build_object('id',m.id,'name',n.name,'availableQuantity',m.available_quantity,'purchaseStatus',m.purchase_status) end material
 from task_materials tm left join materials m on m.id=tm.material_id left join material_names n on n.material_id=m.id and n.is_primary
 where tm.task_id=$1 order by tm.input_key`,
    [id],
  );
  const { rows: steps } = await db.query(stepSelect, [id]);
  const { rows: decisions } = await db.query(
    decisionSelect +
      " where phase='final' and (task_id=$1 or (batch_id=$2 and batch_seq=$3)) order by created_at,id",
    [id, row.batch_id, row.batch_seq],
  );
  const {
    rows: [audit],
  } = await db.query(auditSelect + " where task_id=$1", [id]);
  return {
    ...camel<
      Omit<TaskDetail, "materials" | "steps" | "decisionLogs" | "audit">
    >(row),
    materials: materials.map(camel<MaterialRef>),
    steps: steps.map(camel<TaskDetail["steps"][number]>),
    decisionLogs: decisions.map(camel<DecisionLog>),
    audit: audit ? camel<AuditSummary>(audit) : null,
  };
}
export const libraryStatus = {
  approved: "approved",
  "human-rejected": "human_rejected",
  "machine-discarded": "machine_discarded",
} as const;
export function taskFilters(
  library: TaskLibrary,
  q: z.infer<typeof listTasksSchema>,
) {
  const sql = new Sql();
  sql.equal("status", libraryStatus[library]);
  sql.equal("category_id", q.categoryId);
  sql.equal("batch_id", q.batchId);
  sql.contains("name", q.q);
  sql.dateRange("created_at", q);
  if (q.materialId)
    sql.where(
      "exists(select 1 from task_materials m where m.task_id=page.id and m.material_id=" +
        sql.add(q.materialId) +
        ")",
    );
  if (q.negativeReason !== undefined && library !== "human-rejected")
    fail("VALIDATION_ERROR", {
      fields: [{ path: "negativeReason", message: "仅人工拒绝库支持此筛选" }],
    });
  if (q.checkType !== undefined && library !== "machine-discarded")
    fail("VALIDATION_ERROR", {
      fields: [{ path: "checkType", message: "仅机器舍弃库支持此筛选" }],
    });
  sql.contains("negative_reason", q.negativeReason);
  sql.equal("discard_check", q.checkType);
  return sql;
}
export async function listTasks(
  db: Db,
  library: TaskLibrary,
  q: z.infer<typeof listTasksSchema>,
) {
  return paginate(
    db,
    taskSelect,
    taskFilters(library, q),
    q,
    "library/" + library,
    recent,
    camel<TaskSummary>,
  );
}
export async function listReview(
  db: Db,
  q: z.infer<typeof listReviewTasksSchema>,
) {
  const sql = new Sql();
  sql.where(
    "exists(select 1 from batches b where b.id=page.batch_id and b.status='reviewing')",
  );
  sql.equal("status", "pending_review");
  sql.equal("category_id", q.categoryId);
  sql.equal("batch_id", q.batchId);
  return paginate(
    db,
    taskSelect,
    sql,
    q,
    "review",
    { ...recent, ascending: true },
    camel<TaskSummary>,
  );
}
export async function reviewDetail(db: Db, id: string) {
  const result = await taskDetail(db, id);
  if (result.status !== "pending_review") fail("NOT_FOUND");
  await first(db, "select 1 from batches where id=$1 and status='reviewing'", [
    result.batchId,
  ]);
  return result;
}
export function taskInput(detail: TaskDetail): TaskInput {
  const names = new Map(
    detail.materials.map((ref) => [ref.refId, ref.inputName]),
  );
  return {
    name: detail.name,
    materials: detail.materials.map((ref) => ref.inputName),
    steps: detail.steps.map((step) => ({
      text: step.text,
      materialNames: step.materialRefIds.map((id) => names.get(id)!),
    })),
  };
}
type Resolved = {
  inputName: string;
  id: string | null;
  resolution: MaterialRef["resolution"];
  candidates: MaterialHit[];
  refId?: string;
};
async function chosen(
  db: Db,
  choice: MaterialChoice,
  actor: Actor,
): Promise<Pick<Resolved, "id" | "resolution">> {
  return choice.choice === "new"
    ? {
        id: (await createMaterial(db, { name: choice.name }, actor)).id,
        resolution: "confirmed_new",
      }
    : {
        id: (await activeMaterial(db, choice.materialId)).id,
        resolution: "confirmed_existing",
      };
}
export async function resolveNames(
  db: Db,
  input: TaskInput,
  actor: Actor | null,
  previous: MaterialRef[] = [],
  choices: MaterialChoice[] = [],
) {
  const old = new Map(
    previous.map((ref) => [normalizeName(ref.inputName), ref]),
  );
  const selected = new Map(
    choices.map((choice) => [normalizeName(choice.inputName), choice]),
  );
  if (selected.size !== choices.length)
    fail("VALIDATION_ERROR", {
      fields: [{ path: "materialChoices", message: "物料选择重复" }],
    });
  const resolved: Resolved[] = [];
  for (const inputName of input.materials) {
    const key = normalizeName(inputName);
    const kept = old.get(key);
    const choice = selected.get(key);
    const match = kept ? null : await searchMaterial(db, inputName);
    let item: Resolved;
    if (kept)
      item = {
        inputName,
        id: kept.material?.id ?? null,
        resolution: kept.resolution,
        candidates: kept.candidates,
        refId: kept.refId,
      };
    else if (match?.resolution === "matched")
      item = {
        inputName,
        id: match.candidates[0].materialId,
        resolution: "matched",
        candidates: match.candidates,
      };
    else if (match?.resolution === "new")
      item = {
        inputName,
        id: (await createMaterial(db, { name: inputName }, actor)).id,
        resolution: "auto_created",
        candidates: match.candidates,
      };
    else
      item = {
        inputName,
        id: null,
        resolution: "pending",
        candidates: match?.candidates ?? [],
      };
    if (choice) {
      if (item.id || !actor)
        fail("VALIDATION_ERROR", {
          fields: [
            { path: "materialChoices", message: "仅待确认物料可提交选择" },
          ],
        });
      item = { ...item, ...(await chosen(db, choice, actor)) };
      selected.delete(key);
    }
    resolved.push(item);
  }
  if (selected.size)
    fail("VALIDATION_ERROR", {
      fields: [{ path: "materialChoices", message: "选择的物料不在任务中" }],
    });
  return resolved;
}
function requireConfirmed(refs: Resolved[]) {
  const pending = refs
    .filter((ref) => ref.id === null)
    .map((ref) => ({
      inputName: ref.inputName,
      refId: ref.refId ?? null,
      candidates: ref.candidates,
    }));
  if (pending.length) fail("UNCONFIRMED_MATERIALS", { materials: pending });
}
export async function writeContent(
  db: Db,
  id: string,
  input: TaskInput,
  refs: Resolved[],
) {
  await db.query("delete from task_steps where task_id=$1", [id]);
  await db.query("delete from task_materials where task_id=$1", [id]);
  const byKey = new Map<string, string>();
  for (const ref of refs) {
    const key = normalizeName(ref.inputName);
    const row = await first<{ id: string }>(
      db,
      `insert into task_materials(task_id,id,input_name,input_key,material_id,resolution,candidate_snapshot)
 values($1,coalesce($2::uuid,gen_random_uuid()),$3,$4,$5,$6,$7) returning id`,
      [
        id,
        ref.refId ?? null,
        ref.inputName,
        key,
        ref.id,
        ref.resolution,
        json(ref.candidates),
      ],
    );
    byKey.set(key, row.id);
  }
  for (const [index, step] of input.steps.entries()) {
    await db.query(
      "insert into task_steps(task_id,seq,action) values($1,$2,$3)",
      [id, index + 1, step.text],
    );
    if (step.materialNames.length)
      await db.query(
        `insert into task_step_materials(task_id,step_seq,task_material_id)
  select $1,$2,unnest($3::uuid[])`,
        [
          id,
          index + 1,
          [
            ...new Set(
              step.materialNames.map((name) => byKey.get(normalizeName(name))!),
            ),
          ],
        ],
      );
  }
}
export async function lockTask(
  db: Db,
  id: string,
  revision: number,
  mode: "review" | "restore" | "confirm",
) {
  await lockMaterials(db);
  const { batch_id } = await first<{ batch_id: string | null }>(
    db,
    "select batch_id from tasks where id=$1",
    [id],
  );
  if (!batch_id) fail("TASK_STATE_CONFLICT");
  const batch = await lockBatch(db, batch_id);
  await first(db, "select id from tasks where id=$1 for update", [id]);
  const before = await taskDetail(db, id);
  const review =
    before.status === "pending_review" && batch.status === "reviewing";
  const restore = before.status === "machine_discarded";
  if (
    !(mode === "review"
      ? review
      : mode === "restore"
        ? restore
        : review || restore)
  )
    fail("TASK_STATE_CONFLICT", { status: before.status });
  checkRevision(revision, before.revision);
  return before;
}
export async function confirmMaterial(
  db: Db,
  id: string,
  refId: string,
  input: z.infer<typeof confirmMaterialSchema>,
  actor: Actor,
) {
  const before = await lockTask(db, id, input.revision, "confirm");
  const ref = before.materials.find((value) => value.refId === refId);
  if (!ref) fail("NOT_FOUND");
  if (ref.resolution !== "pending")
    fail("TASK_STATE_CONFLICT", { resolution: ref.resolution });
  const result = await chosen(
    db,
    { ...input, inputName: ref.inputName },
    actor,
  );
  await db.query(
    "update task_materials set material_id=$3,resolution=$4 where task_id=$1 and id=$2",
    [id, refId, result.id, result.resolution],
  );
  await db.query(
    "update tasks set revision=revision+1,updated_at=now() where id=$1",
    [id],
  );
  const after = await taskDetail(db, id);
  await event(db, actor, "task", id, "confirm_material", {
    before: ref,
    after: after.materials.find((value) => value.refId === refId),
  });
  return after;
}
export function requireTaskMaterials(detail: TaskDetail) {
  requireConfirmed(
    detail.materials.map((ref) => ({
      inputName: ref.inputName,
      id: ref.material?.id ?? null,
      resolution: ref.resolution,
      candidates: ref.candidates,
      refId: ref.refId,
    })),
  );
}
export async function decideTask(
  db: Db,
  id: string,
  input: ReviewDecision,
  actor: Actor,
  vector?: number[],
) {
  const before = await lockTask(db, id, input.revision, "review");
  if (input.action === "edit_approve") {
    const refs = await resolveNames(
      db,
      input.task,
      actor,
      before.materials,
      input.materialChoices,
    );
    requireConfirmed(refs);
    await writeContent(db, id, input.task, refs);
    const hash = contentHash(input.task);
    if (!vector) fail("EMBEDDING_UNAVAILABLE");
    await saveEmbedding(db, id, hash, vector);
    await db.query(
      "update tasks set name=$2,current_content_hash=$3 where id=$1",
      [id, input.task.name, hash],
    );
  } else if (input.action === "approve") requireTaskMaterials(before);
  if (input.action === "reject" && input.missedCheck) {
    const decision = before.decisionLogs.findLast(
      (log) => log.checkType === input.missedCheck,
    );
    await db.query(
      `insert into evaluation_examples(task_id,source,check_type,expected_match,labeled_by,snapshot) values($1,'missed_check',$2,true,$3,$4)`,
      [
        id,
        input.missedCheck,
        actor.id,
        json({
          target: decision?.targetSnapshot ?? taskInput(before),
          candidates: decision?.candidates ?? [],
          policyVersion: decision?.policyVersion ?? null,
          originalDecision: decision ?? null,
          humanReason: input.negativeReason,
        }),
      ],
    );
  }
  await db.query(
    "update tasks set status=$2,negative_reason=$3,missed_check=$4,revision=revision+1,updated_at=now() where id=$1",
    [
      id,
      input.action === "reject" ? "human_rejected" : "approved",
      input.action === "reject" ? input.negativeReason : null,
      input.action === "reject" ? (input.missedCheck ?? null) : null,
    ],
  );
  const after = await taskDetail(db, id);
  await event(db, actor, "task", id, input.action, { before, after });
  return after;
}
export async function hasEmbedding(db: Db, id: string) {
  const { rowCount } = await db.query(
    `select 1 from task_embeddings e join tasks t on t.id=e.task_id and t.current_content_hash=e.content_hash where t.id=$1 and e.model_version=$2`,
    [id, embeddingVersion()],
  );
  return Boolean(rowCount);
}
export function exportTask(
  detail: TaskDetail,
  categoryName: string,
): TaskExportRow {
  const {
    id,
    categoryId,
    name,
    status,
    source,
    batchId,
    ruleVersionId,
    generationModelVersion,
    negativeReason,
    missedCheck,
    createdAt,
    updatedAt,
  } = detail;
  const refs = new Map(detail.materials.map((ref) => [ref.refId, ref]));
  const materials = [
    ...new Map(
      detail.materials.map((ref) => [
        ref.material?.id ?? ref.refId,
        {
          materialId: ref.material?.id ?? null,
          name: ref.material?.name ?? ref.inputName,
          purchaseStatus: ref.material?.purchaseStatus ?? null,
          availableQuantity: ref.material?.availableQuantity ?? null,
          unresolvedRefId: ref.material ? null : ref.refId,
        },
      ]),
    ).values(),
  ];
  const steps = detail.steps.map((step) => ({
    seq: step.seq,
    text: step.text,
    materialIds: [
      ...new Set(
        step.materialRefIds.flatMap((id) => refs.get(id)?.material?.id ?? []),
      ),
    ],
    unresolvedRefIds: step.materialRefIds.filter(
      (id) => !refs.get(id)?.material,
    ),
  }));
  return {
    schemaVersion: 1,
    id,
    categoryId,
    categoryName,
    name,
    status,
    source,
    batchId,
    ruleVersionId,
    generationModelVersion,
    negativeReason,
    missedCheck,
    materials,
    steps,
    createdAt,
    updatedAt,
    ...(status === "machine_discarded"
      ? {
          discardDecision: detail.decisionLogs.find(
            (log) => log.outcome === "matched",
          ),
        }
      : {}),
  };
}

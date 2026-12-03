import { randomUUID } from "node:crypto";
import {
  normalizeName,
  taskInputSchema,
  type RuleEntry,
  type TaskInput,
} from "../lib/contracts";
import { pool } from "../lib/db";
import {
  enqueue,
  GENERATE_BATCH_QUEUE,
  RULE_BATCH_QUEUE,
  type BatchJob,
} from "../lib/queue";
import { lockBatch, pipelineVersions } from "../lib/server/batches";
import { category, compareRules, publishRule } from "../lib/server/categories";
import {
  event,
  first,
  json,
  stable,
  transaction,
  type Db,
} from "../lib/server/db";
import { contentHash, embedTask, saveEmbedding } from "../lib/server/embedding";
import { evaluate, saveDecision, skipped } from "../lib/server/filter";
import { lockMaterials } from "../lib/server/materials";
import {
  resolveNames,
  taskDetail,
  taskInput,
  writeContent,
} from "../lib/server/tasks";
import {
  providerFor,
  type ModelContext,
  type Rejection,
  type RuleProposal,
} from "./models";

type State = Awaited<ReturnType<typeof lockBatch>>;
type Job = BatchJob & { id: string };
const current = (state: State, job: Job, stage: State["status"]) =>
  state.status === stage &&
  state.run_epoch === job.epoch &&
  state.active_job_id === job.id;
const canonical = (task: TaskInput) =>
  stable({
    name: normalizeName(task.name),
    materials: task.materials.map(normalizeName).sort(),
    steps: task.steps.map((step) => ({
      text: normalizeName(step.text),
      materialNames: step.materialNames.map(normalizeName).sort(),
    })),
  });

export async function runBatch(
  job: Job,
  stage: "generating" | "updating_rules",
) {
  const lock = await pool.connect();
  const controller = new AbortController();
  const stop = () => controller.abort(new Error("Worker lock connection lost"));
  lock.on("error", stop);
  let taken = false;
  try {
    const { locked } = await first<{ locked: boolean }>(
      lock,
      "select pg_try_advisory_lock(hashtextextended($1,0)) locked",
      ["worker:" + job.batchId],
    );
    taken = locked;
    if (!taken) throw new Error("Batch is already executing");
    const state = await transaction(async (db) => {
      const state = await lockBatch(db, job.batchId);
      if (!current(state, job, stage)) return null;
      if (stage === "generating")
        await db.query(
          "update batches set started_at=coalesce(started_at,now()),updated_at=now() where id=$1",
          [job.batchId],
        );
      return state;
    });
    if (!state) return;
    const versions = state.pipeline_versions;
    const local = pipelineVersions();
    if (stable(versions) !== stable(local))
      throw new Error("Worker pipeline configuration no longer matches batch");
    const context = {
      batchId: job.batchId,
      epoch: job.epoch,
      versions,
      signal: controller.signal,
    };
    if (stage === "generating") await runGeneration(job, state, context);
    else await runRules(job, state, context);
  } finally {
    if (taken && !controller.signal.aborted)
      await lock
        .query("select pg_advisory_unlock(hashtextextended($1,0))", [
          "worker:" + job.batchId,
        ])
        .catch(stop);
    lock.removeListener("error", stop);
    lock.release(controller.signal.aborted);
  }
}
async function updateJob(
  job: Job,
  phase: "generating" | "updating_rules",
  context: ModelContext,
  work: (db: Db, state: State) => Promise<void>,
  materials = false,
) {
  await transaction(async (db) => {
    if (materials) await lockMaterials(db);
    const state = await lockBatch(db, job.batchId);
    if (!current(state, job, phase)) return;
    context.signal.throwIfAborted();
    await work(db, state);
    context.signal.throwIfAborted();
  });
}
const pendingQuery = `select i.seq,i.candidate from batch_items i
 left join tasks t on t.batch_id=i.batch_id and t.batch_seq=i.seq
 where i.batch_id=$1 and i.candidate is not null and t.id is null order by i.seq limit 5`;
const chunkQuery =
  "select first_seq,slot_count from batch_chunks where batch_id=$1 and accepted_at is null order by first_seq limit 1";
async function finishGenerationUnit(db: Db, job: Job) {
  const {
    rows: [filter],
  } = await db.query(pendingQuery, [job.batchId]);
  const {
    rows: [chunk],
  } = await db.query(chunkQuery, [job.batchId]);
  if (filter || chunk) {
    await enqueue(
      db,
      GENERATE_BATCH_QUEUE,
      job,
      filter ? "filter:" + filter.seq : "chunk:" + chunk.first_seq,
    );
  } else {
    await db.query(
      "update batches set status='reviewing',review_ready_at=now(),updated_at=now(),active_job_id=null where id=$1",
      [job.batchId],
    );
    await event(db, null, "batch", job.batchId, "review_ready", {
      epoch: job.epoch,
      jobId: job.id,
    });
  }
}
async function runGeneration(job: Job, state: State, context: ModelContext) {
  const { rows: pending } = await pool.query<{
    seq: number;
    candidate: TaskInput;
  }>(pendingQuery, [job.batchId]);
  if (pending.length) {
    for (const row of pending)
      await filterItem(job, state, context, row.seq, row.candidate);
    await updateJob(job, "generating", context, (db) =>
      finishGenerationUnit(db, job),
    );
    return;
  }
  const {
    rows: [chunk],
  } = await pool.query<{ first_seq: number; slot_count: number }>(chunkQuery, [
    job.batchId,
  ]);
  if (!chunk) {
    await updateJob(job, "generating", context, (db) =>
      finishGenerationUnit(db, job),
    );
    return;
  }
  const { rows: items } = await pool.query<{ candidate: TaskInput }>(
    `select candidate from batch_items where batch_id=$1 and candidate is not null order by seq`,
    [job.batchId],
  );
  const accepted = items.map((row) => row.candidate);
  await updateJob(job, "generating", context, async (db) => {
    await db.query(
      "update batch_chunks set attempts=attempts+1 where batch_id=$1 and first_seq=$2",
      [job.batchId, chunk.first_seq],
    );
  });
  const {
    rows: [previousSession],
  } = await pool.query<{ session_id: string }>(
    `select session_id from batch_chunks
 where batch_id=$1 and session_id is not null and first_seq<=$2 order by first_seq desc limit 1`,
    [job.batchId, chunk.first_seq],
  );
  const output = await providerFor(context.versions).generate(
    context,
    state.config_snapshot,
    chunk.first_seq,
    chunk.slot_count,
    accepted,
    {
      lastSessionId: previousSession?.session_id ?? null,
      keep: chunk.first_seq + chunk.slot_count - 1 < state.requested_count,
      started: async (sessionId, promptHash) => {
        await updateJob(job, "generating", context, async (db) => {
          await db.query(
            "update batch_chunks set session_id=$3 where batch_id=$1 and first_seq=$2",
            [job.batchId, chunk.first_seq, sessionId],
          );
          await event(db, null, "batch", job.batchId, "generation_prompt", {
            sessionId,
            promptHash,
            firstSeq: chunk.first_seq,
            epoch: job.epoch,
            jobId: job.id,
            versions: context.versions,
          });
        });
      },
    },
  );
  const seen = new Set(accepted.map(canonical));
  await updateJob(job, "generating", context, async (db) => {
    for (let index = 0; index < chunk.slot_count; index++) {
      const parsed = taskInputSchema.safeParse(output[index]);
      const key = parsed.success ? canonical(parsed.data) : null;
      const invalid =
        key === null
          ? index >= output.length
            ? "MISSING_OUTPUT"
            : "INVALID_OUTPUT"
          : seen.has(key)
            ? "DUPLICATE_IN_BATCH"
            : null;
      if (key !== null) seen.add(key);
      await db.query(
        `insert into batch_items(batch_id,seq,chunk_first_seq,candidate,generation_model_version,invalid_code) values($1,$2,$3,$4,$5,$6)`,
        [
          job.batchId,
          chunk.first_seq + index,
          chunk.first_seq,
          parsed.success && !invalid ? json(parsed.data) : null,
          invalid ? null : context.versions.generator,
          invalid,
        ],
      );
    }
    await db.query(
      "update batch_chunks set accepted_at=now() where batch_id=$1 and first_seq=$2",
      [job.batchId, chunk.first_seq],
    );
    if (output.length > chunk.slot_count)
      await event(db, null, "batch", job.batchId, "excess_output", {
        firstSeq: chunk.first_seq,
        ignored: output.length - chunk.slot_count,
      });
    await finishGenerationUnit(db, job);
  });
}
async function filterItem(
  job: Job,
  state: State,
  context: ModelContext,
  seq: number,
  task: TaskInput,
) {
  const attempt = job.epoch + ":" + seq + ":" + randomUUID();
  const vector = await embedTask(task, context.signal).catch(() => null);
  const duplicate = vector
    ? await evaluate(
        pool,
        "duplicate",
        task,
        context.versions,
        vector,
        undefined,
        context.signal,
      )
    : {
        ...skipped("duplicate", task),
        outcome: "unavailable" as const,
        evidence: "EMBEDDING_UNAVAILABLE",
        failure: "EMBEDDING_UNAVAILABLE",
      };
  const decisions = [duplicate];
  if (duplicate.outcome !== "unavailable") {
    decisions.push(
      duplicate.outcome === "matched"
        ? skipped("negative_reason", task)
        : await evaluate(
            pool,
            "negative_reason",
            task,
            context.versions,
            vector,
            undefined,
            context.signal,
          ),
    );
  }
  const failed = decisions.find(
    (decision) => decision.outcome === "unavailable",
  );
  if (failed || !vector) {
    await updateJob(job, "generating", context, async (db) => {
      for (const decision of decisions)
        await saveDecision(
          db,
          job.batchId,
          seq,
          null,
          attempt,
          decision,
          context.versions,
        );
    });
    throw new Error(failed?.failure ?? "EMBEDDING_UNAVAILABLE");
  }
  await updateJob(
    job,
    "generating",
    context,
    async (db) => {
      const exists = await db.query(
        "select 1 from tasks where batch_id=$1 and batch_seq=$2",
        [job.batchId, seq],
      );
      if (exists.rowCount) return;
      const refs = await resolveNames(db, task, null);
      const hash = contentHash(task);
      const discard = decisions.some(
        (decision) => decision.outcome === "matched",
      );
      const { id } = await first<{ id: string }>(
        db,
        `insert into tasks(category_id,batch_id,batch_seq,rule_version_id,generation_model_version,source,name,status,current_content_hash)
  values($1,$2,$3,$4,$5,'generated',$6,$7,$8) returning id`,
        [
          state.category_id,
          job.batchId,
          seq,
          state.rule_version_id,
          context.versions.generator,
          task.name,
          discard ? "machine_discarded" : "pending_review",
          hash,
        ],
      );
      await writeContent(db, id, task, refs);
      await saveEmbedding(db, id, hash, vector, context.versions.embedding);
      for (const decision of decisions)
        await saveDecision(
          db,
          job.batchId,
          seq,
          id,
          attempt,
          decision,
          context.versions,
        );
    },
    true,
  );
}
function validateRules(
  context: ModelContext,
  sequence: number,
  previous: RuleEntry[],
  proposal: RuleProposal,
  rejections: Rejection[],
) {
  const currentKeys = new Set(previous.map((item) => item.key));
  const submittedKeys = new Set<string>();
  const evidence = new Map<string, RuleProposal["changes"][number]>();
  const allowed = new Set(rejections.map((item) => item.id));
  for (const change of proposal.changes) {
    if (
      evidence.has(change.key) ||
      change.sourceTaskIds.some((id) => !allowed.has(id))
    )
      throw new Error("Rule changes contained invalid evidence");
    evidence.set(change.key, change);
  }
  const mapping = new Map<string, string>();
  const temporary = proposal.rules.map((entry, index) => {
    const key = entry.key ?? "new-" + (index + 1);
    if (submittedKeys.has(key)) throw new Error("Duplicate rule key");
    submittedKeys.add(key);
    if (
      currentKeys.has(key) ||
      context.versions.rules.startsWith("fixture-rules@")
    )
      return { ...entry, key };
    mapping.set(
      key,
      "rule-" + context.batchId + "-" + sequence + "-" + (index + 1),
    );
    return { ...entry, key };
  });
  const changeSet = compareRules(previous, temporary);
  const affected = new Set(
    [...changeSet.added, ...changeSet.removed, ...changeSet.changed].map(
      (item) => item.key,
    ),
  );
  if (
    affected.size !== evidence.size ||
    [...affected].some((key) => !evidence.has(key))
  )
    throw new Error("Rule changes lack matching rejection evidence");
  return {
    rules: temporary.map((entry) => ({
      ...entry,
      key: mapping.get(entry.key) ?? entry.key,
    })),
    changes: proposal.changes.map((change) => ({
      ...change,
      key: mapping.get(change.key) ?? change.key,
    })),
  };
}
async function runRules(job: Job, state: State, context: ModelContext) {
  const {
    rows: [last],
  } = await pool.query<{
    seq: number;
    input_task_ids: string[];
    proposed_rules: RuleEntry[];
  }>(
    `select seq,input_task_ids,proposed_rules
 from rule_update_steps where batch_id=$1 order by seq desc limit 1`,
    [job.batchId],
  );
  const { rows } = await pool.query<{ id: string; negative_reason: string }>(
    `select id,negative_reason from tasks
 where batch_id=$1 and status='human_rejected' and missed_check is null and ($2::uuid is null or id>$2)
 order by id limit 25`,
    [job.batchId, last?.input_task_ids.at(-1) ?? null],
  );
  const previous = last?.proposed_rules ?? state.config_snapshot.rules;
  if (!rows.length) {
    await updateJob(job, "updating_rules", context, async (db) => {
      const value = await category(db, state.category_id);
      if (value.activeRuleVersionId !== state.rule_version_id)
        throw new Error("Active rule diverged");
      const next = await publishRule(db, value, previous, {
        type: "agent",
        batchId: job.batchId,
        modelVersion: context.versions.rules,
        promptVersion: context.versions.rulePrompt,
        noNewInput: !last,
      });
      await db.query(
        "update batches set status='completed',resulting_rule_version_id=$2,completed_at=now(),updated_at=now(),active_job_id=null where id=$1",
        [job.batchId, next.id],
      );
      await event(db, null, "batch", job.batchId, "complete", {
        ruleVersionId: next.id,
        epoch: job.epoch,
        jobId: job.id,
      });
    });
    return;
  }
  const rejections: Rejection[] = [];
  let size = 0;
  for (const row of rows) {
    const rejection = {
      id: row.id,
      task: taskInput(await taskDetail(pool, row.id)),
      reason: row.negative_reason,
    };
    size += Buffer.byteLength(json(rejection));
    if (rejections.length && size > 60_000) break;
    rejections.push(rejection);
  }
  const sequence = (last?.seq ?? 0) + 1;
  const proposal = await providerFor(context.versions).rules(
    context,
    previous,
    rejections,
  );
  const result = validateRules(
    context,
    sequence,
    previous,
    proposal,
    rejections,
  );
  await updateJob(job, "updating_rules", context, async (db) => {
    await db.query(
      `insert into rule_update_steps(batch_id,seq,input_task_ids,proposed_rules,proposed_changes)
  values($1,$2,$3,$4,$5)`,
      [
        job.batchId,
        sequence,
        rejections.map((item) => item.id),
        json(result.rules),
        json(result.changes),
      ],
    );
    await enqueue(db, RULE_BATCH_QUEUE, job, "group:" + sequence);
  });
}
export async function reconcileJobs() {
  const { rows } = await pool.query<{
    id: string;
    active_job_id: string;
    run_epoch: number;
  }>(`select b.id,b.active_job_id,b.run_epoch from batches b
 where (exists(select 1 from pgboss.job j where j.id=b.active_job_id and j.state in ('failed','cancelled'))
  or exists(select 1 from pgboss.archive j where j.id=b.active_job_id and j.state in ('failed','cancelled')))
 and b.status in ('generating','updating_rules') limit 100`);
  for (const row of rows)
    await transaction(async (db) => {
      const value = await lockBatch(db, row.id);
      if (
        value.active_job_id !== row.active_job_id ||
        value.run_epoch !== row.run_epoch ||
        !["generating", "updating_rules"].includes(value.status)
      )
        return;
      const rules = value.status === "updating_rules";
      const {
        rows: [failure],
      } = rules
        ? { rows: [] }
        : await db.query<{ batch_seq: number; failure_code: string }>(
            `select d.batch_seq,d.failure_code from filter_decisions d
   left join tasks t on t.batch_id=d.batch_id and t.batch_seq=d.batch_seq where d.batch_id=$1 and d.failure_code is not null and t.id is null
   and split_part(d.attempt_key,':',1)=$2 order by d.created_at desc limit 1`,
            [row.id, String(row.run_epoch)],
          );
      const code =
        failure?.failure_code ??
        (rules ? "RULE_UPDATE_FAILED" : "GENERATION_FAILED");
      await db.query(
        "update batches set status=$2,last_error_code=$3,failed_item_seq=$4,updated_at=now() where id=$1",
        [
          row.id,
          rules ? "rules_failed" : "generation_failed",
          code,
          failure?.batch_seq ?? null,
        ],
      );
      await event(db, null, "batch", row.id, "worker_failed", {
        code,
        epoch: row.run_epoch,
        jobId: row.active_job_id,
        seq: failure?.batch_seq ?? null,
      });
    });
}

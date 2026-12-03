import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { pool } from "../../src/lib/db";
import {
  getBoss,
  GENERATE_BATCH_QUEUE,
  RULE_BATCH_QUEUE,
  type BatchJob,
} from "../../src/lib/queue";
import { handle } from "../../src/lib/server/routes";
import { hashPassword } from "../../src/lib/server/auth";
import { runBatch } from "../../src/worker/run-batch";
import {
  contentHash,
  embedTask,
  embeddingVersion,
} from "../../src/lib/server/embedding";
import { candidates } from "../../src/lib/server/filter";
import {
  auditDetailSchema,
  batchSchema,
  categorySchema,
  errorResponseSchema,
  evaluationExportRowSchema,
  materialSchema,
  mergeMaterialResultSchema,
  pageSchema,
  ruleDiffSchema,
  ruleVersionSchema,
  taskDetailSchema,
  taskExportRowSchema,
  taskSummarySchema,
  userSchema,
  type Batch,
  type TaskInput,
} from "../../src/lib/contracts";

const testing =
  process.env.DATABASE_URL &&
  (!process.env.MODEL_MODE || process.env.MODEL_MODE === "fixture");
test("fixture HTTP 闭环", { skip: !testing, timeout: 90_000 }, async (t) => {
  const origin = process.env.TEST_BACKEND_URL ?? "http://localhost:3000";
  if (process.env.TEST_BACKEND_URL === undefined)
    process.env.APP_ORIGIN = origin;
  const suffix = randomUUID().slice(0, 12);
  const pass = randomUUID();
  const username = "suite-" + suffix;
  const buyer = "buyer-" + suffix;
  const hash = await hashPassword(pass);
  const boss = process.env.TEST_BACKEND_URL ? null : await getBoss();
  if (boss) {
    await boss.work<BatchJob>(
      GENERATE_BATCH_QUEUE,
      { pollingIntervalSeconds: 1 },
      async (jobs) => {
        for (const job of jobs)
          await runBatch({ ...job.data, id: job.id }, "generating");
      },
    );
    await boss.work<BatchJob>(
      RULE_BATCH_QUEUE,
      { pollingIntervalSeconds: 1 },
      async (jobs) => {
        for (const job of jobs)
          await runBatch({ ...job.data, id: job.id }, "updating_rules");
      },
    );
  }
  t.after(async () => {
    await boss?.stop({ graceful: true, wait: true, timeout: 5000 });
    await pool.end();
  });
  await pool.query(
    "insert into users(username,password_hash,role) values($1,$3,'task_operations'),($2,$3,'material_purchasing')",
    [username, buyer, hash],
  );
  const wire = async (
    path: string,
    method = "GET",
    cookie = "",
    data?: unknown,
    key = randomUUID(),
  ): Promise<Response> => {
    const request = new Request(origin + "/api" + path, {
      method,
      headers: {
        Origin: origin,
        Cookie: cookie,
        ...(data !== undefined
          ? { "Content-Type": "application/json", "Idempotency-Key": key }
          : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return process.env.TEST_BACKEND_URL
      ? fetch(request)
      : handle(request, new URL(request.url).pathname.split("/").slice(2));
  };
  const response = async <S extends z.ZodType>(
    path: string,
    schema: S,
    status: number,
    cookie: string,
    method = "GET",
    data?: unknown,
    key?: ReturnType<typeof randomUUID>,
  ) => {
    const result = await wire(path, method, cookie, data, key);
    const body = await result.json();
    assert.equal(result.status, status, JSON.stringify(body));
    return schema.parse(body);
  };
  async function auth(user: string) {
    const result = await wire("/auth/login", "POST", "", {
      username: user,
      password: pass,
    });
    assert.equal(result.status, 200);
    const cookie = result.headers.get("set-cookie")!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.equal(userSchema.parse(await result.json()).username, user);
    return cookie.split(";")[0];
  }
  const ops = await auth(username);
  const procurement = await auth(buyer);
  assert.equal(
    (await response("/categories", errorResponseSchema, 403, procurement)).error
      .code,
    "FORBIDDEN",
  );
  assert.equal(
    (await response("/auth/me", errorResponseSchema, 401, "")).error.code,
    "AUTH_REQUIRED",
  );
  const item = await response(
    "/materials",
    materialSchema,
    201,
    procurement,
    "POST",
    {
      name: "工装托盘-" + suffix,
      aliases: ["拣货托盘-" + suffix],
      purchaseStatus: "purchased",
      availableQuantity: 0,
    },
  );
  const alt = await response(
    "/materials",
    materialSchema,
    201,
    procurement,
    "POST",
    { name: "替代托盘-" + suffix },
  );
  const category = await response(
    "/categories",
    categorySchema,
    201,
    ops,
    "POST",
    { name: "测试工作台-" + suffix, materialIds: [item.id] },
  );
  const key = randomUUID();
  const tries = await Promise.all([
    wire("/batches", "POST", ops, { categoryId: category.id, count: 4 }, key),
    wire("/batches", "POST", ops, { categoryId: category.id, count: 4 }, key),
    ...Array.from({ length: 18 }, () =>
      wire("/batches", "POST", ops, { categoryId: category.id, count: 4 }),
    ),
  ]);
  const created: Batch[] = [];
  for (const result of tries) {
    const data = await result.json();
    if (result.status === 201) created.push(batchSchema.parse(data));
    else {
      assert.equal(result.status, 409, JSON.stringify(data));
      assert.equal(
        errorResponseSchema.parse(data).error.code,
        "CATEGORY_LOCKED",
      );
    }
  }
  assert.equal(created.length, 2);
  const id = created[0].id;
  assert.equal(created[1].id, id);
  assert.equal(
    (
      await response(
        "/batches",
        errorResponseSchema,
        409,
        ops,
        "POST",
        { categoryId: category.id, count: 2 },
        key,
      )
    ).error.code,
    "IDEMPOTENCY_KEY_REUSED",
  );
  const wait = async (status: Batch["status"], batchId = id) => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const batch = await response(
        "/batches/" + batchId,
        batchSchema,
        200,
        ops,
      );
      if (batch.status === status) return batch;
      assert(!batch.status.endsWith("_failed"), JSON.stringify(batch));
      await delay(350);
    }
    assert.fail("批次未进入 " + status);
  };
  const ready = await wait("reviewing");
  assert.equal(ready.progress.generatedCount, 4);
  assert.equal(ready.progress.filterPassedCount, 4);
  const review = await response(
    "/review/tasks?batchId=" + id,
    pageSchema(taskSummarySchema),
    200,
    ops,
  );
  const bySlot = new Map(review.items.map((task) => [task.batchSeq, task]));
  const reviewPage = "/review/tasks?batchId=" + id + "&limit=2";
  const firstPage = await response(
    reviewPage,
    pageSchema(taskSummarySchema),
    200,
    ops,
  );
  assert(firstPage.nextCursor);
  const secondPage = await response(
    reviewPage + "&cursor=" + firstPage.nextCursor,
    pageSchema(taskSummarySchema),
    200,
    ops,
  );
  assert.deepEqual(
    [...firstPage.items, ...secondPage.items].map((item) => item.id),
    review.items.map((item) => item.id),
  );
  const mismatchedCursor = await response(
    "/review/tasks?cursor=" + firstPage.nextCursor,
    errorResponseSchema,
    400,
    ops,
  );
  assert.equal(mismatchedCursor.error.code, "INVALID_CURSOR");
  const pending = (seq: number) => bySlot.get(seq)!;
  const conflict = await response(
    "/batches/" + id + "/submit",
    errorResponseSchema,
    409,
    ops,
    "POST",
    {},
  );
  assert.equal(conflict.error.code, "REVIEW_INCOMPLETE");
  assert.equal(conflict.error.details?.pendingCount, 4);
  const decide = (seq: number) =>
    "/review/tasks/" + pending(seq).id + "/decision";
  assert.equal(
    (
      await response(decide(2), errorResponseSchema, 422, ops, "POST", {
        action: "reject",
        revision: 1,
        negativeReason: " ",
      })
    ).error.code,
    "VALIDATION_ERROR",
  );
  const edited: TaskInput = {
    name: "编辑后的作业-" + suffix,
    materials: [item.aliases[0]],
    steps: [
      { text: "手臂抓取" + item.aliases[0], materialNames: [item.aliases[0]] },
    ],
  };
  const approved = await response(
    decide(1),
    taskDetailSchema,
    200,
    ops,
    "POST",
    { action: "edit_approve", revision: 1, task: edited },
  );
  assert.equal(approved.name, edited.name);
  assert.equal(approved.status, "approved");
  assert.equal(approved.decisionLogs[0].targetSnapshot.name, pending(1).name);
  await response(decide(2), taskDetailSchema, 200, ops, "POST", {
    action: "reject",
    revision: 1,
    negativeReason: "漏杀理由-" + suffix,
    missedCheck: "duplicate",
  });
  const details = await response(
    "/review/tasks/" + pending(3).id,
    taskDetailSchema,
    200,
    ops,
  );
  const ref = details.materials[0];
  assert.equal(ref.resolution, "pending");
  const confirmation = await response(
    "/tasks/" + details.id + "/materials/" + ref.refId + "/confirm",
    taskDetailSchema,
    200,
    ops,
    "POST",
    { revision: 1, choice: "existing", materialId: item.id },
  );
  assert.equal(confirmation.materials[0].resolution, "confirmed_existing");
  await response(decide(3), taskDetailSchema, 200, ops, "POST", {
    action: "approve",
    revision: 2,
  });
  const reason = "需在托盘周围提供支撑-" + suffix;
  await response(decide(4), taskDetailSchema, 200, ops, "POST", {
    action: "reject",
    revision: 1,
    negativeReason: reason,
  });
  const submit = await response(
    "/batches/" + id + "/submit",
    batchSchema,
    202,
    ops,
    "POST",
    {},
  );
  assert.equal(submit.status, "updating_rules");
  const completed = await wait("completed");
  const version = await response(
    "/categories/" + category.id + "/rules/" + completed.resultingRuleVersionId,
    ruleVersionSchema,
    200,
    ops,
  );
  assert.equal(version.version, 2);
  assert.equal(version.sourceBatchId, id);
  assert.deepEqual(
    version.content.map((entry) => entry.reason),
    [reason],
  );
  const diff = await response(
    "/categories/" +
      category.id +
      "/rules/diff?fromVersionId=" +
      category.activeRuleVersionId +
      "&toVersionId=" +
      version.id,
    ruleDiffSchema,
    200,
    ops,
  );
  assert.equal(diff.added.length, 1);
  const restoredRule = await response(
    "/categories/" +
      category.id +
      "/rules/" +
      category.activeRuleVersionId +
      "/rollback",
    ruleVersionSchema,
    201,
    ops,
    "POST",
    { expectedActiveVersionId: version.id },
  );
  assert.equal(restoredRule.version, 3);
  assert.equal(restoredRule.restoredFromId, category.activeRuleVersionId);
  const vector = await embedTask(edited);
  const positive = await candidates(
    pool,
    "duplicate",
    vector,
    embeddingVersion(),
  );
  const negative = await candidates(
    pool,
    "negative_reason",
    vector,
    embeddingVersion(),
  );
  assert(positive.every((item) => item.status === "approved"));
  assert(positive.some((item) => item.taskId === approved.id));
  assert(
    negative.every(
      (item) => item.status === "human_rejected" && item.negativeReason,
    ),
  );
  assert.equal(
    (
      await pool.query("select current_content_hash from tasks where id=$1", [
        approved.id,
      ])
    ).rows[0].current_content_hash,
    contentHash(edited),
  );
  const merge = await response(
    "/materials/" + item.id + "/merge",
    mergeMaterialResultSchema,
    200,
    procurement,
    "POST",
    { targetId: alt.id, sourceRevision: 1, targetRevision: 1 },
  );
  assert.equal(merge.target.id, alt.id);
  assert.equal(merge.affectedCategoryCount, 1);
  const materialLink = await response(
    "/materials/" + item.id,
    materialSchema,
    200,
    ops,
  );
  assert.equal(materialLink.mergedIntoId, alt.id);
  const exportResult = await wire(
    "/tasks/approved/export?categoryId=" +
      category.id +
      "&materialId=" +
      alt.id,
    "GET",
    ops,
  );
  assert.equal(
    exportResult.status,
    200,
    exportResult.status === 200 ? undefined : await exportResult.text(),
  );
  assert.match(
    exportResult.headers.get("content-type")!,
    /^application\/x-ndjson/,
  );
  const text = await exportResult.text();
  assert(text.endsWith("\n"));
  const exported = text
    .trimEnd()
    .split("\n")
    .map((line) => taskExportRowSchema.parse(JSON.parse(line)));
  assert.equal(exported.length, 2);
  assert(
    exported.every(
      (row) =>
        row.materials[0].materialId === alt.id &&
        row.steps[0].materialIds[0] === alt.id,
    ),
  );

  const second = await response("/batches", batchSchema, 201, ops, "POST", {
    categoryId: category.id,
    count: 1,
  });
  assert.equal(second.ruleVersionId, restoredRule.id);
  await wait("reviewing", second.id);
  const secondReview = await response(
    "/review/tasks?batchId=" + second.id,
    pageSchema(taskSummarySchema),
    200,
    ops,
  );
  for (const task of secondReview.items)
    await response(
      "/review/tasks/" + task.id + "/decision",
      taskDetailSchema,
      200,
      ops,
      "POST",
      { action: "approve", revision: task.revision },
    );
  await response(
    "/batches/" + second.id + "/submit",
    batchSchema,
    202,
    ops,
    "POST",
    {},
  );
  const zero = await wait("completed", second.id);
  const zeroVersion = await response(
    "/categories/" + category.id + "/rules/" + zero.resultingRuleVersionId,
    ruleVersionSchema,
    200,
    ops,
  );
  assert.equal(zeroVersion.version, 4);
  assert.deepEqual(zeroVersion.content, restoredRule.content);

  const third = await response("/batches", batchSchema, 201, ops, "POST", {
    categoryId: category.id,
    count: 1,
  });
  const discardedBatch = await wait("reviewing", third.id);
  assert.equal(discardedBatch.progress.machineDiscardedCount, 1);
  const sampleResult = await wire("/audit/samples", "POST", ops, {
    count: 1,
    batchId: third.id,
  });
  assert.equal(sampleResult.status, 201);
  const samples = (await sampleResult.json()).items as {
    id: string;
    taskId: string;
  }[];
  assert.equal(samples.length, 1);
  {
    const picked = samples[0];
    const labeled = await response(
      "/audit/samples/" + picked.id + "/label",
      auditDetailSchema,
      200,
      ops,
      "POST",
      { label: "false_positive", note: "fixture" },
    );
    assert.equal(labeled.decision.outcome, "matched");
    const discarded = await response(
      "/tasks/machine-discarded/" + picked.taskId,
      taskDetailSchema,
      200,
      ops,
    );
    const recovered = await response(
      "/tasks/machine-discarded/" + picked.taskId + "/restore",
      taskDetailSchema,
      200,
      ops,
      "POST",
      { revision: discarded.revision, confirmFalsePositive: true },
    );
    assert.equal(recovered.status, "approved");
    assert(recovered.discardCheck);
  }
  const evaluation = await wire(
    "/audit/evaluation/export?source=missed_check",
    "GET",
    ops,
  );
  assert.equal(evaluation.status, 200);
  const lines = (await evaluation.text())
    .trimEnd()
    .split("\n")
    .map((line) => evaluationExportRowSchema.parse(JSON.parse(line)));
  assert(
    lines.some(
      (line) =>
        line.taskId === pending(2).id &&
        line.expectedMatch &&
        line.checkType === "duplicate",
    ),
  );
  t.diagnostic(
    JSON.stringify({
      login: 200,
      category: category.id,
      created: created[0].status,
      generated: ready.progress.generatedCount,
      review: [approved.status, "human_rejected"],
      submitted: submit.status,
      completed: completed.status,
      ruleVersion: version.version,
      exportRows: exported.length,
    }),
  );
});

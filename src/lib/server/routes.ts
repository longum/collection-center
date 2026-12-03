import {
  confirmMaterialSchema,
  createBatchSchema,
  createCategorySchema,
  createMaterialSchema,
  diffRulesSchema,
  emptySchema,
  exportEvaluationSchema,
  exportTasksSchema,
  labelAuditSchema,
  librarySchema,
  listAuditSchema,
  listBatchesSchema,
  listCategoriesSchema,
  listMaterialsSchema,
  listReviewTasksSchema,
  listRulesSchema,
  listTasksSchema,
  loginSchema,
  mergeMaterialSchema,
  patchCategorySchema,
  patchMaterialSchema,
  restoreTaskSchema,
  reviewDecisionSchema,
  rollbackRulesSchema,
  sampleAuditSchema,
  updateRulesSchema,
} from "../contracts";
import { login, logout, session } from "./auth";
import {
  auditDetail,
  labelAudit,
  listAudit,
  restoreTask,
  sampleAudit,
} from "./audit";
import {
  batch,
  createBatch,
  listBatches,
  retryBatch,
  submitBatch,
} from "./batches";
import {
  category,
  compareRules,
  createCategory,
  listCategories,
  listRules,
  patchCategory,
  rule,
  updateRules,
} from "./categories";
import { fail } from "./db";
import { embedTask } from "./embedding";
import { streamEvaluation, streamTasks } from "./export";
import { authWrite, body, parse, query, read, sendJson, write } from "./http";
import {
  createMaterial,
  listMaterials,
  material,
  mergeMaterial,
  patchMaterial,
} from "./materials";
import {
  confirmMaterial,
  decideTask,
  hasEmbedding,
  libraryStatus,
  listReview,
  listTasks,
  reviewDetail,
  taskDetail,
  taskInput,
} from "./tasks";

const ops = "task_operations";
const purchase = "material_purchasing";
read("/health", "public", async ({ db }) => {
  try {
    const result = await db.query(
      "select 1 from schema_migrations where name='0002_login_rate_limit.sql' and to_regclass('public.categories') is not null",
    );
    if (!result.rowCount) fail("UNAVAILABLE");
  } catch {
    fail("UNAVAILABLE");
  }
  return { status: "ok" };
});
authWrite("/auth/login", "public", async ({ request }) => {
  const loginResult = await login(request, await body(request, loginSchema));
  return sendJson(loginResult.user, 200, { "Set-Cookie": loginResult.cookie });
});
read("/auth/me", "both", async ({ request }) => session(request));
authWrite(
  "/auth/logout",
  "both",
  async ({ request }) =>
    new Response(null, {
      status: 204,
      headers: {
        "Set-Cookie": await logout(request),
        "Cache-Control": "no-store",
      },
    }),
);

read("/categories", ops, async ({ db, request }) =>
  listCategories(db, query(request, listCategoriesSchema)),
);
write(
  "POST",
  "/categories",
  ops,
  createCategorySchema,
  201,
  async ({ db, actor }, input) => createCategory(db, input, actor),
);
read("/categories/:categoryId", ops, async ({ db, params }) =>
  category(db, params.categoryId),
);
write(
  "PATCH",
  "/categories/:categoryId",
  ops,
  patchCategorySchema,
  200,
  async ({ db, params, actor }, input) =>
    patchCategory(db, params.categoryId, input, actor),
);
read("/categories/:categoryId/rules", ops, async ({ db, params, request }) =>
  listRules(db, params.categoryId, query(request, listRulesSchema)),
);
read(
  "/categories/:categoryId/rules/diff",
  ops,
  async ({ db, params, request }) => {
    const ids = query(request, diffRulesSchema);
    const [from, to] = await Promise.all([
      rule(db, params.categoryId, ids.fromVersionId),
      rule(db, params.categoryId, ids.toVersionId),
    ]);
    return { ...ids, ...compareRules(from.content, to.content) };
  },
);
read("/categories/:categoryId/rules/:versionId", ops, async ({ db, params }) =>
  rule(db, params.categoryId, params.versionId),
);
write(
  "POST",
  "/categories/:categoryId/rules",
  ops,
  updateRulesSchema,
  201,
  async ({ db, params, actor }, input) =>
    updateRules(db, params.categoryId, input, actor),
);
write(
  "POST",
  "/categories/:categoryId/rules/:versionId/rollback",
  ops,
  rollbackRulesSchema,
  201,
  async ({ db, params, actor }, input) =>
    updateRules(db, params.categoryId, input, actor, params.versionId),
);

read("/materials", "both", async ({ db, request }) =>
  listMaterials(db, query(request, listMaterialsSchema)),
);
read("/materials/:materialId", "both", async ({ db, params }) =>
  material(db, params.materialId),
);
write(
  "POST",
  "/materials",
  purchase,
  createMaterialSchema,
  201,
  async ({ db, actor }, input) => createMaterial(db, input, actor),
);
write(
  "PATCH",
  "/materials/:materialId",
  purchase,
  patchMaterialSchema,
  200,
  async ({ db, params, actor }, input) =>
    patchMaterial(db, params.materialId, input, actor),
);
write(
  "POST",
  "/materials/:sourceId/merge",
  purchase,
  mergeMaterialSchema,
  200,
  async ({ db, params, actor }, input) =>
    mergeMaterial(db, params.sourceId, input, actor),
);

read("/batches", ops, async ({ db, request }) =>
  listBatches(db, query(request, listBatchesSchema)),
);
write(
  "POST",
  "/batches",
  ops,
  createBatchSchema,
  201,
  async ({ db, actor }, input) => createBatch(db, input, actor),
);
read("/batches/:batchId", ops, async ({ db, params }) =>
  batch(db, params.batchId),
);
write(
  "POST",
  "/batches/:batchId/retry",
  ops,
  emptySchema,
  202,
  async ({ db, params, actor }) => retryBatch(db, params.batchId, actor),
);
write(
  "POST",
  "/batches/:batchId/submit",
  ops,
  emptySchema,
  202,
  async ({ db, params, actor }) => submitBatch(db, params.batchId, actor),
);

read("/review/tasks", ops, async ({ db, request }) =>
  listReview(db, query(request, listReviewTasksSchema)),
);
read(
  "/review/tasks/:taskId",
  ops,
  async ({ db, params }) => reviewDetail(db, params.taskId),
  true,
);
write(
  "POST",
  "/tasks/:taskId/materials/:refId/confirm",
  ops,
  confirmMaterialSchema,
  200,
  async ({ db, params, actor }, input) =>
    confirmMaterial(db, params.taskId, params.refId, input, actor),
);
write<typeof reviewDecisionSchema, number[] | undefined>(
  "POST",
  "/review/tasks/:taskId/decision",
  ops,
  reviewDecisionSchema,
  200,
  async ({ db, params, actor }, input, vector) =>
    decideTask(db, params.taskId, input, actor, vector),
  async ({ request }, input) =>
    input.action === "edit_approve"
      ? embedTask(input.task, request.signal)
      : undefined,
);
write<typeof restoreTaskSchema, number[] | undefined>(
  "POST",
  "/tasks/machine-discarded/:taskId/restore",
  ops,
  restoreTaskSchema,
  200,
  async ({ db, params, actor }, input, vector) =>
    restoreTask(db, params.taskId, input, actor, vector),
  async ({ db, params, request }) => {
    const detail = await taskDetail(db, params.taskId);
    if (detail.status !== "machine_discarded")
      fail("TASK_STATE_CONFLICT", { status: detail.status });
    return (await hasEmbedding(db, params.taskId))
      ? undefined
      : embedTask(taskInput(detail), request.signal);
  },
);

write(
  "POST",
  "/audit/samples",
  ops,
  sampleAuditSchema,
  201,
  async ({ db, actor }, input) => sampleAudit(db, input, actor),
);
read("/audit/samples", ops, async ({ db, request }) =>
  listAudit(db, query(request, listAuditSchema)),
);
read(
  "/audit/samples/:sampleId",
  ops,
  async ({ db, params }) => auditDetail(db, params.sampleId),
  true,
);
write(
  "POST",
  "/audit/samples/:sampleId/label",
  ops,
  labelAuditSchema,
  200,
  async ({ db, params, actor }, input) =>
    labelAudit(db, params.sampleId, input, actor),
);
read("/audit/evaluation/export", ops, async ({ actor, request }) =>
  streamEvaluation(
    query(request, exportEvaluationSchema),
    actor,
    request.signal,
  ),
);
function library(value: string) {
  const result = librarySchema.safeParse(value);
  if (!result.success) fail("NOT_FOUND");
  return result.data;
}
read("/tasks/:library", ops, async ({ db, params, request }) =>
  listTasks(db, library(params.library), query(request, listTasksSchema)),
);
read("/tasks/:library/export", ops, async ({ params, actor, request }) =>
  streamTasks(
    library(params.library),
    query(request, exportTasksSchema),
    actor,
    request.signal,
  ),
);
read(
  "/tasks/:library/:taskId",
  ops,
  async ({ db, params }) => {
    const expected = libraryStatus[library(params.library)];
    const detail = await taskDetail(db, params.taskId);
    if (detail.status !== expected) fail("NOT_FOUND");
    return detail;
  },
  true,
);
export { handle } from "./http";

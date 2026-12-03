import { z } from "zod";
import {
  checkSchema,
  dateTime,
  normalizeName,
  paging,
  range,
  revision,
  text,
  uuid,
} from "./common";
import {
  materialChoiceSchema,
  materialRefSchema,
  purchaseStatusSchema,
} from "./materials";
const stepSchema = z.strictObject({
  text: text(300),
  materialNames: z.array(text(120)).max(50),
});
export const taskInputSchema = z
  .strictObject({
    name: text(120),
    materials: z.array(text(120)).max(50),
    steps: z.array(stepSchema).min(1).max(50),
  })
  .superRefine((task, ctx) => {
    const keys = new Set(task.materials.map(normalizeName));
    if (keys.size !== task.materials.length)
      ctx.addIssue({
        code: "custom",
        path: ["materials"],
        message: "物料名称重复",
      });
    task.steps.forEach((step, index) => {
      if (
        !/^(手臂|双臂协同)\S/u.test(step.text) ||
        /夹爪|左臂|右臂|机器人(移动|转身)|本体(移动|转身)|^(手臂|双臂协同)(观察|确认|查看)/u.test(
          step.text,
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["steps", index, "text"],
          message: "步骤须以手臂或双臂协同开头并符合动作规范",
        });
      if (step.materialNames.some((name) => !keys.has(normalizeName(name))))
        ctx.addIssue({
          code: "custom",
          path: ["steps", index, "materialNames"],
          message: "步骤物料须出现在任务物料中",
        });
    });
  });
export const candidateSchema = taskInputSchema;
export const taskStatusSchema = z.enum([
  "pending_review",
  "approved",
  "human_rejected",
  "machine_discarded",
]);
export const taskSourceSchema = z.enum(["imported", "generated"]);
export const librarySchema = z.enum([
  "approved",
  "human-rejected",
  "machine-discarded",
]);
export const taskSummarySchema = z.strictObject({
  id: uuid,
  name: z.string(),
  categoryId: uuid,
  batchId: uuid.nullable(),
  batchSeq: z.number().nullable(),
  status: taskStatusSchema,
  source: taskSourceSchema,
  revision,
  createdAt: dateTime,
  updatedAt: dateTime,
  pendingMaterialCount: z.number(),
  negativeReason: z.string().nullable(),
  missedCheck: checkSchema.nullable(),
  discardCheck: checkSchema.nullable(),
});
export const auditSummarySchema = z.strictObject({
  id: uuid,
  taskId: uuid,
  decisionId: uuid,
  sampledBy: uuid,
  sampledAt: dateTime,
  label: z.enum(["correct_discard", "false_positive"]).nullable(),
  labelNote: z.string().nullable(),
  labeledBy: uuid.nullable(),
  labeledAt: dateTime.nullable(),
  restoredBy: uuid.nullable(),
  restoredAt: dateTime.nullable(),
});
export const judgmentSchema = z.strictObject({
  key: z.string(),
  sameIntent: z.boolean().nullable(),
  sameObjects: z.boolean().nullable(),
  appliesSameReason: z.boolean().nullable(),
  confidence: z.number().min(0).max(1),
  basis: z.string(),
});
export const decisionCandidateSchema = z.strictObject({
  key: z.string(),
  taskId: uuid.nullable(),
  name: z.string(),
  steps: z.array(z.string()),
  materialNames: z.array(z.string()),
  status: taskStatusSchema.nullable(),
  negativeReason: z.string().nullable(),
  score: z.number(),
  judgment: judgmentSchema.nullable(),
});
export const decisionLogSchema = z.strictObject({
  id: uuid,
  checkType: checkSchema,
  outcome: z.enum(["clear", "matched", "unavailable", "skipped"]),
  evidence: z.string(),
  targetSnapshot: z.record(z.string(), z.unknown()),
  candidates: z.array(decisionCandidateSchema),
  matchedCandidateKey: z.string().nullable(),
  embeddingVersion: z.string(),
  judgeVersion: z.string(),
  promptVersion: z.string(),
  policyVersion: z.string(),
  createdAt: dateTime,
  latencyMs: z.number(),
  failureCode: z.string().nullable(),
});
export const taskDetailSchema = taskSummarySchema.extend({
  ruleVersionId: uuid.nullable(),
  generationModelVersion: z.string().nullable(),
  materials: z.array(materialRefSchema),
  steps: z.array(
    z.strictObject({
      seq: z.number(),
      text: z.string(),
      materialRefIds: z.array(uuid),
    }),
  ),
  decisionLogs: z.array(decisionLogSchema),
  audit: auditSummarySchema.nullable(),
});
export const reviewDecisionSchema = z.discriminatedUnion("action", [
  z.strictObject({ revision, action: z.literal("approve") }),
  z.strictObject({
    revision,
    action: z.literal("edit_approve"),
    task: taskInputSchema,
    materialChoices: z.array(materialChoiceSchema).max(50).optional(),
  }),
  z.strictObject({
    revision,
    action: z.literal("reject"),
    negativeReason: text(2000),
    missedCheck: checkSchema.nullable().optional(),
  }),
]);
export const restoreTaskSchema = z.strictObject({
  revision,
  confirmFalsePositive: z.literal(true),
  note: text(2000, 0).optional(),
});
export const listReviewTasksSchema = z.strictObject({
  categoryId: uuid.optional(),
  batchId: uuid.optional(),
  ...paging,
});
export const taskFilters = {
  q: text(120).optional(),
  categoryId: uuid.optional(),
  batchId: uuid.optional(),
  materialId: uuid.optional(),
  ...range,
  negativeReason: text(2000).optional(),
  checkType: checkSchema.optional(),
};
export const listTasksSchema = z.strictObject({ ...taskFilters, ...paging });
export const exportTasksSchema = z.strictObject(taskFilters);
export const taskExportRowSchema = taskSummarySchema
  .pick({
    id: true,
    categoryId: true,
    name: true,
    status: true,
    source: true,
    batchId: true,
    negativeReason: true,
    missedCheck: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    schemaVersion: z.literal(1),
    categoryName: z.string(),
    ruleVersionId: uuid.nullable(),
    generationModelVersion: z.string().nullable(),
    materials: z.array(
      z.strictObject({
        materialId: uuid.nullable(),
        name: z.string(),
        purchaseStatus: purchaseStatusSchema.nullable(),
        availableQuantity: z.number().nullable(),
        unresolvedRefId: uuid.nullable(),
      }),
    ),
    steps: z.array(
      z.strictObject({
        seq: z.number(),
        text: z.string(),
        materialIds: z.array(uuid),
        unresolvedRefIds: z.array(uuid),
      }),
    ),
    discardDecision: decisionLogSchema.optional(),
  });
export type TaskInput = z.infer<typeof taskInputSchema>;
export type TaskSummary = z.infer<typeof taskSummarySchema>;
export type TaskDetail = z.infer<typeof taskDetailSchema>;
export type DecisionLog = z.infer<typeof decisionLogSchema>;
export type DecisionCandidate = z.infer<typeof decisionCandidateSchema>;
export type CheckType = z.infer<typeof checkSchema>;
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type TaskLibrary = z.infer<typeof librarySchema>;
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
export type TaskExportRow = z.infer<typeof taskExportRowSchema>;

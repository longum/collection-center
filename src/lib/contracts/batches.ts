import { z } from "zod";
import { dateTime, paging, uuid } from "./common";
export const batchStatusSchema = z.enum([
  "generating",
  "generation_failed",
  "reviewing",
  "updating_rules",
  "rules_failed",
  "completed",
]);
export const createBatchSchema = z.strictObject({
  categoryId: uuid,
  count: z.number().int().min(1).max(2000),
});
export const listBatchesSchema = z.strictObject({
  categoryId: uuid.optional(),
  status: batchStatusSchema.optional(),
  ...paging,
});
export const batchProgressSchema = z.strictObject({
  generatedCount: z.number(),
  invalidCount: z.number(),
  filteredCount: z.number(),
  filterPassedCount: z.number(),
  machineDiscardedCount: z.number(),
  pendingReviewCount: z.number(),
  reviewApprovedCount: z.number(),
  humanRejectedCount: z.number(),
  restoredCount: z.number(),
  reviewApprovalRate: z.number().nullable(),
});
export const batchSchema = z.strictObject({
  id: uuid,
  categoryId: uuid,
  createdBy: uuid,
  status: batchStatusSchema,
  ruleVersionId: uuid,
  resultingRuleVersionId: uuid.nullable(),
  requestedCount: z.number(),
  createdAt: dateTime,
  startedAt: dateTime.nullable(),
  reviewReadyAt: dateTime.nullable(),
  submittedAt: dateTime.nullable(),
  submittedBy: uuid.nullable(),
  completedAt: dateTime.nullable(),
  updatedAt: dateTime,
  error: z
    .strictObject({
      code: z.string(),
      failedItemSeq: z.number().nullable(),
      retryable: z.boolean(),
    })
    .nullable(),
  progress: batchProgressSchema,
});
export type Batch = z.infer<typeof batchSchema>;
export type BatchStatus = z.infer<typeof batchStatusSchema>;
export type BatchProgress = z.infer<typeof batchProgressSchema>;

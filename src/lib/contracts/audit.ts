import { z } from "zod";
import { checkSchema, dateTime, paging, range, text, uuid } from "./common";
import {
  auditSummarySchema,
  decisionLogSchema,
  taskSummarySchema,
} from "./tasks";
export { auditSummarySchema };
const filters = {
  categoryId: uuid.optional(),
  batchId: uuid.optional(),
  checkType: checkSchema.optional(),
};
export const auditDetailSchema = auditSummarySchema.extend({
  task: taskSummarySchema,
  decision: decisionLogSchema,
});
export const sampleAuditSchema = z.strictObject({
  ...filters,
  count: z.number().int().min(1).max(100),
});
export const sampleAuditResultSchema = z.strictObject({
  items: z.array(auditSummarySchema),
  requestedCount: z.number(),
  actualCount: z.number(),
});
export const listAuditSchema = z.strictObject({
  ...filters,
  label: z.enum(["pending", "correct_discard", "false_positive"]).optional(),
  ...paging,
});
export const labelAuditSchema = z.strictObject({
  label: z.enum(["correct_discard", "false_positive"]),
  note: text(2000, 0).optional(),
});
const source = z.enum(["audit", "missed_check"]);
export const exportEvaluationSchema = z.strictObject({
  source: source.optional(),
  checkType: checkSchema.optional(),
  ...range,
});
export const evaluationExportRowSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: uuid,
  taskId: uuid,
  source,
  checkType: checkSchema,
  expectedMatch: z.boolean(),
  labeledBy: uuid,
  createdAt: dateTime,
  snapshot: z.record(z.string(), z.unknown()),
});
export type AuditSummary = z.infer<typeof auditSummarySchema>;
export type AuditDetail = z.infer<typeof auditDetailSchema>;

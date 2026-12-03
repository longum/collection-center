import { z } from "zod";
import { dateTime, flag, paging, revision, text, uuid } from "./common";
import { taskInputSchema } from "./tasks";
export const runStateSchema = z.enum([
  "idle",
  "generating",
  "reviewing",
  "updating_rules",
]);
const config = {
  name: text(120),
  sceneDescription: text(4000, 0),
  positiveGuidance: text(4000, 0),
  examples: z.array(taskInputSchema).max(10),
  materialIds: z.array(uuid).max(500),
};
export const categorySchema = z.strictObject({
  ...config,
  id: uuid,
  enabled: z.boolean(),
  revision,
  activeRuleVersionId: uuid,
  activeRuleVersion: z.number(),
  activeBatchId: uuid.nullable(),
  runState: runStateSchema,
  createdAt: dateTime,
  updatedAt: dateTime,
});
export const createCategorySchema = z
  .strictObject(config)
  .partial()
  .required({ name: true });
export const patchCategorySchema = z
  .strictObject(config)
  .partial()
  .extend({ revision, enabled: z.boolean().optional() });
export const listCategoriesSchema = z.strictObject({
  q: text(120).optional(),
  enabled: flag.optional(),
  runState: runStateSchema.optional(),
  ...paging,
});
export const ruleEntrySchema = z.strictObject({
  key: text(120),
  prohibition: text(500),
  reason: text(500),
});
export const ruleEntryInputSchema = ruleEntrySchema.partial({ key: true });
export const ruleVersionSchema = z.strictObject({
  id: uuid,
  categoryId: uuid,
  version: z.number(),
  source: z.enum(["manual", "agent", "rollback"]),
  parentId: uuid.nullable(),
  restoredFromId: uuid.nullable(),
  sourceBatchId: uuid.nullable(),
  createdBy: uuid.nullable(),
  modelVersion: z.string().nullable(),
  promptVersion: z.string().nullable(),
  createdAt: dateTime,
  isActive: z.boolean(),
  content: z.array(ruleEntrySchema).max(80),
});
export const ruleVersionSummarySchema = ruleVersionSchema.omit({
  content: true,
});
export const listRulesSchema = z.strictObject(paging);
export const updateRulesSchema = z.strictObject({
  expectedActiveVersionId: uuid,
  content: z.array(ruleEntryInputSchema).max(80),
});
export const rollbackRulesSchema = z.strictObject({
  expectedActiveVersionId: uuid,
});
export const diffRulesSchema = z.strictObject({
  fromVersionId: uuid,
  toVersionId: uuid,
});
export const ruleDiffSchema = diffRulesSchema.extend({
  added: z.array(ruleEntrySchema),
  removed: z.array(ruleEntrySchema),
  changed: z.array(
    z.strictObject({
      key: z.string(),
      before: ruleEntrySchema,
      after: ruleEntrySchema,
    }),
  ),
});
export type Category = z.infer<typeof categorySchema>;
export type RuleEntry = z.infer<typeof ruleEntrySchema>;
export type RuleEntryInput = z.infer<typeof ruleEntryInputSchema>;
export type RuleVersion = z.infer<typeof ruleVersionSchema>;
export type RuleVersionSummary = z.infer<typeof ruleVersionSummarySchema>;
export type RuleDiff = z.infer<typeof ruleDiffSchema>;

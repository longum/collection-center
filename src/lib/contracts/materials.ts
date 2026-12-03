import { z } from "zod";
import { dateTime, flag, paging, revision, text, uuid } from "./common";
export const purchaseStatusSchema = z.enum(["purchased", "unpurchased"]);
const quantity = z.number().int().min(0).max(2147483647);
const fields = {
  name: text(120),
  aliases: z.array(text(120)).max(100),
  purchaseStatus: purchaseStatusSchema,
  availableQuantity: quantity,
};
export const materialSchema = z.strictObject({
  ...fields,
  id: uuid,
  revision,
  mergedIntoId: uuid.nullable(),
  createdAt: dateTime,
  updatedAt: dateTime,
});
export const materialUsageSchema = materialSchema.extend({
  approvedTaskCount: z.number().int().nonnegative(),
});
export const materialHitSchema = z.strictObject({
  materialId: uuid,
  matchedName: z.string(),
  name: z.string(),
  score: z.number(),
  purchaseStatus: purchaseStatusSchema,
  availableQuantity: quantity,
});
export const materialRefSchema = z.strictObject({
  refId: uuid,
  inputName: z.string(),
  resolution: z.enum([
    "matched",
    "auto_created",
    "pending",
    "confirmed_existing",
    "confirmed_new",
  ]),
  material: materialSchema
    .pick({
      id: true,
      name: true,
      purchaseStatus: true,
      availableQuantity: true,
    })
    .nullable(),
  candidates: z.array(materialHitSchema),
});
export const createMaterialSchema = z
  .strictObject(fields)
  .partial()
  .required({ name: true });
export const patchMaterialSchema = z
  .strictObject(fields)
  .partial()
  .extend({ revision });
export const mergeMaterialSchema = z.strictObject({
  targetId: uuid,
  sourceRevision: revision,
  targetRevision: revision,
});
export const mergeMaterialResultSchema = z.strictObject({
  sourceId: uuid,
  target: materialSchema,
  affectedTaskCount: z.number(),
  affectedCategoryCount: z.number(),
});
export const listMaterialsSchema = z.strictObject({
  q: text(120).optional(),
  purchaseStatus: purchaseStatusSchema.optional(),
  usedByApprovedOnly: flag.optional(),
  ...paging,
});
const existing = { choice: z.literal("existing"), materialId: uuid };
const fresh = { choice: z.literal("new"), name: text(120) };
export const confirmMaterialSchema = z.discriminatedUnion("choice", [
  z.strictObject({ revision, ...existing }),
  z.strictObject({ revision, ...fresh }),
]);
export const materialChoiceSchema = z.discriminatedUnion("choice", [
  z.strictObject({ inputName: text(120), ...existing }),
  z.strictObject({ inputName: text(120), ...fresh }),
]);
export type Material = z.infer<typeof materialSchema>;
export type MaterialHit = z.infer<typeof materialHitSchema>;
export type MaterialRef = z.infer<typeof materialRefSchema>;
export type MaterialChoice = z.infer<typeof materialChoiceSchema>;
export type MaterialUsage = z.infer<typeof materialUsageSchema>;

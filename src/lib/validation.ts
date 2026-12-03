import { z } from "zod";

export const createBatchSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60).optional(),
  count: z.number().int().min(1).max(2000),
  ruleVersionId: z.number().int().positive().optional(),
  params: z.record(z.string(), z.unknown()).default({}),
  createdBy: z.string().trim().max(60).optional(),
});

export type CreateBatchInput = z.infer<typeof createBatchSchema>;

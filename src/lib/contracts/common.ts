import { z } from "zod";
export const uuid = z.uuid().toLowerCase();
export const dateTime = z.iso.datetime();
export const text = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine(
      (value) => !value.includes(String.fromCharCode(0)),
      "文本不能包含空字符",
    );
export const revision = z.number().int().positive();
export const flag = z
  .enum(["true", "false"])
  .transform((value) => value === "true");
export const paging = {
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .optional(),
  cursor: z.string().optional(),
};
export const range = {
  createdFrom: dateTime.optional(),
  createdTo: dateTime.optional(),
};
export const roleSchema = z.enum(["task_operations", "material_purchasing"]);
export const userSchema = z.strictObject({
  id: uuid,
  username: z.string(),
  role: roleSchema,
});
export const loginSchema = z.strictObject({
  username: text(120),
  password: z.string().min(1).max(1024),
});
export const emptySchema = z.strictObject({});
export const checkSchema = z.enum(["duplicate", "negative_reason"]);
export const errorStatuses = {
  BAD_JSON: 400,
  INVALID_CURSOR: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  AUTH_REQUIRED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CATEGORY_LOCKED: 409,
  CATEGORY_DISABLED: 409,
  BATCH_STATE_CONFLICT: 409,
  REVIEW_INCOMPLETE: 409,
  TASK_STATE_CONFLICT: 409,
  STALE_REVISION: 409,
  RULE_VERSION_CONFLICT: 409,
  UNCONFIRMED_MATERIALS: 409,
  NAME_CONFLICT: 409,
  MATERIAL_MERGED: 409,
  AUDIT_ALREADY_LABELED: 409,
  AUDIT_NOT_FALSE_POSITIVE: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  PAYLOAD_TOO_LARGE: 413,
  VALIDATION_ERROR: 422,
  EXPORT_LIMIT_EXCEEDED: 422,
  RATE_LIMITED: 429,
  INDEX_NOT_READY: 503,
  QUEUE_UNAVAILABLE: 503,
  EMBEDDING_UNAVAILABLE: 503,
  UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
} as const;
export type ErrorCode = keyof typeof errorStatuses;
export const errorCodeSchema = z.enum(
  Object.keys(errorStatuses) as [ErrorCode, ...ErrorCode[]],
);
export const errorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: errorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.strictObject({ items: z.array(item), nextCursor: z.string().nullable() });
export type User = z.infer<typeof userSchema>;
export type Role = z.infer<typeof roleSchema>;
export type Page<T> = { items: T[]; nextCursor: string | null };
export const normalizeName = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

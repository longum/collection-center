/**
 * 表单校验：结构规则复用共享契约 schema，这里只做两件事：
 * 1. 把 UI 专用的字段（空字符串下拉、是否启用开关）包装成表单形状；
 * 2. 提供中文错误文案与错误整理工具。
 */
import { z } from "zod";
import {
  createBatchSchema,
  createCategorySchema,
  createMaterialSchema,
  labelAuditSchema,
  loginSchema as contractLoginSchema,
  ruleEntryInputSchema,
  sampleAuditSchema,
  taskInputSchema as contractTaskInputSchema,
  text,
  updateRulesSchema,
} from "@/lib/contracts";
import type { TaskInput } from "./types";

/** 契约 schema 不带文案，统一补一层中文兜底。 */
z.config({
  customError: (issue) => {
    if (issue.code === "too_small") {
      if (issue.origin === "string") return `至少 ${issue.minimum} 个字符`;
      if (issue.origin === "array") return `至少 ${issue.minimum} 项`;
      return `不能小于 ${issue.minimum}`;
    }
    if (issue.code === "too_big") {
      if (issue.origin === "string") return `最多 ${issue.maximum} 个字符`;
      if (issue.origin === "array") return `最多 ${issue.maximum} 项`;
      return `不能大于 ${issue.maximum}`;
    }
    if (issue.code === "invalid_type") return "字段缺失或类型不正确";
    if (issue.code === "invalid_value") return "取值不在允许范围内";
    if (issue.code === "invalid_format") {
      if (issue.format === "uuid") return "ID 格式不正确";
      if (issue.format === "datetime") return "时间格式不正确";
      return "格式不正确";
    }
    if (issue.code === "unrecognized_keys")
      return `不支持的字段：${issue.keys.join("、")}`;
    if (issue.code === "invalid_union") return "字段不符合任一允许的格式";
    return "填写内容不正确";
  },
});

export const loginSchema = contractLoginSchema;

export type LoginForm = z.input<typeof loginSchema>;

export const categoryFormSchema = createCategorySchema
  .required({ name: true })
  .extend({ enabled: z.boolean() });

export type CategoryForm = z.infer<typeof categoryFormSchema>;

/** 契约里的 TaskInput schema 直接从共享目录复用。 */
export const taskInputSchema = contractTaskInputSchema as z.ZodType<TaskInput>;

export const ruleEntrySchema = ruleEntryInputSchema;

export const ruleContentSchema = updateRulesSchema.shape.content.superRefine(
  (entries, ctx) => {
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      const key = entry.key?.trim();
      if (!key) return;
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "key"],
          message: `key「${key}」重复`,
        });
      }
      seen.add(key);
    });
  },
);

/** 表单里所有物料字段都是必填，复用契约的字段规则后再收紧。 */
export const materialFormSchema = createMaterialSchema.required();

export type MaterialForm = z.infer<typeof materialFormSchema>;

export const batchCreateSchema = createBatchSchema;

const optionalId = z.union([z.literal(""), z.uuid().toLowerCase()]);

export const rejectFormSchema = z.object({
  negativeReason: text(2000),
  missedCheck: z.enum(["", "duplicate", "negative_reason"]),
});

export type RejectForm = z.infer<typeof rejectFormSchema>;

export const auditLabelFormSchema = labelAuditSchema;

export const auditSampleFormSchema = z.object({
  count: sampleAuditSchema.shape.count,
  categoryId: optionalId,
  batchId: optionalId,
  checkType: z.enum(["", "duplicate", "negative_reason"]),
});

export const restoreFormSchema = z.object({
  note: text(2000, 0),
});

/** 把 zod 错误整理成 { 字段路径: 第一条中文提示 }。 */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const map: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join(".");
    if (!map[path]) map[path] = issue.message;
  }
  return map;
}

export function firstZodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "表单填写有误";
}

/**
 * 表单校验：全部使用中文错误文案。
 * 后端契约落到 `@/lib/contracts` 之后，可以直接换成契约里的输入 schema。
 */
import { z } from "zod";
import type { TaskInput } from "./types";

const trimmed = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, min === 1 ? `${label}不能为空` : `${label}至少 ${min} 个字`)
    .max(max, `${label}最多 ${max} 个字`);

export const loginSchema = z.object({
  username: trimmed("用户名", 1, 60),
  password: z.string().min(1, "密码不能为空").max(200, "密码最多 200 个字"),
});

export type LoginForm = z.infer<typeof loginSchema>;

export const categoryFormSchema = z.object({
  name: trimmed("分类名称", 1, 120),
  sceneDescription: z.string().trim().max(4000, "场景描述最多 4000 个字"),
  positiveGuidance: z.string().trim().max(4000, "正向指引最多 4000 个字"),
  enabled: z.boolean(),
});

export type CategoryForm = z.infer<typeof categoryFormSchema>;

export const taskInputSchema: z.ZodType<TaskInput> = z
  .object({
    name: trimmed("任务名称", 1, 120),
    materials: z
      .array(trimmed("物料名", 1, 120))
      .max(50, "任务物料最多 50 个"),
    steps: z
      .array(
        z.object({
          text: trimmed("步骤文本", 1, 300),
          materialNames: z
            .array(trimmed("物料名", 1, 120))
            .max(50, "每步最多引用 50 个物料"),
        }),
      )
      .min(1, "至少需要 1 个步骤")
      .max(50, "步骤最多 50 个"),
  })
  .superRefine((value, ctx) => {
    const declared = new Set(value.materials);
    const seen = new Set<string>();
    value.materials.forEach((material, index) => {
      if (seen.has(material)) {
        ctx.addIssue({
          code: "custom",
          path: ["materials", index],
          message: `物料「${material}」重复声明`,
        });
      }
      seen.add(material);
    });
    value.steps.forEach((step, stepIndex) => {
      const stepSeen = new Set<string>();
      step.materialNames.forEach((material, materialIndex) => {
        if (!declared.has(material)) {
          ctx.addIssue({
            code: "custom",
            path: ["steps", stepIndex, "materialNames", materialIndex],
            message: `步骤引用的「${material}」未在任务物料中声明`,
          });
        }
        if (stepSeen.has(material)) {
          ctx.addIssue({
            code: "custom",
            path: ["steps", stepIndex, "materialNames", materialIndex],
            message: `步骤内物料「${material}」重复`,
          });
        }
        stepSeen.add(material);
      });
    });
  });

export const ruleEntrySchema = z.object({
  key: z.string().trim().max(64, "规则 key 最多 64 个字").optional(),
  prohibition: trimmed("禁令", 1, 500),
  reason: trimmed("原因", 1, 500),
});

export const ruleContentSchema = z
  .array(ruleEntrySchema)
  .max(80, "每版规则最多 80 条")
  .superRefine((entries, ctx) => {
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
  });

export const materialFormSchema = z.object({
  name: trimmed("物料名称", 1, 120),
  aliases: z.array(trimmed("别名", 1, 120)).max(100, "别名最多 100 个"),
  purchaseStatus: z.enum(["purchased", "unpurchased"]),
  availableQuantity: z
    .number({ message: "可用数量必须是整数" })
    .int("可用数量必须是整数")
    .min(0, "可用数量不能小于 0")
    .max(2147483647, "可用数量超出上限"),
});

export type MaterialForm = z.infer<typeof materialFormSchema>;

export const batchCreateSchema = z.object({
  categoryId: z.string().trim().min(1, "请选择分类"),
  count: z
    .number({ message: "生成数量必须是整数" })
    .int("生成数量必须是整数")
    .min(1, "生成数量至少为 1")
    .max(2000, "生成数量最多 2000"),
});

export const rejectFormSchema = z.object({
  negativeReason: trimmed("否定原因", 1, 2000),
  missedCheck: z.enum(["", "duplicate", "negative_reason"]),
});

export type RejectForm = z.infer<typeof rejectFormSchema>;

export const auditLabelFormSchema = z.object({
  label: z.enum(["correct_discard", "false_positive"]),
  note: z.string().trim().max(2000, "备注最多 2000 个字"),
});

export const auditSampleFormSchema = z.object({
  count: z
    .number({ message: "抽样数量必须是整数" })
    .int("抽样数量必须是整数")
    .min(1, "抽样数量至少为 1")
    .max(100, "抽样数量最多 100"),
  categoryId: z.string().trim(),
  batchId: z.string().trim(),
  checkType: z.enum(["", "duplicate", "negative_reason"]),
});

export const restoreFormSchema = z.object({
  note: z.string().trim().max(2000, "备注最多 2000 个字"),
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

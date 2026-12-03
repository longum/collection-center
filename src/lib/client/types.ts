/**
 * 客户端类型出口。
 *
 * DTO 与输入/查询类型全部复用后端共享契约 `@/lib/contracts`，
 * 本文件只保留纯 UI 类型（下载结果、表单字段错误、展示用视图模型等）。
 */
import type { z } from "zod";
import type {
  Batch,
  Category,
  CheckType,
  DecisionCandidate,
  DecisionLog,
  Material,
  MaterialHit,
  MaterialRef,
  MaterialUsage,
  RuleDiff,
  RuleVersion,
  TaskDetail,
  TaskExportRow,
  TaskInput,
  TaskSummary,
} from "@/lib/contracts";
import type {
  labelAuditSchema,
  createBatchSchema,
  createCategorySchema,
  createMaterialSchema,
  evaluationExportRowSchema,
  exportEvaluationSchema,
  listAuditSchema,
  listBatchesSchema,
  listCategoriesSchema,
  listMaterialsSchema,
  listReviewTasksSchema,
  listTasksSchema,
  loginSchema,
  mergeMaterialSchema,
  mergeMaterialResultSchema,
  patchCategorySchema,
  patchMaterialSchema,
  confirmMaterialSchema,
  restoreTaskSchema,
  reviewDecisionSchema,
  sampleAuditResultSchema,
  sampleAuditSchema,
  updateRulesSchema,
} from "@/lib/contracts";

/** DTO 直接来自共享契约，页面不再维护第二份定义。 */
export type * from "@/lib/contracts";

/* ------------------------------------------------------------------ */
/* 契约派生别名                                                        */
/* ------------------------------------------------------------------ */

export type Uuid = string;
export type CategoryRunState = Category["runState"];
export type RuleVersionSource = RuleVersion["source"];
export type RuleDiffChanged = RuleDiff["changed"][number];
export type PurchaseStatus = Material["purchaseStatus"];
export type MaterialResolution = MaterialRef["resolution"];
export type MaterialRefMaterial = NonNullable<MaterialRef["material"]>;
export type MaterialListItem = MaterialUsage;
export type MaterialMergeResult = z.infer<typeof mergeMaterialResultSchema>;
export type AuditSampleCreateResult = z.infer<typeof sampleAuditResultSchema>;
export type TaskSource = TaskSummary["source"];
export type TaskStep = TaskDetail["steps"][number];
export type DecisionOutcome = DecisionLog["outcome"];
export type Judgment = NonNullable<DecisionCandidate["judgment"]>;
export type BatchError = NonNullable<Batch["error"]>;
export type TaskExportMaterial = TaskExportRow["materials"][number];
export type TaskExportStep = TaskExportRow["steps"][number];
export type EvaluationExportRow = z.infer<typeof evaluationExportRowSchema>;
export type EvaluationSource = EvaluationExportRow["source"];
export type MissedCheck = CheckType | null;
export type TaskInputStep = TaskInput["steps"][number];

/* ------------------------------------------------------------------ */
/* 请求输入类型：复用契约 schema 推导                                   */
/* ------------------------------------------------------------------ */

export type LoginInput = z.input<typeof loginSchema>;
export type CategoryCreateInput = z.input<typeof createCategorySchema>;
export type CategoryPatchInput = z.input<typeof patchCategorySchema>;
export type MaterialCreateInput = z.input<typeof createMaterialSchema>;
export type MaterialPatchInput = z.input<typeof patchMaterialSchema>;
export type MaterialMergeInput = z.input<typeof mergeMaterialSchema>;
export type MaterialConfirmInput = z.input<typeof confirmMaterialSchema>;
export type ReviewDecisionInput = z.input<typeof reviewDecisionSchema>;
export type BatchCreateInput = z.input<typeof createBatchSchema>;
export type AuditSampleCreateInput = z.input<typeof sampleAuditSchema>;
export type AuditLabelInput = z.input<typeof labelAuditSchema>;
export type RestoreInput = z.input<typeof restoreTaskSchema>;

/* ------------------------------------------------------------------ */
/* 查询参数：复用契约 schema 推导                                       */
/* ------------------------------------------------------------------ */

export type CategoryListQuery = z.infer<typeof listCategoriesSchema>;
export type MaterialListQuery = z.infer<typeof listMaterialsSchema>;
export type BatchListQuery = z.infer<typeof listBatchesSchema>;
export type ReviewListQuery = z.infer<typeof listReviewTasksSchema>;
export type AuditListQuery = z.infer<typeof listAuditSchema>;
export type TaskListQuery = z.infer<typeof listTasksSchema>;
export type EvaluationExportQuery = z.infer<typeof exportEvaluationSchema>;
export type RuleContentInput = z.input<typeof updateRulesSchema>["content"];

/* ------------------------------------------------------------------ */
/* 纯 UI 类型                                                          */
/* ------------------------------------------------------------------ */

/** 契约把 targetSnapshot 定义为开放 record；展示时按这个形状读取。 */
export interface DecisionTarget {
  name: string;
  steps: string[];
  materialNames: string[];
}

/** 409 UNCONFIRMED_MATERIALS 的 details.materials 条目。 */
export interface UnconfirmedMaterialDetail {
  inputName: string;
  refId: Uuid | null;
  candidates: MaterialHit[];
}

/** 评估集导出行的快照在 UI 中按已知字段展示。 */
export interface EvaluationSnapshot {
  target: DecisionTarget;
  candidates: DecisionCandidate[];
  policyVersion: string;
  judgeVersion: string;
  promptVersion: string;
  embeddingVersion: string;
  originalOutcome: DecisionOutcome;
  matchedCandidateKey: string | null;
  humanNote: string | null;
  negativeReason: string | null;
}

export interface DownloadResult {
  blob: Blob;
  filename: string;
  rowCount: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: Record<string, unknown>;
  };
}

export interface FieldError {
  path: string;
  message: string;
}

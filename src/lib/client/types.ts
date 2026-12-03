/**
 * 前端临时 DTO 定义，字段与 docs/api-contract.md 逐字对齐。
 *
 * 后端把共享契约落到 `src/lib/contracts/` 之后，把本文件整体替换为：
 *
 *   export type * from "@/lib/contracts";
 *
 * 页面与组件只从本文件导入类型，不直接依赖 `@/lib/contracts`，
 * 这样联调切换只需要改这一处。
 */

/* ------------------------------------------------------------------ */
/* 通用                                                                */
/* ------------------------------------------------------------------ */

export type Role = "task_operations" | "material_purchasing";

export interface User {
  id: string;
  username: string;
  role: Role;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export type Uuid = string;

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

/* ------------------------------------------------------------------ */
/* 分类与规则                                                          */
/* ------------------------------------------------------------------ */

export type CategoryRunState = "idle" | "generating" | "reviewing" | "updating_rules";

export interface TaskInputStep {
  text: string;
  materialNames: string[];
}

export interface TaskInput {
  name: string;
  materials: string[];
  steps: TaskInputStep[];
}

export interface Category {
  id: Uuid;
  name: string;
  enabled: boolean;
  sceneDescription: string;
  positiveGuidance: string;
  examples: TaskInput[];
  materialIds: Uuid[];
  revision: number;
  activeRuleVersionId: Uuid;
  activeRuleVersion: number;
  activeBatchId: Uuid | null;
  runState: CategoryRunState;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryCreateInput {
  name: string;
  sceneDescription?: string;
  positiveGuidance?: string;
  examples?: TaskInput[];
  materialIds?: Uuid[];
}

export interface CategoryPatchInput {
  revision: number;
  name?: string;
  enabled?: boolean;
  sceneDescription?: string;
  positiveGuidance?: string;
  examples?: TaskInput[];
  materialIds?: Uuid[];
}

export interface RuleEntry {
  key: string;
  prohibition: string;
  reason: string;
}

/** 提交规则时 key 可省略，由服务生成。 */
export interface RuleEntryInput {
  key?: string;
  prohibition: string;
  reason: string;
}

export type RuleVersionSource = "manual" | "agent" | "rollback";

export interface RuleVersion {
  id: Uuid;
  categoryId: Uuid;
  version: number;
  source: RuleVersionSource;
  parentId: Uuid | null;
  restoredFromId: Uuid | null;
  sourceBatchId: Uuid | null;
  createdBy: Uuid | null;
  modelVersion: string | null;
  promptVersion: string | null;
  createdAt: string;
  isActive: boolean;
  content: RuleEntry[];
}

export type RuleVersionSummary = Omit<RuleVersion, "content">;

export interface RuleDiffChanged {
  key: string;
  before: RuleEntry;
  after: RuleEntry;
}

export interface RuleDiff {
  fromVersionId: Uuid;
  toVersionId: Uuid;
  added: RuleEntry[];
  removed: RuleEntry[];
  changed: RuleDiffChanged[];
}

/* ------------------------------------------------------------------ */
/* 物料                                                                */
/* ------------------------------------------------------------------ */

export type PurchaseStatus = "purchased" | "unpurchased";

export interface Material {
  id: Uuid;
  name: string;
  aliases: string[];
  availableQuantity: number;
  purchaseStatus: PurchaseStatus;
  revision: number;
  mergedIntoId: Uuid | null;
  createdAt: string;
  updatedAt: string;
}

export interface MaterialListItem extends Material {
  approvedTaskCount: number;
}

export interface MaterialCreateInput {
  name: string;
  aliases?: string[];
  purchaseStatus?: PurchaseStatus;
  availableQuantity?: number;
}

export interface MaterialPatchInput {
  revision: number;
  name?: string;
  aliases?: string[];
  purchaseStatus?: PurchaseStatus;
  availableQuantity?: number;
}

export interface MaterialMergeInput {
  targetId: Uuid;
  sourceRevision: number;
  targetRevision: number;
}

export interface MaterialMergeResult {
  sourceId: Uuid;
  target: Material;
  affectedTaskCount: number;
  affectedCategoryCount: number;
}

/* ------------------------------------------------------------------ */
/* 任务                                                                */
/* ------------------------------------------------------------------ */

export type TaskStatus = "pending_review" | "approved" | "human_rejected" | "machine_discarded";
export type TaskSource = "imported" | "generated";
export type CheckType = "duplicate" | "negative_reason";
export type MissedCheck = CheckType | null;

export interface TaskSummary {
  id: Uuid;
  name: string;
  categoryId: Uuid;
  batchId: Uuid | null;
  batchSeq: number | null;
  status: TaskStatus;
  source: TaskSource;
  revision: number;
  createdAt: string;
  updatedAt: string;
  pendingMaterialCount: number;
  negativeReason: string | null;
  missedCheck: MissedCheck;
  /** 机器舍弃的命中类型；恢复为已通过后仍保留原值。 */
  discardCheck: CheckType | null;
}

export type MaterialResolution =
  | "matched"
  | "auto_created"
  | "pending"
  | "confirmed_existing"
  | "confirmed_new";

export interface MaterialHit {
  materialId: Uuid;
  name: string;
  matchedName: string;
  score: number;
  purchaseStatus: PurchaseStatus;
  availableQuantity: number;
}

export interface MaterialRefMaterial {
  id: Uuid;
  name: string;
  purchaseStatus: PurchaseStatus;
  availableQuantity: number;
}

export interface MaterialRef {
  refId: Uuid;
  inputName: string;
  resolution: MaterialResolution;
  material: MaterialRefMaterial | null;
  candidates: MaterialHit[];
}

export interface TaskStep {
  seq: number;
  text: string;
  materialRefIds: Uuid[];
}

export type DecisionOutcome = "clear" | "matched" | "unavailable" | "skipped";

export interface Judgment {
  sameIntent: boolean | null;
  sameObjects: boolean | null;
  appliesSameReason: boolean | null;
  confidence: number;
  basis: string;
}

export interface DecisionCandidate {
  key: string;
  taskId: Uuid;
  name: string;
  steps: string[];
  materialNames: string[];
  status: TaskStatus;
  negativeReason: string | null;
  score: number;
  judgment: Judgment | null;
}

export interface DecisionTarget {
  name: string;
  steps: string[];
  materialNames: string[];
}

export interface DecisionLog {
  id: Uuid;
  checkType: CheckType;
  outcome: DecisionOutcome;
  evidence: string;
  targetSnapshot: DecisionTarget;
  candidates: DecisionCandidate[];
  matchedCandidateKey: string | null;
  embeddingVersion: string;
  judgeVersion: string;
  promptVersion: string;
  policyVersion: string;
  createdAt: string;
  latencyMs: number;
  failureCode: string | null;
}

export interface AuditSummary {
  id: Uuid;
  taskId: Uuid;
  decisionId: Uuid;
  sampledBy: Uuid;
  sampledAt: string;
  label: "correct_discard" | "false_positive" | null;
  labelNote: string | null;
  labeledBy: Uuid | null;
  labeledAt: string | null;
  restoredBy: Uuid | null;
  restoredAt: string | null;
}

export interface TaskDetail extends TaskSummary {
  ruleVersionId: Uuid | null;
  generationModelVersion: string | null;
  materials: MaterialRef[];
  steps: TaskStep[];
  decisionLogs: DecisionLog[];
  audit: AuditSummary | null;
}

export interface AuditDetail extends AuditSummary {
  task: TaskSummary;
  decision: DecisionLog;
}

export type MaterialChoice =
  | { inputName: string; choice: "existing"; materialId: Uuid }
  | { inputName: string; choice: "new"; name: string };

export type ReviewDecisionInput =
  | { revision: number; action: "approve" }
  | { revision: number; action: "edit_approve"; task: TaskInput; materialChoices?: MaterialChoice[] }
  | { revision: number; action: "reject"; negativeReason: string; missedCheck?: MissedCheck };

export type MaterialConfirmInput =
  | { revision: number; choice: "existing"; materialId: Uuid }
  | { revision: number; choice: "new"; name: string };

export interface UnconfirmedMaterialDetail {
  inputName: string;
  refId: Uuid | null;
  candidates: MaterialHit[];
}

/* ------------------------------------------------------------------ */
/* 批次                                                                */
/* ------------------------------------------------------------------ */

export type BatchStatus =
  | "generating"
  | "generation_failed"
  | "reviewing"
  | "updating_rules"
  | "rules_failed"
  | "completed";

export interface BatchProgress {
  generatedCount: number;
  invalidCount: number;
  filteredCount: number;
  filterPassedCount: number;
  machineDiscardedCount: number;
  pendingReviewCount: number;
  reviewApprovedCount: number;
  humanRejectedCount: number;
  restoredCount: number;
  reviewApprovalRate: number | null;
}

export interface BatchError {
  code: string;
  failedItemSeq: number | null;
  retryable: boolean;
}

export interface Batch {
  id: Uuid;
  categoryId: Uuid;
  createdBy: Uuid;
  status: BatchStatus;
  ruleVersionId: Uuid;
  resultingRuleVersionId: Uuid | null;
  requestedCount: number;
  createdAt: string;
  startedAt: string | null;
  reviewReadyAt: string | null;
  submittedAt: string | null;
  submittedBy: Uuid | null;
  completedAt: string | null;
  updatedAt: string;
  progress: BatchProgress;
  error: BatchError | null;
}

export interface BatchCreateInput {
  categoryId: Uuid;
  count: number;
}

/* ------------------------------------------------------------------ */
/* 审计                                                                */
/* ------------------------------------------------------------------ */

export interface AuditSampleCreateInput {
  count: number;
  categoryId?: Uuid;
  batchId?: Uuid;
  checkType?: CheckType;
}

export interface AuditSampleCreateResult {
  items: AuditSummary[];
  requestedCount: number;
  actualCount: number;
}

export interface AuditLabelInput {
  label: "correct_discard" | "false_positive";
  note?: string;
}

export interface RestoreInput {
  revision: number;
  confirmFalsePositive: true;
  note?: string;
}

export type EvaluationSource = "audit" | "missed_check";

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

/* ------------------------------------------------------------------ */
/* 导出                                                                */
/* ------------------------------------------------------------------ */

export type TaskLibrary = "approved" | "human-rejected" | "machine-discarded";

export interface TaskExportMaterial {
  materialId: Uuid | null;
  name: string;
  purchaseStatus: PurchaseStatus | null;
  availableQuantity: number | null;
  unresolvedRefId: Uuid | null;
}

export interface TaskExportStep {
  seq: number;
  text: string;
  materialIds: Uuid[];
  unresolvedRefIds: Uuid[];
}

export interface TaskExportRow {
  schemaVersion: 1;
  id: Uuid;
  categoryId: Uuid;
  categoryName: string;
  name: string;
  status: TaskStatus;
  source: TaskSource;
  batchId: Uuid | null;
  ruleVersionId: Uuid | null;
  generationModelVersion: string | null;
  negativeReason: string | null;
  missedCheck: MissedCheck;
  materials: TaskExportMaterial[];
  steps: TaskExportStep[];
  createdAt: string;
  updatedAt: string;
  discardDecision?: DecisionLog;
}

export interface EvaluationExportRow {
  schemaVersion: 1;
  id: Uuid;
  taskId: Uuid;
  source: EvaluationSource;
  checkType: CheckType;
  expectedMatch: boolean;
  labeledBy: Uuid;
  createdAt: string;
  snapshot: EvaluationSnapshot;
}

/* ------------------------------------------------------------------ */
/* 查询参数                                                            */
/* ------------------------------------------------------------------ */

export interface CategoryListQuery {
  q?: string;
  enabled?: boolean;
  runState?: CategoryRunState;
  limit?: number;
  cursor?: string;
}

export interface MaterialListQuery {
  q?: string;
  purchaseStatus?: PurchaseStatus;
  usedByApprovedOnly?: boolean;
  limit?: number;
  cursor?: string;
}

export interface BatchListQuery {
  categoryId?: Uuid;
  status?: BatchStatus;
  limit?: number;
  cursor?: string;
}

export interface ReviewListQuery {
  categoryId?: Uuid;
  batchId?: Uuid;
  limit?: number;
  cursor?: string;
}

export interface AuditListQuery {
  categoryId?: Uuid;
  batchId?: Uuid;
  checkType?: CheckType;
  label?: "pending" | "correct_discard" | "false_positive";
  limit?: number;
  cursor?: string;
}

export interface TaskListQuery {
  q?: string;
  categoryId?: Uuid;
  batchId?: Uuid;
  materialId?: Uuid;
  createdFrom?: string;
  createdTo?: string;
  negativeReason?: string;
  checkType?: CheckType;
  limit?: number;
  cursor?: string;
}

export interface EvaluationExportQuery {
  source?: EvaluationSource;
  checkType?: CheckType;
  createdFrom?: string;
  createdTo?: string;
}

export interface DownloadResult {
  blob: Blob;
  filename: string;
  rowCount: number;
}

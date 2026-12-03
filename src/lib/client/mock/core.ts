/**
 * Mock 数据层的公共类型与工具。
 * 这里不依赖浏览器环境，测试可以直接在 Node 里跑。
 */
import { ApiError } from "../errors";
import type {
  AuditSummary,
  Batch,
  BatchProgress,
  Category,
  EvaluationSnapshot,
  EvaluationSource,
  CheckType,
  Material,
  Page,
  Role,
  RuleVersion,
  RuleVersionSummary,
  TaskDetail,
  TaskInput,
  TaskSummary,
  User,
} from "../types";

export const MOCK_SCHEMA_VERSION = 3;
export const MOCK_STORAGE_KEY = "cc.mock.state";
export const MAX_EXPORT_ROWS = 30000;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface MockUser {
  id: string;
  username: string;
  password: string;
  role: Role;
  enabled: boolean;
}

export interface MockSession {
  token: string;
  userId: string;
  expiresAt: string;
}

export interface MockTask extends TaskDetail {
  /** 生成中的批次会先建好任务，槽位揭示后才对外可见。 */
  hidden: boolean;
  /** 任务当前内容的输入形态（审核编辑时使用）。 */
  input: TaskInput;
}

export type SlotKind = "review" | "dup" | "neg" | "invalid";

export interface MockSlot {
  seq: number;
  kind: SlotKind;
  taskId: string | null;
  invalidCode: string | null;
}

export interface BatchSim {
  total: number;
  revealed: number;
  nextAtMs: number;
  stepMs: number;
  groupSize: number;
  failMode: null | "generation" | "rules";
  failAtSeq: number | null;
  rulesReadyAtMs: number | null;
  slots: MockSlot[];
}

export interface MockBatch extends Batch {
  sim: BatchSim;
}

export interface MockEvaluation {
  id: string;
  taskId: string;
  auditSampleId: string | null;
  source: EvaluationSource;
  checkType: CheckType;
  expectedMatch: boolean;
  labeledBy: string;
  snapshot: EvaluationSnapshot;
  createdAt: string;
}

export interface MockFaults {
  serverError: boolean;
  rateLimited: boolean;
  exportInterrupt: boolean;
  indexNotReady: boolean;
  generationFail: boolean;
  rulesFail: boolean;
}

export interface MockState {
  schema: number;
  seededAt: string;
  users: MockUser[];
  session: MockSession | null;
  categories: Category[];
  ruleVersions: RuleVersion[];
  materials: Material[];
  tasks: MockTask[];
  batches: MockBatch[];
  audits: AuditSummary[];
  evaluations: MockEvaluation[];
  faults: MockFaults;
  loginFailures: { username: string; atMs: number }[];
}

export const DEFAULT_FAULTS: MockFaults = {
  serverError: false,
  rateLimited: false,
  exportInterrupt: false,
  indexNotReady: false,
  generationFail: false,
  rulesFail: false,
};

/* ------------------------------------------------------------------ */
/* 时间与错误                                                          */
/* ------------------------------------------------------------------ */

export function nowMs(): number {
  return Date.now();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function isoAt(ms: number): string {
  return new Date(ms).toISOString();
}

export function fail(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw new ApiError({
    status,
    code,
    message,
    requestId: `mock-${Math.random().toString(36).slice(2, 10)}`,
    details,
  });
}

export function validationError(fields: { path: string; message: string }[]): never {
  return fail(422, "VALIDATION_ERROR", "请求参数校验失败", { fields });
}

/* ------------------------------------------------------------------ */
/* 会话与权限                                                          */
/* ------------------------------------------------------------------ */

export function currentUser(state: MockState): MockUser {
  const session = state.session;
  if (!session) fail(401, "AUTH_REQUIRED", "需要登录");
  if (new Date(session.expiresAt).getTime() <= nowMs()) {
    state.session = null;
    fail(401, "AUTH_REQUIRED", "会话已过期");
  }
  const user = state.users.find((item) => item.id === session.userId);
  if (!user || !user.enabled) fail(401, "AUTH_REQUIRED", "账号不可用");
  return user;
}

export function requireRole(state: MockState, role: Role): MockUser {
  const user = currentUser(state);
  if (user.role !== role) fail(403, "FORBIDDEN", "当前角色无权访问");
  return user;
}

export function toUser(user: MockUser): User {
  return { id: user.id, username: user.username, role: user.role };
}

/* ------------------------------------------------------------------ */
/* 查询参数与分页                                                      */
/* ------------------------------------------------------------------ */

export type Query = Record<string, string | undefined>;

export function queryString(query: Query, key: string): string | undefined {
  const value = query[key];
  if (value == null) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function queryBool(query: Query, key: string): boolean | undefined {
  const value = queryString(query, key);
  if (value === undefined) return undefined;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  validationError([{ path: key, message: `${key} 必须是布尔值` }]);
}

export function queryInt(query: Query, key: string): number | undefined {
  const value = queryString(query, key);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    validationError([{ path: key, message: `${key} 必须是整数` }]);
  }
  return parsed;
}

function encodeCursor(offset: number, digest: string): string {
  const payload = JSON.stringify({ o: offset, d: digest });
  return btoa(encodeURIComponent(payload));
}

function decodeCursor(cursor: string, digest: string): number {
  let parsed: { o?: unknown; d?: unknown };
  try {
    parsed = JSON.parse(decodeURIComponent(atob(cursor))) as { o?: unknown; d?: unknown };
  } catch {
    fail(400, "INVALID_CURSOR", "游标无法解析");
  }
  if (parsed.d !== digest || typeof parsed.o !== "number" || !Number.isInteger(parsed.o)) {
    fail(400, "INVALID_CURSOR", "游标与当前筛选不匹配");
  }
  return parsed.o;
}

export function resolveLimit(query: Query): number {
  const limit = queryInt(query, "limit");
  if (limit === undefined) return 30;
  if (limit < 1 || limit > 100) {
    validationError([{ path: "limit", message: "limit 必须在 1–100 之间" }]);
  }
  return limit;
}

/** 统一的游标分页：默认 30，最大 100，游标绑定筛选摘要。 */
export function paginate<T>(items: T[], query: Query, digest: string): Page<T> {
  const limit = resolveLimit(query);
  const cursor = queryString(query, "cursor");
  const offset = cursor ? decodeCursor(cursor, digest) : 0;
  const slice = items.slice(offset, offset + limit);
  const nextOffset = offset + slice.length;
  return {
    items: slice,
    nextCursor: nextOffset < items.length ? encodeCursor(nextOffset, digest) : null,
  };
}

export function filterDigest(parts: Record<string, string | number | boolean | undefined>): string {
  return Object.entries(parts)
    .filter(([, value]) => value !== undefined && value !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join("&");
}

/* ------------------------------------------------------------------ */
/* 读模型转换                                                          */
/* ------------------------------------------------------------------ */

export function toTaskSummary(task: MockTask): TaskSummary {
  return {
    id: task.id,
    name: task.name,
    categoryId: task.categoryId,
    batchId: task.batchId,
    batchSeq: task.batchSeq,
    status: task.status,
    source: task.source,
    revision: task.revision,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    pendingMaterialCount: task.pendingMaterialCount,
    negativeReason: task.negativeReason,
    missedCheck: task.missedCheck,
    discardCheck: task.discardCheck,
  };
}

export function toTaskDetail(task: MockTask): TaskDetail {
  const { hidden: _hidden, input: _input, ...detail } = task;
  return detail;
}

export function toRuleSummary(version: RuleVersion): RuleVersionSummary {
  const { content: _content, ...summary } = version;
  return summary;
}

export function auditForTask(state: MockState, taskId: string): AuditSummary | null {
  return state.audits.find((item) => item.taskId === taskId) ?? null;
}

export function categoryById(state: MockState, id: string): Category | undefined {
  return state.categories.find((item) => item.id === id);
}

export function batchById(state: MockState, id: string): MockBatch | undefined {
  return state.batches.find((item) => item.id === id);
}

export function visibleTasks(state: MockState): MockTask[] {
  return state.tasks.filter((task) => !task.hidden);
}

/** 批次漏斗：全部由任务与槽位事实聚合，满足契约里的等式。 */
export function computeProgress(state: MockState, batch: MockBatch): BatchProgress {
  const tasks = state.tasks.filter((task) => task.batchId === batch.id);
  const slots = batch.sim.slots;
  const generatedCount = slots.filter((slot) => slot.taskId !== null).length;
  const invalidCount = slots.filter((slot) => slot.invalidCode !== null).length;
  const machineDiscardedCount = tasks.filter((task) => task.discardCheck !== null).length;
  const pendingReviewCount = tasks.filter((task) => task.status === "pending_review").length;
  const reviewApprovedCount = tasks.filter(
    (task) => task.status === "approved" && task.discardCheck === null,
  ).length;
  const humanRejectedCount = tasks.filter((task) => task.status === "human_rejected").length;
  const restoredCount = tasks.filter(
    (task) => task.status === "approved" && task.discardCheck !== null,
  ).length;
  const filterPassedCount = pendingReviewCount + reviewApprovedCount + humanRejectedCount;
  const decided = reviewApprovedCount + humanRejectedCount;
  return {
    generatedCount,
    invalidCount,
    filteredCount: filterPassedCount + machineDiscardedCount,
    filterPassedCount,
    machineDiscardedCount,
    pendingReviewCount,
    reviewApprovedCount,
    humanRejectedCount,
    restoredCount,
    reviewApprovalRate: decided === 0 ? null : reviewApprovedCount / decided,
  };
}

export function toBatch(state: MockState, batch: MockBatch): Batch {
  const { sim: _sim, ...rest } = batch;
  return { ...rest, progress: computeProgress(state, batch) };
}

export function activeBatchOf(state: MockState, category: Category): MockBatch | null {
  if (!category.activeBatchId) return null;
  return batchById(state, category.activeBatchId) ?? null;
}

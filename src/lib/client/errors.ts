import type { ApiErrorBody, FieldError } from "./types";

/** 契约里出现过的错误码；未知代码按原样展示。 */
export type ErrorCode =
  | "BAD_JSON"
  | "INVALID_CURSOR"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "IDEMPOTENCY_KEY_REUSED"
  | "AUTH_REQUIRED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "PAYLOAD_TOO_LARGE"
  | "EXPORT_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "CATEGORY_LOCKED"
  | "CATEGORY_DISABLED"
  | "BATCH_STATE_CONFLICT"
  | "REVIEW_INCOMPLETE"
  | "TASK_STATE_CONFLICT"
  | "STALE_REVISION"
  | "RULE_VERSION_CONFLICT"
  | "UNCONFIRMED_MATERIALS"
  | "NAME_CONFLICT"
  | "MATERIAL_MERGED"
  | "AUDIT_ALREADY_LABELED"
  | "AUDIT_NOT_FALSE_POSITIVE"
  | "INDEX_NOT_READY"
  | "QUEUE_UNAVAILABLE"
  | "EMBEDDING_UNAVAILABLE"
  | "UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "NETWORK_ERROR"
  | "EXPORT_INTERRUPTED";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;
  readonly details: Record<string, unknown>;
  readonly retryAfterSeconds: number | null;

  constructor(init: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    details?: Record<string, unknown>;
    retryAfterSeconds?: number | null;
  }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId ?? "";
    this.details = init.details ?? {};
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }

  get isAuth(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /** 轮询遇到这些状态必须停止，不能继续退避重试。 */
  get stopsPolling(): boolean {
    return this.status === 401 || this.status === 403 || this.status === 404;
  }

  get fieldErrors(): FieldError[] {
    const fields = this.details.fields;
    if (!Array.isArray(fields)) return [];
    return fields.filter(
      (item): item is FieldError =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as FieldError).path === "string" &&
        typeof (item as FieldError).message === "string",
    );
  }

  static fromBody(status: number, body: unknown, retryAfterSeconds: number | null = null): ApiError {
    const parsed = body as ApiErrorBody | null;
    const error = parsed && typeof parsed === "object" ? parsed.error : undefined;
    if (error && typeof error.code === "string") {
      return new ApiError({
        status,
        code: error.code,
        message: error.message ?? "",
        requestId: error.requestId ?? "",
        details: (error.details as Record<string, unknown>) ?? {},
        retryAfterSeconds,
      });
    }
    return new ApiError({
      status,
      code: status >= 500 ? "INTERNAL_ERROR" : "UNKNOWN",
      message: "",
      requestId: "",
      retryAfterSeconds,
    });
  }
}

const CODE_MESSAGES: Record<string, string> = {
  BAD_JSON: "请求体不是合法的 JSON。",
  INVALID_CURSOR: "分页游标与当前筛选条件不匹配，请重新查询。",
  IDEMPOTENCY_KEY_REQUIRED: "缺少幂等键，请重试。",
  IDEMPOTENCY_KEY_REUSED: "同一个幂等键被用于不同的请求，请重新提交。",
  AUTH_REQUIRED: "登录状态已失效，请重新登录。",
  INVALID_CREDENTIALS: "用户名或密码不正确。",
  FORBIDDEN: "当前角色没有权限执行该操作。",
  NOT_FOUND: "请求的数据不存在，或已被移到别处。",
  VALIDATION_ERROR: "提交的内容不符合要求，请检查后重试。",
  PAYLOAD_TOO_LARGE: "提交的内容超过大小上限。",
  EXPORT_LIMIT_EXCEEDED: "导出数据量超过单次上限，请缩小筛选范围。",
  RATE_LIMITED: "操作过于频繁，请稍后再试。",
  CATEGORY_LOCKED: "分类正在运行中，配置、启停和规则都已锁定。",
  CATEGORY_DISABLED: "分类已停用，无法发起批次。",
  BATCH_STATE_CONFLICT: "批次当前状态不允许该操作。",
  REVIEW_INCOMPLETE: "还有任务未审核，无法提交批次。",
  TASK_STATE_CONFLICT: "任务状态已变化，无法执行该操作。",
  STALE_REVISION: "数据已被其他人修改，请刷新后重试。",
  RULE_VERSION_CONFLICT: "规则的活动版本已变化，请刷新后重试。",
  UNCONFIRMED_MATERIALS: "存在待确认的新物料，请先确认。",
  NAME_CONFLICT: "名称已被占用，请换一个。",
  MATERIAL_MERGED: "物料已被合并，请使用合并后的物料。",
  AUDIT_ALREADY_LABELED: "该样本已经标注过，不能重复标注。",
  AUDIT_NOT_FALSE_POSITIVE: "该样本未标注为误杀，无法恢复。",
  INDEX_NOT_READY: "向量索引尚未就绪，暂时无法发起批次。",
  QUEUE_UNAVAILABLE: "任务队列暂不可用，请稍后重试。",
  EMBEDDING_UNAVAILABLE: "向量服务暂不可用，请稍后重试。",
  UNAVAILABLE: "服务暂不可用，请稍后重试。",
  INTERNAL_ERROR: "服务器内部错误，请稍后重试。",
  NETWORK_ERROR: "网络连接异常，请检查网络后重试。",
  EXPORT_INTERRUPTED: "导出传输中断，文件不完整，请重试。",
};

function detailText(details: Record<string, unknown>): string {
  const parts: string[] = [];
  const activeBatchId = details.activeBatchId;
  if (typeof activeBatchId === "string") parts.push(`运行中的批次：${activeBatchId}`);
  const pendingCount = details.pendingCount;
  if (typeof pendingCount === "number") parts.push(`待审核 ${pendingCount} 条`);
  const currentRevision = details.currentRevision;
  if (typeof currentRevision === "number") parts.push(`当前修订号：${currentRevision}`);
  const activeVersionId = details.activeVersionId;
  if (typeof activeVersionId === "string") parts.push(`当前活动版本：${activeVersionId}`);
  const canonicalId = details.canonicalId;
  if (typeof canonicalId === "string") parts.push(`合并后的物料：${canonicalId}`);
  const maxRows = details.maxRows;
  if (typeof maxRows === "number") parts.push(`单次上限 ${maxRows} 条`);
  const conflictingName = details.conflictingName;
  if (typeof conflictingName === "string") parts.push(`冲突名称：${conflictingName}`);
  const materialId = details.materialId;
  if (typeof materialId === "string") parts.push(`已存在的物料：${materialId}`);
  const status = details.status;
  if (typeof status === "string") parts.push(`当前状态：${status}`);
  const resolution = details.resolution;
  if (typeof resolution === "string") parts.push(`解析状态：${resolution}`);
  const label = details.label;
  if (typeof label === "string") parts.push(`标注：${AUDIT_LABEL_TEXT[label] ?? label}`);
  const auditId = details.auditId;
  if (typeof auditId === "string") parts.push(`审计样本：${auditId}`);
  return parts.join("；");
}
const AUDIT_LABEL_TEXT: Record<string, string> = {
  correct_discard: "舍弃正确",
  false_positive: "误杀",
};

/** 把错误翻译成给运营看的中文句子，附带可追溯的请求 ID。 */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const base = CODE_MESSAGES[error.code] || error.message || "请求失败。";
    const extra = detailText(error.details);
    const retry =
      error.retryAfterSeconds != null ? `建议 ${error.retryAfterSeconds} 秒后重试。` : "";
    return [base, extra, retry].filter(Boolean).join(" ");
  }
  if (error instanceof Error && error.message) return error.message;
  return "未知错误。";
}

export function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : "UNKNOWN";
}

export function errorRequestId(error: unknown): string {
  return error instanceof ApiError ? error.requestId : "";
}

/** 把 422 的字段错误整理成 { 字段路径: 中文提示 }。 */
export function fieldErrorMap(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  const map: Record<string, string> = {};
  for (const item of error.fieldErrors) {
    if (!map[item.path]) map[item.path] = item.message;
  }
  return map;
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

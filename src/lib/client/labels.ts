import type {
  BatchStatus,
  CategoryRunState,
  CheckType,
  DecisionOutcome,
  MaterialResolution,
  PurchaseStatus,
  Role,
  RuleVersionSource,
  TaskLibrary,
  TaskSource,
  TaskStatus,
} from "./types";

export type Tone = "neutral" | "info" | "success" | "warn" | "danger" | "accent";

export const ROLE_LABELS: Record<Role, string> = {
  task_operations: "任务运营",
  material_purchasing: "物料采买",
};

export const RUN_STATE_LABELS: Record<CategoryRunState, string> = {
  idle: "空闲",
  generating: "生成中",
  reviewing: "审核中",
  updating_rules: "规则更新中",
};

export const RUN_STATE_TONES: Record<CategoryRunState, Tone> = {
  idle: "success",
  generating: "info",
  reviewing: "warn",
  updating_rules: "accent",
};

export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = {
  generating: "生成中",
  generation_failed: "生成失败",
  reviewing: "待审核",
  updating_rules: "规则更新中",
  rules_failed: "规则更新失败",
  completed: "已完成",
};

export const BATCH_STATUS_TONES: Record<BatchStatus, Tone> = {
  generating: "info",
  generation_failed: "danger",
  reviewing: "warn",
  updating_rules: "accent",
  rules_failed: "danger",
  completed: "success",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending_review: "待审核",
  approved: "已通过",
  human_rejected: "人工拒绝",
  machine_discarded: "机器舍弃",
};

export const TASK_STATUS_TONES: Record<TaskStatus, Tone> = {
  pending_review: "warn",
  approved: "success",
  human_rejected: "danger",
  machine_discarded: "neutral",
};

export const TASK_SOURCE_LABELS: Record<TaskSource, string> = {
  imported: "存量导入",
  generated: "生成批次",
};

export const LIBRARY_LABELS: Record<TaskLibrary, string> = {
  approved: "已通过任务库",
  "human-rejected": "人工拒绝库",
  "machine-discarded": "机器舍弃库",
};

export const LIBRARY_SHORT_LABELS: Record<TaskLibrary, string> = {
  approved: "已通过",
  "human-rejected": "人工拒绝",
  "machine-discarded": "机器舍弃",
};

export const TASK_LIBRARIES: TaskLibrary[] = ["approved", "human-rejected", "machine-discarded"];

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  purchased: "已采购",
  unpurchased: "未采购",
};

export const PURCHASE_STATUS_TONES: Record<PurchaseStatus, Tone> = {
  purchased: "success",
  unpurchased: "warn",
};

export const RESOLUTION_LABELS: Record<MaterialResolution, string> = {
  matched: "已匹配",
  auto_created: "自动新建",
  pending: "待确认",
  confirmed_existing: "已确认已有",
  confirmed_new: "已确认新建",
};

export const RESOLUTION_TONES: Record<MaterialResolution, Tone> = {
  matched: "success",
  auto_created: "info",
  pending: "warn",
  confirmed_existing: "success",
  confirmed_new: "accent",
};

export const CHECK_TYPE_LABELS: Record<CheckType, string> = {
  duplicate: "查重",
  negative_reason: "否定原因检查",
};

export const OUTCOME_LABELS: Record<DecisionOutcome, string> = {
  clear: "未命中",
  matched: "命中",
  unavailable: "判定失败",
  skipped: "跳过",
};

export const OUTCOME_TONES: Record<DecisionOutcome, Tone> = {
  clear: "success",
  matched: "danger",
  unavailable: "warn",
  skipped: "neutral",
};

export const RULE_SOURCE_LABELS: Record<RuleVersionSource, string> = {
  manual: "人工编辑",
  agent: "规则 Agent",
  rollback: "回滚",
};

export const RULE_SOURCE_TONES: Record<RuleVersionSource, Tone> = {
  manual: "info",
  agent: "accent",
  rollback: "warn",
};

export const AUDIT_LABEL_LABELS = {
  pending: "待标注",
  correct_discard: "舍弃正确",
  false_positive: "误杀",
} as const;

export const AUDIT_LABEL_TONES: Record<"pending" | "correct_discard" | "false_positive", Tone> = {
  pending: "warn",
  correct_discard: "success",
  false_positive: "danger",
};

export const MISSED_CHECK_LABELS: Record<CheckType, string> = {
  duplicate: "与已有任务重复",
  negative_reason: "命中已有否定原因",
};

/* ------------------------------------------------------------------ */
/* 格式化                                                              */
/* ------------------------------------------------------------------ */

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const shortDateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateTimeFormatter.format(date);
}

export function formatShortDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return shortDateTimeFormatter.format(date);
}

export function formatRelativeTime(value: string | null | undefined, nowMs = Date.now()): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const diffSeconds = Math.round((nowMs - date.getTime()) / 1000);
  if (diffSeconds < 0) return formatShortDateTime(value);
  if (diffSeconds < 60) return `${diffSeconds} 秒前`;
  if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)} 分钟前`;
  if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)} 小时前`;
  return `${Math.floor(diffSeconds / 86400)} 天前`;
}

export function formatDuration(from: string | null, to: string | null): string {
  if (!from || !to) return "—";
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return "—";
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function formatScore(value: number): string {
  return value.toFixed(3);
}

export function shortId(value: string | null | undefined): string {
  if (!value) return "—";
  return value.length > 8 ? value.slice(0, 8) : value;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("zh-CN").format(value);
}

import type { ReactNode } from "react";
import {
  AUDIT_LABEL_LABELS,
  AUDIT_LABEL_TONES,
  BATCH_STATUS_LABELS,
  BATCH_STATUS_TONES,
  CHECK_TYPE_LABELS,
  MISSED_CHECK_LABELS,
  OUTCOME_LABELS,
  OUTCOME_TONES,
  PURCHASE_STATUS_LABELS,
  PURCHASE_STATUS_TONES,
  RESOLUTION_LABELS,
  RESOLUTION_TONES,
  RULE_SOURCE_LABELS,
  RULE_SOURCE_TONES,
  RUN_STATE_LABELS,
  RUN_STATE_TONES,
  TASK_SOURCE_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUS_TONES,
  type Tone,
} from "@/lib/client/labels";
import type {
  BatchStatus,
  CategoryRunState,
  CheckType,
  DecisionOutcome,
  MaterialResolution,
  PurchaseStatus,
  RuleVersionSource,
  TaskSource,
  TaskStatus,
} from "@/lib/client/types";

export function Badge({
  tone = "neutral",
  dot = false,
  square = false,
  children,
  title,
}: {
  tone?: Tone;
  dot?: boolean;
  square?: boolean;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className={`badge ${tone}${square ? " square" : ""}`} title={title}>
      {dot ? <span className="dot" /> : null}
      {children}
    </span>
  );
}

export function RunStateBadge({ state }: { state: CategoryRunState }) {
  return (
    <Badge tone={RUN_STATE_TONES[state]} dot>
      {RUN_STATE_LABELS[state]}
    </Badge>
  );
}

export function BatchStatusBadge({ status }: { status: BatchStatus }) {
  return (
    <Badge tone={BATCH_STATUS_TONES[status]} dot>
      {BATCH_STATUS_LABELS[status]}
    </Badge>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <Badge tone={TASK_STATUS_TONES[status]}>{TASK_STATUS_LABELS[status]}</Badge>;
}

export function PurchaseStatusBadge({ status }: { status: PurchaseStatus }) {
  return <Badge tone={PURCHASE_STATUS_TONES[status]}>{PURCHASE_STATUS_LABELS[status]}</Badge>;
}

export function ResolutionBadge({ resolution }: { resolution: MaterialResolution }) {
  return <Badge tone={RESOLUTION_TONES[resolution]}>{RESOLUTION_LABELS[resolution]}</Badge>;
}

export function OutcomeBadge({ outcome }: { outcome: DecisionOutcome }) {
  return <Badge tone={OUTCOME_TONES[outcome]}>{OUTCOME_LABELS[outcome]}</Badge>;
}

export function RuleSourceBadge({ source }: { source: RuleVersionSource }) {
  return <Badge tone={RULE_SOURCE_TONES[source]}>{RULE_SOURCE_LABELS[source]}</Badge>;
}

export function AuditLabelBadge({
  label,
}: {
  label: "correct_discard" | "false_positive" | null;
}) {
  const key = label ?? "pending";
  return <Badge tone={AUDIT_LABEL_TONES[key]}>{AUDIT_LABEL_LABELS[key]}</Badge>;
}

export function CheckTypeTag({ checkType }: { checkType: CheckType }) {
  return <span className="tag">{CHECK_TYPE_LABELS[checkType]}</span>;
}

export function MissedCheckTag({ checkType }: { checkType: CheckType }) {
  return (
    <Badge tone="warn" square title="判定漏杀标记，只用于评估判定模型">
      漏杀：{MISSED_CHECK_LABELS[checkType]}
    </Badge>
  );
}

export function SourceTag({ source }: { source: TaskSource }) {
  return <span className="tag">{TASK_SOURCE_LABELS[source]}</span>;
}

export function EnabledBadge({ enabled }: { enabled: boolean }) {
  return <Badge tone={enabled ? "success" : "neutral"}>{enabled ? "启用" : "已停用"}</Badge>;
}

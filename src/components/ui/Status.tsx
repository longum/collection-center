"use client";

import { Tag } from "antd";
import type { ReactNode } from "react";
import {
  AUDIT_LABEL_LABELS,
  BATCH_STATUS_LABELS,
  CHECK_TYPE_LABELS,
  LIBRARY_SHORT_LABELS,
  OUTCOME_LABELS,
  PURCHASE_STATUS_LABELS,
  RESOLUTION_LABELS,
  ROLE_LABELS,
  RULE_SOURCE_LABELS,
  RUN_STATE_LABELS,
  TASK_SOURCE_LABELS,
  TASK_STATUS_LABELS,
} from "@/lib/client/labels";
import type {
  AuditSummary,
  BatchStatus,
  CategoryRunState,
  CheckType,
  DecisionOutcome,
  PurchaseStatus,
  Role,
  RuleVersionSource,
  TaskLibrary,
  TaskSource,
  TaskStatus,
} from "@/lib/client/types";

export type TagTone = "default" | "success" | "processing" | "warning" | "error" | "purple" | "cyan" | "blue";

const RUN_STATE_TONE: Record<CategoryRunState, TagTone> = {
  idle: "success",
  generating: "processing",
  reviewing: "warning",
  updating_rules: "purple",
};

const BATCH_STATUS_TONE: Record<BatchStatus, TagTone> = {
  generating: "processing",
  generation_failed: "error",
  reviewing: "warning",
  updating_rules: "purple",
  rules_failed: "error",
  completed: "success",
};

const TASK_STATUS_TONE: Record<TaskStatus, TagTone> = {
  pending_review: "warning",
  approved: "success",
  human_rejected: "error",
  machine_discarded: "default",
};

const PURCHASE_TONE: Record<PurchaseStatus, TagTone> = {
  purchased: "success",
  unpurchased: "warning",
};

const RESOLUTION_TONE: Record<string, TagTone> = {
  matched: "success",
  auto_created: "processing",
  pending: "warning",
  confirmed_existing: "success",
  confirmed_new: "processing",
};

const OUTCOME_TONE: Record<DecisionOutcome, TagTone> = {
  clear: "success",
  matched: "error",
  unavailable: "warning",
  skipped: "default",
};

const RULE_SOURCE_TONE: Record<RuleVersionSource, TagTone> = {
  manual: "blue",
  agent: "purple",
  rollback: "warning",
};

export function RunStateTag({ state }: { state: CategoryRunState }) {
  return <Tag color={RUN_STATE_TONE[state]}>{RUN_STATE_LABELS[state]}</Tag>;
}

export function BatchStatusTag({ status }: { status: BatchStatus }) {
  return <Tag color={BATCH_STATUS_TONE[status]}>{BATCH_STATUS_LABELS[status]}</Tag>;
}

export function TaskStatusTag({ status }: { status: TaskStatus }) {
  return <Tag color={TASK_STATUS_TONE[status]}>{TASK_STATUS_LABELS[status]}</Tag>;
}

export function EnabledTag({ enabled }: { enabled: boolean }) {
  return <Tag color={enabled ? "success" : "default"}>{enabled ? "已启用" : "已停用"}</Tag>;
}

export function PurchaseStatusTag({ status }: { status: PurchaseStatus }) {
  return <Tag color={PURCHASE_TONE[status]}>{PURCHASE_STATUS_LABELS[status]}</Tag>;
}

export function ResolutionTag({ resolution }: { resolution: string }) {
  const label = RESOLUTION_LABELS[resolution as keyof typeof RESOLUTION_LABELS] ?? resolution;
  return <Tag color={RESOLUTION_TONE[resolution] ?? "default"}>{label}</Tag>;
}

export function OutcomeTag({ outcome }: { outcome: DecisionOutcome }) {
  return <Tag color={OUTCOME_TONE[outcome]}>{OUTCOME_LABELS[outcome]}</Tag>;
}

export function RuleSourceTag({ source }: { source: RuleVersionSource }) {
  return <Tag color={RULE_SOURCE_TONE[source]}>{RULE_SOURCE_LABELS[source]}</Tag>;
}

export function SourceTag({ source }: { source: TaskSource }) {
  return (
    <Tag variant="filled" color={source === "generated" ? "blue" : "default"}>
      {TASK_SOURCE_LABELS[source]}
    </Tag>
  );
}

export function AuditLabelTag({ label }: { label: AuditSummary["label"] }) {
  if (!label) return <Tag color="warning">{AUDIT_LABEL_LABELS.pending}</Tag>;
  return (
    <Tag color={label === "false_positive" ? "error" : "success"}>
      {AUDIT_LABEL_LABELS[label]}
    </Tag>
  );
}

export function CheckTypeTag({ checkType }: { checkType: CheckType }) {
  return (
    <Tag variant="filled" color={checkType === "duplicate" ? "blue" : "orange"}>
      {CHECK_TYPE_LABELS[checkType]}
    </Tag>
  );
}

export function MissedCheckTag({ checkType }: { checkType: CheckType }) {
  return (
    <Tag color="warning">
      漏杀 · {checkType === "duplicate" ? "查重" : "否定原因"}
    </Tag>
  );
}

export function RoleTag({ role }: { role: Role }) {
  return <Tag variant="filled">{ROLE_LABELS[role]}</Tag>;
}

export function LibraryTag({ library }: { library: TaskLibrary }) {
  const color = library === "approved" ? "success" : library === "human-rejected" ? "error" : "default";
  return <Tag color={color}>{LIBRARY_SHORT_LABELS[library]}</Tag>;
}

export function ToneText({ tone, children }: { tone: TagTone; children: ReactNode }) {
  return <Tag color={tone}>{children}</Tag>;
}

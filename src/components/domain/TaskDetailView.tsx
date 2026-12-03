"use client";

import { formatDateTime, formatShortDateTime, shortId } from "@/lib/client/labels";
import type { AuditSummary, MaterialRef, TaskDetail } from "@/lib/client/types";
import {
  AuditLabelBadge,
  MissedCheckTag,
  PurchaseStatusBadge,
  SourceTag,
  TaskStatusBadge,
} from "../ui/Badge";
import { CopyId } from "../ui/Tabs";
import { KeyValue, Notice } from "../ui/Card";
import { DecisionLogList } from "./DecisionLogView";
import { MaterialRefList } from "./MaterialRefList";

function AuditBlock({ audit }: { audit: AuditSummary }) {
  return (
    <div className="stack-2">
      <div className="row-between">
        <span className="strong">审计记录</span>
        <AuditLabelBadge label={audit.label} />
      </div>
      <KeyValue
        items={[
          { label: "抽样时间", value: formatDateTime(audit.sampledAt) },
          { label: "标注时间", value: formatDateTime(audit.labeledAt) },
          { label: "标注备注", value: audit.labelNote ?? "—" },
          { label: "恢复时间", value: formatDateTime(audit.restoredAt) },
        ]}
      />
    </div>
  );
}

export function TaskDetailView({
  task,
  categoryName,
  batchLabel,
  onConfirmMaterial,
  canConfirm = false,
  showDecisionLogs = true,
  headerExtra,
}: {
  task: TaskDetail;
  categoryName?: string;
  batchLabel?: string;
  onConfirmMaterial?: (ref: MaterialRef) => void;
  canConfirm?: boolean;
  showDecisionLogs?: boolean;
  headerExtra?: React.ReactNode;
}) {
  return (
    <div className="stack-4">
      <div className="stack-2">
        <div className="row-wrap" style={{ gap: 8 }}>
          <h2 className="text-lg">{task.name}</h2>
          <TaskStatusBadge status={task.status} />
          <SourceTag source={task.source} />
          {task.discardCheck ? (
            <span className="tag">
              机器舍弃类型：{task.discardCheck === "duplicate" ? "查重命中" : "否定原因命中"}
            </span>
          ) : null}
          {task.missedCheck ? <MissedCheckTag checkType={task.missedCheck} /> : null}
        </div>
        <div className="row-wrap muted text-xs" style={{ gap: 8 }}>
          <CopyId value={task.id} label="任务 ID" />
          <span>修订号 {task.revision}</span>
          <span>创建 {formatShortDateTime(task.createdAt)}</span>
          <span>更新 {formatShortDateTime(task.updatedAt)}</span>
        </div>
        {headerExtra}
      </div>

      {task.pendingMaterialCount > 0 ? (
        <Notice tone="warn" title={`有 ${task.pendingMaterialCount} 个待确认的新物料`}>
          名称解析相似度不足，需要先确认是已有物料还是新物料，才能通过或恢复。
        </Notice>
      ) : null}

      {task.negativeReason ? (
        <Notice tone="danger" title="否定原因">
          {task.negativeReason}
        </Notice>
      ) : null}

      <div className="card">
        <div className="card-header">
          <h3>步骤（{task.steps.length}）</h3>
        </div>
        <div className="card-body">
          <ol className="step-list">
            {task.steps.map((step) => (
              <li key={step.seq} className="step-item">
                <span className="step-seq">{step.seq}</span>
                <div className="step-text">
                  <div>{step.text}</div>
                  {step.materialRefIds.length > 0 ? (
                    <div className="step-materials">
                      {step.materialRefIds.map((refId) => {
                        const ref = task.materials.find((item) => item.refId === refId);
                        if (!ref) return null;
                        return (
                          <span key={refId} className="tag">
                            {ref.inputName}
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>物料（{task.materials.length}）</h3>
          <span className="card-sub">含采购状态与可用数量，供审核与采购参考</span>
        </div>
        <div className="card-body">
          <MaterialRefList
            refs={task.materials}
            onConfirm={onConfirmMaterial}
            canConfirm={canConfirm}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>生成信息</h3>
        </div>
        <div className="card-body">
          <KeyValue
            items={[
              { label: "分类", value: categoryName ?? shortId(task.categoryId) },
              { label: "来源", value: <SourceTag source={task.source} /> },
              {
                label: "批次 / 槽位",
                value: task.batchId
                  ? `${batchLabel ?? shortId(task.batchId)} · 槽位 ${task.batchSeq ?? "—"}`
                  : "—",
              },
              {
                label: "规则版本",
                value: task.ruleVersionId ? <CopyId value={task.ruleVersionId} label="规则版本" /> : "—",
              },
              { label: "生成模型", value: task.generationModelVersion ?? "—" },
              { label: "创建时间", value: formatDateTime(task.createdAt) },
              { label: "更新时间", value: formatDateTime(task.updatedAt) },
            ]}
          />
        </div>
      </div>

      {task.audit ? (
        <div className="card">
          <div className="card-body">
            <AuditBlock audit={task.audit} />
          </div>
        </div>
      ) : null}

      {showDecisionLogs ? (
        <div className="card">
          <div className="card-header">
            <h3>判定日志（{task.decisionLogs.length}）</h3>
            <span className="card-sub">末端过滤的检索候选、判定结论与依据</span>
          </div>
          <div className="card-body">
            <DecisionLogList logs={task.decisionLogs} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function MaterialSummaryLine({
  name,
  purchaseStatus,
  availableQuantity,
}: {
  name: string;
  purchaseStatus: "purchased" | "unpurchased";
  availableQuantity: number;
}) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <span>{name}</span>
      <PurchaseStatusBadge status={purchaseStatus} />
      <span className="muted text-xs tabular">库存 {availableQuantity}</span>
    </span>
  );
}

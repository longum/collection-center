"use client";

import { formatNumber, formatPercent } from "@/lib/client/labels";
import type { BatchProgress } from "@/lib/client/types";

interface FunnelRow {
  label: string;
  value: number;
  tone: "accent" | "info" | "warn" | "danger" | "neutral";
  hint?: string;
}

export function BatchFunnel({
  progress,
  requestedCount,
}: {
  progress: BatchProgress;
  requestedCount: number;
}) {
  const max = Math.max(requestedCount, progress.generatedCount + progress.invalidCount, 1);
  const rows: FunnelRow[] = [
    { label: "请求槽位", value: requestedCount, tone: "neutral" },
    { label: "生成合格", value: progress.generatedCount, tone: "accent" },
    { label: "无效槽位", value: progress.invalidCount, tone: "neutral" },
    { label: "机器舍弃", value: progress.machineDiscardedCount, tone: "danger" },
    { label: "过滤通过", value: progress.filterPassedCount, tone: "info" },
    { label: "待审核", value: progress.pendingReviewCount, tone: "warn" },
    { label: "人审通过", value: progress.reviewApprovedCount, tone: "accent" },
    { label: "人工拒绝", value: progress.humanRejectedCount, tone: "danger" },
    { label: "恢复误杀", value: progress.restoredCount, tone: "info" },
  ];

  return (
    <div className="funnel">
      {rows.map((row) => (
        <div key={row.label} className="funnel-row" title={row.hint}>
          <span className="funnel-label">{row.label}</span>
          <div className="funnel-bar-track">
            <div
              className={`funnel-bar ${row.tone}`}
              style={{ width: `${Math.min(100, (row.value / max) * 100)}%` }}
            />
          </div>
          <span className="funnel-value">{formatNumber(row.value)}</span>
        </div>
      ))}
      <div className="row-between text-xs muted" style={{ marginTop: 4 }}>
        <span>
          过滤 = 过滤通过 + 机器舍弃（{formatNumber(progress.filterPassedCount)} +{" "}
          {formatNumber(progress.machineDiscardedCount)} = {formatNumber(progress.filteredCount)}）
        </span>
        <span>人审通过率 {formatPercent(progress.reviewApprovalRate)}</span>
      </div>
    </div>
  );
}

"use client";

import { formatNumber, formatPercent } from "@/lib/client/labels";
import type { BatchProgress } from "@/lib/client/types";

export function BatchFunnel({
  progress,
  requestedCount,
}: {
  progress: BatchProgress;
  requestedCount: number;
}) {
  const cells = [
    { label: "目标", value: formatNumber(requestedCount), hint: "槽位", tone: "" },
    {
      label: "生成",
      value: formatNumber(progress.generatedCount),
      hint: `结构合格 · 无效 ${formatNumber(progress.invalidCount)}`,
      tone: "",
    },
    {
      label: "过滤",
      value: formatNumber(progress.filterPassedCount),
      hint: `完成 · 舍弃 ${formatNumber(progress.machineDiscardedCount)}`,
      tone: "accent",
    },
    {
      label: "待审",
      value: formatNumber(progress.pendingReviewCount),
      hint: progress.pendingReviewCount > 0 ? "已开放审核" : "过滤通过 · 审核尚未开放",
      tone: "",
    },
    {
      label: "通过 / 拒绝",
      value: `${formatNumber(progress.reviewApprovedCount)} / ${formatNumber(progress.humanRejectedCount)}`,
      hint: `人审通过率 ${formatPercent(progress.reviewApprovalRate)}`,
      tone: "",
    },
  ];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 8 }}>
      {cells.map((cell, index) => (
        <div
          key={cell.label}
          style={{
            minWidth: 0,
            paddingLeft: index === 0 ? 8 : 8,
            borderLeft: index === 0 ? "0" : "1px solid var(--line)",
          }}
        >
          <div className="metric-label" style={{ display: "block" }}>{cell.label}</div>
          <strong
            className="mono"
            style={{
              display: "block",
              margin: "2px 0",
              fontSize: 25,
              lineHeight: 1.15,
              fontWeight: 500,
              color: cell.tone === "accent" ? "var(--accent)" : "var(--ink)",
            }}
          >
            {cell.value}
          </strong>
          <span className="muted" style={{ fontSize: 11 }}>{cell.hint}</span>
        </div>
      ))}
    </div>
  );
}

"use client";

import { Flex, Progress, Statistic, Typography } from "antd";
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
    { label: "目标槽位", value: formatNumber(requestedCount), hint: "请求生成" },
    {
      label: "生成合格",
      value: formatNumber(progress.generatedCount),
      hint: `无效 ${formatNumber(progress.invalidCount)}`,
    },
    {
      label: "过滤通过",
      value: formatNumber(progress.filterPassedCount),
      hint: `机器舍弃 ${formatNumber(progress.machineDiscardedCount)}`,
    },
    {
      label: "待审核",
      value: formatNumber(progress.pendingReviewCount),
      hint: progress.pendingReviewCount > 0 ? "已开放审核" : "审核尚未开放",
    },
    {
      label: "通过 / 拒绝",
      value: `${formatNumber(progress.reviewApprovedCount)} / ${formatNumber(progress.humanRejectedCount)}`,
      hint: `通过率 ${formatPercent(progress.reviewApprovalRate)}`,
    },
  ];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
        gap: 12,
      }}
    >
      {cells.map((cell) => (
        <div key={cell.label} style={{ minWidth: 0 }}>
          <Statistic title={cell.label} value={cell.value} styles={{ content: { fontSize: 24 } }} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {cell.hint}
          </Typography.Text>
        </div>
      ))}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { BatchFunnel } from "@/components/domain/BatchFunnel";
import { RequireRole } from "@/components/layout/RequireRole";
import { BatchStatusBadge, TaskStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, KeyValue, Metric, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { ConfirmDialog } from "@/components/ui/Overlay";
import { ErrorState, LoadingState, PollIndicator } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation, usePolling } from "@/lib/client/hooks";
import { formatDateTime, formatDuration, formatPercent, shortId } from "@/lib/client/labels";
import type { Batch, TaskSummary } from "@/lib/client/types";

const ACTIVE_STATUSES = new Set(["generating", "updating_rules"]);

function BatchDetail({ batchId }: { batchId: string }) {
  const toast = useToast();
  const [submitOpen, setSubmitOpen] = useState(false);

  const fetcher = useCallback(
    (signal: AbortSignal) => api.batches.get(batchId, signal),
    [batchId],
  );

  const polling = usePolling(fetcher, {
    intervalMs: 2000,
    stopWhen: (batch: Batch) => !ACTIVE_STATUSES.has(batch.status),
    deps: [batchId],
  });

  const batch = polling.data;
  const active = batch ? ACTIVE_STATUSES.has(batch.status) : false;

  const categoryState = useAsync(
    useCallback(
      (signal: AbortSignal) =>
        batch ? api.categories.get(batch.categoryId, signal) : Promise.resolve(null),
      [batch?.categoryId],
    ),
    [batch?.categoryId],
    { enabled: Boolean(batch) },
  );

  const tasksState = useAsync(
    useCallback(
      async (signal: AbortSignal) => {
        if (!batch) return [];
        const [review, approved, rejected, discarded] = await Promise.all([
          api.review.listTasks({ batchId, limit: 100 }, signal),
          api.tasks.list("approved", { batchId, limit: 100 }, signal),
          api.tasks.list("human-rejected", { batchId, limit: 100 }, signal),
          api.tasks.list("machine-discarded", { batchId, limit: 100 }, signal),
        ]);
        return [...review.items, ...approved.items, ...rejected.items, ...discarded.items].sort(
          (a, b) => (a.batchSeq ?? 0) - (b.batchSeq ?? 0),
        );
      },
      [batchId, batch?.status],
    ),
    [batchId, batch?.status],
    { enabled: Boolean(batch) && batch?.status !== "generating" },
  );

  const retry = useMutation(async () => api.batches.retry(batchId));
  const submit = useMutation(async () => api.batches.submit(batchId));

  const taskColumns: Column<TaskSummary>[] = [
    {
      key: "seq",
      header: "槽位",
      width: "70px",
      render: (task) => <span className="tabular">{task.batchSeq ?? "—"}</span>,
    },
    {
      key: "name",
      header: "任务",
      render: (task) => {
        const href =
          task.status === "pending_review"
            ? `/review/${task.id}`
            : `/tasks/${
                task.status === "approved"
                  ? "approved"
                  : task.status === "human_rejected"
                    ? "human-rejected"
                    : "machine-discarded"
              }/${task.id}`;
        return (
          <div>
            <Link href={href} className="cell-primary">
              {task.name}
            </Link>
            {task.negativeReason ? (
              <div className="cell-sub truncate" style={{ maxWidth: 360 }}>
                否定原因：{task.negativeReason}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "status",
      header: "状态",
      render: (task) => <TaskStatusBadge status={task.status} />,
    },
    {
      key: "pending",
      header: "待确认物料",
      align: "right",
      render: (task) =>
        task.pendingMaterialCount > 0 ? (
          <span className="badge warn">{task.pendingMaterialCount}</span>
        ) : (
          <span className="muted-2">—</span>
        ),
    },
    {
      key: "discard",
      header: "舍弃类型",
      render: (task) =>
        task.discardCheck ? (
          <span className="tag">
            {task.discardCheck === "duplicate" ? "查重命中" : "否定原因命中"}
          </span>
        ) : (
          <span className="muted-2">—</span>
        ),
    },
  ];

  const category = categoryState.data;
  const pendingCount = batch?.progress.pendingReviewCount ?? 0;

  const submitBlockedReason = useMemo(() => {
    if (!batch) return null;
    if (batch.status !== "reviewing") return "只有待审核的批次可以提交。";
    if (pendingCount > 0) return `还有 ${pendingCount} 条任务未审核，提交会被拒绝。`;
    return null;
  }, [batch, pendingCount]);

  if (polling.loading && !batch) return <LoadingState label="正在加载批次…" />;
  if (polling.error && !batch) return <ErrorState error={polling.error} onRetry={polling.refresh} />;
  if (!batch) return null;

  return (
    <div className="stack-4">
      <PageHeader
        title={category ? `${category.name} · 批次` : "批次详情"}
        description={`批次 ${batch.id}`}
        breadcrumb={[{ label: "任务生成", href: "/batches" }, { label: shortId(batch.id) }]}
        actions={
          <>
            <PollIndicator
              paused={polling.paused}
              stopped={polling.stopped}
              lastUpdatedAt={polling.lastUpdatedAt}
            />
            <Button icon="refresh" onClick={polling.refresh} loading={polling.refreshing}>
              刷新
            </Button>
            {batch.status === "generation_failed" || batch.status === "rules_failed" ? (
              <Button
                variant="primary"
                icon="refresh"
                loading={retry.pending}
                onClick={() => {
                  void retry
                    .run()
                    .then(() => {
                      toast.success("已重试", "批次回到运行状态，进度继续刷新。");
                      polling.refresh();
                    })
                    .catch((error: unknown) => toast.error("重试失败", describeError(error)));
                }}
              >
                重试
              </Button>
            ) : null}
            {batch.status === "reviewing" ? (
              <>
                <Link href={`/review?batchId=${batch.id}`} className="btn">
                  去审核
                </Link>
                <Button variant="primary" icon="check" onClick={() => setSubmitOpen(true)}>
                  提交批次
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {polling.error ? (
        <Notice tone="danger" title="刷新失败">
          {describeError(polling.error)}
          {polling.stopped ? "（已停止轮询，请手动刷新或重新登录）" : "（按 2/4/8/16 秒退避重试）"}
        </Notice>
      ) : null}

      {batch.error ? (
        <Notice tone="danger" title={`批次失败：${batch.error.code}`}>
          {batch.error.failedItemSeq != null ? `失败槽位 ${batch.error.failedItemSeq}。` : ""}
          {batch.error.retryable ? "这是可重试故障，点「重试」从检查点继续。" : "该故障不可重试。"}
        </Notice>
      ) : null}

      {batch.status === "updating_rules" ? (
        <Notice tone="info" title="规则更新中">
          提交已触发规则 Agent。规则发布并生效后分类自动解锁，下一批使用新版规则。
        </Notice>
      ) : null}

      {batch.status === "completed" ? (
        <Notice tone="success" title="批次已完成">
          新规则版本已发布并生效，分类已解锁。
          {batch.resultingRuleVersionId ? (
            <>
              {" "}
              <Link href={`/categories/${batch.categoryId}`}>查看规则版本差异</Link>
            </>
          ) : null}
        </Notice>
      ) : null}

      <div className="grid-4">
        <Metric
          label="生成合格"
          icon="batch"
          value={batch.progress.generatedCount}
          hint={`请求 ${batch.requestedCount} 个槽位`}
          tone={active ? "accent" : undefined}
        />
        <Metric
          label="待审核"
          icon="review"
          value={batch.progress.pendingReviewCount}
          hint="过滤通过后进入队列"
          tone={batch.progress.pendingReviewCount > 0 ? "warn" : undefined}
        />
        <Metric
          label="人审通过"
          icon="check"
          value={batch.progress.reviewApprovedCount}
          hint={`通过率 ${formatPercent(batch.progress.reviewApprovalRate)}`}
        />
        <Metric
          label="机器舍弃"
          icon="audit"
          value={batch.progress.machineDiscardedCount}
          hint={`恢复误杀 ${batch.progress.restoredCount}`}
        />
      </div>

      <div className="grid-2">
        <Card title="漏斗" sub="生成 → 过滤 → 人审">
          <BatchFunnel progress={batch.progress} requestedCount={batch.requestedCount} />
        </Card>

        <Card title="批次信息">
          <KeyValue
            items={[
              { label: "状态", value: <BatchStatusBadge status={batch.status} /> },
              {
                label: "分类",
                value: category ? (
                  <Link href={`/categories/${batch.categoryId}`}>{category.name}</Link>
                ) : (
                  shortId(batch.categoryId)
                ),
              },
              {
                label: "生成用规则版本",
                value: batch.ruleVersionId ? shortId(batch.ruleVersionId) : "—",
              },
              {
                label: "结果规则版本",
                value: batch.resultingRuleVersionId ? shortId(batch.resultingRuleVersionId) : "—",
              },
              { label: "请求槽位", value: batch.requestedCount },
              { label: "发起时间", value: formatDateTime(batch.createdAt) },
              { label: "开始生成", value: formatDateTime(batch.startedAt) },
              { label: "开放审核", value: formatDateTime(batch.reviewReadyAt) },
              { label: "提交时间", value: formatDateTime(batch.submittedAt) },
              { label: "完成时间", value: formatDateTime(batch.completedAt) },
              {
                label: "生成耗时",
                value: formatDuration(batch.startedAt, batch.reviewReadyAt),
              },
              {
                label: "审核耗时",
                value: formatDuration(batch.reviewReadyAt, batch.submittedAt),
              },
              {
                label: "规则耗时",
                value: formatDuration(batch.submittedAt, batch.completedAt),
              },
            ]}
          />
        </Card>
      </div>

      <Card
        title="批次任务"
        sub={
          batch.status === "generating"
            ? "生成中，任务在槽位过滤完成后才会出现"
            : `共 ${tasksState.data?.length ?? 0} 条`
        }
        bodyClassName="flush"
        actions={
          <Button size="sm" icon="refresh" onClick={tasksState.reload} loading={tasksState.loading}>
            刷新任务
          </Button>
        }
      >
        {batch.status === "generating" ? (
          <div className="empty-cell">生成中…开放审核后这里会列出本批全部任务。</div>
        ) : (
          <DataTable
            columns={taskColumns}
            rows={tasksState.data ?? []}
            rowKey={(task) => task.id}
            loading={tasksState.loading}
            error={tasksState.error}
            onRetry={tasksState.reload}
            dense
            empty={<div className="empty-cell">这个批次没有任务</div>}
          />
        )}
      </Card>

      <ConfirmDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        onConfirm={() => {
          void submit
            .run()
            .then(() => {
              toast.success("已提交批次", "规则 Agent 开始更新否定规则，分类保持锁定直到新版生效。");
              setSubmitOpen(false);
              polling.refresh();
            })
            .catch((error: unknown) => {
              toast.error("提交失败", describeError(error));
            });
        }}
        pending={submit.pending}
        confirmDisabled={Boolean(submitBlockedReason)}
        title="提交批次？"
        description={
          submitBlockedReason ??
          "本批已全部裁决。提交后会触发规则 Agent，用本批被拒任务的否定原因更新否定规则。"
        }
        consequences={[
          "提交后分类保持锁定，直到新规则版本发布并生效",
          "规则 Agent 只学习未标记漏杀的人工拒绝原因",
          "即使本批没有可学习的原因，也会发布一个可追溯的新版本",
        ]}
        confirmLabel="确认提交"
        error={submit.error ? describeError(submit.error) : undefined}
      />

      {submitBlockedReason && batch.status === "reviewing" ? (
        <Notice tone="warn">{submitBlockedReason}</Notice>
      ) : null}
    </div>
  );
}

export default function BatchDetailPage() {
  const params = useParams<{ batchId: string }>();
  useDocumentTitle("批次详情");
  return (
    <RequireRole roles={["task_operations"]}>
      <BatchDetail batchId={params.batchId} />
    </RequireRole>
  );
}

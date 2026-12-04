"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { BatchFunnel } from "@/components/domain/BatchFunnel";
import { RequireRole } from "@/components/layout/RequireRole";
import { BatchStatusBadge, TaskStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { ConfirmDialog } from "@/components/ui/Overlay";
import { ErrorState, LoadingState, PollIndicator } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation, usePolling } from "@/lib/client/hooks";
import { formatDateTime, formatDuration, formatNumber, formatPercent, shortId } from "@/lib/client/labels";
import type { Batch, TaskSummary } from "@/lib/client/types";

const ACTIVE_STATUSES = new Set(["generating", "updating_rules"]);

interface TimelineEvent {
  at: string;
  label: string;
  tone?: "warn" | "success" | "info";
}

function BatchDetail({ batchId }: { batchId: string }) {
  const toast = useToast();
  const [submitOpen, setSubmitOpen] = useState(false);

  const fetcher = useCallback((signal: AbortSignal) => api.batches.get(batchId, signal), [batchId]);

  const polling = usePolling(fetcher, {
    intervalMs: 2000,
    stopWhen: (batch: Batch) => !ACTIVE_STATUSES.has(batch.status),
    deps: [batchId],
  });

  const batch = polling.data;
  const active = batch ? ACTIVE_STATUSES.has(batch.status) : false;

  const categoryState = useAsync(
    useCallback(
      (signal: AbortSignal) => (batch ? api.categories.get(batch.categoryId, signal) : Promise.resolve(null)),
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
      render: (task) => <span className="mono">{task.batchSeq ?? "—"}</span>,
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

  const events: TimelineEvent[] = [
    { at: batch.createdAt, label: `规则快照与分类配置已固定` },
    ...(batch.startedAt ? [{ at: batch.startedAt, label: "开始生成任务" }] : []),
    ...(batch.reviewReadyAt ? [{ at: batch.reviewReadyAt, label: `开放人工审核 · ${formatNumber(batch.progress.filterPassedCount)} 条过滤通过` }] : []),
    ...(batch.submittedAt ? [{ at: batch.submittedAt, label: "整批提交 · 触发规则 Agent", tone: "info" as const }] : []),
    ...(batch.completedAt ? [{ at: batch.completedAt, label: "规则版本发布并生效 · 分类已解锁", tone: "success" as const }] : []),
    ...(batch.error
      ? [{ at: batch.updatedAt, label: `批次失败 ${batch.error.code}${batch.error.failedItemSeq != null ? ` · 槽位 ${batch.error.failedItemSeq}` : ""}`, tone: "warn" as const }]
      : []),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const total = Math.max(batch.requestedCount, 1);
  const segments = [
    { label: "已通过", value: batch.progress.reviewApprovedCount, color: "var(--success)" },
    { label: "待审", value: batch.progress.pendingReviewCount, color: "var(--warn)" },
    { label: "机器舍弃", value: batch.progress.machineDiscardedCount, color: "var(--muted)" },
    { label: "人工拒绝", value: batch.progress.humanRejectedCount, color: "var(--danger)" },
    { label: "无效", value: batch.progress.invalidCount, color: "var(--panel-3)" },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="生产 / 批次监控"
        title="任务生成"
        description={`${category?.name ?? shortId(batch.categoryId)} · ${shortId(batch.id)} · 从检查点查看生成进度、末端过滤和人审分流。`}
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
                <Link href={`/review?batchId=${batch.id}`} className="btn btn-lg">
                  去审核
                </Link>
                <Button
                  variant="primary"
                  icon="check"
                  size="lg"
                  disabled={pendingCount > 0}
                  title={pendingCount > 0 ? `还有 ${pendingCount} 条未审核` : "提交整批并触发规则更新"}
                  onClick={() => setSubmitOpen(true)}
                >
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

      <Card
        title={
          <span>
            <span className="mono">{shortId(batch.id)}</span>{" "}
            <span style={{ fontSize: 13, fontWeight: 600 }}>{category?.name ?? shortId(batch.categoryId)}</span>
          </span>
        }
        sub={
          <span>
            规则快照{" "}
            <span className="mono" title={batch.ruleVersionId ?? undefined}>
              {category ? `v${String(category.activeRuleVersion).padStart(2, "0")}` : batch.ruleVersionId ? shortId(batch.ruleVersionId) : "—"}
            </span>{" "}
            · 创建于{" "}
            <span className="mono">{formatDateTime(batch.createdAt)}</span>
          </span>
        }
        actions={<BatchStatusBadge status={batch.status} />}
      >
        <div className="stack-3">
          {batch.status === "generation_failed" || batch.status === "rules_failed" ? (
            <div className="row-between">
              <div
                style={{
                  padding: "10px 12px",
                  border: "1px solid var(--warn-line)",
                  borderRadius: 4,
                  background: "var(--warn-soft)",
                  color: "var(--warn)",
                  fontSize: 12,
                  lineHeight: 1.55,
                }}
              >
                批次失败 {batch.error?.code}
                {batch.error?.failedItemSeq != null ? ` · 槽位 ${batch.error.failedItemSeq}` : ""}。
                {batch.error?.retryable ? " 可从已提交检查点继续重试。" : " 该故障不可重试。"}
              </div>
              <Button
                variant="primary"
                icon="refresh"
                loading={retry.pending}
                onClick={() => {
                  void retry
                    .run()
                    .then(() => {
                      toast.success("已重试", "批次回到运行状态。");
                      polling.refresh();
                    })
                    .catch((error: unknown) => toast.error("重试失败", describeError(error)));
                }}
              >
                重试失败批次
              </Button>
            </div>
          ) : null}

          {batch.status === "reviewing" ? (
            <div className="row-between">
              <div
                style={{
                  padding: "10px 12px",
                  border: "1px solid var(--warn-line)",
                  borderRadius: 4,
                  background: "var(--warn-soft)",
                  color: "var(--warn)",
                  fontSize: 12,
                  lineHeight: 1.55,
                }}
              >
                批次审完并提交后更新规则。新版生效后自动解锁。
              </div>
              <Link href={`/review?batchId=${batch.id}`} className="btn btn-lg btn-primary">
                继续审核 →
              </Link>
            </div>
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

          <div className="row-wrap" style={{ gap: 8 }}>
            <span className="muted" style={{ fontSize: 11 }}>聚合进度（接口未提供逐槽位数据）</span>
            <span className="grow" />
            {segments.map((segment) => (
              <span key={segment.label} className="row" style={{ gap: 4, fontSize: 10, color: "var(--muted)" }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: segment.color }} />
                {segment.label} {formatNumber(segment.value)}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", height: 10, borderRadius: 2, overflow: "hidden", background: "var(--panel-2)" }}>
            {segments.map((segment) => (
              <div
                key={segment.label}
                title={`${segment.label} ${segment.value}`}
                style={{ width: `${Math.min(100, (segment.value / total) * 100)}%`, background: segment.color }}
              />
            ))}
          </div>
        </div>
      </Card>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 302px", gap: 14, minWidth: 0 }}>
        <div className="stack-4" style={{ minWidth: 0 }}>
          <Card title="批次漏斗" bodyClassName="tight">
            <BatchFunnel progress={batch.progress} requestedCount={batch.requestedCount} />
          </Card>

          <Card
            title="批次任务"
            sub={
              batch.status === "generating"
                ? "生成中，任务在槽位过滤完成后才会出现"
                : `共 ${tasksState.data?.length ?? 0} 条 · 点任务查看详情或裁决`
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
        </div>

        <div className="stack-4" style={{ minWidth: 0 }}>
          <Card title="处理记录" sub="由批次时间戳与错误信息生成">
            <div className="stack-2">
              {events.length === 0 ? (
                <span className="muted" style={{ fontSize: 11 }}>暂无处理记录</span>
              ) : (
                events.map((event) => (
                  <div
                    key={`${event.at}-${event.label}`}
                    className="row"
                    style={{ alignItems: "flex-start", gap: 8, padding: "7px 0", borderBottom: "1px solid var(--line)" }}
                  >
                    <span className="mono muted" style={{ fontSize: 10, whiteSpace: "nowrap" }}>
                      {formatDateTime(event.at).slice(11, 19)}
                    </span>
                    <span style={{ fontSize: 11 }}>{event.label}</span>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card title="批次信息">
            <div className="kv" style={{ gridTemplateColumns: "92px minmax(0,1fr)" }}>
              <dt>状态</dt>
              <dd><BatchStatusBadge status={batch.status} /></dd>
              <dt>请求槽位</dt>
              <dd className="mono">{formatNumber(batch.requestedCount)}</dd>
              <dt>生成耗时</dt>
              <dd className="mono">{formatDuration(batch.startedAt, batch.reviewReadyAt)}</dd>
              <dt>审核耗时</dt>
              <dd className="mono">{formatDuration(batch.reviewReadyAt, batch.submittedAt)}</dd>
              <dt>规则耗时</dt>
              <dd className="mono">{formatDuration(batch.submittedAt, batch.completedAt)}</dd>
              <dt>通过率</dt>
              <dd className="mono">{formatPercent(batch.progress.reviewApprovalRate)}</dd>
              <dt>结果规则</dt>
              <dd className="mono">{batch.resultingRuleVersionId ? shortId(batch.resultingRuleVersionId) : "—"}</dd>
            </div>
          </Card>

          {submitBlockedReason && batch.status === "reviewing" ? (
            <Notice tone="warn">{submitBlockedReason}</Notice>
          ) : null}
        </div>
      </div>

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

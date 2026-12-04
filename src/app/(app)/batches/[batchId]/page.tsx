"use client";

import { CheckOutlined, ReloadOutlined, RightOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Progress,
  Space,
  Table,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { BatchFunnel } from "@/components/domain/BatchFunnel";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { BatchStatusTag, EnabledTag, TaskStatusTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation, usePolling } from "@/lib/client/hooks";
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  shortId,
} from "@/lib/client/labels";
import type { Batch, TaskSummary } from "@/lib/client/types";

const ACTIVE_STATUSES = new Set(["generating", "updating_rules"]);

function BatchDetail({ batchId }: { batchId: string }) {
  const { message, modal } = App.useApp();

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

  const taskColumns: ColumnsType<TaskSummary> = [
    {
      title: "槽位",
      dataIndex: "batchSeq",
      width: 70,
      render: (value: number | null) => <span className="mono">{value ?? "—"}</span>,
    },
    {
      title: "任务",
      dataIndex: "name",
      render: (_, task) => {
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
            <Link href={href}>{task.name}</Link>
            {task.negativeReason ? (
              <div style={{ color: "rgba(128,128,128,1)", fontSize: 12, maxWidth: 380 }}>
                否定原因：{task.negativeReason}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 110,
      render: (status: TaskSummary["status"]) => <TaskStatusTag status={status} />,
    },
    {
      title: "待确认物料",
      dataIndex: "pendingMaterialCount",
      width: 120,
      align: "right",
      render: (value: number) => (value > 0 ? <Tag color="warning">{value}</Tag> : "—"),
    },
    {
      title: "舍弃类型",
      dataIndex: "discardCheck",
      width: 120,
      render: (value: TaskSummary["discardCheck"]) =>
        value ? (
          <Tag color={value === "duplicate" ? "blue" : "orange"}>
            {value === "duplicate" ? "查重命中" : "否定原因命中"}
          </Tag>
        ) : (
          "—"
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

  if (polling.loading && !batch) return <PageLoading label="正在加载批次…" />;
  if (polling.error && !batch) return <LoadError error={polling.error} onRetry={polling.refresh} />;
  if (!batch) return null;

  const confirmSubmit = () => {
    if (submitBlockedReason) {
      message.warning(submitBlockedReason);
      return;
    }
    modal.confirm({
      title: "提交批次？",
      content:
        "本批已全部裁决。提交后会触发规则 Agent，用本批被拒任务的否定原因更新否定规则。提交后分类保持锁定，直到新规则版本发布并生效。",
      okText: "确认提交",
      cancelText: "取消",
      onOk: async () => {
        try {
          await submit.run();
          message.success("已提交批次，规则 Agent 开始更新否定规则");
          polling.refresh();
        } catch (error) {
          message.error(describeError(error));
        }
      },
    });
  };

  const confirmRetry = () => {
    modal.confirm({
      title: "重试这个批次？",
      content: "会从已提交的检查点继续运行，未生成的槽位会继续推进。",
      okText: "重试",
      cancelText: "取消",
      onOk: async () => {
        try {
          await retry.run();
          message.success("已重试，批次回到运行状态");
          polling.refresh();
        } catch (error) {
          message.error(describeError(error));
        }
      },
    });
  };

  const events = [
    { at: batch.createdAt, label: "规则快照与分类配置已固定", color: "blue" },
    ...(batch.startedAt ? [{ at: batch.startedAt, label: "开始生成任务", color: "blue" }] : []),
    ...(batch.reviewReadyAt
      ? [
          {
            at: batch.reviewReadyAt,
            label: `开放人工审核 · ${formatNumber(batch.progress.filterPassedCount)} 条过滤通过`,
            color: "orange",
          },
        ]
      : []),
    ...(batch.submittedAt
      ? [{ at: batch.submittedAt, label: "整批提交 · 触发规则 Agent", color: "purple" }]
      : []),
    ...(batch.completedAt
      ? [{ at: batch.completedAt, label: "规则版本发布并生效 · 分类已解锁", color: "green" }]
      : []),
    ...(batch.error
      ? [
          {
            at: batch.updatedAt,
            label: `批次失败 ${batch.error.code}${
              batch.error.failedItemSeq != null ? ` · 槽位 ${batch.error.failedItemSeq}` : ""
            }`,
            color: "red",
          },
        ]
      : []),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  const decided = batch.progress.reviewApprovedCount + batch.progress.humanRejectedCount;
  const totalReview = decided + batch.progress.pendingReviewCount;
  const segments = [
    { label: "已通过", value: batch.progress.reviewApprovedCount, color: "#52c41a" },
    { label: "待审", value: batch.progress.pendingReviewCount, color: "#faad14" },
    { label: "机器舍弃", value: batch.progress.machineDiscardedCount, color: "#8c8c8c" },
    { label: "人工拒绝", value: batch.progress.humanRejectedCount, color: "#ff4d4f" },
    { label: "无效", value: batch.progress.invalidCount, color: "#d9d9d9" },
  ];

  return (
    <PageStack>
      <PageHeader
        title="批次详情"
        description={
          <>
            {category?.name ?? shortId(batch.categoryId)} · <span className="mono">{shortId(batch.id)}</span> ·
            从检查点查看生成进度、末端过滤和人审分流。
          </>
        }
        backHref="/batches"
        backLabel="返回批次列表"
        breadcrumb={[{ title: "任务生成", href: "/batches" }, { title: shortId(batch.id) }]}
        extra={
          <>
            {polling.paused ? <Tag color="warning">页面隐藏，轮询暂停</Tag> : null}
            {polling.stopped ? <Tag color="error">轮询已停止</Tag> : null}
            {active ? <Tag color="processing">每 2 秒自动刷新</Tag> : null}
            <Button icon={<ReloadOutlined />} onClick={polling.refresh} loading={polling.refreshing}>
              刷新
            </Button>
            {batch.status === "generation_failed" || batch.status === "rules_failed" ? (
              <Button type="primary" onClick={confirmRetry} loading={retry.pending}>
                重试
              </Button>
            ) : null}
            {batch.status === "reviewing" ? (
              <>
                <Button href={`/review?batchId=${batch.id}`}>去审核</Button>
                <Tooltip title={pendingCount > 0 ? `还有 ${pendingCount} 条未审核` : "提交整批并触发规则更新"}>
                  <Button
                    type="primary"
                    icon={<CheckOutlined />}
                    disabled={pendingCount > 0}
                    onClick={confirmSubmit}
                  >
                    提交批次
                  </Button>
                </Tooltip>
              </>
            ) : null}
          </>
        }
      />

      {polling.error ? (
        <Alert
          type="error"
          showIcon
          title="刷新失败"
          description={`${describeError(polling.error)}${
            polling.stopped ? "（已停止轮询，请手动刷新或重新登录）" : "（按 2/4/8/16 秒退避重试）"
          }`}
        />
      ) : null}

      <Card
        title={
          <Space size={8}>
            <span className="mono">{shortId(batch.id)}</span>
            <span>{category?.name ?? shortId(batch.categoryId)}</span>
            <BatchStatusTag status={batch.status} />
          </Space>
        }
        extra={
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            规则快照{" "}
            <span className="mono">
              {category
                ? `v${String(category.activeRuleVersion).padStart(2, "0")}`
                : batch.ruleVersionId
                  ? shortId(batch.ruleVersionId)
                  : "—"}
            </span>{" "}
            · 创建于 {formatDateTime(batch.createdAt)}
          </Typography.Text>
        }
      >
        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
          {batch.status === "generation_failed" || batch.status === "rules_failed" ? (
            <Alert
              type="error"
              showIcon
              title={`批次失败 ${batch.error?.code ?? ""}`}
              description={`${batch.error?.failedItemSeq != null ? `槽位 ${batch.error.failedItemSeq} · ` : ""}${
                batch.error?.retryable ? "可从已提交检查点继续重试。" : "该故障不可重试。"
              }`}
              action={
                batch.error?.retryable ? (
                  <Button size="small" onClick={confirmRetry} loading={retry.pending}>
                    重试失败批次
                  </Button>
                ) : undefined
              }
            />
          ) : null}

          {batch.status === "reviewing" ? (
            <Alert
              type="warning"
              showIcon
              title="批次审完并提交后更新规则，新版生效后自动解锁。"
              action={
                <Button size="small" href={`/review?batchId=${batch.id}`}>
                  继续审核 <RightOutlined />
                </Button>
              }
            />
          ) : null}

          {batch.status === "updating_rules" ? (
            <Alert
              type="info"
              showIcon
              title="规则更新中"
              description="提交已触发规则 Agent。规则发布并生效后分类自动解锁，下一批使用新版规则。"
            />
          ) : null}

          {batch.status === "completed" ? (
            <Alert
              type="success"
              showIcon
              title="批次已完成"
              description="新规则版本已发布并生效，分类已解锁。"
              action={
                batch.resultingRuleVersionId ? (
                  <Button size="small" href={`/categories/${batch.categoryId}`}>
                    查看规则差异
                  </Button>
                ) : undefined
              }
            />
          ) : null}

          <div>
            <Flex justify="space-between" style={{ marginBottom: 4 }}>
              <Typography.Text type="secondary">
                审核进度 {formatNumber(decided)} / {formatNumber(totalReview)}
              </Typography.Text>
              <Typography.Text type="secondary">
                通过率 {formatPercent(batch.progress.reviewApprovalRate)}
              </Typography.Text>
            </Flex>
            <Progress
              percent={totalReview === 0 ? 0 : Math.round((decided / totalReview) * 100)}
              strokeColor={{ from: "#1677ff", to: "#52c41a" }}
            />
            <Space wrap size={12} style={{ marginTop: 4 }}>
              {segments.map((segment) => (
                <Space key={segment.label} size={4}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 2,
                      background: segment.color,
                      display: "inline-block",
                    }}
                  />
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {segment.label} {formatNumber(segment.value)}
                  </Typography.Text>
                </Space>
              ))}
            </Space>
          </div>
        </Space>
      </Card>

      <div className="split-grid">
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card title="批次漏斗">
            <BatchFunnel progress={batch.progress} requestedCount={batch.requestedCount} />
          </Card>

          <Card
            title="批次任务"
            extra={
              <Button size="small" onClick={tasksState.reload} loading={tasksState.loading}>
                刷新任务
              </Button>
            }
            styles={{ body: { padding: 0 } }}
          >
            <div style={{ padding: "0 16px 8px" }}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {batch.status === "generating"
                  ? "生成中，任务在槽位过滤完成后才会出现。"
                  : `共 ${tasksState.data?.length ?? 0} 条 · 点任务查看详情或裁决。`}
              </Typography.Text>
            </div>
            {batch.status === "generating" ? (
              <div style={{ padding: 16 }}>
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="开放审核后这里会列出本批全部任务"
                />
              </div>
            ) : (
              <Table<TaskSummary>
                rowKey="id"
                size="small"
                columns={taskColumns}
                dataSource={tasksState.data ?? []}
                loading={tasksState.loading}
                pagination={{ pageSize: 10, showSizeChanger: false }}
                locale={{
                  emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这个批次没有任务" />,
                }}
              />
            )}
          </Card>
        </Space>

        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card title="处理记录" extra="由批次时间戳与错误信息生成">
            {events.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无处理记录" />
            ) : (
              <Timeline
                items={events.map((event) => ({
                  color: event.color,
                  content: (
                    <div>
                      <div style={{ fontSize: 12 }}>{event.label}</div>
                      <span className="mono" style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
                        {formatDateTime(event.at)}
                      </span>
                    </div>
                  ),
                }))}
              />
            )}
          </Card>

          <Card title="批次信息">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="状态">
                <BatchStatusTag status={batch.status} />
              </Descriptions.Item>
              <Descriptions.Item label="请求槽位">
                <span className="mono">{formatNumber(batch.requestedCount)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="生成耗时">
                <span className="mono">{formatDuration(batch.startedAt, batch.reviewReadyAt)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="审核耗时">
                <span className="mono">{formatDuration(batch.reviewReadyAt, batch.submittedAt)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="规则耗时">
                <span className="mono">{formatDuration(batch.submittedAt, batch.completedAt)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="通过率">
                <span className="mono">{formatPercent(batch.progress.reviewApprovalRate)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="结果规则">
                <span className="mono">
                  {batch.resultingRuleVersionId ? shortId(batch.resultingRuleVersionId) : "—"}
                </span>
              </Descriptions.Item>
            </Descriptions>
          </Card>

          {submitBlockedReason && batch.status === "reviewing" ? (
            <Alert type="warning" showIcon title={submitBlockedReason} />
          ) : null}

          {category ? (
            <Card title="分类状态">
              <Descriptions column={1} size="small">
                <Descriptions.Item label="分类">
                  <Link href={`/categories/${category.id}`}>{category.name}</Link>
                </Descriptions.Item>
                <Descriptions.Item label="启停">
                  <EnabledTag enabled={category.enabled} />
                </Descriptions.Item>
                <Descriptions.Item label="活动批次">
                  {category.activeBatchId ? (
                    <Link href={`/batches/${category.activeBatchId}`} className="mono">
                      {shortId(category.activeBatchId)}
                    </Link>
                  ) : (
                    "无"
                  )}
                </Descriptions.Item>
              </Descriptions>
            </Card>
          ) : null}
        </Space>
      </div>
    </PageStack>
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

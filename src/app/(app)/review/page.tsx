"use client";

import { ReloadOutlined } from "@ant-design/icons";
import {
  Button,
  Card,
  Empty,
  Flex,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { api } from "@/lib/client/api";
import { useAsync, useDocumentTitle, usePagedList } from "@/lib/client/hooks";
import { formatShortDateTime, shortId } from "@/lib/client/labels";
import type { TaskSummary } from "@/lib/client/types";

function ReviewQueue() {
  const searchParams = useSearchParams();
  const [categoryId, setCategoryId] = useState(searchParams.get("categoryId") ?? "");
  const [batchId, setBatchId] = useState(searchParams.get("batchId") ?? "");

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
  );
  const batchesState = useAsync(
    useCallback((signal: AbortSignal) => api.batches.list({ limit: 50 }, signal), []),
    [],
  );

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.review.listTasks(
        { categoryId: categoryId || undefined, batchId: batchId || undefined, limit: 30, cursor },
        signal,
      ),
    [categoryId, batchId],
  );

  const list = usePagedList(fetcher, [categoryId, batchId]);

  const categories = categoriesState.data?.items ?? [];
  const batches = useMemo(
    () => (batchesState.data?.items ?? []).filter((batch) => !categoryId || batch.categoryId === categoryId),
    [batchesState.data, categoryId],
  );

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const selectedBatch = batches.find((batch) => batch.id === batchId) ?? null;
  const pendingMaterials = list.items.reduce((sum, task) => sum + task.pendingMaterialCount, 0);
  const firstTask = list.items[0] ?? null;

  const columns: ColumnsType<TaskSummary> = [
    {
      title: "槽位",
      dataIndex: "batchSeq",
      width: 70,
      render: (value: number | null) => <span className="mono">#{value ?? "—"}</span>,
    },
    {
      title: "任务",
      dataIndex: "name",
      render: (_, task) => (
        <div>
          <Link href={`/review/${task.id}`}>{task.name}</Link>
          <div className="mono" style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
            {shortId(task.id)} · r{task.revision}
          </div>
        </div>
      ),
    },
    {
      title: "分类",
      dataIndex: "categoryId",
      width: 140,
      render: (id: string) => categoryName(id),
    },
    {
      title: "批次",
      dataIndex: "batchId",
      width: 110,
      render: (id: string | null) =>
        id ? (
          <Link href={`/batches/${id}`} className="mono" style={{ fontSize: 12 }}>
            {shortId(id)}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      title: "待确认物料",
      dataIndex: "pendingMaterialCount",
      width: 120,
      render: (value: number) => (value > 0 ? <Tag color="warning">{value} 个</Tag> : "—"),
    },
    {
      title: "生成时间",
      dataIndex: "createdAt",
      width: 150,
      render: (value: string) => <span className="mono">{formatShortDateTime(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 100,
      fixed: "right",
      render: (_, task) => (
        <Link href={`/review/${task.id}`}>
          <Button size="small" type="primary">
            审核
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="人工审核"
        description="只审全新的任务：通过、编辑后通过或拒绝并填写否定原因。整批审完后提交，触发规则 Agent。"
        extra={
          <>
            {selectedBatch ? (
              <Button href={`/batches/${selectedBatch.id}`}>查看批次</Button>
            ) : null}
            {firstTask ? (
              <Button type="primary" href={`/review/${firstTask.id}`}>
                继续审核
              </Button>
            ) : null}
            <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
          </>
        }
      />

      <div className="stat-grid cols-3">
        <Card size="small">
          <Statistic title="队列任务" value={list.items.length} suffix="条" styles={{ content: { color: "#1677ff" } }} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            已开放审核 · 当前筛选
          </Typography.Text>
        </Card>
        <Card size="small">
          <Statistic
            title="待确认物料"
            value={pendingMaterials}
            suffix="个"
            styles={{ content: { color: "#faad14" } }}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            通过前必须核对
          </Typography.Text>
        </Card>
        <Card size="small">
          <Statistic
            title="所属批次"
            value={selectedBatch ? shortId(selectedBatch.id) : "全部"}
            styles={{ content: { fontSize: 24 } }}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {selectedBatch
              ? `待审 ${selectedBatch.progress.pendingReviewCount} · 已裁 ${
                  selectedBatch.progress.reviewApprovedCount + selectedBatch.progress.humanRejectedCount
                }`
              : `${batches.length} 个批次可筛选`}
          </Typography.Text>
        </Card>
      </div>

      <Tag color="processing" style={{ whiteSpace: "normal", padding: "4px 8px" }}>
        队列只包含已开放审核批次的待审任务；生成中或规则更新中的批次不会出现在这里。详情页快捷键：A 通过 · E
        编辑后通过 · R 拒绝。
      </Tag>

      <Card title="待审队列" extra="按批次或分类筛选" styles={{ body: { padding: 0 } }}>
        <Flex wrap gap={12} align="flex-end" style={{ padding: 16 }}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              分类
            </Typography.Text>
            <Select
              value={categoryId}
              onChange={(value) => {
                setCategoryId(value);
                setBatchId("");
              }}
              style={{ width: 180, display: "block" }}
              options={[
                { value: "", label: "全部分类" },
                ...categories.map((category) => ({ value: category.id, label: category.name })),
              ]}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              批次
            </Typography.Text>
            <Select
              value={batchId}
              onChange={setBatchId}
              style={{ width: 300, display: "block" }}
              options={[
                { value: "", label: "全部批次" },
                ...batches.map((batch) => ({
                  value: batch.id,
                  label: `${categoryName(batch.categoryId)} · ${shortId(batch.id)}（待审 ${
                    batch.progress.pendingReviewCount
                  }）`,
                })),
              ]}
            />
          </div>
          <div style={{ flex: "1 1 auto" }} />
          {categoryId || batchId ? (
            <Button
              onClick={() => {
                setCategoryId("");
                setBatchId("");
              }}
            >
              重置筛选
            </Button>
          ) : null}
        </Flex>
        {list.error ? (
          <div style={{ paddingInline: 16 }}>
            <LoadError error={list.error} onRetry={list.reload} />
          </div>
        ) : null}
        <Table<TaskSummary>
          rowKey="id"
          columns={columns}
          dataSource={list.items}
          loading={list.loading}
          scroll={{ x: 960 }}
          pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 条已加载` }}
          locale={{
            emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前没有待审核的任务" />,
          }}
          footer={() =>
            list.hasMore ? (
              <Button block loading={list.loadingMore} onClick={list.loadMore}>
                加载更多
              </Button>
            ) : (
              <span style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
                已加载全部 {list.items.length} 条
              </span>
            )
          }
        />
      </Card>
    </PageStack>
  );
}

export default function ReviewPage() {
  useDocumentTitle("人工审核");
  return (
    <RequireRole roles={["task_operations"]}>
      <Suspense fallback={<PageLoading />}>
        <ReviewQueue />
      </Suspense>
    </RequireRole>
  );
}

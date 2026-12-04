"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Select } from "@/components/ui/Form";
import { LoadingState } from "@/components/ui/States";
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
    () =>
      (batchesState.data?.items ?? []).filter(
        (batch) => !categoryId || batch.categoryId === categoryId,
      ),
    [batchesState.data, categoryId],
  );

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const selectedBatch = batches.find((batch) => batch.id === batchId) ?? null;
  const pendingMaterials = list.items.reduce((sum, task) => sum + task.pendingMaterialCount, 0);
  const firstTask = list.items[0] ?? null;

  const columns: Column<TaskSummary>[] = [
    {
      key: "slot",
      header: "槽位",
      width: "70px",
      render: (task) => <span className="mono muted">#{task.batchSeq ?? "—"}</span>,
    },
    {
      key: "name",
      header: "任务",
      render: (task) => (
        <div>
          <Link href={`/review/${task.id}`} className="cell-primary">
            {task.name}
          </Link>
          <div className="cell-sub mono">
            {shortId(task.id)} · r{task.revision}
          </div>
        </div>
      ),
    },
    {
      key: "category",
      header: "分类",
      render: (task) => categoryName(task.categoryId),
    },
    {
      key: "batch",
      header: "批次",
      render: (task) =>
        task.batchId ? (
          <Link href={`/batches/${task.batchId}`} className="mono" style={{ fontSize: 11 }}>
            {shortId(task.batchId)}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      key: "pending",
      header: "待确认物料",
      render: (task) =>
        task.pendingMaterialCount > 0 ? (
          <span className="badge warn">{task.pendingMaterialCount} 个</span>
        ) : (
          <span className="muted-2">—</span>
        ),
    },
    {
      key: "createdAt",
      header: "生成时间",
      render: (task) => (
        <span className="mono muted" style={{ fontSize: 11 }}>{formatShortDateTime(task.createdAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: (task) => (
        <Link href={`/review/${task.id}`} className="btn btn-sm btn-primary">
          审核
        </Link>
      ),
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="生产 / 人工裁决"
        title="人工审核"
        description="只审全新的任务：通过、编辑后通过或拒绝并填写否定原因。整批审完后提交，触发规则 Agent。"
        actions={
          <>
            {selectedBatch ? (
              <Link href={`/batches/${selectedBatch.id}`} className="btn btn-lg">
                查看批次
              </Link>
            ) : null}
            {firstTask ? (
              <Link href={`/review/${firstTask.id}`} className="btn btn-lg btn-primary">
                继续审核 →
              </Link>
            ) : null}
            <Button icon="refresh" onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
          </>
        }
      />

      <div className="metric-grid" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))" }}>
        <div className="metric-cell">
          <div className="metric-label">队列任务</div>
          <div className="metric-value accent">{list.items.length}</div>
          <div className="metric-hint">已开放审核 · 当前筛选</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">待确认物料</div>
          <div className="metric-value warn">{pendingMaterials}</div>
          <div className="metric-hint">通过前必须核对</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">所属批次</div>
          <div className="metric-value">{selectedBatch ? shortId(selectedBatch.id) : "全部"}</div>
          <div className="metric-hint">
            {selectedBatch
              ? `待审 ${selectedBatch.progress.pendingReviewCount} · 已裁 ${selectedBatch.progress.reviewApprovedCount + selectedBatch.progress.humanRejectedCount}`
              : `${batches.length} 个批次可筛选`}
          </div>
        </div>
      </div>

      <Notice tone="info">
        队列只包含已开放审核批次的待审任务；生成中或规则更新中的批次不会出现在这里。快捷键：A 通过 · E 编辑后通过 · R 拒绝。
      </Notice>

      <Card bodyClassName="flush" title="待审队列" sub="按批次或分类筛选">
        <div className="filter-bar">
          <Field label="分类">
            <Select
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                setBatchId("");
              }}
            >
              <option value="">全部分类</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="批次">
            <Select value={batchId} onChange={(event) => setBatchId(event.target.value)}>
              <option value="">全部批次</option>
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {categoryName(batch.categoryId)} · {shortId(batch.id)}（待审 {batch.progress.pendingReviewCount}）
                </option>
              ))}
            </Select>
          </Field>
          <div className="filter-actions">
            {categoryId || batchId ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCategoryId("");
                  setBatchId("");
                }}
              >
                重置筛选
              </Button>
            ) : null}
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(task) => task.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={<div className="empty-cell">当前没有待审核的任务</div>}
        />
        {!list.loading && !list.error ? (
          <Pagination
            loaded={list.items.length}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
          />
        ) : null}
      </Card>
    </div>
  );
}

export default function ReviewPage() {
  useDocumentTitle("人工审核");
  return (
    <RequireRole roles={["task_operations"]}>
      <Suspense fallback={<LoadingState />}>
        <ReviewQueue />
      </Suspense>
    </RequireRole>
  );
}

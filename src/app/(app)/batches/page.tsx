"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { BatchStatusBadge, EnabledBadge, RunStateBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Select, TextInput } from "@/components/ui/Form";
import { LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { batchCreateSchema, zodFieldErrors } from "@/lib/client/forms";
import {
  useAsync,
  useDocumentTitle,
  useMutation,
  usePagedList,
} from "@/lib/client/hooks";
import { formatPercent, formatRelativeTime, shortId } from "@/lib/client/labels";
import type { Batch, BatchStatus, Category } from "@/lib/client/types";

function CreateBatchCard({
  categories,
  defaultCategoryId,
  onCreated,
}: {
  categories: Category[];
  defaultCategoryId?: string;
  onCreated: (batch: Batch) => void;
}) {
  const toast = useToast();
  const [categoryId, setCategoryId] = useState(defaultCategoryId ?? "");
  const [count, setCount] = useState("20");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const selectable = useMemo(
    () => categories.filter((category) => category.enabled && category.activeBatchId === null),
    [categories],
  );

  useEffect(() => {
    if (defaultCategoryId) setCategoryId(defaultCategoryId);
  }, [defaultCategoryId]);

  const create = useMutation(async (input: { categoryId: string; count: number }) =>
    api.batches.create(input),
  );

  const submit = () => {
    const parsed = batchCreateSchema.safeParse({ categoryId, count: Number(count) });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    void create
      .run(parsed.data)
      .then((batch) => {
        toast.success("批次已发起", "生成中，进度每 2 秒自动刷新。");
        onCreated(batch);
      })
      .catch((error: unknown) => {
        toast.error("发起失败", describeError(error));
      });
  };

  return (
    <Card title="发起批次" sub="只能选择空闲且启用的分类；上一批提交后须等规则更新完成并生效">
      <div className="stack-4">
        <div className="form-grid">
          <Field label="分类" required error={errors.categoryId}>
            <Select
              value={categoryId}
              invalid={Boolean(errors.categoryId)}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">请选择分类</option>
              {categories.map((category) => {
                const locked = category.activeBatchId !== null;
                const disabled = locked || !category.enabled;
                return (
                  <option key={category.id} value={category.id} disabled={disabled}>
                    {category.name}
                    {locked ? "（运行中，已锁定）" : !category.enabled ? "（已停用）" : "（空闲）"}
                  </option>
                );
              })}
            </Select>
          </Field>
          <Field
            label="生成数量"
            required
            error={errors.count}
            hint="1–2000 个槽位；生成与末端过滤按槽位推进"
          >
            <TextInput
              type="number"
              min={1}
              max={2000}
              step={1}
              value={count}
              invalid={Boolean(errors.count)}
              onChange={(event) => setCount(event.target.value)}
            />
          </Field>
        </div>

        <Notice tone="info">
          发起时会锁定分类并固定当前规则版本、分类配置和模型；生成、过滤与审核期间不能修改分类配置、启停或手动改规则。
        </Notice>

        <div className="form-actions">
          <span className="muted text-xs grow">
            可发起：{selectable.length} / {categories.length} 个分类
          </span>
          <Button variant="primary" icon="play" onClick={submit} loading={create.pending}>
            发起批次
          </Button>
        </div>
      </div>
    </Card>
  );
}

function BatchesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const defaultCategoryId = searchParams.get("categoryId") ?? undefined;

  const [categoryId, setCategoryId] = useState(defaultCategoryId ?? "");
  const [status, setStatus] = useState<BatchStatus | "">("");

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
  );

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.batches.list(
        {
          categoryId: categoryId || undefined,
          status: status || undefined,
          limit: 20,
          cursor,
        },
        signal,
      ),
    [categoryId, status],
  );

  const list = usePagedList(fetcher, [categoryId, status]);
  const categories = categoriesState.data?.items ?? [];
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const hasRunning = list.items.some(
    (batch) => batch.status === "generating" || batch.status === "updating_rules",
  );
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => list.reload(), 10_000);
    return () => clearInterval(timer);
  }, [hasRunning, list]);

  const retry = useMutation(async (batchId: string) => api.batches.retry(batchId));
  const toast = useToast();

  const columns: Column<Batch>[] = [
    {
      key: "category",
      header: "分类",
      render: (batch) => (
        <div>
          <Link href={`/batches/${batch.id}`} className="cell-primary">
            {categoryName(batch.categoryId)}
          </Link>
          <div className="cell-sub mono">{shortId(batch.id)}</div>
        </div>
      ),
    },
    {
      key: "status",
      header: "状态",
      render: (batch) => (
        <div className="stack-2">
          <BatchStatusBadge status={batch.status} />
          {batch.error ? <span className="badge danger">{batch.error.code}</span> : null}
        </div>
      ),
    },
    {
      key: "funnel",
      header: "生成 / 无效 / 过滤通过 / 舍弃",
      render: (batch) => (
        <span className="tabular">
          {batch.progress.generatedCount} / {batch.progress.invalidCount} /{" "}
          {batch.progress.filterPassedCount} / {batch.progress.machineDiscardedCount}
        </span>
      ),
    },
    {
      key: "review",
      header: "待审 / 通过 / 拒绝",
      render: (batch) => (
        <span className="tabular">
          {batch.progress.pendingReviewCount} / {batch.progress.reviewApprovedCount} /{" "}
          {batch.progress.humanRejectedCount}
        </span>
      ),
    },
    {
      key: "rate",
      header: "通过率",
      align: "right",
      render: (batch) => (
        <span className="tabular">{formatPercent(batch.progress.reviewApprovalRate)}</span>
      ),
    },
    {
      key: "requested",
      header: "请求槽位",
      align: "right",
      render: (batch) => <span className="tabular">{batch.requestedCount}</span>,
    },
    {
      key: "createdAt",
      header: "发起时间",
      render: (batch) => <span className="muted text-xs">{formatRelativeTime(batch.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: (batch) => (
        <div className="row-end">
          {batch.status === "generation_failed" || batch.status === "rules_failed" ? (
            <Button
              size="sm"
              icon="refresh"
              loading={retry.pending}
              onClick={() => {
                void retry
                  .run(batch.id)
                  .then(() => {
                    toast.success("已重试", "批次回到运行状态。");
                    list.reload();
                  })
                  .catch((error: unknown) => toast.error("重试失败", describeError(error)));
              }}
            >
              重试
            </Button>
          ) : null}
          <Link href={`/batches/${batch.id}`} className="btn btn-sm">
            详情
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        title="任务生成"
        description="按分类发起批次，由生成 Agent 产出任务，再经末端过滤管线查重与否定原因检查。"
      />

      {categoriesState.loading && !categoriesState.data ? (
        <LoadingState label="正在加载分类…" />
      ) : (
        <CreateBatchCard
          categories={categories}
          defaultCategoryId={defaultCategoryId}
          onCreated={(batch) => router.push(`/batches/${batch.id}`)}
        />
      )}

      <Card title="分类锁状态" sub="运行中的分类不可发起" bodyClassName="flush">
        <DataTable
          dense
          rows={categories}
          rowKey={(category) => category.id}
          columns={[
            {
              key: "name",
              header: "分类",
              render: (category) => (
                <Link href={`/categories/${category.id}`} className="cell-primary">
                  {category.name}
                </Link>
              ),
            },
            {
              key: "runState",
              header: "运行状态",
              render: (category) => <RunStateBadge state={category.runState} />,
            },
            {
              key: "enabled",
              header: "启停",
              render: (category) => <EnabledBadge enabled={category.enabled} />,
            },
            {
              key: "batch",
              header: "当前批次",
              render: (category) =>
                category.activeBatchId ? (
                  <Link href={`/batches/${category.activeBatchId}`} className="text-xs">
                    {shortId(category.activeBatchId)}
                  </Link>
                ) : (
                  <span className="muted-2">—</span>
                ),
            },
            {
              key: "canStart",
              header: "可否发起",
              render: (category) =>
                category.activeBatchId ? (
                  <span className="badge neutral">已锁定</span>
                ) : category.enabled ? (
                  <span className="badge success">可发起</span>
                ) : (
                  <span className="badge neutral">已停用</span>
                ),
            },
          ]}
          empty={<div className="empty-cell">还没有分类</div>}
        />
      </Card>

      <Card title="批次列表" bodyClassName="flush">
        <div className="filter-bar">
          <Field label="分类">
            <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">全部分类</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="状态">
            <Select value={status} onChange={(event) => setStatus(event.target.value as BatchStatus | "")}>
              <option value="">全部</option>
              <option value="generating">生成中</option>
              <option value="generation_failed">生成失败</option>
              <option value="reviewing">待审核</option>
              <option value="updating_rules">规则更新中</option>
              <option value="rules_failed">规则更新失败</option>
              <option value="completed">已完成</option>
            </Select>
          </Field>
          <div className="filter-actions">
            {hasRunning ? <span className="muted text-xs">有运行中的批次，每 10 秒自动刷新</span> : null}
            <Button size="sm" icon="refresh" onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(batch) => batch.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={<div className="empty-cell">没有符合条件的批次</div>}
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

export default function BatchesPage() {
  useDocumentTitle("任务生成");
  return (
    <RequireRole roles={["task_operations"]}>
      <Suspense fallback={<LoadingState />}>
        <BatchesContent />
      </Suspense>
    </RequireRole>
  );
}

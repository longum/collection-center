"use client";

import Link from "next/link";
import { useCallback } from "react";
import { BatchStatusBadge, EnabledBadge, PurchaseStatusBadge, RunStateBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Metric, PageHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { useAsync, useDocumentTitle } from "@/lib/client/hooks";
import { formatNumber, formatRelativeTime, formatShortDateTime, shortId } from "@/lib/client/labels";
import type { Batch, Category, MaterialListItem } from "@/lib/client/types";

function OpsDashboard() {
  const load = useCallback(async (signal: AbortSignal) => {
    const [categories, batches, review, audits, approved] = await Promise.all([
      api.categories.list({ limit: 100 }, signal),
      api.batches.list({ limit: 10 }, signal),
      api.review.listTasks({ limit: 100 }, signal),
      api.audit.list({ label: "pending", limit: 100 }, signal),
      api.tasks.list("approved", { limit: 100 }, signal),
    ]);
    return { categories, batches, review, audits, approved };
  }, []);

  const { data, error, loading, reload } = useAsync(load, []);

  if (loading && !data) return <LoadingState label="正在加载工作台…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const categories = data.categories.items;
  const running = categories.filter((category) => category.activeBatchId !== null);
  const openBatches = data.batches.items.filter((batch) => batch.status !== "completed");
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const batchColumns: Column<Batch>[] = [
    {
      key: "category",
      header: "分类",
      render: (batch) => (
        <Link href={`/batches/${batch.id}`} className="cell-primary">
          {categoryName(batch.categoryId)}
        </Link>
      ),
    },
    {
      key: "status",
      header: "状态",
      render: (batch) => <BatchStatusBadge status={batch.status} />,
    },
    {
      key: "progress",
      header: "生成 / 过滤通过 / 待审",
      render: (batch) => (
        <span className="tabular">
          {batch.progress.generatedCount} / {batch.progress.filterPassedCount} /{" "}
          {batch.progress.pendingReviewCount}
        </span>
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
      render: (batch) => (
        <span className="muted text-xs">{formatRelativeTime(batch.createdAt)}</span>
      ),
    },
  ];

  const categoryColumns: Column<Category>[] = [
    {
      key: "name",
      header: "分类",
      render: (category) => (
        <div>
          <Link href={`/categories/${category.id}`} className="cell-primary">
            {category.name}
          </Link>
          <div className="cell-sub">规则 v{category.activeRuleVersion}</div>
        </div>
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
      key: "updatedAt",
      header: "更新时间",
      render: (category) => (
        <span className="muted text-xs">{formatShortDateTime(category.updatedAt)}</span>
      ),
    },
  ];

  return (
    <div className="stack-6">
      <PageHeader
        title="工作台"
        description="任务生产线的当前状态：分类运行情况、待审核任务与待标注的机器舍弃样本。"
        actions={
          <>
            <Link href="/batches" className="btn">
              发起批次
            </Link>
            <Link href="/review" className="btn btn-primary">
              进入审核
            </Link>
          </>
        }
      />

      <div className="grid-4">
        <Metric
          label="分类"
          icon="category"
          value={formatNumber(categories.length)}
          hint={`${running.length} 个运行中`}
          tone={running.length > 0 ? "accent" : undefined}
        />
        <Metric
          label="待审核任务"
          icon="review"
          value={formatNumber(data.review.items.length)}
          hint="仅统计已开放审核的批次"
          tone={data.review.items.length > 0 ? "warn" : undefined}
        />
        <Metric
          label="待标注审计样本"
          icon="audit"
          value={formatNumber(data.audits.items.length)}
          hint="机器舍弃抽样"
        />
        <Metric
          label="已通过任务"
          icon="library"
          value={formatNumber(data.approved.items.length)}
          hint="最近 100 条以内"
        />
      </div>

      <Card
        title="需要处理"
        sub="按优先级列出当前阻塞点"
        bodyClassName="flush"
      >
        <div className="stack-2" style={{ padding: "var(--space-4)" }}>
          {openBatches.length === 0 ? (
            <div className="muted text-xs">没有进行中的批次。</div>
          ) : (
            openBatches.map((batch) => (
              <div key={batch.id} className="material-row">
                <div className="material-main">
                  <div className="row" style={{ gap: 6 }}>
                    <span className="material-name">{categoryName(batch.categoryId)}</span>
                    <BatchStatusBadge status={batch.status} />
                  </div>
                  <div className="material-meta">
                    <span>请求 {batch.requestedCount} 个槽位</span>
                    <span>生成合格 {batch.progress.generatedCount}</span>
                    <span>机器舍弃 {batch.progress.machineDiscardedCount}</span>
                    <span>待审核 {batch.progress.pendingReviewCount}</span>
                    {batch.error ? <span className="badge danger">{batch.error.code}</span> : null}
                  </div>
                </div>
                <Link href={`/batches/${batch.id}`} className="btn btn-sm">
                  查看批次
                </Link>
              </div>
            ))
          )}
          <div className="row-between">
            <span className="muted text-xs">
              待审核 {data.review.items.length} 条 · 待标注审计 {data.audits.items.length} 条
            </span>
            <div className="row">
              <Link href="/review" className="btn btn-sm">
                审核队列
              </Link>
              <Link href="/audit" className="btn btn-sm">
                审计队列
              </Link>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid-2">
        <Card title="分类状态" sub="同一分类串行运行，规则更新完成并生效后解锁" bodyClassName="flush">
          <DataTable
            columns={categoryColumns}
            rows={categories}
            rowKey={(category) => category.id}
            dense
          />
        </Card>
        <Card title="最近批次" sub="生成 / 过滤通过 / 待审" bodyClassName="flush">
          <DataTable
            columns={batchColumns}
            rows={data.batches.items}
            rowKey={(batch) => batch.id}
            dense
            empty={<div className="empty-cell">还没有批次</div>}
          />
        </Card>
      </div>
    </div>
  );
}

function BuyerDashboard() {
  const load = useCallback(async (signal: AbortSignal) => {
    const [all, used, unpurchased] = await Promise.all([
      api.materials.list({ limit: 100 }, signal),
      api.materials.list({ usedByApprovedOnly: true, limit: 100 }, signal),
      api.materials.list(
        { usedByApprovedOnly: true, purchaseStatus: "unpurchased", limit: 100 },
        signal,
      ),
    ]);
    return { all, used, unpurchased };
  }, []);

  const { data, error, loading, reload } = useAsync(load, []);

  if (loading && !data) return <LoadingState label="正在加载采购概览…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const zeroStock = data.used.items.filter(
    (material) => material.purchaseStatus === "purchased" && material.availableQuantity === 0,
  );
  const toBuy = [...data.unpurchased.items].sort(
    (a, b) => b.approvedTaskCount - a.approvedTaskCount,
  );

  const columns: Column<MaterialListItem>[] = [
    {
      key: "name",
      header: "物料",
      render: (material) => (
        <div>
          <div className="cell-primary">{material.name}</div>
          {material.aliases.length > 0 ? (
            <div className="cell-sub">别名：{material.aliases.join("、")}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "采购状态",
      render: (material) => <PurchaseStatusBadge status={material.purchaseStatus} />,
    },
    {
      key: "quantity",
      header: "可用数量",
      align: "right",
      render: (material) => <span className="tabular">{material.availableQuantity}</span>,
    },
    {
      key: "used",
      header: "已通过任务使用数",
      align: "right",
      render: (material) => <span className="tabular">{material.approvedTaskCount}</span>,
    },
  ];

  return (
    <div className="stack-6">
      <PageHeader
        title="采购概览"
        description="只统计被已通过任务引用的物料；被拒任务带出的新物料不进入采购清单。"
        actions={
          <Link href="/materials/purchasing" className="btn btn-primary">
            打开采购视图
          </Link>
        }
      />

      <div className="grid-4">
        <Metric label="活跃物料" icon="material" value={formatNumber(data.all.items.length)} hint="不含已合并" />
        <Metric
          label="已通过任务用到"
          icon="library"
          value={formatNumber(data.used.items.length)}
          hint="采购清单范围"
        />
        <Metric
          label="未采购但已被使用"
          icon="cart"
          value={formatNumber(toBuy.length)}
          hint="优先补采"
          tone={toBuy.length > 0 ? "warn" : undefined}
        />
        <Metric
          label="已采购但零库存"
          icon="alert"
          value={formatNumber(zeroStock.length)}
          hint="需要补货"
          tone={zeroStock.length > 0 ? "danger" : undefined}
        />
      </div>

      <Card
        title="待采购清单"
        sub="按已通过任务使用数排序"
        bodyClassName="flush"
        actions={
          <Link href="/materials/purchasing?purchaseStatus=unpurchased" className="btn btn-sm">
            全部
          </Link>
        }
      >
        <DataTable
          columns={columns}
          rows={toBuy}
          rowKey={(material) => material.id}
          dense
          empty={<div className="empty-cell">没有待采购物料</div>}
        />
      </Card>

      <Card title="已采购但零库存" sub="采购状态与可用数量分别维护" bodyClassName="flush">
        <DataTable
          columns={columns}
          rows={zeroStock}
          rowKey={(material) => material.id}
          dense
          empty={<div className="empty-cell">没有零库存物料</div>}
        />
      </Card>

      <div className="row-end">
        <Button variant="ghost" icon="refresh" onClick={reload}>
          刷新
        </Button>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useSession();
  useDocumentTitle("工作台");
  if (!user) return null;
  return user.role === "material_purchasing" ? <BuyerDashboard /> : <OpsDashboard />;
}

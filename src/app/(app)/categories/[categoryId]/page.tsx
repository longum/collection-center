"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { CategoryForm, categoryToForm } from "@/components/domain/CategoryForm";
import { CategoryRulesPanel } from "@/components/domain/CategoryRulesPanel";
import { RequireRole } from "@/components/layout/RequireRole";
import { BatchStatusBadge, EnabledBadge, RunStateBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, KeyValue, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Tabs } from "@/components/ui/Tabs";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { formatDateTime, formatShortDateTime, shortId } from "@/lib/client/labels";
import type { Batch, CategoryPatchInput } from "@/lib/client/types";

function CategoryDetail({ categoryId }: { categoryId: string }) {
  const toast = useToast();
  const [tab, setTab] = useState<"config" | "rules" | "batches">("config");

  const load = useCallback(
    async (signal: AbortSignal) => {
      const [category, batches] = await Promise.all([
        api.categories.get(categoryId, signal),
        api.batches.list({ categoryId, limit: 20 }, signal),
      ]);
      return { category, batches };
    },
    [categoryId],
  );

  const { data, error, loading, reload } = useAsync(load, [categoryId]);

  const patch = useMutation(async (payload: CategoryPatchInput) =>
    api.categories.patch(categoryId, payload),
  );

  if (loading && !data) return <LoadingState label="正在加载分类…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const { category } = data;
  const locked = category.activeBatchId !== null;

  const batchColumns: Column<Batch>[] = [
    {
      key: "id",
      header: "批次",
      render: (batch) => (
        <Link href={`/batches/${batch.id}`} className="cell-primary">
          {shortId(batch.id)}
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
      render: (batch) => <span className="muted text-xs">{formatDateTime(batch.createdAt)}</span>,
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        title={category.name}
        description="生成配置、否定规则与运行状态。运行期间配置、启停和手动规则变更都会锁定。"
        breadcrumb={[{ label: "分类管理", href: "/categories" }, { label: category.name }]}
        actions={
          <>
            <Button icon="refresh" onClick={reload} loading={loading}>
              刷新
            </Button>
            {locked ? (
              <Link href={`/batches/${category.activeBatchId}`} className="btn">
                查看当前批次
              </Link>
            ) : (
              <Link href={`/batches?categoryId=${category.id}`} className="btn btn-primary">
                发起批次
              </Link>
            )}
          </>
        }
      />

      <Card bodyClassName="tight">
        <div className="row-between">
          <div className="row-wrap" style={{ gap: 10 }}>
            <RunStateBadge state={category.runState} />
            <EnabledBadge enabled={category.enabled} />
            <span className="muted text-xs">
              规则 <strong>v{category.activeRuleVersion}</strong>
            </span>
            <span className="muted text-xs">修订号 {category.revision}</span>
            <span className="muted text-xs">更新 {formatShortDateTime(category.updatedAt)}</span>
          </div>
          {locked ? (
            <span className="muted text-xs">
              锁定中 · 批次{" "}
              <Link href={`/batches/${category.activeBatchId}`}>{shortId(category.activeBatchId!)}</Link>
            </span>
          ) : null}
        </div>
      </Card>

      <Tabs
        ariaLabel="分类详情"
        value={tab}
        onChange={(key) => setTab(key as typeof tab)}
        items={[
          { key: "config", label: "生成配置", icon: "category" },
          { key: "rules", label: "规则版本", icon: "rule", count: category.activeRuleVersion },
          { key: "batches", label: "批次", icon: "batch", count: data.batches.items.length },
        ]}
      />

      {tab === "config" ? (
        <div className="stack-4">
          <Card title="基本信息">
            <KeyValue
              items={[
                { label: "分类 ID", value: <span className="mono">{category.id}</span> },
                { label: "创建时间", value: formatDateTime(category.createdAt) },
                { label: "更新时间", value: formatDateTime(category.updatedAt) },
                {
                  label: "关联物料",
                  value: `${category.materialIds.length} 个`,
                },
                { label: "样例", value: `${category.examples.length} 个` },
              ]}
            />
          </Card>
          <Card title="生成配置" sub="场景描述、正向指引、样例与关联物料">
            <CategoryForm
              mode="edit"
              category={category}
              initial={categoryToForm(category)}
              locked={locked}
              pending={patch.pending}
              error={patch.error}
              onSubmit={(payload) => {
                void patch
                  .run(payload as CategoryPatchInput)
                  .then((updated) => {
                    toast.success("配置已保存", `修订号 ${updated.revision}`);
                    reload();
                  })
                  .catch((err: unknown) => {
                    toast.error("保存失败", describeError(err));
                  });
              }}
            />
          </Card>
        </div>
      ) : null}

      {tab === "rules" ? (
        <CategoryRulesPanel
          categoryId={category.id}
          categoryName={category.name}
          activeRuleVersionId={category.activeRuleVersionId}
          locked={locked}
          onChanged={reload}
        />
      ) : null}

      {tab === "batches" ? (
        <Card title="批次历史" sub="同一分类串行运行" bodyClassName="flush">
          <DataTable
            columns={batchColumns}
            rows={data.batches.items}
            rowKey={(batch) => batch.id}
            dense
            empty={<div className="empty-cell">这个分类还没有批次</div>}
          />
        </Card>
      ) : null}

      {!category.enabled ? (
        <Notice tone="neutral">该分类已停用，无法发起新批次；历史数据与规则版本仍可查看。</Notice>
      ) : null}
    </div>
  );
}

export default function CategoryDetailPage() {
  const params = useParams<{ categoryId: string }>();
  useDocumentTitle("分类详情");
  return (
    <RequireRole roles={["task_operations"]}>
      <CategoryDetail categoryId={params.categoryId} />
    </RequireRole>
  );
}

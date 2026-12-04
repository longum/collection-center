"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { CategoryForm, categoryToForm } from "@/components/domain/CategoryForm";
import { CategoryRulesPanel } from "@/components/domain/CategoryRulesPanel";
import { RequireRole } from "@/components/layout/RequireRole";
import { BatchStatusBadge, EnabledBadge, RunStateBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Tabs } from "@/components/ui/Tabs";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { RUN_STATE_LABELS, formatDateTime, formatShortDateTime, shortId } from "@/lib/client/labels";
import type { Batch, CategoryPatchInput } from "@/lib/client/types";

function CategoryDetail({ categoryId }: { categoryId: string }) {
  const toast = useToast();
  const [tab, setTab] = useState<"rules" | "config" | "batches">("rules");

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
  const lockReason =
    category.runState === "reviewing"
      ? `批次 ${shortId(category.activeBatchId)} 审核中 · 尚有任务待审。整批提交且新版规则生效后解锁。`
      : category.runState === "generating"
        ? `批次 ${shortId(category.activeBatchId)} 生成中。生成、过滤完成后开放审核。`
        : category.runState === "updating_rules"
          ? `批次 ${shortId(category.activeBatchId)} 已提交，规则 Agent 正在更新否定规则。新版生效后自动解锁。`
          : null;

  const batchColumns: Column<Batch>[] = [
    {
      key: "id",
      header: "批次",
      render: (batch) => (
        <Link href={`/batches/${batch.id}`} className="cell-primary mono">
          {shortId(batch.id)}
        </Link>
      ),
    },
    {
      key: "status",
      header: "运行状态",
      render: (batch) => <BatchStatusBadge status={batch.status} />,
    },
    {
      key: "progress",
      header: "生成 / 过滤通过 / 待审",
      render: (batch) => (
        <span className="mono">
          {batch.progress.generatedCount} / {batch.progress.filterPassedCount} / {batch.progress.pendingReviewCount}
        </span>
      ),
    },
    {
      key: "requested",
      header: "目标槽位",
      align: "right",
      render: (batch) => <span className="mono">{batch.requestedCount}</span>,
    },
    {
      key: "createdAt",
      header: "发起时间",
      render: (batch) => <span className="mono muted" style={{ fontSize: 11 }}>{formatDateTime(batch.createdAt)}</span>,
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="配置 / 分类治理"
        title={category.name}
        description={category.sceneDescription || "维护生成配置、追踪否定规则版本，查看分类的运行锁。"}
        breadcrumb={[{ label: "分类与规则", href: "/categories" }, { label: category.name }]}
        actions={
          <>
            <Button icon="refresh" onClick={reload} loading={loading}>
              刷新
            </Button>
            {locked ? (
              <Link href={`/batches/${category.activeBatchId}`} className="btn btn-lg">
                查看当前批次
              </Link>
            ) : (
              <Link href={`/batches?categoryId=${category.id}`} className="btn btn-lg btn-primary">
                <span aria-hidden="true">＋</span> 发起批次
              </Link>
            )}
          </>
        }
      />

      <Card bodyClassName="tight">
        <div className="row-between" style={{ padding: "2px 2px" }}>
          <div>
            <div className="row-wrap" style={{ gap: 8 }}>
              <RunStateBadge state={category.runState} />
              <EnabledBadge enabled={category.enabled} />
              <span className="muted" style={{ fontSize: 11 }}>
                配置修订 <span className="mono">r{category.revision}</span> · 生效规则{" "}
                <span className="mono">v{String(category.activeRuleVersion).padStart(2, "0")}</span>
              </span>
            </div>
          </div>
          <span className="muted" style={{ fontSize: 11 }}>
            更新 {formatShortDateTime(category.updatedAt)}
          </span>
        </div>
      </Card>

      {locked && lockReason ? (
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
          {lockReason}
        </div>
      ) : (
        <div
          style={{
            padding: "10px 12px",
            border: "1px solid var(--accent-line)",
            borderRadius: 4,
            background: "var(--accent-soft)",
            color: "var(--accent)",
            fontSize: 12,
            lineHeight: 1.55,
          }}
        >
          当前没有活动批次。发布或回滚会产生新版本，立即供下一批使用。
        </div>
      )}

      <Card bodyClassName="tight">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr 155px", gap: 16 }}>
          <div className="stack-2">
            <span className="muted" style={{ fontSize: 11 }}>场景描述</span>
            <span style={{ fontSize: 12 }}>{category.sceneDescription || "未填写"}</span>
          </div>
          <div className="stack-2">
            <span className="muted" style={{ fontSize: 11 }}>正向生成指引</span>
            <span style={{ fontSize: 12 }}>{category.positiveGuidance || "未填写"}</span>
          </div>
          <div className="stack-2">
            <span className="muted" style={{ fontSize: 11 }}>关联配置</span>
            <span className="mono" style={{ fontSize: 12 }}>
              {category.materialIds.length} 物料 · {category.examples.length} 样例
            </span>
          </div>
        </div>
      </Card>

      <Tabs
        ariaLabel="分类详情"
        value={tab}
        onChange={(key) => setTab(key as typeof tab)}
        items={[
          { key: "rules", label: "规则与差异", icon: "rule", count: category.activeRuleVersion },
          { key: "config", label: "生成配置", icon: "category" },
          { key: "batches", label: "批次", icon: "batch", count: data.batches.items.length },
        ]}
      />

      {tab === "rules" ? (
        <CategoryRulesPanel
          categoryId={category.id}
          categoryName={category.name}
          activeRuleVersionId={category.activeRuleVersionId}
          locked={locked}
          onChanged={reload}
        />
      ) : null}

      {tab === "config" ? (
        <div className="stack-4">
          <Card
            title="生成配置"
            sub="场景描述、正向指引、样例与关联物料。运行期间配置、启停和手动规则变更都会锁定。"
          >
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
          <Card title="运行信息">
            <div className="kv">
              <dt>分类 ID</dt>
              <dd className="mono">{category.id}</dd>
              <dt>创建时间</dt>
              <dd>{formatDateTime(category.createdAt)}</dd>
              <dt>更新时间</dt>
              <dd>{formatDateTime(category.updatedAt)}</dd>
              <dt>当前运行状态</dt>
              <dd>{RUN_STATE_LABELS[category.runState]}</dd>
            </div>
          </Card>
        </div>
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
  useDocumentTitle("分类与规则");
  return (
    <RequireRole roles={["task_operations"]}>
      <CategoryDetail categoryId={params.categoryId} />
    </RequireRole>
  );
}

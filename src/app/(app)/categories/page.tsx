"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EnabledBadge, RunStateBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, SearchInput, Select } from "@/components/ui/Form";
import { ConfirmDialog } from "@/components/ui/Overlay";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useDebouncedValue, useDocumentTitle, useMutation, usePagedList } from "@/lib/client/hooks";
import { formatShortDateTime, shortId } from "@/lib/client/labels";
import type { Category, CategoryRunState } from "@/lib/client/types";
import { RequireRole } from "@/components/layout/RequireRole";

function CategoryList() {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [runState, setRunState] = useState<CategoryRunState | "">("");
  const [enabled, setEnabled] = useState<"" | "true" | "false">("");
  const [toggleTarget, setToggleTarget] = useState<Category | null>(null);
  const debouncedQuery = useDebouncedValue(query, 250);

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.categories.list(
        {
          q: debouncedQuery || undefined,
          runState: runState || undefined,
          enabled: enabled === "" ? undefined : enabled === "true",
          limit: 30,
          cursor,
        },
        signal,
      ),
    [debouncedQuery, runState, enabled],
  );

  const list = usePagedList(fetcher, [debouncedQuery, runState, enabled]);

  const hasRunning = useMemo(
    () => list.items.some((category) => category.activeBatchId !== null),
    [list.items],
  );

  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => list.reload(), 10_000);
    return () => clearInterval(timer);
  }, [hasRunning, list]);

  const toggle = useMutation(async (category: Category) =>
    api.categories.patch(category.id, {
      revision: category.revision,
      enabled: !category.enabled,
    }),
  );

  const confirmToggle = async () => {
    if (!toggleTarget) return;
    try {
      const updated = await toggle.run(toggleTarget);
      toast.success(updated.enabled ? "分类已启用" : "分类已停用", updated.name);
      setToggleTarget(null);
      list.reload();
    } catch (error) {
      toast.error("操作失败", describeError(error));
    }
  };

  const columns: Column<Category>[] = [
    {
      key: "name",
      header: "分类",
      render: (category) => (
        <div>
          <Link href={`/categories/${category.id}`} className="cell-primary">
            {category.name}
          </Link>
          <div className="cell-sub truncate" style={{ maxWidth: 360 }}>
            {category.sceneDescription || "未填写场景描述"}
          </div>
        </div>
      ),
    },
    {
      key: "runState",
      header: "运行状态",
      render: (category) => (
        <div className="stack-2">
          <RunStateBadge state={category.runState} />
          {category.activeBatchId ? (
            <Link href={`/batches/${category.activeBatchId}`} className="mono" style={{ fontSize: 10 }}>
              批次 {shortId(category.activeBatchId)}
            </Link>
          ) : null}
        </div>
      ),
    },
    {
      key: "rules",
      header: "规则版本",
      render: (category) => (
        <span className="mono" style={{ fontWeight: 650 }}>v{String(category.activeRuleVersion).padStart(2, "0")}</span>
      ),
    },
    {
      key: "materials",
      header: "关联配置",
      render: (category) => (
        <span className="muted" style={{ fontSize: 11 }}>
          {category.materialIds.length} 物料 · {category.examples.length} 样例
        </span>
      ),
    },
    {
      key: "enabled",
      header: "启停",
      render: (category) => <EnabledBadge enabled={category.enabled} />,
    },
    {
      key: "updatedAt",
      header: "更新时间",
      render: (category) => (
        <span className="mono muted" style={{ fontSize: 11 }}>{formatShortDateTime(category.updatedAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: (category) => (
        <div className="row-end">
          <Link href={`/categories/${category.id}`} className="btn btn-sm">
            详情
          </Link>
          <Button
            size="sm"
            variant={category.enabled ? "danger-ghost" : "default"}
            disabled={category.activeBatchId !== null}
            title={
              category.activeBatchId
                ? "分类运行中，启停已冻结"
                : category.enabled
                  ? "停用分类"
                  : "启用分类"
            }
            onClick={() => setToggleTarget(category)}
          >
            {category.enabled ? "停用" : "启用"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="配置 / 分类治理"
        title="分类与规则"
        description="每个分类有一份生成配置和一组否定规则。同一分类串行运行：上一批提交、规则更新完成并生效后才能发起下一批。"
        actions={
          <>
            <Button icon="refresh" onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
            <Link href="/categories/new" className="btn btn-lg btn-primary">
              <span aria-hidden="true">＋</span> 新增分类
            </Link>
          </>
        }
      />

      <div className="grid-4">
        {[
          { label: "启用分类", value: list.items.filter((category) => category.enabled).length },
          { label: "运行中", value: list.items.filter((category) => category.activeBatchId !== null).length },
          { label: "已停用", value: list.items.filter((category) => !category.enabled).length },
          { label: "最新规则", value: list.items.length > 0 ? `v${String(Math.max(...list.items.map((category) => category.activeRuleVersion))).padStart(2, "0")}` : "—" },
        ].map((item) => (
          <div key={item.label} className="metric" style={{ padding: "10px 13px" }}>
            <div className="metric-label">{item.label}</div>
            <div className="metric-value" style={{ fontSize: 28 }}>{item.value}</div>
          </div>
        ))}
      </div>

      <Card bodyClassName="flush">
        <div className="filter-bar">
          <Field label="搜索分类">
            <SearchInput value={query} onChange={setQuery} placeholder="分类名称" />
          </Field>
          <Field label="运行状态">
            <Select value={runState} onChange={(event) => setRunState(event.target.value as CategoryRunState | "")}>
              <option value="">全部</option>
              <option value="idle">空闲</option>
              <option value="generating">生成中</option>
              <option value="reviewing">审核中</option>
              <option value="updating_rules">规则更新中</option>
            </Select>
          </Field>
          <Field label="启停">
            <Select value={enabled} onChange={(event) => setEnabled(event.target.value as "" | "true" | "false")}>
              <option value="">全部</option>
              <option value="true">启用</option>
              <option value="false">已停用</option>
            </Select>
          </Field>
          <div className="filter-actions">
            {hasRunning ? <span className="muted text-xs">有运行中的分类，每 10 秒自动刷新</span> : null}
            {query || runState || enabled ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQuery("");
                  setRunState("");
                  setEnabled("");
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
          rowKey={(category) => category.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={<div className="empty-cell">没有符合条件的分类</div>}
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

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={confirmToggle}
        pending={toggle.pending}
        danger={Boolean(toggleTarget?.enabled)}
        title={
          toggleTarget
            ? toggleTarget.enabled
              ? `停用「${toggleTarget.name}」？`
              : `启用「${toggleTarget.name}」？`
            : "确认"
        }
        description={
          toggleTarget?.enabled
            ? "停用后不能再对这个分类发起新批次。"
            : "启用后可以发起新批次。"
        }
        consequences={
          toggleTarget?.enabled
            ? [
                "已有任务、历史批次和规则版本不受影响",
                "运行中的批次不受影响，但本批完成后无法再发起下一批",
                "随时可以重新启用",
              ]
            : undefined
        }
        confirmLabel={toggleTarget?.enabled ? "确认停用" : "确认启用"}
        error={toggle.error ? describeError(toggle.error) : undefined}
      />
    </div>
  );
}

export default function CategoriesPage() {
  useDocumentTitle("分类与规则");
  return (
    <RequireRole roles={["task_operations"]}>
      <CategoryList />
    </RequireRole>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { MaterialEditDrawer, MaterialMergeDialog } from "@/components/domain/MaterialDialogs";
import { RequireRole } from "@/components/layout/RequireRole";
import { PurchaseStatusBadge, TaskStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, SearchInput, Select } from "@/components/ui/Form";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { describeError } from "@/lib/client/errors";
import {
  useAsync,
  useDebouncedValue,
  useDocumentTitle,
  useMutation,
  usePagedList,
} from "@/lib/client/hooks";
import { formatNumber, shortId } from "@/lib/client/labels";
import type { MaterialListItem, MaterialRef, PurchaseStatus, TaskDetail } from "@/lib/client/types";

function MaterialDirectory() {
  const { user } = useSession();
  const canEdit = user?.role === "material_purchasing";

  const [query, setQuery] = useState("");
  const [purchaseStatus, setPurchaseStatus] = useState<PurchaseStatus | "">("");
  const [editing, setEditing] = useState<MaterialListItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [mergeSource, setMergeSource] = useState<MaterialListItem | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const debounced = useDebouncedValue(query, 250);

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.materials.list(
        {
          q: debounced || undefined,
          purchaseStatus: purchaseStatus || undefined,
          limit: 30,
          cursor,
        },
        signal,
      ),
    [debounced, purchaseStatus],
  );

  const list = usePagedList(fetcher, [debounced, purchaseStatus]);

  const stats = useAsync(
    useCallback(async (signal: AbortSignal) => {
      const [all, used, unpurchased] = await Promise.all([
        api.materials.list({ limit: 100 }, signal),
        api.materials.list({ usedByApprovedOnly: true, limit: 100 }, signal),
        api.materials.list({ usedByApprovedOnly: true, purchaseStatus: "unpurchased", limit: 100 }, signal),
      ]);
      return { all, used, unpurchased };
    }, []),
    [],
  );

  useEffect(() => {
    if (list.items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !list.items.some((material) => material.id === selectedId)) {
      setSelectedId(list.items[0].id);
    }
  }, [list.items, selectedId]);

  const selected = list.items.find((material) => material.id === selectedId) ?? null;
  const all = stats.data?.all.items ?? [];
  const used = stats.data?.used.items ?? [];
  const unpurchased = stats.data?.unpurchased.items ?? [];
  const zeroStock = used.filter(
    (material) => material.purchaseStatus === "purchased" && material.availableQuantity === 0,
  );

  const columns: Column<MaterialListItem>[] = [
    {
      key: "name",
      header: "规范名称 / ID",
      render: (material) => (
        <div>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setSelectedId(material.id);
            }}
            style={{
              padding: 0,
              border: 0,
              background: "none",
              color: "var(--accent)",
              font: "inherit",
              fontWeight: 700,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            {material.name}
          </button>
          <div className="cell-sub mono">{shortId(material.id)} · r{material.revision}</div>
        </div>
      ),
    },
    {
      key: "aliases",
      header: "别名",
      render: (material) => (
        <span className="muted truncate" style={{ display: "block", maxWidth: 220, fontSize: 11 }}>
          {material.aliases.length > 0 ? material.aliases.join("、") : "—"}
        </span>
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
      render: (material) => (
        <span className={`mono${material.availableQuantity === 0 ? " muted" : ""}`}>{material.availableQuantity}</span>
      ),
    },
    {
      key: "used",
      header: "已通过任务使用数",
      align: "right",
      render: (material) => <span className="mono">{formatNumber(material.approvedTaskCount)}</span>,
    },
  ];

  return (
    <div className="stack-4">
      <div className="metric-grid">
        <div className="metric-cell">
          <div className="metric-label">活跃物料</div>
          <div className="metric-value">{formatNumber(all.length)}</div>
          <div className="metric-hint">排除已合并 · 最近 100 项</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">已通过任务用到</div>
          <div className="metric-value">{formatNumber(used.length)}</div>
          <div className="metric-hint">采购清单范围</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">未采购</div>
          <div className="metric-value warn">{formatNumber(unpurchased.length)}</div>
          <div className="metric-hint">已通过任务已使用</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">已采购 · 零库存</div>
          <div className="metric-value">{formatNumber(zeroStock.length)}</div>
          <div className="metric-hint">需要补货</div>
        </div>
      </div>

      {!canEdit ? (
        <Notice tone="info">
          当前角色是任务运营：可以搜索和查看物料，采购状态、可用数量与合并由物料采买维护。
        </Notice>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 310px", gap: 14, minWidth: 0 }}>
        <Card
          title="物料目录"
          bodyClassName="flush"
          actions={<span className="badge info">全部活跃物料</span>}
        >
          <div className="filter-bar">
            <Field label="名称或别名">
              <SearchInput value={query} onChange={setQuery} placeholder="搜索物料快照" />
            </Field>
            <Field label="采购状态">
              <Select
                value={purchaseStatus}
                onChange={(event) => setPurchaseStatus(event.target.value as PurchaseStatus | "")}
              >
                <option value="">全部状态</option>
                <option value="purchased">已采购</option>
                <option value="unpurchased">未采购</option>
              </Select>
            </Field>
            <div className="filter-actions">
              <Button size="sm" icon="refresh" onClick={list.reload} loading={list.loading}>
                刷新
              </Button>
              {canEdit ? (
                <Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(true)}>
                  新增物料
                </Button>
              ) : null}
            </div>
          </div>

          <DataTable
            columns={columns}
            rows={list.items}
            rowKey={(material) => material.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            onRowClick={(material) => setSelectedId(material.id)}
            selectedKey={selectedId}
            dense
            empty={<div className="empty-cell">没有符合条件的物料</div>}
          />
          {!list.loading && !list.error ? (
            <Pagination
              loaded={list.items.length}
              hasMore={list.hasMore}
              loadingMore={list.loadingMore}
              onLoadMore={list.loadMore}
            />
          ) : null}
          <div className="row-between" style={{ padding: "8px 10px", borderTop: "1px solid var(--line)" }}>
            <span className="muted" style={{ fontSize: 11 }}>{list.items.length} 项已加载</span>
            <span className="muted" style={{ fontSize: 11 }}>已通过任务按物料 ID 去重</span>
          </div>
        </Card>

        <div className="stack-4" style={{ minWidth: 0 }}>
          {selected ? (
            <Card
              title="物料详情"
              sub={
                <>
                  <span className="mono">{shortId(selected.id)}</span> · 修订 <span className="mono">r{selected.revision}</span>
                </>
              }
              actions={<PurchaseStatusBadge status={selected.purchaseStatus} />}
            >
              <div className="stack-3">
                <strong style={{ fontSize: 16 }}>{selected.name}</strong>
                <span className="muted" style={{ fontSize: 11 }}>
                  别名 · {selected.aliases.length > 0 ? selected.aliases.join("、") : "无"}
                </span>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div className="stack-2">
                    <span className="muted" style={{ fontSize: 11 }}>可用数量</span>
                    <span className="mono" style={{ fontSize: 19, fontWeight: 750 }}>{selected.availableQuantity}</span>
                  </div>
                  <div className="stack-2">
                    <span className="muted" style={{ fontSize: 11 }}>已通过任务使用数</span>
                    <span className="mono" style={{ fontSize: 19, fontWeight: 750 }}>{formatNumber(selected.approvedTaskCount)}</span>
                  </div>
                </div>
                <div className="row-wrap">
                  <Button size="sm" onClick={() => setEditing(selected)} disabled={!canEdit}>
                    编辑物料
                  </Button>
                  <Button size="sm" variant="ghost" icon="merge" onClick={() => setMergeSource(selected)} disabled={!canEdit}>
                    合并重复
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card title="物料详情">
              <div className="empty-cell">选择左侧任一物料。</div>
            </Card>
          )}

          <Card title="目录治理" sub="开放词表 · 先检索再新建">
            <div className="stack-2" style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.6 }}>
              <span>· 别名与主名共用一个名称空间。</span>
              <span>· 合并后源物料转为重定向，任务引用改为规范 ID。</span>
              <span>· 采购状态与可用数量分别维护。</span>
            </div>
          </Card>

          <Card title="待确认物料" sub="审核与恢复前必须先核对">
            <a href="/materials?tab=pending" className="btn btn-sm">
              查看待确认列表
            </a>
          </Card>
        </div>
      </div>

      <MaterialEditDrawer
        open={creating || Boolean(editing)}
        mode={creating ? "create" : "edit"}
        material={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          list.reload();
          stats.reload();
        }}
      />

      <MaterialMergeDialog
        open={Boolean(mergeSource)}
        source={mergeSource}
        onClose={() => setMergeSource(null)}
        onMerged={() => {
          list.reload();
          stats.reload();
        }}
      />
    </div>
  );
}

interface PendingRow {
  task: TaskDetail;
  categoryName: string;
  refs: MaterialRef[];
}

function PendingMaterials() {
  const toast = useToast();
  const [target, setTarget] = useState<{ task: TaskDetail; ref: MaterialRef } | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    const [review, discarded, categories] = await Promise.all([
      api.review.listTasks({ limit: 100 }, signal),
      api.tasks.list("machine-discarded", { limit: 100 }, signal),
      api.categories.list({ limit: 100 }, signal),
    ]);
    const pending = [...review.items, ...discarded.items].filter(
      (task) => task.pendingMaterialCount > 0,
    );
    const details = await Promise.all(
      pending.map((task) =>
        task.status === "pending_review"
          ? api.review.getTask(task.id, signal)
          : api.tasks.get("machine-discarded", task.id, signal),
      ),
    );
    return { details, categories: categories.items };
  }, []);

  const { data, error, loading, reload } = useAsync(load, []);

  const confirm = useMutation(
    async (input: {
      taskId: string;
      refId: string;
      revision: number;
      choice: { choice: "existing"; materialId: string } | { choice: "new"; name: string };
    }) =>
      api.review.confirmMaterial(input.taskId, input.refId, {
        revision: input.revision,
        ...input.choice,
      }),
  );

  if (loading && !data) return <LoadingState label="正在汇总待确认物料…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const rows: PendingRow[] = data.details.map((task) => ({
    task,
    categoryName:
      data.categories.find((category) => category.id === task.categoryId)?.name ??
      shortId(task.categoryId),
    refs: task.materials.filter((ref) => ref.resolution === "pending"),
  }));

  const columns: Column<PendingRow>[] = [
    {
      key: "task",
      header: "任务",
      render: (row) => (
        <div>
          <Link
            href={
              row.task.status === "pending_review"
                ? `/review/${row.task.id}`
                : `/tasks/machine-discarded/${row.task.id}`
            }
            className="cell-primary"
          >
            {row.task.name}
          </Link>
          <div className="cell-sub">{row.categoryName}</div>
        </div>
      ),
    },
    {
      key: "status",
      header: "任务状态",
      render: (row) => <TaskStatusBadge status={row.task.status} />,
    },
    {
      key: "refs",
      header: "待确认物料",
      render: (row) => (
        <div className="stack-2">
          {row.refs.map((ref) => (
            <div key={ref.refId} className="row-wrap" style={{ gap: 8 }}>
              <span>{ref.inputName}</span>
              <Button size="sm" variant="primary" onClick={() => setTarget({ task: row.task, ref })}>
                确认
              </Button>
            </div>
          ))}
        </div>
      ),
    },
    {
      key: "candidates",
      header: "候选",
      render: (row) => (
        <div className="muted" style={{ fontSize: 11, whiteSpace: "normal", maxWidth: 340 }}>
          {row.refs
            .map((ref) =>
              ref.candidates.length === 0
                ? `${ref.inputName}：无候选`
                : `${ref.inputName}：${ref.candidates
                    .map((candidate) => `${candidate.name}(${candidate.score.toFixed(2)})`)
                    .join("、")}`,
            )
            .join("；")}
        </div>
      ),
    },
  ];

  return (
    <div className="stack-4">
      <Notice tone="info" title="待确认物料从哪里来">
        名称解析相似度居中的物料引用会标为待确认：审核中的任务必须先确认才能通过；机器舍弃的任务必须先确认才能恢复。
      </Notice>
      <Card title="待确认物料" bodyClassName="flush">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.task.id}
          dense
          empty={<div className="empty-cell">当前没有待确认的物料引用</div>}
        />
      </Card>

      <MaterialConfirmDialog
        open={Boolean(target)}
        refItem={target?.ref ?? null}
        onClose={() => setTarget(null)}
        pending={confirm.pending}
        error={confirm.error}
        onSubmit={(choice) => {
          if (!target) return;
          void confirm
            .run({
              taskId: target.task.id,
              refId: target.ref.refId,
              revision: target.task.revision,
              choice,
            })
            .then(() => {
              toast.success("物料已确认", target.ref.inputName);
              setTarget(null);
              reload();
            })
            .catch((err: unknown) => toast.error("确认失败", describeError(err)));
        }}
      />
    </div>
  );
}

function MaterialsPageContent() {
  const { user } = useSession();
  const [tab, setTab] = useState<"list" | "pending">("list");
  const isOps = user?.role === "task_operations";

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "pending") {
      setTab("pending");
    }
  }, []);

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="数据 / 物料主数据"
        title="物料与采购"
        description="按规范名管理目录，独立维护采购状态和可用数量。"
        actions={
          <>
            <Link href="/materials/purchasing" className="btn btn-lg">
              采购视图
            </Link>
            {isOps ? (
              <Button
                size="lg"
                variant={tab === "pending" ? "primary" : "default"}
                icon="alert"
                onClick={() => setTab(tab === "pending" ? "list" : "pending")}
              >
                待确认物料
              </Button>
            ) : null}
          </>
        }
      />

      {isOps ? (
        <div className="tabs" role="tablist" aria-label="物料工作区">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "list"}
            className={`tab${tab === "list" ? " active" : ""}`}
            onClick={() => setTab("list")}
          >
            物料目录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pending"}
            className={`tab${tab === "pending" ? " active" : ""}`}
            onClick={() => setTab("pending")}
          >
            待确认物料
          </button>
        </div>
      ) : null}

      {tab === "list" || !isOps ? <MaterialDirectory /> : <PendingMaterials />}
    </div>
  );
}

export default function MaterialsPage() {
  useDocumentTitle("物料与采购");
  return (
    <RequireRole roles={["task_operations", "material_purchasing"]}>
      <MaterialsPageContent />
    </RequireRole>
  );
}

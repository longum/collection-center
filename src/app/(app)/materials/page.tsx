"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { MaterialEditDrawer, MaterialMergeDialog } from "@/components/domain/MaterialDialogs";
import { RequireRole } from "@/components/layout/RequireRole";
import { PurchaseStatusBadge, TaskStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, SearchInput, Select } from "@/components/ui/Form";
import { Tabs } from "@/components/ui/Tabs";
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
import { formatShortDateTime, shortId } from "@/lib/client/labels";
import type { MaterialListItem, MaterialRef, PurchaseStatus, TaskDetail } from "@/lib/client/types";

function MaterialTable() {
  const { user } = useSession();
  const canEdit = user?.role === "material_purchasing";

  const [query, setQuery] = useState("");
  const [purchaseStatus, setPurchaseStatus] = useState<PurchaseStatus | "">("");
  const [editing, setEditing] = useState<MaterialListItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [mergeSource, setMergeSource] = useState<MaterialListItem | null>(null);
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

  const columns: Column<MaterialListItem>[] = [
    {
      key: "name",
      header: "物料",
      render: (material) => (
        <div>
          <div className="cell-primary">{material.name}</div>
          <div className="cell-sub">
            {material.aliases.length > 0 ? `别名：${material.aliases.join("、")}` : "无别名"}
          </div>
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
      render: (material) => (
        <span className={`tabular${material.availableQuantity === 0 ? " muted" : ""}`}>
          {material.availableQuantity}
        </span>
      ),
    },
    {
      key: "used",
      header: "已通过任务使用数",
      align: "right",
      render: (material) => <span className="tabular">{material.approvedTaskCount}</span>,
    },
    {
      key: "updatedAt",
      header: "更新时间",
      render: (material) => (
        <span className="muted text-xs">{formatShortDateTime(material.updatedAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: (material) =>
        canEdit ? (
          <div className="row-end">
            <Button size="sm" icon="edit" onClick={() => setEditing(material)}>
              编辑
            </Button>
            <Button size="sm" variant="danger-ghost" icon="merge" onClick={() => setMergeSource(material)}>
              合并
            </Button>
          </div>
        ) : (
          <span className="muted-2 text-xs">只读</span>
        ),
    },
  ];

  return (
    <div className="stack-4">
      {!canEdit ? (
        <Notice tone="info">
          当前角色是任务运营：可以搜索和查看物料，采购状态、可用数量与合并由物料采买维护。
        </Notice>
      ) : null}

      <Card bodyClassName="flush">
        <div className="filter-bar">
          <Field label="搜索">
            <SearchInput value={query} onChange={setQuery} placeholder="名称或别名" />
          </Field>
          <Field label="采购状态">
            <Select
              value={purchaseStatus}
              onChange={(event) => setPurchaseStatus(event.target.value as PurchaseStatus | "")}
            >
              <option value="">全部</option>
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
                新建物料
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
      </Card>

      <MaterialEditDrawer
        open={creating || Boolean(editing)}
        mode={creating ? "create" : "edit"}
        material={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => list.reload()}
      />

      <MaterialMergeDialog
        open={Boolean(mergeSource)}
        source={mergeSource}
        onClose={() => setMergeSource(null)}
        onMerged={() => list.reload()}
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
            <div key={ref.refId} className="row-between">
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
        <div className="text-xs muted">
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
        这里汇总了审核队列与机器舍弃库里的待确认引用。
      </Notice>

      <Card bodyClassName="flush">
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
            .catch((err: unknown) => {
              toast.error("确认失败", describeError(err));
            });
        }}
      />
    </div>
  );
}

function MaterialsPageContent() {
  const { user } = useSession();
  const [tab, setTab] = useState<"list" | "pending">("list");
  const isOps = user?.role === "task_operations";

  return (
    <div className="stack-4">
      <PageHeader
        title="物料管理"
        description="物料是开放词表：允许出现新物料，但必须先检索核对，没有才新建 ID。采购状态与可用数量分别维护。"
        actions={
          <Link href="/materials/purchasing" className="btn">
            采购视图
          </Link>
        }
      />

      {isOps ? (
        <Tabs
          ariaLabel="物料管理"
          value={tab}
          onChange={(key) => setTab(key as typeof tab)}
          items={[
            { key: "list", label: "物料列表", icon: "material" },
            { key: "pending", label: "待确认物料", icon: "alert" },
          ]}
        />
      ) : null}

      {tab === "list" || !isOps ? <MaterialTable /> : <PendingMaterials />}
    </div>
  );
}

export default function MaterialsPage() {
  useDocumentTitle("物料管理");
  return (
    <RequireRole roles={["task_operations", "material_purchasing"]}>
      <MaterialsPageContent />
    </RequireRole>
  );
}

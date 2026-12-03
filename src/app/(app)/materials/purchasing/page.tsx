"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MaterialEditDrawer } from "@/components/domain/MaterialDialogs";
import { RequireRole } from "@/components/layout/RequireRole";
import { PurchaseStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Metric, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, SearchInput, Select } from "@/components/ui/Form";
import { LoadingState } from "@/components/ui/States";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { useDebouncedValue, useDocumentTitle, usePagedList } from "@/lib/client/hooks";
import { formatNumber, formatShortDateTime } from "@/lib/client/labels";
import type { MaterialListItem, PurchaseStatus } from "@/lib/client/types";

function PurchasingView() {
  const { user } = useSession();
  const searchParams = useSearchParams();
  const canEdit = user?.role === "material_purchasing";

  const [query, setQuery] = useState("");
  const [purchaseStatus, setPurchaseStatus] = useState<PurchaseStatus | "">(
    (searchParams.get("purchaseStatus") as PurchaseStatus | null) ?? "",
  );
  const [editing, setEditing] = useState<MaterialListItem | null>(null);
  const debounced = useDebouncedValue(query, 250);

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.materials.list(
        {
          q: debounced || undefined,
          purchaseStatus: purchaseStatus || undefined,
          usedByApprovedOnly: true,
          limit: 50,
          cursor,
        },
        signal,
      ),
    [debounced, purchaseStatus],
  );

  const list = usePagedList(fetcher, [debounced, purchaseStatus]);

  const stats = useMemo(() => {
    const items = list.items;
    return {
      total: items.length,
      unpurchased: items.filter((item) => item.purchaseStatus === "unpurchased").length,
      zeroStock: items.filter(
        (item) => item.purchaseStatus === "purchased" && item.availableQuantity === 0,
      ).length,
      usage: items.reduce((sum, item) => sum + item.approvedTaskCount, 0),
    };
  }, [list.items]);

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
      render: (material) => (
        <span className={`tabular${material.availableQuantity === 0 ? " strong" : ""}`}>
          {material.availableQuantity}
        </span>
      ),
    },
    {
      key: "used",
      header: "已通过任务使用数",
      align: "right",
      render: (material) => <span className="tabular strong">{material.approvedTaskCount}</span>,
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
          <Button size="sm" icon="edit" onClick={() => setEditing(material)}>
            编辑
          </Button>
        ) : (
          <span className="muted-2 text-xs">只读</span>
        ),
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        title="采购视图"
        description="只列出被已通过任务引用的物料；被拒任务带出的新物料不进入采购清单。使用数按当前物料 ID 去重统计。"
        actions={
          <Button icon="refresh" onClick={list.reload} loading={list.loading}>
            刷新
          </Button>
        }
      />

      <div className="grid-4">
        <Metric label="清单物料" icon="cart" value={formatNumber(stats.total)} hint="当前已加载" />
        <Metric
          label="未采购"
          icon="alert"
          value={formatNumber(stats.unpurchased)}
          hint="需要下单"
          tone={stats.unpurchased > 0 ? "warn" : undefined}
        />
        <Metric
          label="已采购零库存"
          icon="material"
          value={formatNumber(stats.zeroStock)}
          hint="需要补货"
          tone={stats.zeroStock > 0 ? "danger" : undefined}
        />
        <Metric label="使用数合计" icon="library" value={formatNumber(stats.usage)} hint="任务-物料引用" />
      </div>

      <Notice tone="info">
        采购状态与可用数量分别维护，两者都供采购参考：已采购的物料可以暂时无库存。采购决策本身不在本系统内完成。
      </Notice>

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
            {query || purchaseStatus ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQuery("");
                  setPurchaseStatus("");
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
          rowKey={(material) => material.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={<div className="empty-cell">没有符合条件的采购物料</div>}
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
        open={Boolean(editing)}
        mode="edit"
        material={editing}
        onClose={() => setEditing(null)}
        onSaved={() => list.reload()}
      />
    </div>
  );
}

export default function PurchasingPage() {
  useDocumentTitle("采购视图");
  return (
    <RequireRole roles={["task_operations", "material_purchasing"]}>
      <Suspense fallback={<LoadingState />}>
        <PurchasingView />
      </Suspense>
    </RequireRole>
  );
}

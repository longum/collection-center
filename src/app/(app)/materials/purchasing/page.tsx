"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MaterialEditDrawer } from "@/components/domain/MaterialDialogs";
import { RequireRole } from "@/components/layout/RequireRole";
import { PurchaseStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, SearchInput, Select } from "@/components/ui/Form";
import { LoadingState } from "@/components/ui/States";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { useAsync, useDebouncedValue, useDocumentTitle, usePagedList } from "@/lib/client/hooks";
import { formatNumber, shortId } from "@/lib/client/labels";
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  const statsState = useAsync(
    useCallback(async (signal: AbortSignal) => {
      const [used, unpurchased] = await Promise.all([
        api.materials.list({ usedByApprovedOnly: true, limit: 100 }, signal),
        api.materials.list({ usedByApprovedOnly: true, purchaseStatus: "unpurchased", limit: 100 }, signal),
      ]);
      return { used, unpurchased };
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
  const stats = useMemo(() => {
    const items = statsState.data?.used.items ?? [];
    return {
      total: items.length,
      unpurchased: statsState.data?.unpurchased.items.length ?? 0,
      zeroStock: items.filter(
        (item) => item.purchaseStatus === "purchased" && item.availableQuantity === 0,
      ).length,
      usage: items.reduce((sum, item) => sum + item.approvedTaskCount, 0),
    };
  }, [statsState.data]);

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
          <div className="cell-sub mono">{shortId(material.id)}</div>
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
        <span className={`mono${material.availableQuantity === 0 ? " strong" : ""}`}>{material.availableQuantity}</span>
      ),
    },
    {
      key: "used",
      header: "已通过任务使用数",
      align: "right",
      render: (material) => <span className="mono strong">{formatNumber(material.approvedTaskCount)}</span>,
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="数据 / 采购清单"
        title="采购清单"
        description="只列出被已通过任务引用的物料；被拒任务带出的新物料不进入采购清单。"
        actions={
          <Button icon="refresh" onClick={list.reload} loading={list.loading}>
            刷新
          </Button>
        }
      />

      <div className="metric-grid">
        <div className="metric-cell">
          <div className="metric-label">清单物料</div>
          <div className="metric-value">{formatNumber(stats.total)}</div>
          <div className="metric-hint">仅已通过任务使用</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">未采购</div>
          <div className="metric-value warn">{formatNumber(stats.unpurchased)}</div>
          <div className="metric-hint">需要下单</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">已采购零库存</div>
          <div className="metric-value">{formatNumber(stats.zeroStock)}</div>
          <div className="metric-hint">需要补货</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">使用数合计</div>
          <div className="metric-value">{formatNumber(stats.usage)}</div>
          <div className="metric-hint">任务-物料引用</div>
        </div>
      </div>

      <Notice tone="info">
        采购状态与可用数量分别维护，两者都供采购参考：已采购的物料可以暂时无库存。采购决策本身不在本系统内完成。
      </Notice>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 310px", gap: 14, minWidth: 0 }}>
        <Card
          title="采购清单"
          bodyClassName="flush"
          actions={<span className="badge info">仅已通过任务使用</span>}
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
            onRowClick={(material) => setSelectedId(material.id)}
            selectedKey={selectedId}
            dense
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
          <div className="row-between" style={{ padding: "8px 10px", borderTop: "1px solid var(--line)" }}>
            <span className="muted" style={{ fontSize: 11 }}>{list.items.length} 项已加载</span>
            <span className="muted" style={{ fontSize: 11 }}>使用数按当前物料 ID 去重</span>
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
                <Button
                  size="sm"
                  icon="edit"
                  onClick={() => setEditing(selected)}
                  disabled={!canEdit}
                >
                  编辑采购与数量
                </Button>
              </div>
            </Card>
          ) : (
            <Card title="物料详情">
              <div className="empty-cell">选择左侧任一物料。</div>
            </Card>
          )}

          <Card title="采购说明" sub="状态与数量独立维护">
            <div className="stack-2" style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.6 }}>
              <span>· 已采购的物料可以暂时无库存。</span>
              <span>· 零库存会单独提示补货。</span>
              <span>· 被拒任务带出的新物料不进入采购清单。</span>
            </div>
          </Card>
        </div>
      </div>

      <MaterialEditDrawer
        open={Boolean(editing)}
        mode="edit"
        material={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          list.reload();
          statsState.reload();
        }}
      />
    </div>
  );
}

export default function PurchasingPage() {
  useDocumentTitle("采购清单");
  return (
    <RequireRole roles={["task_operations", "material_purchasing"]}>
      <Suspense fallback={<LoadingState />}>
        <PurchasingView />
      </Suspense>
    </RequireRole>
  );
}

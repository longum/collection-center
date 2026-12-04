"use client";

import { EditOutlined, ReloadOutlined } from "@ant-design/icons";
import {
  Button,
  Card,
  Empty,
  Flex,
  Input,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MaterialEditDrawer } from "@/components/domain/MaterialDialogs";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { PurchaseStatusTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import {
  useAsync,
  useDebouncedValue,
  useDocumentTitle,
  usePagedList,
} from "@/lib/client/hooks";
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

  const columns: ColumnsType<MaterialListItem> = [
    {
      title: "规范名称 / ID",
      dataIndex: "name",
      render: (_, material) => (
        <div>
          <Typography.Link onClick={() => setSelectedId(material.id)}>{material.name}</Typography.Link>
          <div className="mono" style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
            {shortId(material.id)}
          </div>
        </div>
      ),
    },
    {
      title: "别名",
      dataIndex: "aliases",
      render: (aliases: string[]) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {aliases.length > 0 ? aliases.join("、") : "—"}
        </Typography.Text>
      ),
    },
    {
      title: "采购状态",
      dataIndex: "purchaseStatus",
      width: 110,
      render: (status: MaterialListItem["purchaseStatus"]) => <PurchaseStatusTag status={status} />,
    },
    {
      title: "可用数量",
      dataIndex: "availableQuantity",
      align: "right",
      width: 100,
      render: (value: number) => <span className="mono">{value}</span>,
    },
    {
      title: "已通过任务使用数",
      dataIndex: "approvedTaskCount",
      align: "right",
      width: 150,
      render: (value: number) => <span className="mono">{formatNumber(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 100,
      fixed: "right",
      render: (_, material) => (
        <Button
          size="small"
          type="link"
          onClick={(event) => {
            event.stopPropagation();
            setSelectedId(material.id);
          }}
        >
          查看
        </Button>
      ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="采购清单"
        description="只列出被已通过任务引用的物料；被拒任务带出的新物料不进入采购清单。"
        extra={
          <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
            刷新
          </Button>
        }
      />

      <div className="stat-grid">
        {[
          { label: "清单物料", value: formatNumber(stats.total), hint: "仅已通过任务使用" },
          { label: "未采购", value: formatNumber(stats.unpurchased), hint: "需要下单" },
          { label: "已采购零库存", value: formatNumber(stats.zeroStock), hint: "需要补货" },
          { label: "使用数合计", value: formatNumber(stats.usage), hint: "任务-物料引用" },
        ].map((item) => (
          <Card key={item.label} size="small">
            <Statistic title={item.label} value={item.value} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {item.hint}
            </Typography.Text>
          </Card>
        ))}
      </div>

      <Tag color="processing" style={{ whiteSpace: "normal", padding: "4px 8px" }}>
        采购状态与可用数量分别维护，两者都供采购参考：已采购的物料可以暂时无库存。采购决策本身不在本系统内完成。
      </Tag>

      <div className="split-grid">
        <Card
          title="采购清单"
          extra={<Tag color="processing">仅已通过任务使用</Tag>}
          styles={{ body: { padding: 0 } }}
        >
          <Flex wrap gap={12} align="flex-end" style={{ padding: 16 }}>
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                名称或别名
              </Typography.Text>
              <Input
                allowClear
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索物料"
                style={{ width: 200, display: "block" }}
              />
            </div>
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                采购状态
              </Typography.Text>
              <Select
                value={purchaseStatus}
                onChange={setPurchaseStatus}
                style={{ width: 140, display: "block" }}
                options={[
                  { value: "", label: "全部状态" },
                  { value: "purchased", label: "已采购" },
                  { value: "unpurchased", label: "未采购" },
                ]}
              />
            </div>
            <div style={{ flex: "1 1 auto" }} />
            {query || purchaseStatus ? (
              <Button
                onClick={() => {
                  setQuery("");
                  setPurchaseStatus("");
                }}
              >
                重置筛选
              </Button>
            ) : null}
          </Flex>
          {list.error ? (
            <div style={{ paddingInline: 16 }}>
              <LoadError error={list.error} onRetry={list.reload} />
            </div>
          ) : null}
          <Table<MaterialListItem>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={list.items}
            loading={list.loading}
            scroll={{ x: 820 }}
            pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 项已加载` }}
            onRow={(material) => ({ onClick: () => setSelectedId(material.id) })}
            rowClassName={(material) => (material.id === selectedId ? "ant-table-row-selected" : "")}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的采购物料" /> }}
            footer={() =>
              list.hasMore ? (
                <Button block loading={list.loadingMore} onClick={list.loadMore}>
                  加载更多
                </Button>
              ) : (
                <span style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
                  {list.items.length} 项已加载 · 使用数按当前物料 ID 去重
                </span>
              )
            }
          />
        </Card>

        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          {selected ? (
            <Card title="物料详情" extra={<PurchaseStatusTag status={selected.purchaseStatus} />}>
              <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                <div>
                  <Typography.Title level={5} style={{ margin: 0 }}>
                    {selected.name}
                  </Typography.Title>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    <span className="mono">{shortId(selected.id)}</span> · 修订 r{selected.revision}
                  </Typography.Text>
                </div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  别名 · {selected.aliases.length > 0 ? selected.aliases.join("、") : "无"}
                </Typography.Text>
                <Flex gap={16}>
                  <Statistic title="可用数量" value={selected.availableQuantity} />
                  <Statistic title="已通过使用数" value={selected.approvedTaskCount} />
                </Flex>
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => setEditing(selected)}
                  disabled={!canEdit}
                >
                  编辑采购与数量
                </Button>
              </Space>
            </Card>
          ) : (
            <Card title="物料详情">
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择左侧任一物料" />
            </Card>
          )}

          <Card title="采购说明" extra="状态与数量独立维护">
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              · 已采购的物料可以暂时无库存。
              <br />· 零库存会单独提示补货。
              <br />· 被拒任务带出的新物料不进入采购清单。
            </Typography.Paragraph>
          </Card>
        </Space>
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
    </PageStack>
  );
}

export default function PurchasingPage() {
  useDocumentTitle("采购清单");
  return (
    <RequireRole roles={["task_operations", "material_purchasing"]}>
      <Suspense fallback={<PageLoading />}>
        <PurchasingView />
      </Suspense>
    </RequireRole>
  );
}

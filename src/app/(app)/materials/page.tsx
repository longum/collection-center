"use client";

import { EditOutlined, MergeCellsOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Card,
  Empty,
  Flex,
  Input,
  Select,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  MaterialEditDrawer,
  MaterialMergeDialog,
} from "@/components/domain/MaterialDialogs";
import { MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { PurchaseStatusTag, TaskStatusTag } from "@/components/ui/Status";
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
  const { message } = App.useApp();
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

  const columns: ColumnsType<MaterialListItem> = [
    {
      title: "规范名称 / ID",
      dataIndex: "name",
      render: (_, material) => (
        <div>
          <Typography.Link onClick={() => setSelectedId(material.id)}>{material.name}</Typography.Link>
          <div className="mono" style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
            {shortId(material.id)} · r{material.revision}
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
      width: 100,
      align: "right",
      render: (value: number) => <span className="mono">{value}</span>,
    },
    {
      title: "已通过任务使用数",
      dataIndex: "approvedTaskCount",
      width: 150,
      align: "right",
      render: (value: number) => <span className="mono">{formatNumber(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 110,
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
    <>
      <div className="stat-grid">
        {[
          { label: "活跃物料", value: formatNumber(all.length), hint: "排除已合并 · 最近 100 项" },
          { label: "已通过任务用到", value: formatNumber(used.length), hint: "采购清单范围" },
          { label: "未采购", value: formatNumber(unpurchased.length), hint: "已通过任务已使用" },
          { label: "已采购 · 零库存", value: formatNumber(zeroStock.length), hint: "需要补货" },
        ].map((item) => (
          <Card key={item.label} size="small">
            <Statistic title={item.label} value={item.value} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {item.hint}
            </Typography.Text>
          </Card>
        ))}
      </div>

      {!canEdit ? (
        <Tag color="processing" style={{ whiteSpace: "normal", padding: "4px 8px" }}>
          当前角色是任务运营：可以搜索和查看物料；采购状态、可用数量与合并由物料采买维护。
        </Tag>
      ) : null}

      <div className="split-grid">
        <Card
          title="物料目录"
          extra={<Tag color="processing">全部活跃物料</Tag>}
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
            <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
            {canEdit ? (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
                新增物料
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
            scroll={{ x: 840 }}
            pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 项已加载` }}
            onRow={(material) => ({ onClick: () => setSelectedId(material.id) })}
            rowClassName={(material) =>
              material.id === selectedId ? "ant-table-row-selected" : ""
            }
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的物料" /> }}
            footer={() =>
              list.hasMore ? (
                <Button block loading={list.loadingMore} onClick={list.loadMore}>
                  加载更多
                </Button>
              ) : (
                <span style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
                  {list.items.length} 项已加载 · 已通过任务按物料 ID 去重
                </span>
              )
            }
          />
        </Card>

        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          {selected ? (
            <Card
              title="物料详情"
              extra={<PurchaseStatusTag status={selected.purchaseStatus} />}
            >
              <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                <div>
                  <Typography.Title level={5} style={{ margin: 0 }}>
                    {selected.name}
                  </Typography.Title>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    <span className="mono">{shortId(selected.id)}</span> · 修订{" "}
                    <span className="mono">r{selected.revision}</span>
                  </Typography.Text>
                </div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  别名 · {selected.aliases.length > 0 ? selected.aliases.join("、") : "无"}
                </Typography.Text>
                <Flex gap={16}>
                  <Statistic title="可用数量" value={selected.availableQuantity} />
                  <Statistic title="已通过使用数" value={selected.approvedTaskCount} />
                </Flex>
                <Space wrap>
                  <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(selected)} disabled={!canEdit}>
                    编辑物料
                  </Button>
                  <Button
                    size="small"
                    icon={<MergeCellsOutlined />}
                    onClick={() => setMergeSource(selected)}
                    disabled={!canEdit}
                  >
                    合并重复
                  </Button>
                </Space>
              </Space>
            </Card>
          ) : (
            <Card title="物料详情">
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择左侧任一物料" />
            </Card>
          )}

          <Card title="目录治理" extra="开放词表 · 先检索再新建">
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              · 别名与主名共用一个名称空间。
              <br />· 合并后源物料转为重定向，任务引用改为规范 ID。
              <br />· 采购状态与可用数量分别维护。
            </Typography.Paragraph>
          </Card>
        </Space>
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
    </>
  );
}

interface PendingRow {
  task: TaskDetail;
  categoryName: string;
  refs: MaterialRef[];
}

function PendingMaterials() {
  const { message } = App.useApp();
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

  if (loading && !data) return <PageLoading label="正在汇总待确认物料…" />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return null;

  const rows: PendingRow[] = data.details.map((task) => ({
    task,
    categoryName:
      data.categories.find((category) => category.id === task.categoryId)?.name ??
      shortId(task.categoryId),
    refs: task.materials.filter((ref) => ref.resolution === "pending"),
  }));

  const columns: ColumnsType<PendingRow> = [
    {
      title: "任务",
      key: "task",
      render: (_, row) => (
        <div>
          <Link
            href={
              row.task.status === "pending_review"
                ? `/review/${row.task.id}`
                : `/tasks/machine-discarded/${row.task.id}`
            }
          >
            {row.task.name}
          </Link>
          <div style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>{row.categoryName}</div>
        </div>
      ),
    },
    {
      title: "任务状态",
      key: "status",
      width: 110,
      render: (_, row) => <TaskStatusTag status={row.task.status} />,
    },
    {
      title: "待确认物料",
      key: "refs",
      render: (_, row) => (
        <Space orientation="vertical" size={4}>
          {row.refs.map((ref) => (
            <Space key={ref.refId} size={8}>
              <span>{ref.inputName}</span>
              <Button size="small" type="primary" onClick={() => setTarget({ task: row.task, ref })}>
                确认
              </Button>
            </Space>
          ))}
        </Space>
      ),
    },
    {
      title: "候选",
      key: "candidates",
      render: (_, row) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {row.refs
            .map((ref) =>
              ref.candidates.length === 0
                ? `${ref.inputName}：无候选`
                : `${ref.inputName}：${ref.candidates
                    .map((candidate) => `${candidate.name}(${candidate.score.toFixed(2)})`)
                    .join("、")}`,
            )
            .join("；")}
        </Typography.Text>
      ),
    },
  ];

  return (
    <>
      <Tag color="processing" style={{ whiteSpace: "normal", padding: "6px 10px" }}>
        名称解析相似度居中的物料引用会标为待确认：审核中的任务必须先确认才能通过；机器舍弃的任务必须先确认才能恢复。
      </Tag>
      <Card title="待确认物料" styles={{ body: { padding: 0 } }}>
        <Table<PendingRow>
          rowKey={(row) => row.task.id}
          size="small"
          columns={columns}
          dataSource={rows}
          pagination={false}
          locale={{
            emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前没有待确认的物料引用" />,
          }}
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
              message.success(`物料「${target.ref.inputName}」已确认`);
              setTarget(null);
              reload();
            })
            .catch((err: unknown) => message.error(describeError(err)));
        }}
      />
    </>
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
    <PageStack>
      <PageHeader
        title="物料与采购"
        description="按规范名管理目录，独立维护采购状态和可用数量。"
        extra={
          <>
            <Button href="/materials/purchasing">采购视图</Button>
            {isOps ? (
              <Button
                type={tab === "pending" ? "primary" : "default"}
                onClick={() => setTab(tab === "pending" ? "list" : "pending")}
              >
                待确认物料
              </Button>
            ) : null}
          </>
        }
      />

      {isOps ? (
        <Tabs
          activeKey={tab}
          onChange={(key) => setTab(key as "list" | "pending")}
          items={[
            { key: "list", label: "物料目录" },
            { key: "pending", label: "待确认物料" },
          ]}
        />
      ) : null}

      {tab === "list" || !isOps ? <MaterialDirectory /> : <PendingMaterials />}
    </PageStack>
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

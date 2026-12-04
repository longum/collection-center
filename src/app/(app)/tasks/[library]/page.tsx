"use client";

import { DownloadOutlined, ReloadOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Card,
  DatePicker,
  Empty,
  Flex,
  Input,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { NotFound } from "@/components/ui/AsyncState";
import { LoadError } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { MissedCheckTag, SourceTag, TaskStatusTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { saveBlob } from "@/lib/client/download";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDebouncedValue, useDocumentTitle, usePagedList } from "@/lib/client/hooks";
import {
  LIBRARY_LABELS,
  LIBRARY_SHORT_LABELS,
  TASK_LIBRARIES,
  formatShortDateTime,
  shortId,
} from "@/lib/client/labels";
import type { CheckType, TaskLibrary, TaskListQuery, TaskSummary } from "@/lib/client/types";

function isLibrary(value: string): value is TaskLibrary {
  return (TASK_LIBRARIES as string[]).includes(value);
}

function dateToFrom(value: string): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T00:00:00.000Z`).toISOString();
}

function dateToExclusive(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

function LibraryContent({ library }: { library: TaskLibrary }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [negativeReason, setNegativeReason] = useState("");
  const [checkType, setCheckType] = useState<CheckType | "">("");
  const [resetKey, setResetKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const debouncedQuery = useDebouncedValue(query, 250);
  const debouncedReason = useDebouncedValue(negativeReason, 250);

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
  );
  const batchesState = useAsync(
    useCallback((signal: AbortSignal) => api.batches.list({ limit: 50 }, signal), []),
    [],
  );
  const materialsState = useAsync(
    useCallback((signal: AbortSignal) => api.materials.list({ limit: 100 }, signal), []),
    [],
  );

  const filters: TaskListQuery = useMemo(
    () => ({
      q: debouncedQuery || undefined,
      categoryId: categoryId || undefined,
      batchId: batchId || undefined,
      materialId: materialId || undefined,
      createdFrom: dateToFrom(createdFrom),
      createdTo: dateToExclusive(createdTo),
      negativeReason: library === "human-rejected" ? debouncedReason || undefined : undefined,
      checkType: library === "machine-discarded" && checkType ? checkType : undefined,
    }),
    [
      debouncedQuery,
      categoryId,
      batchId,
      materialId,
      createdFrom,
      createdTo,
      library,
      debouncedReason,
      checkType,
    ],
  );

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.tasks.list(library, { ...filters, limit: 30, cursor }, signal),
    [library, filters],
  );

  const list = usePagedList(fetcher, [library, filters]);

  const categories = categoriesState.data?.items ?? [];
  const batches = batchesState.data?.items ?? [];
  const materials = materialsState.data?.items ?? [];
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const runExport = async () => {
    setExporting(true);
    try {
      const result = await api.tasks.export(library, filters);
      saveBlob(result.blob, result.filename);
      message.success(`已导出 ${result.rowCount} 行 · ${result.filename}`);
    } catch (error) {
      message.error(describeError(error));
    } finally {
      setExporting(false);
    }
  };

  const confirmExport = () => {
    modal.confirm({
      title: `导出${LIBRARY_SHORT_LABELS[library]}任务？`,
      content:
        "导出与当前筛选一致（不含分页），格式为 UTF-8 NDJSON，每行带 schemaVersion: 1；单次上限 30,000 条。",
      okText: "确认导出",
      cancelText: "取消",
      onOk: runExport,
    });
  };

  const columns: ColumnsType<TaskSummary> = [
    {
      title: "任务 / ID",
      dataIndex: "name",
      render: (_, task) => (
        <div>
          <Link href={`/tasks/${library}/${task.id}`}>{task.name}</Link>
          <div className="mono" style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
            {shortId(task.id)}
          </div>
        </div>
      ),
    },
    {
      title: "分类",
      dataIndex: "categoryId",
      width: 140,
      render: (id: string) => categoryName(id),
    },
    {
      title: "批次",
      dataIndex: "batchId",
      width: 120,
      render: (id: string | null) =>
        id ? (
          <Link href={`/batches/${id}`} className="mono" style={{ fontSize: 12 }}>
            {shortId(id)}
          </Link>
        ) : (
          <Tag>存量</Tag>
        ),
    },
    {
      title:
        library === "human-rejected"
          ? "否定原因"
          : library === "machine-discarded"
            ? "命中类型"
            : "批次 / 槽位",
      key: "extra",
      width: 220,
      render: (_, task) => {
        if (library === "human-rejected") {
          return (
            <Space orientation="vertical" size={2}>
              <Typography.Text style={{ fontSize: 12 }} ellipsis={{ tooltip: task.negativeReason ?? "" }}>
                {task.negativeReason ?? "—"}
              </Typography.Text>
              {task.missedCheck ? <MissedCheckTag checkType={task.missedCheck} /> : null}
            </Space>
          );
        }
        if (library === "machine-discarded") {
          return task.discardCheck ? (
            <Tag color={task.discardCheck === "duplicate" ? "blue" : "orange"}>
              {task.discardCheck === "duplicate" ? "查重命中" : "否定原因命中"}
            </Tag>
          ) : (
            "—"
          );
        }
        return (
          <span className="mono" style={{ fontSize: 12 }}>
            {task.batchId ? shortId(task.batchId) : "存量"}
            {task.batchSeq != null ? ` · #${task.batchSeq}` : ""}
          </span>
        );
      },
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 180,
      render: (_, task) => (
        <Space size={4} wrap>
          <TaskStatusTag status={task.status} />
          <SourceTag source={task.source} />
        </Space>
      ),
    },
    {
      title: "时间",
      dataIndex: "createdAt",
      width: 150,
      render: (value: string) => <span className="mono">{formatShortDateTime(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 100,
      fixed: "right",
      render: (_, task) => (
        <Link href={`/tasks/${library}/${task.id}`}>
          <Button size="small" type="link">
            查看详情
          </Button>
        </Link>
      ),
    },
  ];

  const hasFilters =
    Boolean(query) ||
    Boolean(categoryId) ||
    Boolean(batchId) ||
    Boolean(materialId) ||
    Boolean(createdFrom) ||
    Boolean(createdTo) ||
    Boolean(negativeReason) ||
    Boolean(checkType);

  return (
    <PageStack>
      <PageHeader
        title="任务库"
        description="检索任务、复盘舍弃依据，按当前筛选导出结构化记录。"
        extra={
          <>
            <Button icon={<DownloadOutlined />} onClick={confirmExport} loading={exporting}>
              导出 NDJSON
            </Button>
            <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
          </>
        }
      />

      <Tabs
        activeKey={library}
        onChange={(key) => router.push(`/tasks/${key}`)}
        items={TASK_LIBRARIES.map((item) => ({
          key: item,
          label: LIBRARY_SHORT_LABELS[item],
        }))}
      />

      <Card>
        <Flex wrap gap={12} align="flex-end">
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              任务名称
            </Typography.Text>
            <Input
              allowClear
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索任务名称"
              style={{ width: 200, display: "block" }}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              分类
            </Typography.Text>
            <Select
              value={categoryId}
              onChange={(value) => {
                setCategoryId(value);
                setBatchId("");
              }}
              style={{ width: 160, display: "block" }}
              options={[
                { value: "", label: "全部分类" },
                ...categories.map((category) => ({ value: category.id, label: category.name })),
              ]}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              批次
            </Typography.Text>
            <Select
              value={batchId}
              onChange={setBatchId}
              style={{ width: 220, display: "block" }}
              options={[
                { value: "", label: "全部批次" },
                ...batches
                  .filter((batch) => !categoryId || batch.categoryId === categoryId)
                  .map((batch) => ({
                    value: batch.id,
                    label: `${categoryName(batch.categoryId)} · ${shortId(batch.id)}`,
                  })),
              ]}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {library === "human-rejected" ? "否定原因" : "物料"}
            </Typography.Text>
            {library === "human-rejected" ? (
              <Input
                allowClear
                value={negativeReason}
                onChange={(event) => setNegativeReason(event.target.value)}
                placeholder="搜索描述"
                style={{ width: 170, display: "block" }}
              />
            ) : (
              <Select
                value={materialId}
                onChange={setMaterialId}
                style={{ width: 170, display: "block" }}
                options={[
                  { value: "", label: "全部物料" },
                  ...materials.map((material) => ({ value: material.id, label: material.name })),
                ]}
              />
            )}
          </div>
          {library === "machine-discarded" ? (
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                命中类型
              </Typography.Text>
              <Select
                value={checkType}
                onChange={setCheckType}
                style={{ width: 160, display: "block" }}
                options={[
                  { value: "", label: "全部类型" },
                  { value: "duplicate", label: "查重" },
                  { value: "negative_reason", label: "否定原因" },
                ]}
              />
            </div>
          ) : null}
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              创建时间
            </Typography.Text>
            <DatePicker.RangePicker
              key={resetKey}
              format="YYYY-MM-DD"
              placeholder={["开始日期", "结束日期"]}
              onChange={(_, dateStrings) => {
                setCreatedFrom(dateStrings[0] ?? "");
                setCreatedTo(dateStrings[1] ?? "");
              }}
            />
          </div>
          <div style={{ flex: "1 1 auto" }} />
          {hasFilters ? (
            <Button
              onClick={() => {
                setQuery("");
                setCategoryId("");
                setBatchId("");
                setMaterialId("");
                setCreatedFrom("");
                setCreatedTo("");
                setNegativeReason("");
                setCheckType("");
                setResetKey((value) => value + 1);
              }}
            >
              重置筛选
            </Button>
          ) : null}
        </Flex>
      </Card>

      <Card title={LIBRARY_LABELS[library]} extra="最近创建优先" styles={{ body: { padding: 0 } }}>
        {list.error ? (
          <div style={{ paddingInline: 16 }}>
            <LoadError error={list.error} onRetry={list.reload} />
          </div>
        ) : null}
        <Table<TaskSummary>
          rowKey="id"
          columns={columns}
          dataSource={list.items}
          loading={list.loading}
          scroll={{ x: 1100 }}
          pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 条已加载` }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的任务" /> }}
          footer={() =>
            list.hasMore ? (
              <Button block loading={list.loadingMore} onClick={list.loadMore}>
                加载更多
              </Button>
            ) : (
              <span style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
                已加载全部 {list.items.length} 条 · 时间 CST
              </span>
            )
          }
        />
      </Card>
    </PageStack>
  );
}

export default function TaskLibraryPage() {
  const params = useParams<{ library: string }>();
  useDocumentTitle("任务库");
  const library = params.library;

  if (!isLibrary(library)) {
    return (
      <RequireRole roles={["task_operations"]}>
        <NotFound title="404 · 任务库不存在" description="任务库只有已通过、人工拒绝和机器舍弃三个。" />
      </RequireRole>
    );
  }

  return (
    <RequireRole roles={["task_operations"]}>
      <LibraryContent library={library} />
    </RequireRole>
  );
}

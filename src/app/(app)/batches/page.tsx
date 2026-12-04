"use client";

import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Drawer,
  Empty,
  Flex,
  Form,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { BatchStatusTag, EnabledTag, RunStateTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import {
  useAsync,
  useDocumentTitle,
  useMutation,
  usePagedList,
} from "@/lib/client/hooks";
import { formatPercent, formatRelativeTime, shortId } from "@/lib/client/labels";
import type { Batch, BatchStatus, Category } from "@/lib/client/types";

interface CreateBatchValues {
  categoryId: string;
  count: number;
}

function CreateBatchDrawer({
  open,
  onClose,
  categories,
  defaultCategoryId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  defaultCategoryId?: string;
  onCreated: (batch: Batch) => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<CreateBatchValues>();
  const selectedId = Form.useWatch("categoryId", form);
  const selected = categories.find((category) => category.id === selectedId) ?? null;

  useEffect(() => {
    if (!open) return;
    form.setFieldsValue({ categoryId: defaultCategoryId ?? undefined, count: 20 });
  }, [open, defaultCategoryId, form]);

  const create = useMutation(async (values: CreateBatchValues) =>
    api.batches.create({ categoryId: values.categoryId, count: values.count }),
  );

  const submit = async (values: CreateBatchValues) => {
    try {
      const batch = await create.run(values);
      message.success("批次已发起，进度每 2 秒自动刷新");
      onCreated(batch);
    } catch (error) {
      message.error(describeError(error));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="发起批次"
      size={480}
      destroyOnHidden
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button onClick={onClose} disabled={create.pending}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" form="batch-create" loading={create.pending}>
            确认发起批次
          </Button>
        </Flex>
      }
    >
      <Form<CreateBatchValues>
        id="batch-create"
        form={form}
        layout="vertical"
        requiredMark="optional"
        onFinish={(values) => void submit(values)}
      >
        <Form.Item
          label="分类"
          name="categoryId"
          rules={[{ required: true, message: "请选择分类" }]}
          extra="运行中的分类不可发起；选中的分类会固定当前规则与生成配置。"
        >
          <Select
            placeholder="请选择空闲分类"
            optionRender={(option) => {
              const category = option.data.category as Category | undefined;
              return (
                <div>
                  <div>{option.label}</div>
                  {category ? (
                    <div style={{ fontSize: 12, opacity: 0.65 }}>
                      {category.activeBatchId
                        ? "运行中，已锁定"
                        : category.enabled
                          ? `空闲 · 规则 v${String(category.activeRuleVersion).padStart(2, "0")}`
                          : "已停用"}
                    </div>
                  ) : null}
                </div>
              );
            }}
            options={categories.map((category) => ({
              value: category.id,
              label: category.name,
              category,
              disabled: !category.enabled || category.activeBatchId !== null,
            }))}
          />
        </Form.Item>

        {selected ? (
          selected.activeBatchId ? (
            <Alert
              type="warning"
              showIcon
              title="当前分类已锁定"
              description="上一批尚未提交或规则尚未生效，暂时不能发起新批次。"
              style={{ marginBottom: 16 }}
            />
          ) : selected.enabled ? (
            <Alert
              type="success"
              showIcon
              title={`分类空闲 · 生效规则 v${String(selected.activeRuleVersion).padStart(2, "0")}`}
              style={{ marginBottom: 16 }}
            />
          ) : (
            <Alert type="warning" showIcon title="分类已停用" style={{ marginBottom: 16 }} />
          )
        ) : null}

        <Form.Item
          label="目标槽位"
          name="count"
          rules={[{ required: true, message: "请输入目标槽位" }]}
          extra="1–2000 个槽位；生成与末端过滤按槽位推进。"
        >
          <InputNumber min={1} max={2000} precision={0} style={{ width: "100%" }} />
        </Form.Item>

        <Alert
          type="info"
          showIcon
          title="发起后锁定该分类"
          description="固定规则和生成配置；提交审核并发布新规则后解锁。"
        />
      </Form>
    </Drawer>
  );
}

function BatchesContent() {
  const { message } = App.useApp();
  const router = useRouter();
  const searchParams = useSearchParams();
  const defaultCategoryId = searchParams.get("categoryId") ?? undefined;

  const [categoryId, setCategoryId] = useState(defaultCategoryId ?? "");
  const [status, setStatus] = useState<BatchStatus | "">("");
  const [createOpen, setCreateOpen] = useState(false);

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
  );

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.batches.list(
        {
          categoryId: categoryId || undefined,
          status: status || undefined,
          limit: 20,
          cursor,
        },
        signal,
      ),
    [categoryId, status],
  );

  const list = usePagedList(fetcher, [categoryId, status]);
  const categories = categoriesState.data?.items ?? [];
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const hasRunning = list.items.some(
    (batch) => batch.status === "generating" || batch.status === "updating_rules",
  );
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => list.reload(), 10_000);
    return () => clearInterval(timer);
  }, [hasRunning, list]);

  const retry = useMutation(async (batchId: string) => api.batches.retry(batchId));

  const columns: ColumnsType<Batch> = [
    {
      title: "批次",
      dataIndex: "id",
      width: 110,
      render: (id: string) => (
        <Link href={`/batches/${id}`} className="mono">
          {shortId(id)}
        </Link>
      ),
    },
    {
      title: "分类",
      dataIndex: "categoryId",
      render: (id: string) => categoryName(id),
    },
    {
      title: "运行状态",
      dataIndex: "status",
      width: 160,
      render: (value: Batch["status"], batch) => (
        <Space size={4} wrap>
          <BatchStatusTag status={value} />
          {batch.error ? <Tag color="error">{batch.error.code}</Tag> : null}
        </Space>
      ),
    },
    {
      title: "生成 / 过滤 / 待审",
      key: "funnel",
      width: 160,
      render: (_, batch) => (
        <span className="mono">
          {batch.progress.generatedCount} / {batch.progress.filterPassedCount} /{" "}
          {batch.progress.pendingReviewCount}
        </span>
      ),
    },
    {
      title: "通过率",
      dataIndex: ["progress", "reviewApprovalRate"],
      width: 100,
      align: "right",
      render: (value: number) => <span className="mono">{formatPercent(value)}</span>,
    },
    {
      title: "目标槽位",
      dataIndex: "requestedCount",
      width: 100,
      align: "right",
      render: (value: number) => <span className="mono">{value}</span>,
    },
    {
      title: "发起时间",
      dataIndex: "createdAt",
      width: 130,
      render: (value: string) => <span className="mono">{formatRelativeTime(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 150,
      fixed: "right",
      render: (_, batch) => (
        <Space size={4} style={{ whiteSpace: "nowrap" }}>
          {batch.status === "generation_failed" || batch.status === "rules_failed" ? (
            <Popconfirm
              title="重试这个批次？"
              description="会从已提交的检查点继续运行。"
              okText="重试"
              cancelText="取消"
              onConfirm={async () => {
                try {
                  await retry.run(batch.id);
                  message.success("已重试，批次回到运行状态");
                  list.reload();
                } catch (error) {
                  message.error(describeError(error));
                }
              }}
            >
              <Button size="small" type="link" style={{ paddingInline: 4 }}>
                重试
              </Button>
            </Popconfirm>
          ) : null}
          <Link href={`/batches/${batch.id}`}>
            <Button size="small" type="link" style={{ paddingInline: 4 }}>
              详情
            </Button>
          </Link>
        </Space>
      ),
    },
  ];

  const lockColumns: ColumnsType<Category> = [
    {
      title: "分类",
      dataIndex: "name",
      render: (_, category) => <Link href={`/categories/${category.id}`}>{category.name}</Link>,
    },
    {
      title: "运行状态",
      dataIndex: "runState",
      width: 120,
      render: (_, category) => <RunStateTag state={category.runState} />,
    },
    {
      title: "启停",
      dataIndex: "enabled",
      width: 100,
      render: (value: boolean) => <EnabledTag enabled={value} />,
    },
    {
      title: "当前批次",
      dataIndex: "activeBatchId",
      width: 120,
      render: (value: string | null) =>
        value ? (
          <Link href={`/batches/${value}`} className="mono">
            {shortId(value)}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      title: "可否发起",
      key: "canStart",
      width: 110,
      render: (_, category) =>
        category.activeBatchId ? (
          <Tag>已锁定</Tag>
        ) : category.enabled ? (
          <Tag color="success">可发起</Tag>
        ) : (
          <Tag>已停用</Tag>
        ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="任务生成"
        description="按分类发起批次，由生成 Agent 产出任务，再经末端过滤管线查重与否定原因检查。"
        extra={
          <>
            <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              发起批次
            </Button>
          </>
        }
      />

      <Card
        title="批次列表"
        extra={hasRunning ? <Tag color="processing">运行中 · 每 10 秒自动刷新</Tag> : "历史批次"}
        styles={{ body: { padding: 0 } }}
      >
        <Flex wrap gap={12} align="flex-end" style={{ padding: 16 }}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              分类
            </Typography.Text>
            <Select
              value={categoryId}
              onChange={setCategoryId}
              style={{ width: 180, display: "block" }}
              options={[
                { value: "", label: "全部分类" },
                ...categories.map((category) => ({ value: category.id, label: category.name })),
              ]}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              状态
            </Typography.Text>
            <Select
              value={status}
              onChange={setStatus}
              style={{ width: 160, display: "block" }}
              options={[
                { value: "", label: "全部" },
                { value: "generating", label: "生成中" },
                { value: "generation_failed", label: "生成失败" },
                { value: "reviewing", label: "待审核" },
                { value: "updating_rules", label: "规则更新中" },
                { value: "rules_failed", label: "规则更新失败" },
                { value: "completed", label: "已完成" },
              ]}
            />
          </div>
          <div style={{ flex: "1 1 auto" }} />
          {categoryId || status ? (
            <Button
              onClick={() => {
                setCategoryId("");
                setStatus("");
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
        <Table<Batch>
          rowKey="id"
          columns={columns}
          dataSource={list.items}
          loading={list.loading}
          scroll={{ x: 1080 }}
          pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 条已加载` }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的批次" /> }}
          footer={() =>
            list.hasMore ? (
              <Button block loading={list.loadingMore} onClick={list.loadMore}>
                加载更多
              </Button>
            ) : (
              <span style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
                已加载全部 {list.items.length} 条
              </span>
            )
          }
        />
      </Card>

      <Card title="分类锁状态" extra="运行中的分类不可发起" styles={{ body: { padding: 0 } }}>
        <Table<Category>
          rowKey="id"
          size="small"
          columns={lockColumns}
          dataSource={categories}
          loading={categoriesState.loading}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有分类" /> }}
        />
      </Card>

      <CreateBatchDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        categories={categories}
        defaultCategoryId={defaultCategoryId}
        onCreated={(batch) => {
          setCreateOpen(false);
          list.reload();
          router.push(`/batches/${batch.id}`);
        }}
      />
    </PageStack>
  );
}

export default function BatchesPage() {
  useDocumentTitle("任务生成");
  return (
    <RequireRole roles={["task_operations"]}>
      <Suspense fallback={<PageLoading />}>
        <BatchesContent />
      </Suspense>
    </RequireRole>
  );
}

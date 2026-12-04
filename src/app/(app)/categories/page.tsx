"use client";

import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Card,
  Drawer,
  Empty,
  Flex,
  Input,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CategoryForm, categoryToForm, emptyCategoryForm } from "@/components/domain/CategoryForm";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { EnabledTag, RunStateTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useDebouncedValue, useDocumentTitle, useMutation, usePagedList } from "@/lib/client/hooks";
import { formatShortDateTime, shortId } from "@/lib/client/labels";
import type { Category, CategoryCreateInput, CategoryPatchInput, CategoryRunState } from "@/lib/client/types";

function CategoryList() {
  const { message } = App.useApp();
  const [query, setQuery] = useState("");
  const [runState, setRunState] = useState<CategoryRunState | "">("");
  const [enabled, setEnabled] = useState<"" | "true" | "false">("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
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

  const create = useMutation(async (payload: CategoryCreateInput) => api.categories.create(payload));

  const patch = useMutation(async (category: Category, payload: CategoryPatchInput) =>
    api.categories.patch(category.id, payload),
  );

  const toggle = useMutation(async (category: Category) =>
    api.categories.patch(category.id, {
      revision: category.revision,
      enabled: !category.enabled,
    }),
  );

  const submitCreate = async (payload: CategoryCreateInput) => {
    try {
      const created = await create.run(payload);
      message.success(`分类「${created.name}」已创建`);
      setCreateOpen(false);
      list.reload();
    } catch (error) {
      message.error(describeError(error));
    }
  };

  const submitEdit = async (payload: CategoryPatchInput) => {
    if (!editing) return;
    try {
      const updated = await patch.run(editing, payload);
      message.success(`分类配置已保存，修订号 ${updated.revision}`);
      setEditing(null);
      list.reload();
    } catch (error) {
      message.error(describeError(error));
    }
  };

  const columns: ColumnsType<Category> = [
    {
      title: "分类",
      dataIndex: "name",
      render: (_, category) => (
        <div>
          <Link href={`/categories/${category.id}`}>{category.name}</Link>
          <div style={{ color: "rgba(128,128,128,1)", fontSize: 12, maxWidth: 380 }}>
            {category.sceneDescription || "未填写场景描述"}
          </div>
        </div>
      ),
    },
    {
      title: "运行状态",
      dataIndex: "runState",
      width: 130,
      render: (_, category) => (
        <Space orientation="vertical" size={4}>
          <RunStateTag state={category.runState} />
          {category.activeBatchId ? (
            <Link href={`/batches/${category.activeBatchId}`} className="mono" style={{ fontSize: 12 }}>
              批次 {shortId(category.activeBatchId)}
            </Link>
          ) : null}
        </Space>
      ),
    },
    {
      title: "规则版本",
      dataIndex: "activeRuleVersion",
      width: 100,
      render: (value: number) => (
        <span className="mono">v{String(value).padStart(2, "0")}</span>
      ),
    },
    {
      title: "关联配置",
      key: "config",
      width: 140,
      render: (_, category) => (
        <Typography.Text type="secondary">
          {category.materialIds.length} 物料 · {category.examples.length} 样例
        </Typography.Text>
      ),
    },
    {
      title: "启停",
      dataIndex: "enabled",
      width: 100,
      render: (value: boolean) => <EnabledTag enabled={value} />,
    },
    {
      title: "更新时间",
      dataIndex: "updatedAt",
      width: 150,
      render: (value: string) => <span className="mono">{formatShortDateTime(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 190,
      fixed: "right",
      render: (_, category) => (
        <Space size={4} style={{ whiteSpace: "nowrap" }}>
          <Link href={`/categories/${category.id}`}>
            <Button size="small" type="link" style={{ paddingInline: 4 }}>
              详情
            </Button>
          </Link>
          <Button
            size="small"
            type="link"
            style={{ paddingInline: 4 }}
            disabled={category.activeBatchId !== null}
            title={category.activeBatchId ? "分类运行中，配置已冻结" : undefined}
            onClick={() => setEditing(category)}
          >
            编辑
          </Button>
          <Popconfirm
            title={category.enabled ? "停用这个分类？" : "启用这个分类？"}
            description={
              category.enabled
                ? "停用后不能发起新批次，历史数据与规则版本不受影响。"
                : "启用后可以发起新批次。"
            }
            okText={category.enabled ? "确认停用" : "确认启用"}
            cancelText="取消"
            okButtonProps={{ danger: category.enabled }}
            disabled={category.activeBatchId !== null}
            onConfirm={async () => {
              try {
                const updated = await toggle.run(category);
                message.success(updated.enabled ? "分类已启用" : "分类已停用");
                list.reload();
              } catch (error) {
                message.error(describeError(error));
              }
            }}
          >
            <Button
              size="small"
              type="link"
              danger={category.enabled}
              disabled={category.activeBatchId !== null}
              style={{ paddingInline: 4 }}
              title={category.activeBatchId ? "分类运行中，启停已冻结" : undefined}
            >
              {category.enabled ? "停用" : "启用"}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="分类与规则"
        description="每个分类有一份生成配置和一组否定规则。同一分类串行运行：上一批提交、规则更新完成并生效后才能发起下一批。"
        extra={
          <>
            <Button href="/rules">规则版本总览</Button>
            <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              新增分类
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        {[
          { label: "启用分类", value: list.items.filter((category) => category.enabled).length },
          { label: "运行中", value: list.items.filter((category) => category.activeBatchId !== null).length },
          { label: "已停用", value: list.items.filter((category) => !category.enabled).length },
          {
            label: "最新规则",
            value:
              list.items.length > 0
                ? `v${String(Math.max(...list.items.map((category) => category.activeRuleVersion))).padStart(2, "0")}`
                : "—",
          },
        ].map((item) => (
          <Card key={item.label} size="small">
            <Typography.Text type="secondary">{item.label}</Typography.Text>
            <div className="mono" style={{ fontSize: 26, fontWeight: 600, marginTop: 4 }}>
              {item.value}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <Flex wrap gap={12} align="flex-end" style={{ marginBottom: 16 }}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              搜索分类
            </Typography.Text>
            <Input
              allowClear
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="分类名称"
              style={{ width: 220, display: "block" }}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              运行状态
            </Typography.Text>
            <Select
              value={runState}
              onChange={setRunState}
              style={{ width: 150, display: "block" }}
              options={[
                { value: "", label: "全部" },
                { value: "idle", label: "空闲" },
                { value: "generating", label: "生成中" },
                { value: "reviewing", label: "审核中" },
                { value: "updating_rules", label: "规则更新中" },
              ]}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              启停
            </Typography.Text>
            <Select
              value={enabled}
              onChange={setEnabled}
              style={{ width: 130, display: "block" }}
              options={[
                { value: "", label: "全部" },
                { value: "true", label: "启用" },
                { value: "false", label: "已停用" },
              ]}
            />
          </div>
          <div style={{ flex: "1 1 auto" }} />
          {hasRunning ? (
            <Tag color="processing">有运行中的分类 · 每 10 秒自动刷新</Tag>
          ) : null}
          {query || runState || enabled ? (
            <Button
              onClick={() => {
                setQuery("");
                setRunState("");
                setEnabled("");
              }}
            >
              重置筛选
            </Button>
          ) : null}
        </Flex>

        {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : null}
        <Table<Category>
          rowKey="id"
          columns={columns}
          dataSource={list.items}
          loading={list.loading}
          scroll={{ x: 1080 }}
          pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 条已加载` }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的分类" /> }}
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

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增分类"
        size={640}
        destroyOnHidden
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setCreateOpen(false)} disabled={create.pending}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" form="category-create" loading={create.pending}>
              创建分类
            </Button>
          </Flex>
        }
      >
        <CategoryForm
          mode="create"
          formId="category-create"
          initial={emptyCategoryForm()}
          pending={create.pending}
          error={create.error}
          onSubmit={(payload) => void submitCreate(payload as CategoryCreateInput)}
        />
      </Drawer>

      <Drawer
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `编辑分类 · ${editing.name}` : "编辑分类"}
        size={640}
        destroyOnHidden
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setEditing(null)} disabled={patch.pending}>
              取消
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              form="category-edit-list"
              loading={patch.pending}
              disabled={editing?.activeBatchId !== null}
            >
              保存配置
            </Button>
          </Flex>
        }
      >
        {editing ? (
          <CategoryForm
            key={editing.id}
            mode="edit"
            formId="category-edit-list"
            category={editing}
            initial={categoryToForm(editing)}
            locked={editing.activeBatchId !== null}
            pending={patch.pending}
            error={patch.error}
            onSubmit={(payload) => void submitEdit(payload as CategoryPatchInput)}
          />
        ) : null}
      </Drawer>
    </PageStack>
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

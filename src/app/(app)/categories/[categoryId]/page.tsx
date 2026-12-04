"use client";

import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Space,
  Table,
  Tabs,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { CategoryForm, categoryToForm } from "@/components/domain/CategoryForm";
import { CategoryRulesPanel } from "@/components/domain/CategoryRulesPanel";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { BatchStatusTag, EnabledTag, RunStateTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { RUN_STATE_LABELS, formatDateTime, formatShortDateTime, shortId } from "@/lib/client/labels";
import type { Batch, CategoryPatchInput } from "@/lib/client/types";

function CategoryDetail({ categoryId }: { categoryId: string }) {
  const { message } = App.useApp();
  const [tab, setTab] = useState<"rules" | "config" | "batches">("rules");
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(
    async (signal: AbortSignal) => {
      const [category, batches] = await Promise.all([
        api.categories.get(categoryId, signal),
        api.batches.list({ categoryId, limit: 20 }, signal),
      ]);
      return { category, batches };
    },
    [categoryId],
  );

  const { data, error, loading, reload } = useAsync(load, [categoryId]);

  const patch = useMutation(async (payload: CategoryPatchInput) =>
    api.categories.patch(categoryId, payload),
  );

  if (loading && !data) return <PageLoading label="正在加载分类…" />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return null;

  const { category } = data;
  const locked = category.activeBatchId !== null;
  const lockReason =
    category.runState === "reviewing"
      ? `批次 ${shortId(category.activeBatchId)} 审核中 · 尚有任务待审。整批提交且新版规则生效后解锁。`
      : category.runState === "generating"
        ? `批次 ${shortId(category.activeBatchId)} 生成中。生成、过滤完成后开放审核。`
        : category.runState === "updating_rules"
          ? `批次 ${shortId(category.activeBatchId)} 已提交，规则 Agent 正在更新否定规则。新版生效后自动解锁。`
          : null;

  const batchColumns: ColumnsType<Batch> = [
    {
      title: "批次",
      dataIndex: "id",
      width: 120,
      render: (id: string) => (
        <Link href={`/batches/${id}`} className="mono">
          {shortId(id)}
        </Link>
      ),
    },
    {
      title: "运行状态",
      dataIndex: "status",
      width: 130,
      render: (status: Batch["status"]) => <BatchStatusTag status={status} />,
    },
    {
      title: "生成 / 过滤通过 / 待审",
      key: "progress",
      render: (_, batch) => (
        <span className="mono">
          {batch.progress.generatedCount} / {batch.progress.filterPassedCount} /{" "}
          {batch.progress.pendingReviewCount}
        </span>
      ),
    },
    {
      title: "目标槽位",
      dataIndex: "requestedCount",
      align: "right",
      width: 100,
      render: (value: number) => <span className="mono">{value}</span>,
    },
    {
      title: "发起时间",
      dataIndex: "createdAt",
      width: 170,
      render: (value: string) => <span className="mono">{formatDateTime(value)}</span>,
    },
  ];

  const submitPatch = async (payload: CategoryPatchInput) => {
    try {
      const updated = await patch.run(payload);
      message.success(`配置已保存，修订号 ${updated.revision}`);
      setEditOpen(false);
      reload();
    } catch (err) {
      message.error(describeError(err));
    }
  };

  return (
    <PageStack>
      <PageHeader
        title={category.name}
        description={category.sceneDescription || "维护生成配置、追踪否定规则版本，查看分类的运行锁。"}
        backHref="/categories"
        backLabel="返回分类列表"
        breadcrumb={[{ title: "分类与规则", href: "/categories" }, { title: category.name }]}
        extra={
          <>
            <Button icon={<ReloadOutlined />} onClick={reload} loading={loading}>
              刷新
            </Button>
            {locked ? (
              <Button href={`/batches/${category.activeBatchId}`}>查看当前批次</Button>
            ) : (
              <Button type="primary" icon={<PlusOutlined />} href={`/batches?categoryId=${category.id}`}>
                发起批次
              </Button>
            )}
          </>
        }
      />

      <Card size="small">
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Space wrap>
            <RunStateTag state={category.runState} />
            <EnabledTag enabled={category.enabled} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              配置修订 <span className="mono">r{category.revision}</span> · 生效规则{" "}
              <span className="mono">v{String(category.activeRuleVersion).padStart(2, "0")}</span>
            </Typography.Text>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            更新 {formatShortDateTime(category.updatedAt)}
          </Typography.Text>
        </Flex>
      </Card>

      {locked && lockReason ? (
        <Alert type="warning" showIcon title="分类运行中，配置已冻结" description={lockReason} />
      ) : (
        <Alert
          type="info"
          showIcon
          title="当前没有活动批次"
          description="发布或回滚会产生新版本，立即供下一批使用。"
        />
      )}

      <Card size="small">
        <Descriptions column={{ xs: 1, md: 3 }} size="small">
          <Descriptions.Item label="场景描述">
            {category.sceneDescription || "未填写"}
          </Descriptions.Item>
          <Descriptions.Item label="正向生成指引">
            {category.positiveGuidance || "未填写"}
          </Descriptions.Item>
          <Descriptions.Item label="关联配置">
            {category.materialIds.length} 物料 · {category.examples.length} 样例
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as typeof tab)}
        items={[
          {
            key: "rules",
            label: `规则与差异（${category.activeRuleVersion} 版）`,
            children: (
              <CategoryRulesPanel
                categoryId={category.id}
                categoryName={category.name}
                activeRuleVersionId={category.activeRuleVersionId}
                locked={locked}
                onChanged={reload}
              />
            ),
          },
          {
            key: "config",
            label: "生成配置",
            children: (
              <Space orientation="vertical" size={16} style={{ width: "100%" }}>
                <Card
                  title="生成配置"
                  extra={
                    <Button type="primary" onClick={() => setEditOpen(true)} disabled={locked}>
                      编辑配置
                    </Button>
                  }
                >
                  <Descriptions column={2} size="small">
                    <Descriptions.Item label="分类名称">{category.name}</Descriptions.Item>
                    <Descriptions.Item label="启停">
                      <EnabledTag enabled={category.enabled} />
                    </Descriptions.Item>
                    <Descriptions.Item label="场景描述" span={2}>
                      {category.sceneDescription || "未填写"}
                    </Descriptions.Item>
                    <Descriptions.Item label="正向生成指引" span={2}>
                      {category.positiveGuidance || "未填写"}
                    </Descriptions.Item>
                    <Descriptions.Item label="样例数量">{category.examples.length}</Descriptions.Item>
                    <Descriptions.Item label="关联物料">{category.materialIds.length}</Descriptions.Item>
                  </Descriptions>
                  <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
                    运行期间配置、启停和手动规则变更都会锁定。
                  </Typography.Paragraph>
                </Card>
                <Card title="运行信息">
                  <Descriptions column={2} size="small">
                    <Descriptions.Item label="分类 ID">
                      <span className="mono">{category.id}</span>
                    </Descriptions.Item>
                    <Descriptions.Item label="创建时间">
                      {formatDateTime(category.createdAt)}
                    </Descriptions.Item>
                    <Descriptions.Item label="更新时间">
                      {formatDateTime(category.updatedAt)}
                    </Descriptions.Item>
                    <Descriptions.Item label="当前运行状态">
                      {RUN_STATE_LABELS[category.runState]}
                    </Descriptions.Item>
                  </Descriptions>
                </Card>
              </Space>
            ),
          },
          {
            key: "batches",
            label: `批次（${data.batches.items.length}）`,
            children: (
              <Card title="批次历史" extra="同一分类串行运行" styles={{ body: { padding: 0 } }}>
                <Table<Batch>
                  rowKey="id"
                  size="middle"
                  columns={batchColumns}
                  dataSource={data.batches.items}
                  pagination={false}
                  locale={{
                    emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这个分类还没有批次" />,
                  }}
                />
              </Card>
            ),
          },
        ]}
      />

      {!category.enabled ? (
        <Alert type="warning" showIcon title="该分类已停用，无法发起新批次；历史数据与规则版本仍可查看。" />
      ) : null}

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`编辑分类配置 · ${category.name}`}
        size={680}
        destroyOnHidden
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setEditOpen(false)} disabled={patch.pending}>
              取消
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              form="category-edit"
              loading={patch.pending}
              disabled={locked}
            >
              保存配置
            </Button>
          </Flex>
        }
      >
        <CategoryForm
          mode="edit"
          formId="category-edit"
          category={category}
          initial={categoryToForm(category)}
          locked={locked}
          pending={patch.pending}
          error={patch.error}
          onSubmit={(payload) => void submitPatch(payload as CategoryPatchInput)}
        />
      </Drawer>
    </PageStack>
  );
}

export default function CategoryDetailPage() {
  const params = useParams<{ categoryId: string }>();
  useDocumentTitle("分类与规则");
  return (
    <RequireRole roles={["task_operations"]}>
      <CategoryDetail categoryId={params.categoryId} />
    </RequireRole>
  );
}

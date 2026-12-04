"use client";

import { DownloadOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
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
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useCallback, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { AuditLabelTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { saveBlob } from "@/lib/client/download";
import { describeError } from "@/lib/client/errors";
import {
  useAsync,
  useDocumentTitle,
  useMutation,
  usePagedList,
} from "@/lib/client/hooks";
import { formatShortDateTime, shortId } from "@/lib/client/labels";
import type { AuditSummary, CheckType } from "@/lib/client/types";

type LabelFilter = "pending" | "correct_discard" | "false_positive";

interface SampleValues {
  count: number;
  categoryId?: string;
  batchId?: string;
  checkType?: CheckType;
}

function AuditContent() {
  const { message, modal } = App.useApp();
  const [label, setLabel] = useState<LabelFilter>("pending");
  const [categoryId, setCategoryId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [checkType, setCheckType] = useState<CheckType | "">("");
  const [sampleOpen, setSampleOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [form] = Form.useForm<SampleValues>();

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
  );
  const batchesState = useAsync(
    useCallback((signal: AbortSignal) => api.batches.list({ limit: 50 }, signal), []),
    [],
  );
  const countsState = useAsync(
    useCallback(async (signal: AbortSignal) => {
      const [pending, correct, falsePositive] = await Promise.all([
        api.audit.list({ label: "pending", limit: 100 }, signal),
        api.audit.list({ label: "correct_discard", limit: 100 }, signal),
        api.audit.list({ label: "false_positive", limit: 100 }, signal),
      ]);
      return { pending, correct, falsePositive };
    }, []),
    [],
  );
  const taskIndexState = useAsync(
    useCallback(async (signal: AbortSignal) => {
      const [discarded, approved] = await Promise.all([
        api.tasks.list("machine-discarded", { limit: 100 }, signal),
        api.tasks.list("approved", { limit: 100 }, signal),
      ]);
      const map = new Map<string, { name: string; categoryId: string }>();
      for (const task of [...discarded.items, ...approved.items]) {
        map.set(task.id, { name: task.name, categoryId: task.categoryId });
      }
      return map;
    }, []),
    [],
  );

  const fetcher = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      api.audit.list(
        {
          label,
          categoryId: categoryId || undefined,
          batchId: batchId || undefined,
          checkType: checkType || undefined,
          limit: 30,
          cursor,
        },
        signal,
      ),
    [label, categoryId, batchId, checkType],
  );

  const list = usePagedList(fetcher, [label, categoryId, batchId, checkType]);

  const sample = useMutation(async (input: Parameters<typeof api.audit.createSamples>[0]) =>
    api.audit.createSamples(input),
  );

  const categories = categoriesState.data?.items ?? [];
  const batches = batchesState.data?.items ?? [];
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const submitSample = async (values: SampleValues) => {
    try {
      const result = await sample.run({
        count: values.count,
        categoryId: values.categoryId || undefined,
        batchId: values.batchId || undefined,
        checkType: values.checkType || undefined,
      });
      message.success(
        `已抽样 ${result.actualCount} 条${
          result.actualCount < result.requestedCount
            ? `，申请 ${result.requestedCount} 条但可抽样任务不足`
            : ""
        }`,
      );
      setSampleOpen(false);
      setLabel("pending");
      list.reload();
      countsState.reload();
    } catch (error) {
      message.error(describeError(error));
    }
  };

  const runExport = async () => {
    setExporting(true);
    try {
      const result = await api.audit.exportEvaluation();
      saveBlob(result.blob, result.filename);
      message.success(`评估集已导出 ${result.rowCount} 行`);
    } catch (error) {
      message.error(describeError(error));
    } finally {
      setExporting(false);
    }
  };

  const confirmExport = () => {
    modal.confirm({
      title: "导出评估集？",
      content: "导出全部已标注的机器舍弃样本，UTF-8 NDJSON，供判定模型改动前验证。",
      okText: "确认导出",
      cancelText: "取消",
      onOk: runExport,
    });
  };

  const columns: ColumnsType<AuditSummary> = [
    {
      title: "样本",
      dataIndex: "taskId",
      render: (_, audit) => {
        const task = taskIndexState.data?.get(audit.taskId);
        return (
          <div>
            <Link href={`/audit/${audit.id}`} style={{ display: "block", maxWidth: 240 }}>
              <Typography.Text ellipsis style={{ maxWidth: 240 }}>
                {task?.name ?? `任务 ${shortId(audit.taskId)}`}
              </Typography.Text>
            </Link>
            <div className="mono" style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
              样本 {shortId(audit.id)} · 任务 {shortId(audit.taskId)}
            </div>
          </div>
        );
      },
    },
    {
      title: "分类",
      key: "category",
      width: 140,
      render: (_, audit) => {
        const task = taskIndexState.data?.get(audit.taskId);
        return task ? categoryName(task.categoryId) : "—";
      },
    },
    {
      title: "标注",
      dataIndex: "label",
      width: 110,
      render: (value: AuditSummary["label"]) => <AuditLabelTag label={value} />,
    },
    {
      title: "备注",
      dataIndex: "labelNote",
      render: (value: string | null) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }} ellipsis={{ tooltip: value }}>
          {value ?? "—"}
        </Typography.Text>
      ),
    },
    {
      title: "抽样时间",
      dataIndex: "sampledAt",
      width: 150,
      render: (value: string) => <span className="mono">{formatShortDateTime(value)}</span>,
    },
    {
      title: "标注时间",
      dataIndex: "labeledAt",
      width: 150,
      render: (value: string | null) => <span className="mono">{formatShortDateTime(value)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 100,
      fixed: "right",
      render: (_, audit) => (
        <Link href={`/audit/${audit.id}`}>
          <Button size="small" type="link">
            {audit.label ? "查看" : "标注"}
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="机器舍弃审计"
        description="机器舍弃量远大于到人面前的量，审计以抽样为主。标注累积成评估集，供判定模型改动前验证。"
        extra={
          <>
            <Button icon={<DownloadOutlined />} onClick={confirmExport} loading={exporting}>
              导出评估集
            </Button>
            <Button icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setSampleOpen(true)}>
              抽样
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        {[
          { label: "待标注", value: countsState.data?.pending.items.length ?? 0, hint: "进入评估集前复核" },
          { label: "舍弃正确", value: countsState.data?.correct.items.length ?? 0, hint: "机器判定成立" },
          { label: "误杀", value: countsState.data?.falsePositive.items.length ?? 0, hint: "可恢复为已通过" },
          { label: "当前列表", value: list.items.length, hint: "最近 30 条 · 可翻页" },
        ].map((item) => (
          <Card key={item.label} size="small">
            <Statistic title={item.label} value={item.value} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {item.hint}
            </Typography.Text>
          </Card>
        ))}
      </div>

      <div className="split-grid">
        <Card title="审计样本" extra="标注后不可修改" styles={{ body: { padding: 0 } }}>
          <Flex wrap gap={12} align="flex-end" style={{ padding: 16 }}>
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                标注状态
              </Typography.Text>
              <Select
                value={label}
                onChange={setLabel}
                style={{ width: 150, display: "block" }}
                options={[
                  { value: "pending", label: "待标注" },
                  { value: "correct_discard", label: "舍弃正确" },
                  { value: "false_positive", label: "误杀" },
                ]}
              />
            </div>
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                分类
              </Typography.Text>
              <Select
                value={categoryId}
                onChange={setCategoryId}
                style={{ width: 150, display: "block" }}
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
                命中类型
              </Typography.Text>
              <Select
                value={checkType}
                onChange={setCheckType}
                style={{ width: 150, display: "block" }}
                options={[
                  { value: "", label: "全部" },
                  { value: "duplicate", label: "查重命中" },
                  { value: "negative_reason", label: "否定原因命中" },
                ]}
              />
            </div>
            <div style={{ flex: "1 1 auto" }} />
            {label !== "pending" || categoryId || batchId || checkType ? (
              <Button
                onClick={() => {
                  setLabel("pending");
                  setCategoryId("");
                  setBatchId("");
                  setCheckType("");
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
          <Table<AuditSummary>
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={list.items}
            loading={list.loading}
            scroll={{ x: 1000 }}
            pagination={{ pageSize: 10, showSizeChanger: false, showTotal: (total) => `共 ${total} 条已加载` }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={label === "pending" ? "没有待标注的样本，可以先抽样" : "没有符合条件的样本"}
                />
              ),
            }}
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

        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card title="抽样" extra="从机器舍弃库随机抽样">
            <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
              同一任务只抽一次；可抽样的是从未被抽中的机器舍弃任务，返回数量可能小于申请数。
            </Typography.Paragraph>
            <Button type="primary" block icon={<PlusOutlined />} onClick={() => setSampleOpen(true)}>
              新建抽样
            </Button>
          </Card>
          <Card title="评估集" extra="供判定模型改动前验证">
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              · 标注会追加一条评估样本，保留判定快照。
              <br />· 误杀样本可恢复为已通过任务。
              <br />· 导出为 UTF-8 NDJSON。
            </Typography.Paragraph>
          </Card>
        </Space>
      </div>

      <Drawer
        open={sampleOpen}
        onClose={() => setSampleOpen(false)}
        title="抽样机器舍弃任务"
        size={460}
        destroyOnHidden
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setSampleOpen(false)} disabled={sample.pending}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" form="audit-sample" loading={sample.pending}>
              抽样
            </Button>
          </Flex>
        }
      >
        <Alert
          type="info"
          showIcon
          title="抽样范围"
          description="从机器舍弃库随机抽取从未被抽中的任务，返回数量可能小于申请数。"
          style={{ marginBottom: 16 }}
        />
        <Form<SampleValues>
          id="audit-sample"
          form={form}
          layout="vertical"
          initialValues={{ count: 5 }}
          onFinish={(values) => void submitSample(values)}
        >
          <Form.Item
            label="抽样数量"
            name="count"
            rules={[{ required: true, message: "请输入抽样数量" }]}
            extra="1–100 条"
          >
            <InputNumber min={1} max={100} precision={0} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item label="命中类型" name="checkType">
            <Select
              allowClear
              placeholder="全部"
              options={[
                { value: "duplicate", label: "查重命中" },
                { value: "negative_reason", label: "否定原因命中" },
              ]}
            />
          </Form.Item>
          <Form.Item label="分类" name="categoryId">
            <Select
              allowClear
              placeholder="全部分类"
              options={categories.map((category) => ({ value: category.id, label: category.name }))}
            />
          </Form.Item>
          <Form.Item label="批次" name="batchId">
            <Select
              allowClear
              placeholder="全部批次"
              options={batches.map((batch) => ({
                value: batch.id,
                label: `${categoryName(batch.categoryId)} · ${shortId(batch.id)}`,
              }))}
            />
          </Form.Item>
        </Form>
      </Drawer>
    </PageStack>
  );
}

export default function AuditPage() {
  useDocumentTitle("机器舍弃审计");
  return (
    <RequireRole roles={["task_operations"]}>
      <AuditContent />
    </RequireRole>
  );
}

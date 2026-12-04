"use client";

import {
  AuditOutlined,
  CheckCircleOutlined,
  ExperimentOutlined,
  RightOutlined,
  RocketOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Progress,
  Row,
  Segmented,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { BatchStatusTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { useAsync, useDocumentTitle } from "@/lib/client/hooks";
import {
  formatNumber,
  formatPercent,
  formatShortDateTime,
  shortId,
} from "@/lib/client/labels";
import type { Batch, MaterialListItem, TaskSummary } from "@/lib/client/types";

interface TrendPoint {
  label: string;
  approved: number;
  rejected: number;
}

function dayKey(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function buildTrend(days: number, approved: TaskSummary[], rejected: TaskSummary[]): TrendPoint[] {
  const buckets = new Map<string, TrendPoint>();
  const now = new Date();
  const order: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(now);
    date.setDate(now.getDate() - offset);
    const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    order.push(key);
    buckets.set(key, {
      label: `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`,
      approved: 0,
      rejected: 0,
    });
  }
  for (const task of approved) {
    const bucket = buckets.get(dayKey(task.createdAt));
    if (bucket) bucket.approved += 1;
  }
  for (const task of rejected) {
    const bucket = buckets.get(dayKey(task.createdAt));
    if (bucket) bucket.rejected += 1;
  }
  return order.map((key) => buckets.get(key)!).filter(Boolean);
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  const total = points.reduce((sum, point) => sum + point.approved + point.rejected, 0);
  if (total === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前范围内还没有可按日统计的任务" />;
  }
  const rawMax = Math.max(4, ...points.map((point) => Math.max(point.approved, point.rejected)));
  const step = Math.max(1, Math.ceil(rawMax / 4));
  const max = step * 4;
  const width = 560;
  const height = 160;
  const left = 34;
  const right = 550;
  const top = 14;
  const bottom = 126;
  const stepX = points.length > 1 ? (right - left) / (points.length - 1) : 0;
  const y = (value: number) => top + (1 - value / max) * (bottom - top);
  const x = (index: number) => left + stepX * index;
  const line = (key: "approved" | "rejected") =>
    points.map((point, index) => `${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ");
  const labels = [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="160" role="img" aria-label="任务吞吐趋势">
      {[4, 3, 2, 1, 0].map((ratio) => {
        const yPos = top + (1 - ratio / 4) * (bottom - top);
        return (
          <g key={ratio}>
            <text x="0" y={yPos + 3} fill="currentColor" opacity={0.45} fontSize="10">
              {ratio * step}
            </text>
            <path d={`M${left} ${yPos}H${right}`} stroke="currentColor" opacity={0.12} strokeWidth="1" />
          </g>
        );
      })}
      <polyline points={line("approved")} fill="none" stroke="#1677ff" strokeWidth="2.2" strokeLinejoin="round" />
      <polyline
        points={line("rejected")}
        fill="none"
        stroke="#faad14"
        strokeWidth="1.6"
        strokeDasharray="4 4"
        strokeLinejoin="round"
      />
      {points.map((point, index) => (
        <circle key={`a-${point.label}`} cx={x(index)} cy={y(point.approved)} r="2.8" fill="#1677ff" />
      ))}
      {labels.map((index, position) => (
        <text
          key={`l-${index}`}
          x={x(index)}
          y="150"
          fill="currentColor"
          opacity={0.45}
          fontSize="10"
          textAnchor={position === 0 ? "start" : position === labels.length - 1 ? "end" : "middle"}
        >
          {points[index]?.label}
        </text>
      ))}
    </svg>
  );
}

function OpsDashboard() {
  const { message } = App.useApp();
  const [range, setRange] = useState<7 | 14>(7);

  const load = useCallback(async (signal: AbortSignal) => {
    const [categories, batches, review, audits, approved, rejected, discarded, materials] =
      await Promise.all([
        api.categories.list({ limit: 100 }, signal),
        api.batches.list({ limit: 10 }, signal),
        api.review.listTasks({ limit: 100 }, signal),
        api.audit.list({ label: "pending", limit: 100 }, signal),
        api.tasks.list("approved", { limit: 100 }, signal),
        api.tasks.list("human-rejected", { limit: 100 }, signal),
        api.tasks.list("machine-discarded", { limit: 100 }, signal),
        api.materials.list({ limit: 100 }, signal),
      ]);
    return { categories, batches, review, audits, approved, rejected, discarded, materials };
  }, []);

  const { data, error, loading, reload } = useAsync(load, []);

  if (loading && !data) return <PageLoading label="正在加载工作台…" />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return null;

  const categories = data.categories.items;
  const batches = data.batches.items;
  const reviewTasks = data.review.items;
  const audits = data.audits.items;
  const materials = data.materials.items;

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const attention =
    batches.find((batch) => batch.status === "reviewing") ??
    batches.find((batch) => batch.status === "generation_failed" || batch.status === "rules_failed") ??
    batches.find((batch) => batch.status === "generating") ??
    batches.find((batch) => batch.status === "updating_rules") ??
    null;

  const activeBatch =
    batches.find((batch) => batch.status === "reviewing") ??
    batches.find((batch) => batch.status === "generating") ??
    batches.find((batch) => batch.status === "generation_failed") ??
    batches[0] ??
    null;

  const trend = buildTrend(range, data.approved.items, data.rejected.items);

  const nextAction = (() => {
    if (attention?.status === "reviewing") {
      return {
        type: "warning" as const,
        message: "下一步 · 完成审核解锁分类",
        description: `${categoryName(attention.categoryId)} · ${shortId(attention.id)} · 待审 ${formatNumber(attention.progress.pendingReviewCount)} 条，整批提交后自动更新否定规则。`,
        cta: "继续审核",
        href: `/review?batchId=${attention.id}`,
      };
    }
    if (attention?.status === "generation_failed" || attention?.status === "rules_failed") {
      return {
        type: "error" as const,
        message: "下一步 · 恢复失败批次",
        description: `${categoryName(attention.categoryId)} · ${shortId(attention.id)} · ${attention.error?.code ?? "BATCH_FAILED"}，可从已提交检查点继续。`,
        cta: "查看失败",
        href: `/batches/${attention.id}`,
      };
    }
    if (attention?.status === "generating") {
      return {
        type: "info" as const,
        message: "下一步 · 跟踪生成进度",
        description: `${categoryName(attention.categoryId)} · 已生成 ${formatNumber(attention.progress.generatedCount)} / ${formatNumber(attention.requestedCount)}。`,
        cta: "查看进度",
        href: `/batches/${attention.id}`,
      };
    }
    if (attention?.status === "updating_rules") {
      return {
        type: "info" as const,
        message: "下一步 · 等待规则生效",
        description: `${categoryName(attention.categoryId)} · 规则 Agent 正在更新否定规则，新版生效后分类自动解锁。`,
        cta: "查看规则",
        href: `/categories/${attention.categoryId}`,
      };
    }
    return {
      type: "info" as const,
      message: "下一步 · 发起生产",
      description:
        categories.length > 0
          ? `${categories.filter((category) => category.enabled).length} 个启用分类 · 选择空闲分类并固定最新规则。`
          : "还没有分类，先创建分类与规则。",
      cta: categories.length > 0 ? "发起批次" : "新增分类",
      href: categories.length > 0 ? "/batches" : "/categories",
    };
  })();

  const batchColumns: ColumnsType<Batch> = [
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
    { title: "分类", dataIndex: "categoryId", render: (id: string) => categoryName(id) },
    {
      title: "运行状态",
      dataIndex: "status",
      render: (status: Batch["status"]) => <BatchStatusTag status={status} />,
    },
    {
      title: "目标槽位",
      dataIndex: "requestedCount",
      align: "right",
      render: (value: number) => <span className="mono">{formatNumber(value)}</span>,
    },
    {
      title: "发起时间",
      dataIndex: "createdAt",
      render: (value: string) => <span className="mono">{formatShortDateTime(value)}</span>,
    },
    {
      title: "操作",
      key: "action",
      width: 110,
      render: (_, batch) => {
        const href =
          batch.status === "reviewing"
            ? `/review?batchId=${batch.id}`
            : batch.status === "updating_rules" || batch.status === "completed"
              ? `/categories/${batch.categoryId}`
              : `/batches/${batch.id}`;
        return (
          <Link href={href}>
            {batch.status === "reviewing"
              ? "继续审核"
              : batch.status === "generation_failed" || batch.status === "rules_failed"
                ? "查看失败"
                : batch.status === "updating_rules" || batch.status === "completed"
                  ? "查看规则"
                  : "查看进度"}
          </Link>
        );
      },
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="工作台"
        description="按分类监控从生成、过滤到人工裁决的任务生产进度。"
        extra={
          <>
            <Button icon={<RocketOutlined />} href="/batches">
              发起批次
            </Button>
            <Button type="primary" href="/review">
              进入审核
            </Button>
          </>
        }
      />

      <Alert
        type={nextAction.type}
        showIcon
        title={nextAction.message}
        description={nextAction.description}
        action={
          <Link href={nextAction.href}>
            <Button type={nextAction.type === "warning" ? "primary" : "default"} size="small">
              {nextAction.cta} <RightOutlined />
            </Button>
          </Link>
        }
      />

      <Row gutter={[16, 16]}>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic
              title="待人工审核"
              value={reviewTasks.length}
              prefix={<TeamOutlined style={{ color: "#1677ff" }} />}
              suffix="条"
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {reviewTasks.length > 0
                ? `${categoryName(reviewTasks[0].categoryId)} · 最近 100 条`
                : "当前没有待审任务"}
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic
              title="待审计样本"
              value={audits.length}
              prefix={<AuditOutlined style={{ color: "#faad14" }} />}
              suffix="条"
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              机器舍弃 · 待标注
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic
              title="已通过任务"
              value={data.approved.items.length}
              prefix={<CheckCircleOutlined style={{ color: "#52c41a" }} />}
              suffix="条"
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              最近 100 条 · 下游可用
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic
              title="活跃物料"
              value={materials.length}
              prefix={<ExperimentOutlined style={{ color: "#722ed1" }} />}
              suffix="项"
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              目录中可检索 · 最近 100 项
            </Typography.Text>
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={10}>
          <Card
            title="当前批次漏斗"
            extra={
              activeBatch ? (
                <Link href={`/batches/${activeBatch.id}`} className="mono">
                  {shortId(activeBatch.id)} <RightOutlined />
                </Link>
              ) : null
            }
            style={{ height: "100%" }}
          >
            {activeBatch ? (
              <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                <Flex justify="space-between" align="center">
                  <Typography.Text type="secondary">
                    {categoryName(activeBatch.categoryId)} · 目标 {formatNumber(activeBatch.requestedCount)} 槽位
                  </Typography.Text>
                  <BatchStatusTag status={activeBatch.status} />
                </Flex>
                {[
                  { label: "生成合格", value: activeBatch.progress.generatedCount },
                  { label: "末端过滤通过", value: activeBatch.progress.filterPassedCount },
                  { label: "待审核", value: activeBatch.progress.pendingReviewCount },
                  {
                    label: "人审通过 / 拒绝",
                    value: activeBatch.progress.reviewApprovedCount + activeBatch.progress.humanRejectedCount,
                  },
                ].map((row) => (
                  <div key={row.label}>
                    <Flex justify="space-between" style={{ marginBottom: 4 }}>
                      <Typography.Text type="secondary">{row.label}</Typography.Text>
                      <span className="mono">{formatNumber(row.value)}</span>
                    </Flex>
                    <Progress
                      percent={Math.min(
                        100,
                        Math.round((row.value / Math.max(activeBatch.requestedCount, 1)) * 100),
                      )}
                      showInfo={false}
                      size="small"
                    />
                  </div>
                ))}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  无效槽位 {formatNumber(activeBatch.progress.invalidCount)} · 机器舍弃{" "}
                  {formatNumber(activeBatch.progress.machineDiscardedCount)} · 人审通过率{" "}
                  {formatPercent(activeBatch.progress.reviewApprovalRate)}
                </Typography.Text>
              </Space>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="发起第一个批次后，这里展示生成、过滤与人审漏斗"
              />
            )}
          </Card>
        </Col>
        <Col xs={24} xl={14}>
          <Card
            title="任务吞吐趋势"
            extra={
              <Segmented
                size="small"
                value={range}
                onChange={(value) => setRange(value as 7 | 14)}
                options={[
                  { label: "近 7 日", value: 7 },
                  { label: "近 14 日", value: 14 },
                ]}
              />
            }
            style={{ height: "100%" }}
          >
            <Space size={16} style={{ marginBottom: 4 }}>
              <Space size={6}>
                <span style={{ width: 14, borderTop: "2px solid #1677ff", display: "inline-block" }} />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  已通过
                </Typography.Text>
              </Space>
              <Space size={6}>
                <span
                  style={{ width: 14, borderTop: "2px dashed #faad14", display: "inline-block" }}
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  人工拒绝
                </Typography.Text>
              </Space>
            </Space>
            <div style={{ color: "rgba(128,128,128,0.9)" }}>
              <TrendChart points={trend} />
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              按最近 100 条任务的创建日统计，单位 条 / 日。
            </Typography.Text>
          </Card>
        </Col>
      </Row>

      <Card
        title="最近批次"
        extra={
          <Space>
            <Button size="small" icon={<ThunderboltOutlined />} onClick={() => message.info("可在「任务生成」页发起批次")}>
              发起批次
            </Button>
            <Link href="/batches">查看全部</Link>
          </Space>
        }
        styles={{ body: { padding: 0 } }}
      >
        <Table<Batch>
          rowKey="id"
          size="middle"
          columns={batchColumns}
          dataSource={batches.slice(0, 8)}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有批次" /> }}
        />
      </Card>

      <Flex justify="space-between">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          批次快照 · <span className="mono">{batches[0] ? formatShortDateTime(batches[0].createdAt) : "—"}</span>
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {categories.length} 个分类 ·{" "}
          {categories.filter((category) => category.activeBatchId !== null).length} 个运行中
        </Typography.Text>
      </Flex>
    </PageStack>
  );
}

function BuyerDashboard() {
  const load = useCallback(async (signal: AbortSignal) => {
    const [all, used, unpurchased] = await Promise.all([
      api.materials.list({ limit: 100 }, signal),
      api.materials.list({ usedByApprovedOnly: true, limit: 100 }, signal),
      api.materials.list({ usedByApprovedOnly: true, purchaseStatus: "unpurchased", limit: 100 }, signal),
    ]);
    return { all, used, unpurchased };
  }, []);

  const { data, error, loading, reload } = useAsync(load, []);

  if (loading && !data) return <PageLoading label="正在加载采购概览…" />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return null;

  const zeroStock = data.used.items.filter(
    (material) => material.purchaseStatus === "purchased" && material.availableQuantity === 0,
  );
  const toBuy = [...data.unpurchased.items].sort(
    (a, b) => b.approvedTaskCount - a.approvedTaskCount,
  );

  const columns: ColumnsType<MaterialListItem> = [
    {
      title: "物料 / 别名",
      dataIndex: "name",
      render: (_, material) => (
        <div>
          <Link href="/materials/purchasing">{material.name}</Link>
          <div style={{ color: "rgba(128,128,128,1)", fontSize: 12 }}>
            {material.aliases.length > 0 ? material.aliases.join("、") : "无别名"}
          </div>
        </div>
      ),
    },
    {
      title: "采购状态",
      dataIndex: "purchaseStatus",
      render: (status: MaterialListItem["purchaseStatus"]) => (
        <Tag color={status === "purchased" ? "success" : "warning"}>
          {status === "purchased" ? "已采购" : "未采购"}
        </Tag>
      ),
    },
    {
      title: "可用量",
      dataIndex: "availableQuantity",
      align: "right",
      render: (value: number) => <span className="mono">{value}</span>,
    },
    {
      title: "已通过使用数",
      dataIndex: "approvedTaskCount",
      align: "right",
      render: (value: number) => <span className="mono">{formatNumber(value)}</span>,
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="采购概览"
        description="只统计被已通过任务引用的物料；被拒任务带出的新物料不进入采购清单。"
        extra={
          <Button type="primary" href="/materials/purchasing" icon={<ShoppingCartOutlined />}>
            打开采购视图
          </Button>
        }
      />

      <Alert
        type="warning"
        showIcon
        title="下一步 · 补齐采购"
        description={
          toBuy.length > 0
            ? `有 ${toBuy.length} 项被已通过任务使用但尚未采购，最高「${toBuy[0].name}」${toBuy[0].approvedTaskCount} 次。`
            : "当前采购清单没有缺口；已采购物料可以暂时零库存。"
        }
        action={
          <Button size="small" href="/materials/purchasing?purchaseStatus=unpurchased">
            查看未采购
          </Button>
        }
      />

      <Row gutter={[16, 16]}>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic title="活跃物料" value={data.all.items.length} suffix="项" />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              不含已合并 · 最近 100 项
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic title="已通过任务用到" value={data.used.items.length} suffix="项" />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              采购清单范围
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic
              title="未采购"
              value={toBuy.length}
              suffix="项"
              styles={{ content: { color: "#faad14" } }}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              已通过任务已使用
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} xl={6}>
          <Card>
            <Statistic title="已采购 · 零库存" value={zeroStock.length} suffix="项" />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              需要补货
            </Typography.Text>
          </Card>
        </Col>
      </Row>

      <Card title="待采购清单" extra="按已通过任务使用数排序" styles={{ body: { padding: 0 } }}>
        <Table<MaterialListItem>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={toBuy}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的物料" /> }}
        />
      </Card>

      <Card title="已采购但零库存" extra="采购状态与可用数量分别维护" styles={{ body: { padding: 0 } }}>
        <Table<MaterialListItem>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={zeroStock}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有零库存物料" /> }}
        />
      </Card>

      <Flex justify="space-between">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          数据来自 /materials?usedByApprovedOnly=true
        </Typography.Text>
        <Button size="small" onClick={reload} loading={loading}>
          刷新
        </Button>
      </Flex>
    </PageStack>
  );
}

export default function DashboardPage() {
  const { user } = useSession();
  useDocumentTitle("工作台");
  if (!user) return null;
  return user.role === "material_purchasing" ? <BuyerDashboard /> : <OpsDashboard />;
}

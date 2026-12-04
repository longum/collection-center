"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { BatchStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { useAsync, useDocumentTitle } from "@/lib/client/hooks";
import {
  BATCH_STATUS_LABELS,
  RUN_STATE_LABELS,
  formatNumber,
  formatPercent,
  formatShortDateTime,
  shortId,
} from "@/lib/client/labels";
import type {
  Batch,
  Category,
  MaterialListItem,
  TaskSummary,
} from "@/lib/client/types";

/* ------------------------------------------------------------------ */
/* 真实数据聚合：按天统计任务创建量                                     */
/* ------------------------------------------------------------------ */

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
    return (
      <div className="empty-cell">
        当前筛选范围内没有按日聚合的任务记录。趋势接口尚未提供，这里只展示从任务列表真实聚合出的数据。
      </div>
    );
  }
  const rawMax = Math.max(4, ...points.map((point) => Math.max(point.approved, point.rejected)));
  const step = Math.max(1, Math.ceil(rawMax / 4));
  const max = step * 4;
  const width = 484;
  const height = 135;
  const left = 38;
  const right = 477;
  const top = 16;
  const bottom = 115;
  const stepX = points.length > 1 ? (right - left) / (points.length - 1) : 0;
  const y = (value: number) => top + (1 - value / max) * (bottom - top);
  const x = (index: number) => left + stepX * index;
  const line = (key: "approved" | "rejected") =>
    points.map((point, index) => `${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ");
  const gridValues = [4, 3, 2, 1, 0];
  const labels = [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="134" role="img" aria-label="按天统计已通过和人工拒绝任务数量" style={{ display: "block" }}>
      {gridValues.map((ratio) => {
        const value = ratio * step;
        const yPos = top + (1 - ratio / 4) * (bottom - top);
        return (
          <g key={ratio}>
            <text x="0" y={yPos + 3} fill="var(--muted)" fontSize="9" fontFamily="var(--font-mono)">
              {value}
            </text>
            <path d={`M${left} ${yPos}H${right}`} stroke="var(--line)" strokeWidth="1" />
          </g>
        );
      })}
      <polyline points={line("approved")} fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinejoin="round" />
      <polyline points={line("rejected")} fill="none" stroke="var(--warn)" strokeWidth="1.5" strokeDasharray="4 4" strokeLinejoin="round" />
      {points.map((point, index) => (
        <circle key={`a-${point.label}`} cx={x(index)} cy={y(point.approved)} r="2.8" fill="var(--panel)" stroke="var(--accent)" strokeWidth="1.6" />
      ))}
      {labels.map((index, position) => (
        <text
          key={`l-${index}`}
          x={x(index)}
          y="131"
          fill="var(--muted)"
          fontSize="9"
          fontFamily="var(--font-mono)"
          textAnchor={position === 0 ? "start" : position === labels.length - 1 ? "end" : "middle"}
        >
          {points[index]?.label}
        </text>
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* 漏斗                                                                 */
/* ------------------------------------------------------------------ */

function BatchFunnelBlock({
  batch,
  categoryName,
}: {
  batch: Batch;
  categoryName: string;
}) {
  const progress = batch.progress;
  const max = Math.max(batch.requestedCount, progress.generatedCount, 1);
  const rows = [
    { label: "目标槽位", value: batch.requestedCount, tone: "neutral" },
    { label: "生成合格", value: progress.generatedCount, tone: "accent" },
    { label: "末端过滤通过", value: progress.filterPassedCount, tone: "accent" },
    { label: "待审核", value: progress.pendingReviewCount, tone: "warn" },
    { label: "人审通过 / 拒绝", value: progress.reviewApprovedCount + progress.humanRejectedCount, tone: "success" },
  ];

  return (
    <Card
      title="当前批次漏斗"
      bodyClassName="tight"
      actions={
        <Link href={`/batches/${batch.id}`} className="mono" style={{ fontWeight: 650 }}>
          {shortId(batch.id)} →
        </Link>
      }
    >
      <div className="funnel" style={{ padding: "6px 2px" }}>
        {rows.map((row) => (
          <div key={row.label} className="funnel-row">
            <span className="funnel-label">{row.label}</span>
            <div className="funnel-bar-track">
              <div
                className={`funnel-bar ${row.tone}`}
                style={{ width: `${Math.min(100, (row.value / max) * 100)}%` }}
              />
            </div>
            <span className="funnel-value">
              {row.label === "人审通过 / 拒绝"
                ? `${formatNumber(progress.reviewApprovedCount)} / ${formatNumber(progress.humanRejectedCount)}`
                : formatNumber(row.value)}
            </span>
          </div>
        ))}
      </div>
      <div className="panel-foot" style={{ margin: "6px -10px -10px", borderRadius: 0 }}>
        无效槽位 {formatNumber(progress.invalidCount)} · 机器舍弃 {formatNumber(progress.machineDiscardedCount)} · 人审通过率{" "}
        {formatPercent(progress.reviewApprovalRate)} · {categoryName}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* 运营工作台                                                           */
/* ------------------------------------------------------------------ */

function OpsDashboard() {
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

  if (loading && !data) return <LoadingState label="正在加载工作台…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const categories = data.categories.items;
  const batches = data.batches.items;
  const reviewTasks = data.review.items;
  const audits = data.audits.items;
  const materials = data.materials.items;

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const activeBatch =
    batches.find((batch) => batch.status === "reviewing") ??
    batches.find((batch) => batch.status === "generating") ??
    batches.find((batch) => batch.status === "generation_failed") ??
    batches[0] ??
    null;

  const attention =
    batches.find((batch) => batch.status === "reviewing") ??
    batches.find((batch) => batch.status === "generation_failed" || batch.status === "rules_failed") ??
    batches.find((batch) => batch.status === "generating") ??
    batches.find((batch) => batch.status === "updating_rules") ??
    null;

  const trend = buildTrend(range, data.approved.items, data.rejected.items);

  const nextAction = (() => {
    if (attention?.status === "reviewing") {
      return {
        tone: "warn" as const,
        kicker: "下一步 · 解除分类锁",
        title: `完成${categoryName(attention.categoryId)}批次的剩余审核`,
        detail: `${shortId(attention.id)} · 待审 ${formatNumber(attention.progress.pendingReviewCount)} 条 · 提交后自动更新否定规则`,
        cta: "继续审核",
        href: `/review?batchId=${attention.id}`,
      };
    }
    if (attention?.status === "generation_failed" || attention?.status === "rules_failed") {
      return {
        tone: "warn" as const,
        kicker: "下一步 · 恢复批次",
        title: `重试${categoryName(attention.categoryId)}的失败批次`,
        detail: `${shortId(attention.id)} · ${attention.error?.code ?? "BATCH_FAILED"} · 从已提交检查点继续`,
        cta: "查看失败",
        href: `/batches/${attention.id}`,
      };
    }
    if (attention?.status === "generating") {
      return {
        tone: "info" as const,
        kicker: "下一步 · 跟踪生成",
        title: `等待${categoryName(attention.categoryId)}批次生成完成`,
        detail: `${shortId(attention.id)} · 已生成 ${formatNumber(attention.progress.generatedCount)} / ${formatNumber(attention.requestedCount)}`,
        cta: "查看进度",
        href: `/batches/${attention.id}`,
      };
    }
    if (attention?.status === "updating_rules") {
      return {
        tone: "info" as const,
        kicker: "下一步 · 等待规则生效",
        title: `规则 Agent 正在更新${categoryName(attention.categoryId)}的否定规则`,
        detail: `${shortId(attention.id)} · 新版生效后分类自动解锁`,
        cta: "查看规则",
        href: `/categories/${attention.categoryId}`,
      };
    }
    return {
      tone: "info" as const,
      kicker: "下一步 · 发起生产",
      title: "所有分类当前空闲，可以发起新批次",
      detail:
        categories.length > 0
          ? `${categories.filter((category) => category.enabled).length} 个启用分类 · 选择空闲分类并固定最新规则`
          : "还没有分类，先创建分类与规则",
      cta: categories.length > 0 ? "发起批次" : "新增分类",
      href: categories.length > 0 ? "/batches" : "/categories/new",
    };
  })();

  const latestSnapshot = batches[0]?.createdAt ? formatShortDateTime(batches[0].createdAt) : "—";

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="运营 / 总览"
        title="工作台"
        description="按分类监控从生成、过滤到人工裁决的任务生产进度。"
        actions={
          <>
            <Link href="/batches" className="btn btn-lg">
              <span aria-hidden="true">＋</span> 发起批次
            </Link>
            <Link href="/review" className="btn btn-lg btn-primary">
              进入审核
            </Link>
          </>
        }
      />

      <section className="panel panel-accent" style={{ borderTopColor: nextAction.tone === "warn" ? "var(--warn)" : "var(--accent)" }}>
        <div className="row-between" style={{ padding: "11px 15px", gap: 16 }}>
          <div className="row" style={{ gap: 12, alignItems: "center" }}>
            <div
              style={{
                display: "grid",
                placeItems: "center",
                width: 40,
                height: 40,
                borderRadius: 4,
                color: nextAction.tone === "warn" ? "var(--warn)" : "var(--accent)",
                background: nextAction.tone === "warn" ? "var(--warn-soft)" : "var(--accent-soft)",
              }}
            >
              <span style={{ fontSize: 18 }} aria-hidden="true">→</span>
            </div>
            <div>
              <div style={{ color: nextAction.tone === "warn" ? "var(--warn)" : "var(--accent)", fontSize: 11, fontWeight: 750 }}>
                {nextAction.kicker}
              </div>
              <strong style={{ fontSize: 16 }}>{nextAction.title}</strong>
              <div className="muted" style={{ fontSize: 11 }}>
                <span className="mono">{nextAction.detail}</span>
              </div>
            </div>
          </div>
          <Link href={nextAction.href} className="btn btn-lg btn-primary">
            {nextAction.cta} →
          </Link>
        </div>
      </section>

      <div className="metric-grid">
        <div className="metric-cell">
          <div className="metric-label">待人工审核</div>
          <div className="metric-value accent">{formatNumber(reviewTasks.length)}</div>
          <div className="metric-hint">
            {reviewTasks.length > 0
              ? `${categoryName(reviewTasks[0].categoryId)} · 最近 100 条`
              : "当前没有待审任务"}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">待审计样本</div>
          <div className="metric-value warn">{formatNumber(audits.length)}</div>
          <div className="metric-hint">机器舍弃 · 待标注</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">已通过任务</div>
          <div className="metric-value">{formatNumber(data.approved.items.length)}</div>
          <div className="metric-hint">最近 100 条 · 下游可用</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">活跃物料</div>
          <div className="metric-value">{formatNumber(materials.length)}</div>
          <div className="metric-hint">目录中可检索 · 最近 100 项</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,.88fr) minmax(0,1.12fr)", gap: 14 }}>
        {activeBatch ? (
          <BatchFunnelBlock batch={activeBatch} categoryName={categoryName(activeBatch.categoryId)} />
        ) : (
          <Card title="当前批次漏斗" sub="还没有批次">
            <div className="empty-cell">发起第一个批次后，这里展示生成、过滤与人审漏斗。</div>
          </Card>
        )}

        <Card
          title="任务吞吐趋势"
          actions={
            <Button size="sm" icon="chevronDown" onClick={() => setRange(range === 7 ? 14 : 7)}>
              近 {range} 日
            </Button>
          }
        >
          <div className="row-wrap" style={{ gap: 5, marginBottom: 4 }}>
            <span style={{ width: 14, borderTop: "2px solid var(--accent)" }} />
            <span className="muted" style={{ fontSize: 11 }}>已通过</span>
            <span style={{ width: 14, marginLeft: 9, borderTop: "2px dashed var(--warn)" }} />
            <span className="muted" style={{ fontSize: 11 }}>人工拒绝</span>
            <span className="grow" />
            <span className="muted" style={{ fontSize: 11 }}>单位 · 条 / 日</span>
          </div>
          <TrendChart points={trend} />
          <div className="muted" style={{ fontSize: 10, marginTop: 4 }}>
            数据来源：任务库最近 100 条记录按创建日聚合；接口未提供全量时间序列。
          </div>
        </Card>
      </div>

      <Card
        title="最近批次"
        bodyClassName="flush"
        actions={<Link href="/batches">查看批次 →</Link>}
      >
        {batches.length === 0 ? (
          <div className="empty-cell">还没有批次</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>批次</th>
                  <th>分类</th>
                  <th>运行状态</th>
                  <th className="col-num">目标槽位</th>
                  <th>规则版本</th>
                  <th>发起时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {batches.slice(0, 8).map((batch) => {
                  const lockedRun =
                    batch.status === "reviewing" ||
                    batch.status === "generating" ||
                    batch.status === "updating_rules";
                  const href =
                    batch.status === "reviewing"
                      ? `/review?batchId=${batch.id}`
                      : batch.status === "updating_rules" || batch.status === "completed"
                        ? `/categories/${batch.categoryId}`
                        : `/batches/${batch.id}`;
                  return (
                    <tr key={batch.id}>
                      <td>
                        <Link href={`/batches/${batch.id}`} className="mono" style={{ fontWeight: 650 }}>
                          {shortId(batch.id)}
                        </Link>
                      </td>
                      <td>{categoryName(batch.categoryId)}</td>
                      <td>
                        <BatchStatusBadge status={batch.status} />
                        {lockedRun ? (
                          <span className="muted" style={{ fontSize: 10, marginLeft: 6 }}>已锁定</span>
                        ) : null}
                      </td>
                      <td className="col-num"><span className="tabular">{formatNumber(batch.requestedCount)}</span></td>
                      <td>
                        <span className="mono" title={batch.ruleVersionId ?? undefined}>
                          {categories.find((category) => category.id === batch.categoryId)
                            ? `v${String(
                                categories.find((category) => category.id === batch.categoryId)!
                                  .activeRuleVersion,
                              ).padStart(2, "0")}`
                            : "—"}
                        </span>
                      </td>
                      <td><span className="mono">{formatShortDateTime(batch.createdAt)}</span></td>
                      <td>
                        <Link href={href}>
                          {batch.status === "generation_failed" || batch.status === "rules_failed"
                            ? "查看失败"
                            : batch.status === "reviewing"
                              ? "继续审核"
                              : batch.status === "updating_rules" || batch.status === "completed"
                                ? "查看规则"
                                : "查看进度"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="row-between">
        <span className="muted" style={{ fontSize: 11 }}>
          批次快照 · <span className="mono">{latestSnapshot}</span>
        </span>
        <span className="muted" style={{ fontSize: 11 }}>
          {categories.length} 个分类 · {categories.filter((category) => category.activeBatchId !== null).length} 个运行中
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 采购工作台                                                           */
/* ------------------------------------------------------------------ */

function BuyerDashboard() {
  const load = useCallback(async (signal: AbortSignal) => {
    const [all, used, unpurchased] = await Promise.all([
      api.materials.list({ limit: 100 }, signal),
      api.materials.list({ usedByApprovedOnly: true, limit: 100 }, signal),
      api.materials.list(
        { usedByApprovedOnly: true, purchaseStatus: "unpurchased", limit: 100 },
        signal,
      ),
    ]);
    return { all, used, unpurchased };
  }, []);

  const { data, error, loading, reload } = useAsync(load, []);

  if (loading && !data) return <LoadingState label="正在加载采购概览…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const zeroStock = data.used.items.filter(
    (material) => material.purchaseStatus === "purchased" && material.availableQuantity === 0,
  );
  const toBuy = [...data.unpurchased.items].sort(
    (a, b) => b.approvedTaskCount - a.approvedTaskCount,
  );

  const columns = (rows: MaterialListItem[]) =>
    rows.length === 0 ? (
      <div className="empty-cell">没有符合条件的物料</div>
    ) : (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>物料 / 别名</th>
              <th>采购状态</th>
              <th className="col-num">可用量</th>
              <th className="col-num">已通过使用数</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((material) => (
              <tr key={material.id}>
                <td>
                  <Link href="/materials/purchasing" className="cell-primary">{material.name}</Link>
                  <div className="cell-sub">{material.aliases.length > 0 ? material.aliases.join("、") : "无别名"}</div>
                </td>
                <td>
                  <span className={`badge ${material.purchaseStatus === "purchased" ? "success" : "warn"}`}>
                    {material.purchaseStatus === "purchased" ? "已采购" : "未采购"}
                  </span>
                </td>
                <td className="col-num"><span className="mono">{material.availableQuantity}</span></td>
                <td className="col-num"><span className="mono">{formatNumber(material.approvedTaskCount)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="采购 / 总览"
        title="采购概览"
        description="只统计被已通过任务引用的物料；被拒任务带出的新物料不进入采购清单。"
        actions={
          <Link href="/materials/purchasing" className="btn btn-lg btn-primary">
            打开采购视图
          </Link>
        }
      />

      <section className="panel panel-accent">
        <div className="row-between" style={{ padding: "11px 15px", gap: 16 }}>
          <div className="row" style={{ gap: 12 }}>
            <div
              style={{
                display: "grid",
                placeItems: "center",
                width: 40,
                height: 40,
                borderRadius: 4,
                color: "var(--warn)",
                background: "var(--warn-soft)",
              }}
            >
              <span style={{ fontSize: 18 }} aria-hidden="true">→</span>
            </div>
            <div>
              <div style={{ color: "var(--warn)", fontSize: 11, fontWeight: 750 }}>下一步 · 补齐采购</div>
              <strong style={{ fontSize: 16 }}>
                {toBuy.length > 0 ? `有 ${toBuy.length} 项被已通过任务使用但尚未采购` : "当前采购清单没有缺口"}
              </strong>
              <div className="muted" style={{ fontSize: 11 }}>
                {toBuy.length > 0
                  ? `按已通过任务使用数排序 · 最高 ${toBuy[0].name} · ${toBuy[0].approvedTaskCount} 次`
                  : "已采购物料可以暂时零库存，采购状态与数量分别维护"}
              </div>
            </div>
          </div>
          <Link href="/materials/purchasing?purchaseStatus=unpurchased" className="btn btn-lg btn-primary">
            查看未采购
          </Link>
        </div>
      </section>

      <div className="metric-grid">
        <div className="metric-cell">
          <div className="metric-label">活跃物料</div>
          <div className="metric-value">{formatNumber(data.all.items.length)}</div>
          <div className="metric-hint">不含已合并 · 最近 100 项</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">已通过任务用到</div>
          <div className="metric-value">{formatNumber(data.used.items.length)}</div>
          <div className="metric-hint">采购清单范围</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">未采购</div>
          <div className="metric-value warn">{formatNumber(toBuy.length)}</div>
          <div className="metric-hint">已通过任务已使用</div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">已采购 · 零库存</div>
          <div className="metric-value">{formatNumber(zeroStock.length)}</div>
          <div className="metric-hint">需要补货</div>
        </div>
      </div>

      <Card title="待采购清单" sub="按已通过任务使用数排序" bodyClassName="flush">
        {columns(toBuy)}
      </Card>

      <Card title="已采购但零库存" sub="采购状态与可用数量分别维护" bodyClassName="flush">
        {columns(zeroStock)}
      </Card>

      <div className="row-between">
        <span className="muted" style={{ fontSize: 11 }}>数据来自 /materials?usedByApprovedOnly=true</span>
        <Button size="sm" icon="refresh" onClick={reload} loading={loading}>
          刷新
        </Button>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useSession();
  useDocumentTitle("工作台");
  if (!user) return null;
  return user.role === "material_purchasing" ? <BuyerDashboard /> : <OpsDashboard />;
}

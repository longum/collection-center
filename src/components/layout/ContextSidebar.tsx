"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/auth";
import { useAsync } from "@/lib/client/hooks";
import {
  BATCH_STATUS_LABELS,
  RUN_STATE_LABELS,
  shortId,
} from "@/lib/client/labels";
import type { AuditSummary, Batch, Category, MaterialListItem, TaskSummary } from "@/lib/client/types";
import styles from "./shell.module.css";

type Section = "dashboard" | "categories" | "batches" | "review" | "tasks" | "audit" | "materials";

function sectionOf(pathname: string): Section {
  if (pathname === "/") return "dashboard";
  if (pathname.startsWith("/categories") || pathname.startsWith("/rules")) return "categories";
  if (pathname.startsWith("/batches")) return "batches";
  if (pathname.startsWith("/review")) return "review";
  if (pathname.startsWith("/tasks")) return "tasks";
  if (pathname.startsWith("/audit")) return "audit";
  if (pathname.startsWith("/materials")) return "materials";
  return "dashboard";
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SideGroup({ label, extra }: { label: string; extra?: string }) {
  return (
    <div className={styles.sideGroupLabel}>
      <span>{label}</span>
      {extra ? <span className={styles.sideGroupExtra}>{extra}</span> : null}
    </div>
  );
}

function SideLink({
  href,
  title,
  children,
  active,
}: {
  href: string;
  title?: string;
  children: React.ReactNode;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      title={title}
      className={`${styles.sideItem}${active ? ` ${styles.sideItemActive}` : ""}`}
    >
      {children}
    </Link>
  );
}

function CategoryLinks({ categories, pathname }: { categories: Category[]; pathname: string }) {
  return (
    <>
      {categories.map((category) => (
        <SideLink
          key={category.id}
          href={`/categories/${category.id}`}
          active={pathname === `/categories/${category.id}`}
        >
          <strong>{category.name}</strong>
          <span>
            {category.activeBatchId
              ? `${shortId(category.activeBatchId)} · ${RUN_STATE_LABELS[category.runState]}`
              : `${RUN_STATE_LABELS[category.runState]} · v${category.activeRuleVersion}`}
          </span>
        </SideLink>
      ))}
    </>
  );
}

export function ContextSidebar({ pathname }: { pathname: string }) {
  const section = sectionOf(pathname);
  const { user } = useSession();
  const isBuyer = user?.role === "material_purchasing";
  const [query, setQuery] = useState("");

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
    {
      enabled:
        section === "dashboard" ||
        section === "categories" ||
        section === "batches" ||
        section === "review",
    },
  );
  const batchesState = useAsync(
    useCallback((signal: AbortSignal) => api.batches.list({ limit: 30 }, signal), []),
    [],
    { enabled: section === "dashboard" || section === "batches" },
  );
  const reviewState = useAsync(
    useCallback((signal: AbortSignal) => api.review.listTasks({ limit: 100 }, signal), []),
    [],
    { enabled: section === "dashboard" || section === "review" },
  );
  const pendingAuditState = useAsync(
    useCallback((signal: AbortSignal) => api.audit.list({ label: "pending", limit: 100 }, signal), []),
    [],
    { enabled: section === "dashboard" || section === "audit" || section === "tasks" },
  );
  const auditCorrectState = useAsync(
    useCallback(
      (signal: AbortSignal) => api.audit.list({ label: "correct_discard", limit: 30 }, signal),
      [],
    ),
    [],
    { enabled: section === "audit" },
  );
  const auditFalseState = useAsync(
    useCallback(
      (signal: AbortSignal) => api.audit.list({ label: "false_positive", limit: 30 }, signal),
      [],
    ),
    [],
    { enabled: section === "audit" },
  );
  const approvedState = useAsync(
    useCallback((signal: AbortSignal) => api.tasks.list("approved", { limit: 100 }, signal), []),
    [],
    { enabled: section === "tasks" },
  );
  const rejectedState = useAsync(
    useCallback(
      (signal: AbortSignal) => api.tasks.list("human-rejected", { limit: 100 }, signal),
      [],
    ),
    [],
    { enabled: section === "tasks" },
  );
  const discardedState = useAsync(
    useCallback(
      (signal: AbortSignal) => api.tasks.list("machine-discarded", { limit: 100 }, signal),
      [],
    ),
    [],
    { enabled: section === "tasks" },
  );
  const materialsState = useAsync(
    useCallback((signal: AbortSignal) => api.materials.list({ limit: 100 }, signal), []),
    [],
    { enabled: section === "materials" || (section === "dashboard" && isBuyer) },
  );
  const usedMaterialsState = useAsync(
    useCallback(
      (signal: AbortSignal) => api.materials.list({ usedByApprovedOnly: true, limit: 100 }, signal),
      [],
    ),
    [],
    { enabled: section === "materials" || (section === "dashboard" && isBuyer) },
  );

  const categories = categoriesState.data?.items ?? [];
  const batches: Batch[] = batchesState.data?.items ?? [];
  const reviewTasks: TaskSummary[] = reviewState.data?.items ?? [];
  const pendingAudits: AuditSummary[] = pendingAuditState.data?.items ?? [];
  const materials: MaterialListItem[] = materialsState.data?.items ?? [];
  const usedMaterials: MaterialListItem[] = usedMaterialsState.data?.items ?? [];

  const filteredCategories = useMemo(() => {
    const term = query.trim();
    return term ? categories.filter((category) => category.name.includes(term)) : categories;
  }, [categories, query]);

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  return (
    <div className={styles.sideInner}>
      {section === "dashboard" ? (
        isBuyer ? (
          <>
            <SideGroup label="采购工作区" extra={`${usedMaterials.length}`} />
            <SideLink href="/materials" active={isActive(pathname, "/materials")}>
              <strong>物料目录</strong>
              <span>{materials.length} 项近期活跃物料</span>
            </SideLink>
            <SideLink href="/materials/purchasing" active={isActive(pathname, "/materials/purchasing")}>
              <strong>采购清单</strong>
              <span>{usedMaterials.length} 项 · 仅已通过任务使用</span>
            </SideLink>
            <SideLink href="/materials/purchasing?purchaseStatus=unpurchased" active={false}>
              <strong>未采购</strong>
              <span>已通过任务已使用 · 优先补采</span>
            </SideLink>
            <div className={styles.sideDivider} />
            <SideGroup label="采购状态" />
            <div className={styles.sideStat}>
              <span>已通过任务用到</span>
              <strong>{usedMaterials.length}</strong>
            </div>
            <div className={styles.sideStat}>
              <span>未采购</span>
              <strong>{usedMaterials.filter((material) => material.purchaseStatus === "unpurchased").length}</strong>
            </div>
            <div className={styles.sideStat}>
              <span>已采购零库存</span>
              <strong>
                {usedMaterials.filter((material) => material.purchaseStatus === "purchased" && material.availableQuantity === 0).length}
              </strong>
            </div>
          </>
        ) : (
          <>
            <SideGroup label="分类运行" extra={`${categories.length}`} />
            <CategoryLinks categories={categories.slice(0, 8)} pathname={pathname} />
            <div className={styles.sideDivider} />
            <SideGroup label="快捷入口" />
            <SideLink href="/audit" active={isActive(pathname, "/audit")}>
              <strong>舍弃审计</strong>
              <span>{pendingAudits.length} 条样本待标注</span>
            </SideLink>
            <SideLink href="/materials/purchasing" active={isActive(pathname, "/materials/purchasing")}>
              <strong>采购清单</strong>
              <span>查看已通过任务用料</span>
            </SideLink>
            <SideLink href="/tasks/approved" active={isActive(pathname, "/tasks")}>
              <strong>已通过任务</strong>
              <span>检索与导出入库数据</span>
            </SideLink>
          </>
        )
      ) : null}

      {section === "categories" ? (
        <>
          <SideGroup label="启用分类" extra={`${categories.length}`} />
          <input
            className={styles.sideSearch}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索分类"
            aria-label="搜索分类"
          />
          <CategoryLinks categories={filteredCategories} pathname={pathname} />
          {filteredCategories.length === 0 ? (
            <span className={styles.sideEmpty}>没有匹配的分类</span>
          ) : null}
        </>
      ) : null}

      {section === "batches" ? (
        <>
          <SideGroup label="批次队列" extra={`${batches.length}`} />
          {batches.map((batch) => (
            <SideLink
              key={batch.id}
              href={`/batches/${batch.id}`}
              active={pathname === `/batches/${batch.id}`}
            >
              <strong className={styles.sideMono}>{shortId(batch.id)}</strong>
              <span>
                {categoryName(batch.categoryId)} · {BATCH_STATUS_LABELS[batch.status]}
              </span>
            </SideLink>
          ))}
          {batches.length === 0 ? <span className={styles.sideEmpty}>还没有批次</span> : null}
          <div className={styles.sideDivider} />
          <SideGroup label="生产状态" />
          <SideLink href="/categories" active={false}>
            <strong>分类锁状态</strong>
            <span>发起前确认空闲分类</span>
          </SideLink>
          <SideLink href="/review" active={false}>
            <strong>审核队列</strong>
            <span>查看待人工裁决任务</span>
          </SideLink>
        </>
      ) : null}

      {section === "review" ? (
        <>
          <SideGroup label="待审队列" extra={`${reviewTasks.length}`} />
          {reviewTasks.slice(0, 14).map((task) => (
            <SideLink
              key={task.id}
              href={`/review/${task.id}`}
              active={pathname === `/review/${task.id}`}
            >
              <strong className={styles.sideHash}>#{task.batchSeq ?? "—"}</strong>
              <strong className={styles.sideTaskName}>{task.name}</strong>
              <span>
                {task.pendingMaterialCount > 0
                  ? `待确认 ${task.pendingMaterialCount} 个物料`
                  : categoryName(task.categoryId)}
              </span>
            </SideLink>
          ))}
          {reviewTasks.length === 0 ? <span className={styles.sideEmpty}>当前没有待审任务</span> : null}
          <div className={styles.sideDivider} />
          <SideLink href="/batches" active={false}>
            <strong>批次监控</strong>
            <span>查看生成与规则更新</span>
          </SideLink>
        </>
      ) : null}

      {section === "tasks" ? (
        <>
          <SideGroup label="任务归宿" />
          <SideLink href="/tasks/approved" active={isActive(pathname, "/tasks/approved")}>
            <strong>已通过</strong>
            <span>{approvedState.data?.items.length ?? 0} 条近期 · 下游可用</span>
          </SideLink>
          <SideLink href="/tasks/human-rejected" active={isActive(pathname, "/tasks/human-rejected")}>
            <strong>人工拒绝</strong>
            <span>{rejectedState.data?.items.length ?? 0} 条近期 · 否定依据</span>
          </SideLink>
          <SideLink
            href="/tasks/machine-discarded"
            active={isActive(pathname, "/tasks/machine-discarded")}
          >
            <strong>机器舍弃</strong>
            <span>{discardedState.data?.items.length ?? 0} 条近期 · 审计样本来源</span>
          </SideLink>
          <div className={styles.sideDivider} />
          <SideGroup label="审计" />
          <SideLink href="/audit" active={isActive(pathname, "/audit")}>
            <strong>待标注样本</strong>
            <span>{pendingAudits.length} 条待复核</span>
          </SideLink>
          <SideLink href="/audit" active={false}>
            <strong>评估集导出</strong>
            <span>机器舍弃标注数据</span>
          </SideLink>
        </>
      ) : null}

      {section === "audit" ? (
        <>
          <SideGroup label="舍弃审计" />
          <SideLink href="/audit" active={pathname === "/audit"}>
            <strong>待标注样本</strong>
            <span>{pendingAudits.length} 条 · 抽样复核</span>
          </SideLink>
          <SideLink href="/tasks/machine-discarded" active={isActive(pathname, "/tasks/machine-discarded")}>
            <strong>机器舍弃库</strong>
            <span>查看全部舍弃任务</span>
          </SideLink>
          <div className={styles.sideDivider} />
          <SideGroup label="标注统计" />
          <div className={styles.sideStat}>
            <span>舍弃正确</span>
            <strong>{auditCorrectState.data?.items.length ?? 0}</strong>
          </div>
          <div className={styles.sideStat}>
            <span>误杀</span>
            <strong>{auditFalseState.data?.items.length ?? 0}</strong>
          </div>
          <div className={styles.sideStat}>
            <span>待标注</span>
            <strong>{pendingAudits.length}</strong>
          </div>
        </>
      ) : null}

      {section === "materials" ? (
        <>
          <SideGroup label="物料工作区" />
          <SideLink href="/materials" active={pathname === "/materials"}>
            <strong>物料目录</strong>
            <span>{materials.length} 项近期活跃物料</span>
          </SideLink>
          <SideLink href="/materials/purchasing" active={isActive(pathname, "/materials/purchasing")}>
            <strong>采购清单</strong>
            <span>{usedMaterials.length} 项 · 仅已通过任务使用</span>
          </SideLink>
          <div className={styles.sideDivider} />
          <SideGroup label="目录治理" />
          <SideLink href="/materials" active={false}>
            <strong>合并重复</strong>
            <span>保留规范物料 ID 与历史别名</span>
          </SideLink>
          <SideLink href="/materials?tab=pending" active={false}>
            <strong>待确认物料</strong>
            <span>审核与恢复前的核对</span>
          </SideLink>
        </>
      ) : null}
    </div>
  );
}

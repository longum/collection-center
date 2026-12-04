"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { MissedCheckTag, SourceTag, TaskStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, SearchInput, Select, TextInput } from "@/components/ui/Form";
import { NotFoundState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { saveBlob } from "@/lib/client/download";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDebouncedValue, useDocumentTitle, usePagedList } from "@/lib/client/hooks";
import {
  CHECK_TYPE_LABELS,
  LIBRARY_LABELS,
  LIBRARY_SHORT_LABELS,
  TASK_LIBRARIES,
  formatNumber,
  formatScore,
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
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [negativeReason, setNegativeReason] = useState("");
  const [checkType, setCheckType] = useState<CheckType | "">("");
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  useEffect(() => {
    if (list.items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !list.items.some((task) => task.id === selectedId)) {
      setSelectedId(list.items[0].id);
    }
  }, [list.items, selectedId]);

  const detailState = useAsync(
    useCallback(
      (signal: AbortSignal) =>
        selectedId ? api.tasks.get(library, selectedId, signal) : Promise.resolve(null),
      [library, selectedId],
    ),
    [library, selectedId],
    { enabled: Boolean(selectedId) },
  );

  const categories = categoriesState.data?.items ?? [];
  const batches = batchesState.data?.items ?? [];
  const materials = materialsState.data?.items ?? [];
  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? shortId(id);

  const runExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const result = await api.tasks.export(library, filters);
      saveBlob(result.blob, result.filename);
      toast.success(`已导出 ${result.rowCount} 行`, result.filename);
      setExportOpen(false);
    } catch (error) {
      setExportError(error);
      toast.error("导出失败", describeError(error));
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<TaskSummary>[] = [
    {
      key: "name",
      header: "任务 / ID",
      render: (task) => (
        <div>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setSelectedId(task.id);
            }}
            style={{
              padding: 0,
              border: 0,
              background: "none",
              color: "var(--accent)",
              font: "inherit",
              fontWeight: 650,
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            {task.name}
          </button>
          <div className="cell-sub mono">{shortId(task.id)}</div>
        </div>
      ),
    },
    {
      key: "category",
      header: "分类",
      render: (task) => categoryName(task.categoryId),
    },
    {
      key: "batch",
      header: "批次",
      render: (task) =>
        task.batchId ? (
          <Link href={`/batches/${task.batchId}`} className="mono" style={{ fontSize: 11 }}>
            {shortId(task.batchId)}
          </Link>
        ) : (
          <span className="muted-2">存量</span>
        ),
    },
    {
      key: "extra",
      header:
        library === "human-rejected"
          ? "否定原因"
          : library === "machine-discarded"
            ? "命中类型"
            : "批次 / 槽位",
      render: (task) => {
        if (library === "human-rejected") {
          return (
            <div className="stack-2">
              <span className="truncate" style={{ fontSize: 11, maxWidth: 220 }}>{task.negativeReason ?? "—"}</span>
              {task.missedCheck ? <MissedCheckTag checkType={task.missedCheck} /> : null}
            </div>
          );
        }
        if (library === "machine-discarded") {
          return (
            <span className="tag">
              {task.discardCheck === "duplicate"
                ? "查重命中"
                : task.discardCheck === "negative_reason"
                  ? "否定原因命中"
                  : "—"}
            </span>
          );
        }
        return (
          <span className="mono" style={{ fontSize: 11 }}>
            {task.batchId ? shortId(task.batchId) : "存量"}
            {task.batchSeq != null ? ` · #${task.batchSeq}` : ""}
          </span>
        );
      },
    },
    {
      key: "status",
      header: "状态",
      render: (task) => (
        <div className="row-wrap" style={{ gap: 4 }}>
          <TaskStatusBadge status={task.status} />
          <SourceTag source={task.source} />
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "时间",
      render: (task) => (
        <span className="mono muted" style={{ fontSize: 11 }}>{formatShortDateTime(task.createdAt)}</span>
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

  const detail = detailState.data;
  const selected = list.items.find((task) => task.id === selectedId) ?? null;
  const discardLog =
    detail?.decisionLogs.find((log) => log.outcome === "matched") ?? detail?.decisionLogs?.[0] ?? null;
  const matched = discardLog?.candidates.find((candidate) => candidate.key === discardLog.matchedCandidateKey);

  const detailTitle =
    library === "machine-discarded" ? "舍弃依据" : library === "human-rejected" ? "人工拒绝记录" : "任务详情";

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="数据 / 任务归宿"
        title="任务库"
        description="检索任务、复盘舍弃依据，按当前筛选导出结构化记录。"
        actions={
          <>
            <Button
              icon="download"
              size="lg"
              onClick={() => {
                setExportOpen(true);
                setExportError(null);
              }}
            >
              导出 NDJSON
            </Button>
            <Button icon="refresh" onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
          </>
        }
      />

      <Card bodyClassName="tight">
        <div className="stack-3">
          <div className="row-wrap" style={{ gap: 6 }}>
            {TASK_LIBRARIES.map((item) => (
              <Link
                key={item}
                href={`/tasks/${item}`}
                className={`btn${item === library ? " btn-primary" : ""}`}
                style={{ textDecoration: "none" }}
              >
                {LIBRARY_SHORT_LABELS[item]}
              </Link>
            ))}
            <span className="badge info">当前 · {LIBRARY_LABELS[library]}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) 1fr 1fr 1fr", gap: 9 }}>
            <Field label="任务名称">
              <SearchInput value={query} onChange={setQuery} placeholder="搜索任务名称" />
            </Field>
            <Field label="分类">
              <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                <option value="">全部分类</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </Select>
            </Field>
            {library === "machine-discarded" ? (
              <Field label="命中类型">
                <Select value={checkType} onChange={(event) => setCheckType(event.target.value as CheckType | "")}>
                  <option value="">全部类型</option>
                  <option value="duplicate">查重</option>
                  <option value="negative_reason">否定原因</option>
                </Select>
              </Field>
            ) : library === "human-rejected" ? (
              <Field label="否定原因">
                <SearchInput value={negativeReason} onChange={setNegativeReason} placeholder="搜索描述" />
              </Field>
            ) : (
              <Field label="物料">
                <Select value={materialId} onChange={(event) => setMaterialId(event.target.value)}>
                  <option value="">全部物料</option>
                  {materials.map((material) => (
                    <option key={material.id} value={material.id}>{material.name}</option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="批次">
              <Select value={batchId} onChange={(event) => setBatchId(event.target.value)}>
                <option value="">全部批次</option>
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {categoryName(batch.categoryId)} · {shortId(batch.id)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr auto", gap: 9, alignItems: "end" }}>
            <Field label="创建时间从">
              <TextInput type="date" value={createdFrom} onChange={(event) => setCreatedFrom(event.target.value)} />
            </Field>
            <Field label="到（含当天）">
              <TextInput type="date" value={createdTo} onChange={(event) => setCreatedTo(event.target.value)} />
            </Field>
            {library !== "approved" ? (
              <Field label="物料筛选">
                <Select value={materialId} onChange={(event) => setMaterialId(event.target.value)}>
                  <option value="">全部物料</option>
                  {materials.map((material) => (
                    <option key={material.id} value={material.id}>{material.name}</option>
                  ))}
                </Select>
              </Field>
            ) : <span />}
            {hasFilters ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQuery("");
                  setCategoryId("");
                  setBatchId("");
                  setMaterialId("");
                  setCreatedFrom("");
                  setCreatedTo("");
                  setNegativeReason("");
                  setCheckType("");
                }}
              >
                重置筛选
              </Button>
            ) : <span />}
          </div>
        </div>
      </Card>

      {exportOpen ? (
        <Card title="导出当前查询" actions={<Button size="sm" onClick={() => setExportOpen(false)}>关闭</Button>}>
          <div className="row-between">
            <span className="muted" style={{ fontSize: 11 }}>
              UTF-8 NDJSON · 归宿和筛选与列表一致 · 单次上限 30,000 条
            </span>
            <div className="row">
              {exportError ? <span className="badge danger">导出失败</span> : null}
              <Button variant="primary" loading={exporting} onClick={runExport}>
                确认导出
              </Button>
            </div>
          </div>
          {exportError ? (
            <div style={{ marginTop: 8 }}>
              <Notice tone="danger">{describeError(exportError)}</Notice>
            </div>
          ) : null}
        </Card>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 320px", gap: 14, minWidth: 0 }}>
        <Card
          title={LIBRARY_LABELS[library]}
          bodyClassName="flush"
          actions={
            <span className="muted" style={{ fontSize: 11 }}>
              已加载 {formatNumber(list.items.length)} 条 · 最近创建优先
            </span>
          }
        >
          <DataTable
            columns={columns}
            rows={list.items}
            rowKey={(task) => task.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            onRowClick={(task) => setSelectedId(task.id)}
            selectedKey={selectedId}
            dense
            empty={<div className="empty-cell">没有符合条件的任务</div>}
          />
          {!list.loading && !list.error ? (
            <Pagination
              loaded={list.items.length}
              hasMore={list.hasMore}
              loadingMore={list.loadingMore}
              onLoadMore={list.loadMore}
            />
          ) : null}
          <div className="row-between" style={{ padding: "8px 10px", borderTop: "1px solid var(--line)" }}>
            <span className="muted" style={{ fontSize: 11 }}>时间 · CST</span>
            <span className="muted" style={{ fontSize: 11 }}>点击行查看右侧依据</span>
          </div>
        </Card>

        <div className="stack-4" style={{ minWidth: 0 }}>
          {selected ? (
            <Card
              title={detailTitle}
              sub={
                <>
                  <span className="mono">{shortId(selected.id)}</span> · {categoryName(selected.categoryId)}
                </>
              }
              actions={
                <span className={`badge ${library === "machine-discarded" ? "warn" : library === "human-rejected" ? "danger" : "success"}`}>
                  {library === "machine-discarded"
                    ? selected.discardCheck === "duplicate"
                      ? "查重"
                      : selected.discardCheck === "negative_reason"
                        ? "否定原因"
                        : "舍弃"
                    : selected.status === "approved"
                      ? "已通过"
                      : "人工拒绝"}
                </span>
              }
            >
              <div className="stack-3">
                <strong style={{ fontSize: 15 }}>{selected.name}</strong>

                {library === "machine-discarded" ? (
                  detailState.loading && !detail ? (
                    <span className="muted" style={{ fontSize: 11 }}>正在读取舍弃依据…</span>
                  ) : discardLog ? (
                    <>
                      <div
                        style={{
                          padding: "10px 12px",
                          border: "1px solid var(--warn-line)",
                          borderRadius: 4,
                          background: "var(--warn-soft)",
                          color: "var(--warn)",
                          fontSize: 12,
                          lineHeight: 1.55,
                        }}
                      >
                        {discardLog.checkType === "duplicate"
                          ? "训练意图与操作对象均相同 · 命中"
                          : "同一否定原因 · 命中"}
                      </div>
                      <div className="stack-2">
                        <span className="muted" style={{ fontSize: 11 }}>命中对象 · 判定时快照</span>
                        <strong>{matched?.name ?? "同分类历史候选"}</strong>
                        <span className="muted" style={{ fontSize: 11 }}>
                          候选库 {discardLog.checkType === "negative_reason" ? "人工拒绝" : "已通过"} · 相似度{" "}
                          <span className="mono">{formatScore(matched?.score ?? 0)}</span>
                        </span>
                      </div>
                      <div className="stack-2">
                        <span className="muted" style={{ fontSize: 11 }}>模型判定依据</span>
                        <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.55 }}>
                          {matched?.judgment?.basis ?? discardLog.evidence}
                        </p>
                      </div>
                      <div className="row-wrap" style={{ gap: 5 }}>
                        <span className="tag mono">{discardLog.judgeVersion}</span>
                        <span className="tag mono">{discardLog.policyVersion}</span>
                        <span className="mono muted" style={{ fontSize: 10 }}>{discardLog.latencyMs} ms</span>
                      </div>
                      {detail?.audit ? (
                        <Link href={`/audit/${detail.audit.id}`} className="btn btn-sm">
                          复核这条舍弃
                        </Link>
                      ) : null}
                    </>
                  ) : (
                    <span className="muted" style={{ fontSize: 11 }}>
                      没有可用的判定日志（存量导入任务不经过过滤管线）。
                    </span>
                  )
                ) : null}

                {library === "approved" && detail ? (
                  <div className="stack-2">
                    <span className="muted" style={{ fontSize: 11 }}>已通过 · 可用于下游检索和导出</span>
                    <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.55 }}>
                      {detail.steps.map((step) => step.text).join(" ")}
                    </p>
                    <div className="row-wrap" style={{ gap: 4 }}>
                      {detail.materials.map((ref) => (
                        <span key={ref.refId} className="tag">{ref.inputName}</span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {library === "human-rejected" ? (
                  <div className="stack-2">
                    <span className="muted" style={{ fontSize: 11 }}>原始否定原因</span>
                    <p style={{ margin: 0, color: "var(--muted)", fontSize: 12, lineHeight: 1.55 }}>
                      {selected.negativeReason ?? "—"}
                    </p>
                    {selected.missedCheck ? <MissedCheckTag checkType={selected.missedCheck} /> : null}
                  </div>
                ) : null}

                <div className="row-between" style={{ borderTop: "1px solid var(--line)", paddingTop: 9 }}>
                  <span className="muted" style={{ fontSize: 10 }}>
                    创建 {formatShortDateTime(selected.createdAt)}
                  </span>
                  <Link href={`/tasks/${library}/${selected.id}`} className="btn btn-sm">
                    打开任务详情
                  </Link>
                </div>
              </div>
            </Card>
          ) : (
            <Card title="详情">
              <div className="empty-cell">选择左侧任一条任务查看依据。</div>
            </Card>
          )}

          <Notice tone="info">
            导出与当前筛选一致（不含分页），格式为 UTF-8 NDJSON，每行带 <code>schemaVersion: 1</code>；
            单次上限 30,000 条。空集会导出空文件。
          </Notice>

          <Card title="库说明">
            <div className="stack-2" style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.6 }}>
              <span>· 已通过任务可供下游检索与导出。</span>
              <span>· 人工拒绝库是过滤管线的否定依据。</span>
              <span>· 机器舍弃库只用于审计和恢复，不作为否定依据。</span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function TaskLibraryPage() {
  const params = useParams<{ library: string }>();
  useDocumentTitle("任务库");
  const library = params.library;

  if (!isLibrary(library)) {
    return (
      <RequireRole roles={["task_operations"]}>
        <NotFoundState
          title="404 · 任务库不存在"
          description="任务库只有已通过、人工拒绝和机器舍弃三个。"
          backHref="/tasks/approved"
          backLabel="打开已通过任务库"
        />
      </RequireRole>
    );
  }

  return (
    <RequireRole roles={["task_operations"]}>
      <LibraryContent library={library} />
    </RequireRole>
  );
}

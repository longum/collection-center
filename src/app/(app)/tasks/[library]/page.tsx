"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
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
import {
  useAsync,
  useDebouncedValue,
  useDocumentTitle,
  usePagedList,
} from "@/lib/client/hooks";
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

/** 右开区间：选中日期的次日零点。 */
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
  const [exportError, setExportError] = useState<unknown>(null);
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
    setExportError(null);
    try {
      const result = await api.tasks.export(library, filters);
      saveBlob(result.blob, result.filename);
      toast.success(`已导出 ${result.rowCount} 行`, result.filename);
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
      header: "任务",
      render: (task) => (
        <div>
          <Link href={`/tasks/${library}/${task.id}`} className="cell-primary">
            {task.name}
          </Link>
          <div className="cell-sub mono">
            {shortId(task.id)} · 修订号 {task.revision}
          </div>
        </div>
      ),
    },
    {
      key: "category",
      header: "分类",
      render: (task) => categoryName(task.categoryId),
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
      key: "extra",
      header:
        library === "human-rejected"
          ? "否定原因"
          : library === "machine-discarded"
            ? "舍弃类型"
            : "批次",
      render: (task) => {
        if (library === "human-rejected") {
          return (
            <div className="stack-2">
              <span className="text-xs">{task.negativeReason ?? "—"}</span>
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
        return task.batchId ? (
          <Link href={`/batches/${task.batchId}`} className="text-xs">
            {shortId(task.batchId)}
            {task.batchSeq != null ? ` · #${task.batchSeq}` : ""}
          </Link>
        ) : (
          <span className="muted-2">存量导入</span>
        );
      },
    },
    {
      key: "createdAt",
      header: "创建时间",
      render: (task) => (
        <span className="muted text-xs">{formatShortDateTime(task.createdAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: (task) => (
        <Link href={`/tasks/${library}/${task.id}`} className="btn btn-sm">
          详情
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
    <div className="stack-4">
      <PageHeader
        title={LIBRARY_LABELS[library]}
        description={
          library === "approved"
            ? "已通过任务可供下游检索与导出；编辑后通过和恢复误杀的任务也在这里。"
            : library === "human-rejected"
              ? "人工拒绝库是过滤管线的否定依据；可按否定原因检索。"
              : "机器舍弃库只用于审计和恢复，不作为否定依据。"
        }
        actions={
          <>
            <Button icon="refresh" onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
            <Button variant="primary" icon="download" onClick={runExport} loading={exporting}>
              导出 NDJSON
            </Button>
          </>
        }
      />

      <div className="tabs" role="tablist" aria-label="任务库">
        {TASK_LIBRARIES.map((item) => (
          <Link
            key={item}
            href={`/tasks/${item}`}
            role="tab"
            aria-selected={item === library}
            className={`tab${item === library ? " active" : ""}`}
          >
            {LIBRARY_SHORT_LABELS[item]}
          </Link>
        ))}
      </div>

      {exportError ? (
        <Notice tone="danger" title="导出失败">
          {describeError(exportError)}
          <div style={{ marginTop: 6 }}>
            <Button size="sm" icon="refresh" onClick={runExport}>
              重试导出
            </Button>
          </div>
        </Notice>
      ) : null}

      <Card bodyClassName="flush">
        <div className="filter-bar">
          <Field label="任务名称">
            <SearchInput value={query} onChange={setQuery} placeholder="名称子串" />
          </Field>
          <Field label="分类">
            <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">全部分类</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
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
          <Field label="物料">
            <Select value={materialId} onChange={(event) => setMaterialId(event.target.value)}>
              <option value="">全部物料</option>
              {materials.map((material) => (
                <option key={material.id} value={material.id}>
                  {material.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="创建时间从">
            <TextInput
              type="date"
              value={createdFrom}
              onChange={(event) => setCreatedFrom(event.target.value)}
            />
          </Field>
          <Field label="到（含当天）">
            <TextInput
              type="date"
              value={createdTo}
              onChange={(event) => setCreatedTo(event.target.value)}
            />
          </Field>
          {library === "human-rejected" ? (
            <Field label="否定原因">
              <SearchInput
                value={negativeReason}
                onChange={setNegativeReason}
                placeholder="原因子串"
              />
            </Field>
          ) : null}
          {library === "machine-discarded" ? (
            <Field label="命中类型">
              <Select value={checkType} onChange={(event) => setCheckType(event.target.value as CheckType | "")}>
                <option value="">全部</option>
                <option value="duplicate">查重命中</option>
                <option value="negative_reason">否定原因命中</option>
              </Select>
            </Field>
          ) : null}
          <div className="filter-actions">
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
            ) : null}
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(task) => task.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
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
      </Card>

      <Notice tone="info">
        导出与当前筛选一致（不含分页），格式为 UTF-8 NDJSON，每行带 <code>schemaVersion: 1</code>；
        单次上限 30,000 条，超出会返回明确错误。空集会导出空文件。
      </Notice>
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

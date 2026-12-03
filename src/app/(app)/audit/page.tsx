"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { RequireRole } from "@/components/layout/RequireRole";
import { AuditLabelBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { DataTable, Pagination, type Column } from "@/components/ui/DataTable";
import { Field, Select, TextInput } from "@/components/ui/Form";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { auditSampleFormSchema, zodFieldErrors } from "@/lib/client/forms";
import {
  useAsync,
  useDocumentTitle,
  useMutation,
  usePagedList,
} from "@/lib/client/hooks";
import { formatShortDateTime, shortId } from "@/lib/client/labels";
import { saveBlob } from "@/lib/client/download";
import type { AuditSummary, CheckType } from "@/lib/client/types";

type LabelFilter = "pending" | "correct_discard" | "false_positive";

function AuditContent() {
  const toast = useToast();
  const [label, setLabel] = useState<LabelFilter>("pending");
  const [categoryId, setCategoryId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [checkType, setCheckType] = useState<CheckType | "">("");

  const [sampleCount, setSampleCount] = useState("5");
  const [sampleCategoryId, setSampleCategoryId] = useState("");
  const [sampleBatchId, setSampleBatchId] = useState("");
  const [sampleCheckType, setSampleCheckType] = useState<CheckType | "">("");
  const [sampleErrors, setSampleErrors] = useState<Record<string, string>>({});
  const [exportError, setExportError] = useState<unknown>(null);
  const [exporting, setExporting] = useState(false);

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
  );
  const batchesState = useAsync(
    useCallback((signal: AbortSignal) => api.batches.list({ limit: 50 }, signal), []),
    [],
  );
  // 审计列表 DTO 只有 taskId，这里补一次任务库查询拿到任务名与分类
  const taskIndexState = useAsync(
    useCallback(async (signal: AbortSignal) => {
      const [discarded, approved] = await Promise.all([
        api.tasks.list("machine-discarded", { limit: 100 }, signal),
        api.tasks.list("approved", { limit: 100 }, signal),
      ]);
      const map = new Map<string, { name: string; categoryId: string; status: string }>();
      for (const task of [...discarded.items, ...approved.items]) {
        map.set(task.id, { name: task.name, categoryId: task.categoryId, status: task.status });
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

  const submitSample = () => {
    const parsed = auditSampleFormSchema.safeParse({
      count: Number(sampleCount),
      categoryId: sampleCategoryId,
      batchId: sampleBatchId,
      checkType: sampleCheckType,
    });
    if (!parsed.success) {
      setSampleErrors(zodFieldErrors(parsed.error));
      return;
    }
    setSampleErrors({});
    void sample
      .run({
        count: parsed.data.count,
        categoryId: parsed.data.categoryId || undefined,
        batchId: parsed.data.batchId || undefined,
        checkType: parsed.data.checkType === "" ? undefined : parsed.data.checkType,
      })
      .then((result) => {
        toast.success(
          `已抽样 ${result.actualCount} 条`,
          result.actualCount < result.requestedCount
            ? `申请 ${result.requestedCount} 条，可抽样的机器舍弃任务不足。`
            : "样本进入待标注队列。",
        );
        setLabel("pending");
        list.reload();
      })
      .catch((error: unknown) => {
        toast.error("抽样失败", describeError(error));
      });
  };

  const runExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const result = await api.audit.exportEvaluation();
      saveBlob(result.blob, result.filename);
      toast.success(`评估集已导出 ${result.rowCount} 行`, result.filename);
    } catch (error) {
      setExportError(error);
      toast.error("导出失败", describeError(error));
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<AuditSummary>[] = [
    {
      key: "task",
      header: "样本",
      render: (audit) => {
        const task = taskIndexState.data?.get(audit.taskId);
        return (
          <div>
            <Link href={`/audit/${audit.id}`} className="cell-primary">
              {task?.name ?? `任务 ${shortId(audit.taskId)}`}
            </Link>
            <div className="cell-sub mono">
              样本 {shortId(audit.id)} · 任务 {shortId(audit.taskId)}
            </div>
          </div>
        );
      },
    },
    {
      key: "category",
      header: "分类",
      render: (audit) => {
        const task = taskIndexState.data?.get(audit.taskId);
        return task ? categoryName(task.categoryId) : "—";
      },
    },
    {
      key: "label",
      header: "标注",
      render: (audit) => <AuditLabelBadge label={audit.label} />,
    },
    {
      key: "note",
      header: "备注",
      render: (audit) => (
        <span className="muted text-xs truncate" style={{ display: "block", maxWidth: 280 }}>
          {audit.labelNote ?? "—"}
        </span>
      ),
    },
    {
      key: "sampledAt",
      header: "抽样时间",
      render: (audit) => (
        <span className="muted text-xs">{formatShortDateTime(audit.sampledAt)}</span>
      ),
    },
    {
      key: "restored",
      header: "恢复",
      render: (audit) =>
        audit.restoredAt ? (
          <span className="badge success">已恢复 {formatShortDateTime(audit.restoredAt)}</span>
        ) : (
          <span className="muted-2">—</span>
        ),
    },
    {
      key: "actions",
      header: "操作",
      align: "right",
      render: (audit) => (
        <Link href={`/audit/${audit.id}`} className="btn btn-sm">
          {audit.label ? "查看" : "标注"}
        </Link>
      ),
    },
  ];

  return (
    <div className="stack-4">
      <PageHeader
        title="机器舍弃审计"
        description="机器舍弃量远大于到人面前的量，审计以抽样为主。标注累积成评估集，供判定模型改动前验证。"
        actions={
          <Button icon="download" onClick={runExport} loading={exporting}>
            导出评估集
          </Button>
        }
      />

      {exportError ? (
        <Notice tone="danger" title="评估集导出失败">
          {describeError(exportError)}
          <div style={{ marginTop: 6 }}>
            <Button size="sm" icon="refresh" onClick={runExport}>
              重试导出
            </Button>
          </div>
        </Notice>
      ) : null}

      <Card title="抽样" sub="从机器舍弃库中无放回随机抽样；同一任务只会抽样一次">
        <div className="stack-4">
          <div className="form-grid">
            <Field label="抽样数量" required error={sampleErrors.count} hint="1–100 条">
              <TextInput
                type="number"
                min={1}
                max={100}
                value={sampleCount}
                invalid={Boolean(sampleErrors.count)}
                onChange={(event) => setSampleCount(event.target.value)}
              />
            </Field>
            <Field label="命中类型">
              <Select
                value={sampleCheckType}
                onChange={(event) => setSampleCheckType(event.target.value as CheckType | "")}
              >
                <option value="">全部</option>
                <option value="duplicate">查重命中</option>
                <option value="negative_reason">否定原因命中</option>
              </Select>
            </Field>
            <Field label="分类">
              <Select
                value={sampleCategoryId}
                onChange={(event) => setSampleCategoryId(event.target.value)}
              >
                <option value="">全部分类</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="批次">
              <Select value={sampleBatchId} onChange={(event) => setSampleBatchId(event.target.value)}>
                <option value="">全部批次</option>
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {categoryName(batch.categoryId)} · {shortId(batch.id)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="form-actions">
            <span className="muted text-xs grow">
              可抽样的是从未被抽中的机器舍弃任务；返回数量可能小于申请数。
            </span>
            <Button variant="primary" icon="sparkle" onClick={submitSample} loading={sample.pending}>
              抽样
            </Button>
          </div>
        </div>
      </Card>

      <Card bodyClassName="flush">
        <div className="filter-bar">
          <Field label="标注状态">
            <Select value={label} onChange={(event) => setLabel(event.target.value as LabelFilter)}>
              <option value="pending">待标注</option>
              <option value="correct_discard">舍弃正确</option>
              <option value="false_positive">误杀</option>
            </Select>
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
          <Field label="命中类型">
            <Select value={checkType} onChange={(event) => setCheckType(event.target.value as CheckType | "")}>
              <option value="">全部</option>
              <option value="duplicate">查重命中</option>
              <option value="negative_reason">否定原因命中</option>
            </Select>
          </Field>
          <div className="filter-actions">
            <Button size="sm" icon="refresh" onClick={list.reload} loading={list.loading}>
              刷新
            </Button>
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(audit) => audit.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={
            <div className="empty-cell">
              {label === "pending" ? "没有待标注的样本，可以先抽样" : "没有符合条件的样本"}
            </div>
          }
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
    </div>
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

"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { CategoryRulesPanel } from "@/components/domain/CategoryRulesPanel";
import { RequireRole } from "@/components/layout/RequireRole";
import { RunStateBadge } from "@/components/ui/Badge";
import { Card, Notice, PageHeader } from "@/components/ui/Card";
import { Field, SearchInput, Select } from "@/components/ui/Form";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { api } from "@/lib/client/api";
import { useAsync, useDebouncedValue, useDocumentTitle } from "@/lib/client/hooks";

function RulesOverview() {
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const debounced = useDebouncedValue(query, 250);

  const load = useCallback(
    (signal: AbortSignal) => api.categories.list({ q: debounced || undefined, limit: 100 }, signal),
    [debounced],
  );
  const { data, error, loading, reload } = useAsync(load, [debounced]);

  const categories = useMemo(() => data?.items ?? [], [data]);
  const selected = useMemo(
    () => categories.find((category) => category.id === categoryId) ?? categories[0] ?? null,
    [categories, categoryId],
  );

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="配置 / 规则治理"
        title="规则版本"
        description="否定规则按分类维护，不在分类之间继承。规则 Agent 写入的新版本立即生效；人工修改与回滚同样产生新版本。"
        actions={
          selected ? (
            <Link href={`/categories/${selected.id}`} className="btn btn-lg">
              打开分类
            </Link>
          ) : null
        }
      />

      <Card bodyClassName="flush">
        <div className="filter-bar">
          <Field label="搜索分类">
            <SearchInput value={query} onChange={setQuery} placeholder="分类名称" />
          </Field>
          <Field label="分类">
            <Select value={selected?.id ?? ""} onChange={(event) => setCategoryId(event.target.value)}>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}（v{category.activeRuleVersion}）
                </option>
              ))}
            </Select>
          </Field>
          {selected ? (
            <div className="filter-actions">
              <RunStateBadge state={selected.runState} />
            </div>
          ) : null}
        </div>
      </Card>

      {loading && !data ? (
        <LoadingState label="正在加载分类…" />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !selected ? (
        <Card>
          <div className="empty-cell">没有匹配的分类</div>
        </Card>
      ) : (
        <>
          <Notice tone="info">
            当前分类：<strong>{selected.name}</strong>，生效版本 v{selected.activeRuleVersion}。
            {selected.activeBatchId
              ? "分类正在运行，手动编辑与回滚已锁定，等本批规则发布后解锁。"
              : "分类空闲，可以手动编辑或回滚。"}
          </Notice>
          <CategoryRulesPanel
            categoryId={selected.id}
            categoryName={selected.name}
            activeRuleVersionId={selected.activeRuleVersionId}
            locked={selected.activeBatchId !== null}
            onChanged={reload}
          />
        </>
      )}
    </div>
  );
}

export default function RulesPage() {
  useDocumentTitle("规则版本");
  return (
    <RequireRole roles={["task_operations"]}>
      <RulesOverview />
    </RequireRole>
  );
}

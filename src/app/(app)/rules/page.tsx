"use client";

import { App, Button, Card, Empty, Flex, Input, Select, Space, Typography } from "antd";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { CategoryRulesPanel } from "@/components/domain/CategoryRulesPanel";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { RunStateTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { useAsync, useDebouncedValue, useDocumentTitle } from "@/lib/client/hooks";

function RulesOverview() {
  const { message } = App.useApp();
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
    <PageStack>
      <PageHeader
        title="规则版本"
        description="否定规则按分类维护，不在分类之间继承。规则 Agent 写入的新版本立即生效；人工修改与回滚同样产生新版本。"
        backHref="/categories"
        backLabel="返回分类列表"
        breadcrumb={[{ title: "分类与规则", href: "/categories" }, { title: "规则版本" }]}
        extra={
          selected ? (
            <Button href={`/categories/${selected.id}`}>打开分类</Button>
          ) : undefined
        }
      />

      <Card>
        <Flex wrap gap={12} align="flex-end">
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
              分类
            </Typography.Text>
            <Select
              value={selected?.id ?? ""}
              onChange={setCategoryId}
              placeholder="选择分类"
              style={{ width: 260, display: "block" }}
              options={categories.map((category) => ({
                value: category.id,
                label: `${category.name}（v${category.activeRuleVersion}）`,
              }))}
            />
          </div>
          <div style={{ flex: "1 1 auto" }} />
          {selected ? <RunStateTag state={selected.runState} /> : null}
          <Button onClick={reload} loading={loading}>
            刷新
          </Button>
        </Flex>
      </Card>

      {loading && !data ? (
        <PageLoading label="正在加载分类…" />
      ) : error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !selected ? (
        <Card>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的分类" />
        </Card>
      ) : (
        <>
          <Card size="small">
            <Space wrap size={8}>
              <Typography.Text>
                当前分类：<strong>{selected.name}</strong>
              </Typography.Text>
              <Typography.Text type="secondary">
                生效版本 v{selected.activeRuleVersion} ·{" "}
                {selected.activeBatchId
                  ? "分类正在运行，手动编辑与回滚已锁定，等本批规则发布后解锁。"
                  : "分类空闲，可以手动编辑或回滚。"}
              </Typography.Text>
              <Link
                href={`/categories/${selected.id}`}
                onClick={() => message.info("已打开分类详情")}
              >
                查看分类
              </Link>
            </Space>
          </Card>
          <CategoryRulesPanel
            categoryId={selected.id}
            categoryName={selected.name}
            activeRuleVersionId={selected.activeRuleVersionId}
            locked={selected.activeBatchId !== null}
            onChanged={reload}
          />
        </>
      )}
    </PageStack>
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

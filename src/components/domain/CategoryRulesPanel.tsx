"use client";

import { useCallback, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { ruleContentSchema, zodFieldErrors } from "@/lib/client/forms";
import { useAsync, useMutation } from "@/lib/client/hooks";
import { formatDateTime } from "@/lib/client/labels";
import type { RuleDiff, RuleEntryInput, RuleVersion, RuleVersionSummary } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Card, Notice } from "../ui/Card";
import { Drawer, ConfirmDialog } from "../ui/Overlay";
import { EmptyState, ErrorState, LoadingState } from "../ui/States";
import { useToast } from "../ui/Toast";
import { RuleContentEditor } from "./RuleContentEditor";
import { RuleDiffView, RuleVersionDetail, RuleVersionTimeline } from "./RuleViews";

export function CategoryRulesPanel({
  categoryId,
  categoryName,
  activeRuleVersionId,
  locked = false,
  onChanged,
}: {
  categoryId: string;
  categoryName: string;
  activeRuleVersionId: string;
  locked?: boolean;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const [selected, setSelected] = useState<RuleVersionSummary[]>([]);
  const [viewing, setViewing] = useState<RuleVersion | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [diff, setDiff] = useState<RuleDiff | null>(null);
  const [diffError, setDiffError] = useState<unknown>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editValue, setEditValue] = useState<RuleEntryInput[]>([]);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [rollbackTarget, setRollbackTarget] = useState<RuleVersionSummary | null>(null);

  const loadVersions = useCallback(
    (signal: AbortSignal) => api.categories.listRules(categoryId, { limit: 100 }, signal),
    [categoryId],
  );
  const versions = useAsync(loadVersions, [categoryId]);

  const activeVersion = useMemo(
    () => versions.data?.items.find((version) => version.id === activeRuleVersionId) ?? null,
    [versions.data, activeRuleVersionId],
  );

  const loadDiff = useCallback(async () => {
    if (selected.length !== 2) {
      setDiff(null);
      return;
    }
    const [from, to] = [...selected].sort((a, b) => a.version - b.version);
    setDiffLoading(true);
    setDiffError(null);
    try {
      const result = await api.categories.diffRules(categoryId, from.id, to.id);
      setDiff(result);
    } catch (error) {
      setDiffError(error);
      setDiff(null);
    } finally {
      setDiffLoading(false);
    }
  }, [categoryId, selected]);

  const toggleSelect = (version: RuleVersionSummary) => {
    setSelected((previous) => {
      const exists = previous.some((item) => item.id === version.id);
      const next = exists
        ? previous.filter((item) => item.id !== version.id)
        : [...previous, version].slice(-2);
      return next;
    });
  };

  const openVersion = async (version: RuleVersionSummary) => {
    setViewLoading(true);
    try {
      const detail = await api.categories.getRule(categoryId, version.id);
      setViewing(detail);
    } catch (error) {
      toast.error("读取规则版本失败", describeError(error));
    } finally {
      setViewLoading(false);
    }
  };

  const openEditor = async () => {
    try {
      const detail = await api.categories.getRule(categoryId, activeRuleVersionId);
      setEditValue(
        detail.content.map((entry) => ({
          key: entry.key,
          prohibition: entry.prohibition,
          reason: entry.reason,
        })),
      );
      setEditErrors({});
      setEditOpen(true);
    } catch (error) {
      toast.error("读取当前规则失败", describeError(error));
    }
  };

  const saveRules = useMutation(async (content: RuleEntryInput[]) => {
    return api.categories.createRuleVersion(categoryId, {
      expectedActiveVersionId: activeRuleVersionId,
      content,
    });
  });

  const rollback = useMutation(async (versionId: string) => {
    return api.categories.rollbackRule(categoryId, versionId, activeRuleVersionId);
  });

  const submitRules = async () => {
    const parsed = ruleContentSchema.safeParse(
      editValue.map((entry) => ({
        key: entry.key?.trim() ? entry.key.trim() : undefined,
        prohibition: entry.prohibition,
        reason: entry.reason,
      })),
    );
    if (!parsed.success) {
      setEditErrors(zodFieldErrors(parsed.error));
      return;
    }
    setEditErrors({});
    try {
      const created = await saveRules.run(parsed.data);
      toast.success(`已保存为 v${created.version}`, "新版本立即生效，下一批使用这一版规则。");
      setEditOpen(false);
      versions.reload();
      onChanged?.();
    } catch (error) {
      setEditErrors(fieldErrorMap(error));
      toast.error("保存失败", describeError(error));
    }
  };

  const confirmRollback = async () => {
    if (!rollbackTarget) return;
    try {
      const created = await rollback.run(rollbackTarget.id);
      toast.success(
        `已回滚到 v${rollbackTarget.version} 的内容`,
        `生成新版本 v${created.version}，活动指针已切换。`,
      );
      setRollbackTarget(null);
      versions.reload();
      onChanged?.();
    } catch (error) {
      toast.error("回滚失败", describeError(error));
    }
  };

  if (versions.loading && !versions.data) return <LoadingState label="正在加载规则版本…" />;
  if (versions.error) return <ErrorState error={versions.error} onRetry={versions.reload} />;
  const items = versions.data?.items ?? [];

  return (
    <div className="stack-4">
      {locked ? (
        <Notice tone="warn" title="分类正在运行，手动改规则已锁定">
          规则 Agent 发布新版本并生效后才能手动编辑或回滚。
        </Notice>
      ) : null}

      <div className="row-between">
        <div className="muted text-xs">
          当前生效：<strong>v{activeVersion?.version ?? "—"}</strong> · 共 {items.length} 个版本 ·
          回滚与人工编辑都会追加新版本，历史版本不可修改。
        </div>
        <div className="row">
          <Button icon="edit" onClick={openEditor} disabled={locked}>
            手动编辑规则
          </Button>
        </div>
      </div>

      <div className="grid-2">
        <Card
          title="版本时间线"
          sub="选择两个版本查看差异"
          bodyClassName="tight"
          actions={
            selected.length > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                清空选择
              </Button>
            ) : null
          }
        >
          <RuleVersionTimeline
            versions={items}
            activeVersionId={activeRuleVersionId}
            selectedIds={selected.map((item) => item.id)}
            onSelect={toggleSelect}
            onView={openVersion}
            onRollback={setRollbackTarget}
            canRollback={!locked}
          />
        </Card>

        <Card
          title="版本差异"
          sub={
            selected.length === 2
              ? `v${[...selected].sort((a, b) => a.version - b.version)[0].version} → v${
                  [...selected].sort((a, b) => a.version - b.version)[1].version
                }`
              : "在左侧选择两个版本"
          }
          actions={
            <Button
              size="sm"
              icon="refresh"
              onClick={() => void loadDiff()}
              disabled={selected.length !== 2}
              loading={diffLoading}
            >
              对比
            </Button>
          }
        >
          {selected.length !== 2 ? (
            <EmptyState
              title="还没有选择两个版本"
              description="在时间线里点「加入对比」选两个版本，再点对比查看新增、删除与修改。"
              icon="rule"
            />
          ) : diffLoading ? (
            <LoadingState label="正在计算差异…" />
          ) : diffError ? (
            <ErrorState error={diffError} onRetry={() => void loadDiff()} />
          ) : diff ? (
            <RuleDiffView
              diff={diff}
              fromLabel={`v${[...selected].sort((a, b) => a.version - b.version)[0].version}`}
              toLabel={`v${[...selected].sort((a, b) => a.version - b.version)[1].version}`}
            />
          ) : (
            <EmptyState
              title="点「对比」查看差异"
              description="差异按稳定 key 输出新增、删除、修改及整条前后值。"
              icon="rule"
              action={
                <Button size="sm" variant="primary" onClick={() => void loadDiff()}>
                  对比所选版本
                </Button>
              }
            />
          )}
        </Card>
      </div>

      <Drawer
        open={Boolean(viewing) || viewLoading}
        onClose={() => setViewing(null)}
        title={viewing ? `${categoryName} · 规则 v${viewing.version}` : "读取中…"}
        sub={viewing ? `${formatDateTime(viewing.createdAt)} · ${viewing.content.length} 条` : undefined}
        wide
      >
        {viewing ? <RuleVersionDetail version={viewing} /> : <LoadingState />}
      </Drawer>

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`手动编辑规则 · ${categoryName}`}
        sub={`基于当前生效版本 v${activeVersion?.version ?? "—"} 编辑，保存后产生新版本并立即生效。`}
        wide
        footer={
          <>
            <Button onClick={() => setEditOpen(false)} disabled={saveRules.pending}>
              取消
            </Button>
            <Button variant="primary" onClick={submitRules} loading={saveRules.pending}>
              保存为新版本
            </Button>
          </>
        }
      >
        <RuleContentEditor
          value={editValue}
          onChange={setEditValue}
          errors={editErrors}
          disabled={saveRules.pending}
        />
        {saveRules.error ? (
          <div style={{ marginTop: 12 }}>
            <Notice tone="danger">{describeError(saveRules.error)}</Notice>
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        onConfirm={confirmRollback}
        pending={rollback.pending}
        danger
        title={rollbackTarget ? `回滚到 v${rollbackTarget.version}？` : "回滚"}
        description={
          rollbackTarget
            ? `将复制 v${rollbackTarget.version} 的 ${rollbackTarget.source === "agent" ? "规则 Agent" : "历史"}内容，生成一个新的活动版本。`
            : undefined
        }
        consequences={[
          "回滚不会删除或改写历史版本，而是追加一个新版本号",
          "活动指针立即切换到新版本，下一批生成使用这一版规则",
          "回滚后仍可在时间线里查看此前的所有版本",
        ]}
        confirmLabel="确认回滚"
        error={rollback.error ? describeError(rollback.error) : undefined}
      />
    </div>
  );
}

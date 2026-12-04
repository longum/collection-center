"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { ruleContentSchema, zodFieldErrors } from "@/lib/client/forms";
import { useAsync, useMutation } from "@/lib/client/hooks";
import { formatDateTime } from "@/lib/client/labels";
import type { RuleDiff, RuleEntryInput, RuleVersion, RuleVersionSummary } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Drawer, ConfirmDialog } from "../ui/Overlay";
import { EmptyState, ErrorState, LoadingState } from "../ui/States";
import { useToast } from "../ui/Toast";
import { RuleContentEditor } from "./RuleContentEditor";
import { RuleDiffView, RuleEntryList, RuleVersionDetail, RuleVersionTimeline } from "./RuleViews";

const versionLabel = (version: number) => `v${String(version).padStart(2, "0")}`;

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
  const [olderId, setOlderId] = useState<string | null>(null);
  const [mode, setMode] = useState<"diff" | "snapshot">("diff");
  const [viewing, setViewing] = useState<RuleVersion | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [snapshotVersion, setSnapshotVersion] = useState<RuleVersion | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [diff, setDiff] = useState<RuleDiff | null>(null);
  const [diffError, setDiffError] = useState<unknown>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffNonce, setDiffNonce] = useState(0);

  const [editOpen, setEditOpen] = useState(false);
  const [editValue, setEditValue] = useState<RuleEntryInput[]>([]);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [rollbackTarget, setRollbackTarget] = useState<RuleVersionSummary | null>(null);

  const loadVersions = useCallback(
    (signal: AbortSignal) => api.categories.listRules(categoryId, { limit: 100 }, signal),
    [categoryId],
  );
  const versions = useAsync(loadVersions, [categoryId]);
  const items = versions.data?.items ?? [];

  const activeVersion = useMemo(
    () => items.find((version) => version.id === activeRuleVersionId) ?? items[0] ?? null,
    [items, activeRuleVersionId],
  );

  const older = useMemo(
    () => items.find((version) => version.id === olderId) ?? items.find((version) => version.id !== activeVersion?.id) ?? null,
    [items, olderId, activeVersion],
  );

  useEffect(() => {
    if (olderId === null && activeVersion) {
      const previous = items.find((version) => version.version < activeVersion.version);
      setOlderId(previous?.id ?? null);
    }
  }, [items, olderId, activeVersion]);

  useEffect(() => {
    if (mode !== "diff" || !older || !activeVersion || older.id === activeVersion.id) {
      setDiff(null);
      return;
    }
    let cancelled = false;
    const [from, to] = [older, activeVersion].sort((a, b) => a.version - b.version);
    setDiffLoading(true);
    setDiffError(null);
    api.categories
      .diffRules(categoryId, from.id, to.id)
      .then((result) => {
        if (!cancelled) setDiff(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDiffError(error);
          setDiff(null);
        }
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId, mode, older, activeVersion, diffNonce]);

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

  const showSnapshot = async () => {
    setMode("snapshot");
    if (!activeVersion) return;
    if (snapshotVersion?.id === activeVersion.id) return;
    setSnapshotLoading(true);
    try {
      const detail = await api.categories.getRule(categoryId, activeVersion.id);
      setSnapshotVersion(detail);
    } catch (error) {
      toast.error("读取规则快照失败", describeError(error));
    } finally {
      setSnapshotLoading(false);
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

  const saveRules = useMutation(async (content: RuleEntryInput[]) =>
    api.categories.createRuleVersion(categoryId, {
      expectedActiveVersionId: activeRuleVersionId,
      content,
    }),
  );

  const rollback = useMutation(async (versionId: string) =>
    api.categories.rollbackRule(categoryId, versionId, activeRuleVersionId),
  );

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
        `已回滚到 ${versionLabel(rollbackTarget.version)} 的内容`,
        `生成新版本 ${versionLabel(created.version)}，活动指针已切换。`,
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

  const canCompare = Boolean(older && activeVersion && older.id !== activeVersion.id);

  return (
    <div className="stack-4">
      <div className="row-between">
        <span className="muted" style={{ fontSize: 11 }}>
          当前生效 <strong className="mono">{activeVersion ? versionLabel(activeVersion.version) : "—"}</strong> · 共{" "}
          {items.length} 个版本 · {locked ? "分类运行中，手动改规则已锁定。" : "回滚与人工编辑都会追加新版本，历史版本不可修改。"}
        </span>
        <Button icon="edit" onClick={openEditor} disabled={locked}>
          手动编辑规则
        </Button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "295px minmax(0,1fr)", gap: 14, minWidth: 0 }}>
        <Card
          title="版本时间线"
          sub="由新到旧 · 点击版本查看差异"
          bodyClassName="flush"
          actions={
            olderId ? (
              <Button size="sm" variant="ghost" onClick={() => setOlderId(null)}>
                清空
              </Button>
            ) : null
          }
        >
          <RuleVersionTimeline
            versions={items}
            activeVersionId={activeRuleVersionId}
            selectedIds={olderId ? [olderId] : []}
            onSelect={(version) => {
              if (version.id === activeVersion?.id) {
                void openVersion(version);
                return;
              }
              setMode("diff");
              setOlderId(version.id);
            }}
            onView={openVersion}
            onRollback={setRollbackTarget}
            canRollback={!locked}
          />
        </Card>

        <Card
          title="两版差异"
          sub={
            mode === "snapshot"
              ? `当前生效规则快照 · ${activeVersion ? versionLabel(activeVersion.version) : "—"}`
              : canCompare && older && activeVersion
                ? `按规则键追踪修改 · ${versionLabel(older.version)} → ${versionLabel(activeVersion.version)}`
                : "选择左侧任一历史版本作为对比基准"
          }
          actions={
            <div className="row">
              <Button
                size="sm"
                onClick={() => {
                  if (mode === "snapshot") {
                    setMode("diff");
                  } else {
                    void showSnapshot();
                  }
                }}
              >
                {mode === "snapshot" ? "查看版本差异" : "查看规则快照"}
              </Button>
              <Button
                size="sm"
                icon="undo"
                disabled={locked || !older || older.id === activeVersion?.id}
                onClick={() => older && setRollbackTarget(older)}
              >
                回滚此版本
              </Button>
            </div>
          }
        >
          {mode === "snapshot" ? (
            snapshotLoading ? (
              <LoadingState label="正在读取规则快照…" />
            ) : snapshotVersion ? (
              <RuleEntryList entries={snapshotVersion.content} />
            ) : (
              <EmptyState title="还没有读取快照" description="点击上方按钮读取当前生效版本。" icon="rule" />
            )
          ) : !canCompare ? (
            <EmptyState
              title="只有一版规则"
              description="发布或回滚产生第二个版本后，这里会自动显示新增、修改与移除。"
              icon="rule"
            />
          ) : diffLoading ? (
            <LoadingState label="正在计算差异…" />
          ) : diffError ? (
            <ErrorState error={diffError} onRetry={() => setDiffNonce((value) => value + 1)} />
          ) : diff ? (
            <RuleDiffView
              diff={diff}
              fromLabel={older ? versionLabel(older.version) : "—"}
              toLabel={activeVersion ? versionLabel(activeVersion.version) : "—"}
            />
          ) : (
            <EmptyState title="还没有差异数据" icon="rule" />
          )}
        </Card>
      </div>

      <div className="row-between">
        <span className="muted" style={{ fontSize: 11 }}>规则仅在当前分类生效</span>
        <span className="muted" style={{ fontSize: 11 }}>
          {categoryName} · {items.length} 个版本
        </span>
      </div>

      <Drawer
        open={Boolean(viewing) || viewLoading}
        onClose={() => setViewing(null)}
        title={viewing ? `${categoryName} · 规则 ${versionLabel(viewing.version)}` : "读取中…"}
        sub={viewing ? `${formatDateTime(viewing.createdAt)} · ${viewing.content.length} 条` : undefined}
        wide
      >
        {viewing ? <RuleVersionDetail version={viewing} /> : <LoadingState />}
      </Drawer>

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`手动编辑规则 · ${categoryName}`}
        sub={`基于当前生效版本 ${activeVersion ? versionLabel(activeVersion.version) : "—"} 编辑，保存后产生新版本并立即生效。`}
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
            <span className="field-error">{describeError(saveRules.error)}</span>
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        onConfirm={confirmRollback}
        pending={rollback.pending}
        danger
        title={rollbackTarget ? `回滚到 ${versionLabel(rollbackTarget.version)}？` : "回滚"}
        description={
          rollbackTarget
            ? `将复制 ${versionLabel(rollbackTarget.version)} 的 ${rollbackTarget.source === "agent" ? "规则 Agent" : "历史"}内容，生成一个新的活动版本。`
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


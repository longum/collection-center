"use client";

import { EditOutlined, RollbackOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Drawer,
  Empty,
  Flex,
  List,
  Popconfirm,
  Segmented,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { ruleContentSchema, zodFieldErrors } from "@/lib/client/forms";
import { useAsync, useMutation } from "@/lib/client/hooks";
import { formatDateTime, formatShortDateTime } from "@/lib/client/labels";
import type { RuleDiff, RuleEntryInput, RuleVersion, RuleVersionSummary } from "@/lib/client/types";
import { RuleSourceTag } from "../ui/Status";
import { RuleContentEditor } from "./RuleContentEditor";
import { RuleDiffView, RuleEntryList, RuleVersionDetail } from "./RuleViews";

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
  const { message } = App.useApp();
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
    () =>
      items.find((version) => version.id === olderId) ??
      items.find((version) => version.id !== activeVersion?.id) ??
      null,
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
    setViewing(null);
    try {
      const detail = await api.categories.getRule(categoryId, version.id);
      setViewing(detail);
    } catch (error) {
      message.error(describeError(error));
    } finally {
      setViewLoading(false);
    }
  };

  const showSnapshot = async () => {
    setMode("snapshot");
    if (!activeVersion || snapshotVersion?.id === activeVersion.id) return;
    setSnapshotLoading(true);
    try {
      setSnapshotVersion(await api.categories.getRule(categoryId, activeVersion.id));
    } catch (error) {
      message.error(describeError(error));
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
      message.error(describeError(error));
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
      message.success(`已保存为 v${created.version}，新版本立即生效`);
      setEditOpen(false);
      versions.reload();
      onChanged?.();
    } catch (error) {
      setEditErrors(fieldErrorMap(error));
      message.error(describeError(error));
    }
  };

  const confirmRollback = async (version: RuleVersionSummary) => {
    try {
      const created = await rollback.run(version.id);
      message.success(
        `已回滚到 ${versionLabel(version.version)} 的内容，生成新版本 ${versionLabel(created.version)}`,
      );
      versions.reload();
      onChanged?.();
    } catch (error) {
      message.error(describeError(error));
    }
  };

  if (versions.loading && !versions.data) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: 200 }}>
        <Spin tip="正在加载规则版本…">
          <div style={{ width: 1, height: 1 }} />
        </Spin>
      </div>
    );
  }
  if (versions.error) {
    return (
      <Alert
        type="error"
        showIcon
        title="规则版本加载失败"
        description={describeError(versions.error)}
        action={
          <Button size="small" onClick={versions.reload}>
            重试
          </Button>
        }
      />
    );
  }

  const canCompare = Boolean(older && activeVersion && older.id !== activeVersion.id);

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Flex justify="space-between" align="center" wrap gap={8}>
        <Typography.Text type="secondary">
          当前生效{" "}
          <strong className="mono">{activeVersion ? versionLabel(activeVersion.version) : "—"}</strong> · 共{" "}
          {items.length} 个版本 ·{" "}
          {locked ? "分类运行中，手动改规则已锁定。" : "回滚与人工编辑都会追加新版本，历史版本不可修改。"}
        </Typography.Text>
        <Button icon={<EditOutlined />} onClick={() => void openEditor()} disabled={locked}>
          手动编辑规则
        </Button>
      </Flex>

      <div className="split-grid reverse">
        <Card
          title="版本时间线"
          extra={
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              由新到旧
            </Typography.Text>
          }
          styles={{ body: { padding: 8 } }}
        >
          {items.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有规则版本" />
          ) : (
            <List
              size="small"
              dataSource={items}
              rowKey={(version) => version.id}
              renderItem={(version) => {
                const active = version.id === activeRuleVersionId;
                const selected = version.id === olderId;
                return (
                  <List.Item
                    onClick={() => {
                      if (version.id === activeVersion?.id) {
                        void openVersion(version);
                        return;
                      }
                      setMode("diff");
                      setOlderId(version.id);
                    }}
                    style={{
                      cursor: "pointer",
                      padding: "8px 10px",
                      borderRadius: 6,
                      marginBottom: 4,
                      border: selected ? "1px solid #1677ff" : "1px solid transparent",
                      background: selected
                        ? "rgba(22,119,255,0.10)"
                        : active
                          ? "rgba(22,119,255,0.05)"
                          : undefined,
                    }}
                  >
                    <div style={{ width: "100%" }}>
                      <Flex justify="space-between" align="center">
                        <Space size={6}>
                          <span className="mono" style={{ fontSize: 16 }}>
                            {versionLabel(version.version)}
                          </span>
                          <RuleSourceTag source={version.source} />
                          {active ? <Tag color="success">当前</Tag> : null}
                        </Space>
                        <Space size={0}>
                          <Button
                            size="small"
                            type="link"
                            onClick={(event) => {
                              event.stopPropagation();
                              void openVersion(version);
                            }}
                          >
                            快照
                          </Button>
                          {!active ? (
                            <Popconfirm
                              title={`回滚到 ${versionLabel(version.version)}？`}
                              description="将复制这一版内容生成新的活动版本，并立即生效。"
                              okText="确认回滚"
                              cancelText="取消"
                              disabled={locked}
                              onConfirm={() => confirmRollback(version)}
                            >
                              <Button
                                size="small"
                                type="link"
                                icon={<RollbackOutlined />}
                                disabled={locked}
                                onClick={(event) => event.stopPropagation()}
                              >
                                回滚
                              </Button>
                            </Popconfirm>
                          ) : null}
                        </Space>
                      </Flex>
                      <span className="mono" style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
                        {formatShortDateTime(version.createdAt)}
                      </span>
                    </div>
                  </List.Item>
                );
              }}
            />
          )}
        </Card>

        <Card
          title={mode === "snapshot" ? "当前规则快照" : "两版差异"}
          extra={
            <Space>
              <Segmented
                size="small"
                value={mode}
                onChange={(value) => {
                  if (value === "snapshot") {
                    void showSnapshot();
                  } else {
                    setMode("diff");
                  }
                }}
                options={[
                  { label: "版本差异", value: "diff" },
                  { label: "规则快照", value: "snapshot" },
                ]}
              />
              <Popconfirm
                title={older ? `回滚到 ${versionLabel(older.version)}？` : "选择对比版本"}
                description="回滚会追加新版本并立即生效。"
                okText="确认回滚"
                cancelText="取消"
                disabled={locked || !older || older.id === activeVersion?.id}
                onConfirm={() => older && confirmRollback(older)}
              >
                <Button
                  size="small"
                  icon={<RollbackOutlined />}
                  disabled={locked || !older || older.id === activeVersion?.id}
                >
                  回滚此版本
                </Button>
              </Popconfirm>
            </Space>
          }
        >
          {mode === "snapshot" ? (
            snapshotLoading ? (
              <Spin />
            ) : snapshotVersion ? (
              <RuleEntryList entries={snapshotVersion.content} />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="点击上方按钮读取当前生效版本" />
            )
          ) : !canCompare ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="只有一版规则：发布或回滚产生第二个版本后，这里会显示新增、修改与移除。"
            />
          ) : diffLoading ? (
            <Spin />
          ) : diffError ? (
            <Alert
              type="error"
              showIcon
              title="差异计算失败"
              description={describeError(diffError)}
              action={
                <Button size="small" onClick={() => setDiffNonce((value) => value + 1)}>
                  重试
                </Button>
              }
            />
          ) : diff ? (
            <RuleDiffView
              diff={diff}
              fromLabel={older ? versionLabel(older.version) : "—"}
              toLabel={activeVersion ? versionLabel(activeVersion.version) : "—"}
            />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有差异数据" />
          )}
        </Card>
      </div>

      <Flex justify="space-between">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          规则仅在当前分类生效
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {categoryName} · {items.length} 个版本
        </Typography.Text>
      </Flex>

      <Drawer
        open={Boolean(viewing) || viewLoading}
        onClose={() => setViewing(null)}
        title={viewing ? `${categoryName} · 规则 ${versionLabel(viewing.version)}` : "读取规则版本"}
        size={720}
        loading={viewLoading && !viewing}
      >
        {viewing ? <RuleVersionDetail version={viewing} /> : null}
      </Drawer>

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`手动编辑规则 · ${categoryName}`}
        size={760}
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setEditOpen(false)} disabled={saveRules.pending}>
              取消
            </Button>
            <Button type="primary" onClick={() => void submitRules()} loading={saveRules.pending}>
              保存为新版本
            </Button>
          </Flex>
        }
      >
        <Alert
          type="info"
          showIcon
          title={`基于当前生效版本 ${activeVersion ? versionLabel(activeVersion.version) : "—"} 编辑`}
          description="保存后产生新版本并立即生效，下一批生成使用这一版规则。"
          style={{ marginBottom: 16 }}
        />
        <RuleContentEditor
          value={editValue}
          onChange={setEditValue}
          errors={editErrors}
          disabled={saveRules.pending}
        />
        {saveRules.error ? (
          <Alert
            type="error"
            showIcon
            title={describeError(saveRules.error)}
            style={{ marginTop: 16 }}
          />
        ) : null}
      </Drawer>

      <Drawer
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        title={rollbackTarget ? `回滚到 ${versionLabel(rollbackTarget.version)}` : "回滚规则"}
        size={480}
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setRollbackTarget(null)} disabled={rollback.pending}>
              取消
            </Button>
            <Button
              type="primary"
              danger
              loading={rollback.pending}
              onClick={() => {
                if (!rollbackTarget) return;
                void confirmRollback(rollbackTarget).then(() => setRollbackTarget(null));
              }}
            >
              确认回滚
            </Button>
          </Flex>
        }
      >
        <Alert
          type="warning"
          showIcon
          title="回滚会追加一个新版本"
          description={`将复制 ${rollbackTarget ? versionLabel(rollbackTarget.version) : "所选版本"} 的规则内容，活动指针立即切换。历史版本都会保留，可随时回查。`}
        />
      </Drawer>
    </Space>
  );
}

"use client";

import { Empty, List, Space, Tag, Typography } from "antd";
import { formatDateTime, formatShortDateTime } from "@/lib/client/labels";
import type { RuleDiff, RuleEntry, RuleVersion, RuleVersionSummary } from "@/lib/client/types";
import { RuleSourceTag } from "../ui/Status";

export function RuleEntryList({ entries }: { entries: RuleEntry[] }) {
  if (entries.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="这一版没有否定规则：生成时不注入任何否定要求"
      />
    );
  }
  return (
    <List
      size="small"
      dataSource={entries}
      rowKey={(entry) => entry.key}
      renderItem={(entry) => (
        <List.Item>
          <div style={{ width: "100%" }}>
            <Typography.Text className="mono" type="secondary" style={{ fontSize: 12 }}>
              {entry.key}
            </Typography.Text>
            <div style={{ fontWeight: 600 }}>{entry.prohibition}</div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              原因：{entry.reason}
            </Typography.Text>
          </div>
        </List.Item>
      )}
    />
  );
}

function DiffEntry({ entry, before }: { entry: RuleEntry; before?: RuleEntry }) {
  return (
    <div
      style={{
        border: "1px solid rgba(128,128,128,0.2)",
        borderRadius: 8,
        padding: 10,
        marginBottom: 8,
      }}
    >
      <Typography.Text strong>{entry.prohibition}</Typography.Text>
      {before ? (
        <div style={{ fontSize: 12, marginTop: 4 }}>
          <Typography.Text delete type="danger">
            {before.prohibition}
          </Typography.Text>
          <br />
          <Typography.Text type="success">{entry.prohibition}</Typography.Text>
          <br />
          <Typography.Text type="secondary">原因 {entry.reason}</Typography.Text>
        </div>
      ) : (
        <Typography.Paragraph type="secondary" style={{ margin: "4px 0 0", fontSize: 12 }}>
          {entry.reason || "—"}
        </Typography.Paragraph>
      )}
    </div>
  );
}

export function RuleDiffView({
  diff,
  fromLabel,
  toLabel,
}: {
  diff: RuleDiff;
  fromLabel: string;
  toLabel: string;
}) {
  const empty = diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
  if (empty) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={`${fromLabel} 与 ${toLabel} 的规则条目完全相同`}
      />
    );
  }
  return (
    <Space orientation="vertical" size={12} style={{ width: "100%" }}>
      <Space wrap size={8}>
        <Tag color="success">+ {diff.added.length} 新增</Tag>
        <Tag color="warning">~ {diff.changed.length} 修改</Tag>
        <Tag color="error">− {diff.removed.length} 移除</Tag>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          对比基准 <span className="mono">{fromLabel}</span> → <span className="mono">{toLabel}</span>
        </Typography.Text>
      </Space>
      <div>
        {diff.added.map((entry) => (
          <DiffEntry key={`add-${entry.key}`} entry={entry} />
        ))}
        {diff.changed.map((item) => (
          <DiffEntry key={`change-${item.key}`} entry={item.after} before={item.before} />
        ))}
        {diff.removed.map((entry) => (
          <DiffEntry key={`remove-${entry.key}`} entry={entry} />
        ))}
      </div>
    </Space>
  );
}

export function RuleVersionTimeline({
  versions,
  activeVersionId,
  selectedIds = [],
  onSelect,
}: {
  versions: RuleVersionSummary[];
  activeVersionId?: string;
  selectedIds?: string[];
  onSelect?: (version: RuleVersionSummary) => void;
}) {
  if (versions.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有规则版本" />;
  }
  return (
    <List
      size="small"
      dataSource={versions}
      rowKey={(version) => version.id}
      renderItem={(version) => {
        const active = version.id === activeVersionId;
        const selected = selectedIds.includes(version.id);
        return (
          <List.Item
            onClick={() => onSelect?.(version)}
            style={{
              cursor: onSelect ? "pointer" : "default",
              paddingInline: 10,
              borderRadius: 6,
              background: selected ? "rgba(22,119,255,0.1)" : active ? "rgba(22,119,255,0.06)" : undefined,
              border: selected ? "1px solid #1677ff" : "1px solid transparent",
              marginBottom: 4,
            }}
            actions={
              active ? [
                <Tag key="active" color="success" style={{ marginInlineEnd: 0 }}>
                  当前生效
                </Tag>,
              ] : undefined
            }
          >
            <List.Item.Meta
              title={
                <Space size={6}>
                  <span className="mono" style={{ fontSize: 16 }}>
                    v{String(version.version).padStart(2, "0")}
                  </span>
                  <RuleSourceTag source={version.source} />
                </Space>
              }
              description={
                <span className="mono" style={{ fontSize: 12 }}>
                  {formatShortDateTime(version.createdAt)}
                </span>
              }
            />
          </List.Item>
        );
      }}
    />
  );
}

export function RuleVersionDetail({ version }: { version: RuleVersion }) {
  return (
    <Space orientation="vertical" size={12} style={{ width: "100%" }}>
      <Space wrap size={8}>
        <span className="mono" style={{ fontWeight: 600 }}>
          v{String(version.version).padStart(2, "0")}
        </span>
        <RuleSourceTag source={version.source} />
        {version.isActive ? <Tag color="success">当前生效</Tag> : null}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDateTime(version.createdAt)} · 共 {version.content.length} 条
        </Typography.Text>
      </Space>
      <RuleEntryList entries={version.content} />
    </Space>
  );
}

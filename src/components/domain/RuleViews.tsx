"use client";

import { formatDateTime, formatShortDateTime } from "@/lib/client/labels";
import type { RuleDiff, RuleEntry, RuleVersion, RuleVersionSummary } from "@/lib/client/types";
import { RuleSourceBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/States";

export function RuleEntryList({ entries }: { entries: RuleEntry[] }) {
  if (entries.length === 0) {
    return (
      <EmptyState
        title="这一版没有否定规则"
        description="空规则表示生成时不注入任何否定要求。"
        icon="rule"
      />
    );
  }
  return (
    <div className="rule-list">
      {entries.map((entry) => (
        <div key={entry.key} className="rule-item">
          <div className="rule-key">{entry.key}</div>
          <div>
            <div className="rule-prohibition">{entry.prohibition}</div>
            <div className="rule-reason">原因：{entry.reason}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function DiffEntry({
  entry,
  before,
  kind,
}: {
  entry: RuleEntry;
  before?: RuleEntry;
  kind: "added" | "changed" | "removed";
}) {
  const mark = kind === "added" ? "+" : kind === "changed" ? "~" : "−";
  return (
    <div className={`diff-entry is-${kind}`}>
      <div className="row" style={{ alignItems: "flex-start", gap: 8 }}>
        <span className="diff-mark">{mark}</span>
        <div style={{ minWidth: 0 }}>
          <strong>{entry.prohibition}</strong>
          {before ? (
            <p>
              改前 <span className="before">{before.prohibition}</span>
              <br />
              改后 {entry.prohibition}
              <br />
              原因 {entry.reason}
            </p>
          ) : (
            <p>{entry.reason || "—"}</p>
          )}
        </div>
      </div>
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
  const empty =
    diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
  if (empty) {
    return (
      <EmptyState
        title="两个版本内容一致"
        description={`${fromLabel} 与 ${toLabel} 的规则条目完全相同。`}
        icon="rule"
      />
    );
  }
  return (
    <div className="stack-3">
      <div className="diff-stat-row">
        <span className="badge success">+ {diff.added.length} 新增</span>
        <span className="badge warn">~ {diff.changed.length} 修改</span>
        <span className="badge danger">− {diff.removed.length} 移除</span>
        <span className="muted" style={{ fontSize: 11 }}>
          对比基准 <span className="mono">{fromLabel}</span> → <span className="mono">{toLabel}</span>
        </span>
      </div>
      <div className="diff-stack">
        {diff.added.map((entry) => (
          <DiffEntry key={`add-${entry.key}`} entry={entry} kind="added" />
        ))}
        {diff.changed.map((item) => (
          <DiffEntry key={`change-${item.key}`} entry={item.after} before={item.before} kind="changed" />
        ))}
        {diff.removed.map((entry) => (
          <DiffEntry key={`remove-${entry.key}`} entry={entry} kind="removed" />
        ))}
      </div>
    </div>
  );
}

export function RuleVersionTimeline({
  versions,
  activeVersionId,
  selectedIds = [],
  onSelect,
  onView,
  onRollback,
  canRollback = false,
}: {
  versions: RuleVersionSummary[];
  activeVersionId?: string;
  selectedIds?: string[];
  onSelect?: (version: RuleVersionSummary) => void;
  onView?: (version: RuleVersionSummary) => void;
  onRollback?: (version: RuleVersionSummary) => void;
  canRollback?: boolean;
}) {
  if (versions.length === 0) {
    return <EmptyState title="还没有规则版本" icon="history" />;
  }
  return (
    <div className="version-list">
      {versions.map((version) => {
        const active = version.id === activeVersionId;
        const selected = selectedIds.includes(version.id);
        return (
          <div
            key={version.id}
            role={onSelect ? "button" : undefined}
            tabIndex={onSelect ? 0 : undefined}
            className={`version-card${active ? " active" : ""}${selected ? " selected" : ""}`}
            onClick={() => onSelect?.(version)}
            onKeyDown={(event) => {
              if (onSelect && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                onSelect(version);
              }
            }}
            style={{ cursor: onSelect ? "pointer" : "default" }}
          >
            <div className="version-row">
              <span className="version-label">v{String(version.version).padStart(2, "0")}</span>
              <span className="version-source">
                {active ? "当前生效 · " : ""}
                {version.source === "agent" ? "规则 Agent" : version.source === "rollback" ? "回滚" : "人工发布"}
              </span>
            </div>
            <span className="version-time">{formatShortDateTime(version.createdAt)}</span>
            {onView || (onRollback && canRollback && !active) ? (
              <div className="version-actions" onClick={(event) => event.stopPropagation()}>
                {onView ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="eye"
                    onClick={() => onView(version)}
                  >
                    快照
                  </Button>
                ) : null}
                {onRollback && canRollback && !active ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="undo"
                    onClick={() => onRollback(version)}
                  >
                    回滚
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function RuleVersionDetail({ version }: { version: RuleVersion }) {
  return (
    <div className="stack-3">
      <div className="row-wrap" style={{ gap: 8 }}>
        <span className="strong mono">v{String(version.version).padStart(2, "0")}</span>
        <RuleSourceBadge source={version.source} />
        {version.isActive ? <span className="badge success">当前生效</span> : null}
        <span className="muted text-xs">{formatDateTime(version.createdAt)}</span>
        <span className="muted text-xs">共 {version.content.length} 条</span>
      </div>
      <RuleEntryList entries={version.content} />
    </div>
  );
}

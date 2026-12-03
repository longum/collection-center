"use client";

import { formatDateTime } from "@/lib/client/labels";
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
}: {
  entry: RuleEntry;
  before?: RuleEntry;
}) {
  return (
    <div className="diff-entry">
      <div className="mono muted-2">{entry.key}</div>
      {before ? (
        <>
          <div className="before">{before.prohibition}</div>
          <div className="muted text-xs before">原因：{before.reason}</div>
          <div className="after" style={{ marginTop: 4 }}>
            {entry.prohibition}
          </div>
          <div className="muted text-xs after">原因：{entry.reason}</div>
        </>
      ) : (
        <>
          <div className="strong">{entry.prohibition}</div>
          <div className="muted text-xs">原因：{entry.reason}</div>
        </>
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
    <div className="diff-grid">
      <div className="diff-col added">
        <div className="diff-col-head">
          <span>新增</span>
          <span className="tabular">{diff.added.length}</span>
        </div>
        <div className="diff-col-body">
          {diff.added.length === 0 ? (
            <div className="empty-cell">无</div>
          ) : (
            diff.added.map((entry) => <DiffEntry key={entry.key} entry={entry} />)
          )}
        </div>
      </div>
      <div className="diff-col removed">
        <div className="diff-col-head">
          <span>删除</span>
          <span className="tabular">{diff.removed.length}</span>
        </div>
        <div className="diff-col-body">
          {diff.removed.length === 0 ? (
            <div className="empty-cell">无</div>
          ) : (
            diff.removed.map((entry) => <DiffEntry key={entry.key} entry={entry} />)
          )}
        </div>
      </div>
      <div className="diff-col changed">
        <div className="diff-col-head">
          <span>修改</span>
          <span className="tabular">{diff.changed.length}</span>
        </div>
        <div className="diff-col-body">
          {diff.changed.length === 0 ? (
            <div className="empty-cell">无</div>
          ) : (
            diff.changed.map((item) => (
              <DiffEntry key={item.key} entry={item.after} before={item.before} />
            ))
          )}
        </div>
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
    <ol className="timeline">
      {versions.map((version) => {
        const active = version.id === activeVersionId;
        const selected = selectedIds.includes(version.id);
        return (
          <li key={version.id} className={`timeline-item${active ? " active" : ""}`}>
            <span className="timeline-dot" />
            <div className="timeline-body">
              <div className="timeline-head">
                <span className="strong">v{version.version}</span>
                <RuleSourceBadge source={version.source} />
                {active ? <span className="badge success">当前生效</span> : null}
                {selected ? <span className="badge info">已选为对比</span> : null}
                <span className="muted text-xs">{formatDateTime(version.createdAt)}</span>
              </div>
              <div className="timeline-meta">
                {version.source === "agent" ? (
                  <>
                    规则 Agent · 模型 {version.modelVersion ?? "—"} · 提示词{" "}
                    {version.promptVersion ?? "—"}
                    {version.sourceBatchId ? ` · 来源批次 ${version.sourceBatchId.slice(0, 8)}` : ""}
                  </>
                ) : version.source === "rollback" ? (
                  <>回滚自 {version.restoredFromId?.slice(0, 8) ?? "—"}</>
                ) : (
                  <>人工编辑</>
                )}
              </div>
              <div className="row" style={{ marginTop: 6 }}>
                {onView ? (
                  <Button size="sm" variant="ghost" icon="eye" onClick={() => onView(version)}>
                    查看
                  </Button>
                ) : null}
                {onSelect ? (
                  <Button
                    size="sm"
                    variant={selected ? "primary" : "default"}
                    icon="filter"
                    onClick={() => onSelect(version)}
                  >
                    {selected ? "取消对比" : "加入对比"}
                  </Button>
                ) : null}
                {onRollback && canRollback && !active ? (
                  <Button size="sm" variant="danger-ghost" icon="undo" onClick={() => onRollback(version)}>
                    回滚到此版
                  </Button>
                ) : null}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function RuleVersionDetail({ version }: { version: RuleVersion }) {
  return (
    <div className="stack-3">
      <div className="row-wrap" style={{ gap: 8 }}>
        <span className="strong">v{version.version}</span>
        <RuleSourceBadge source={version.source} />
        {version.isActive ? <span className="badge success">当前生效</span> : null}
        <span className="muted text-xs">{formatDateTime(version.createdAt)}</span>
        <span className="muted text-xs">共 {version.content.length} 条</span>
      </div>
      <RuleEntryList entries={version.content} />
    </div>
  );
}

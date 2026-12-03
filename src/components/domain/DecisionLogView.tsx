"use client";

import { useState } from "react";
import { formatScore, formatShortDateTime } from "@/lib/client/labels";
import type { DecisionCandidate, DecisionLog, DecisionTarget } from "@/lib/client/types";
import { CheckTypeTag, OutcomeBadge, TaskStatusBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";

/** 契约把快照定义为开放 record，展示时只读取已知字段。 */
function readTarget(log: DecisionLog): DecisionTarget {
  const snapshot = log.targetSnapshot;
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const steps = Array.isArray(snapshot.steps)
    ? snapshot.steps
        .map((step) => {
          if (typeof step === "string") return step;
          if (step && typeof step === "object" && typeof (step as { text?: unknown }).text === "string") {
            return (step as { text: string }).text;
          }
          return "";
        })
        .filter(Boolean)
    : [];
  const materialNames = strings(snapshot.materialNames);
  return {
    name: typeof snapshot.name === "string" ? snapshot.name : "",
    steps,
    materialNames: materialNames.length > 0 ? materialNames : strings(snapshot.materials),
  };
}

function CandidateRow({
  candidate,
  matched,
}: {
  candidate: DecisionCandidate;
  matched: boolean;
}) {
  const judgment = candidate.judgment;
  return (
    <div className={`candidate${matched ? " matched" : ""}`}>
      <div style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 6 }}>
          <span className="mono muted-2">{candidate.key}</span>
          <span className="strong truncate" title={candidate.name}>
            {candidate.name}
          </span>
          {candidate.status ? <TaskStatusBadge status={candidate.status} /> : null}
          {matched ? <span className="badge danger">命中</span> : null}
        </div>
        {candidate.negativeReason ? (
          <div className="muted text-xs" style={{ marginTop: 2 }}>
            否定原因：{candidate.negativeReason}
          </div>
        ) : null}
        {judgment ? (
          <div className="judgment">
            {judgment.sameIntent !== null ? (
              <span>意图相同：{judgment.sameIntent ? "是" : "否"}</span>
            ) : null}
            {judgment.sameObjects !== null ? (
              <span>对象相同：{judgment.sameObjects ? "是" : "否"}</span>
            ) : null}
            {judgment.appliesSameReason !== null ? (
              <span>适用同一原因：{judgment.appliesSameReason ? "是" : "否"}</span>
            ) : null}
            <span>置信度 {formatScore(judgment.confidence)}</span>
            <span>依据：{judgment.basis}</span>
          </div>
        ) : (
          <div className="judgment">
            <span>未判定</span>
          </div>
        )}
      </div>
      <div className="col-num muted text-xs nowrap">相似度 {formatScore(candidate.score)}</div>
    </div>
  );
}

export function DecisionLogCard({
  log,
  defaultOpen = true,
}: {
  log: DecisionLog;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const target = readTarget(log);
  return (
    <div className="decision">
      <div className="decision-head">
        <div className="row" style={{ gap: 8 }}>
          <CheckTypeTag checkType={log.checkType} />
          <OutcomeBadge outcome={log.outcome} />
          <span className="muted text-xs">
            {formatShortDateTime(log.createdAt)} · {log.latencyMs} ms
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={open ? "chevronDown" : "chevronRight"}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? "收起" : "展开"}
        </Button>
      </div>
      {open ? (
        <div className="decision-body">
          <div className="decision-evidence">{log.evidence}</div>
          {log.failureCode ? (
            <div className="notice danger" style={{ marginBottom: 12 }}>
              <span className="notice-icon">
                <Icon name="alert" size={14} />
              </span>
              <div className="notice-body">故障码：{log.failureCode}</div>
            </div>
          ) : null}

          <div className="stack-2">
            <div className="muted text-xs">
              判定对象（生成时的原始文本）
            </div>
            <div className="diff-entry">
              <div className="strong">{target.name}</div>
              <ol className="step-list" style={{ marginTop: 6 }}>
                {target.steps.map((step, index) => (
                  <li key={index} className="text-xs muted">
                    {index + 1}. {step}
                  </li>
                ))}
              </ol>
              <div className="row-wrap" style={{ marginTop: 6 }}>
                {target.materialNames.map((name) => (
                  <span key={name} className="tag">
                    {name}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="stack-2" style={{ marginTop: 12 }}>
            <div className="muted text-xs">
              检索候选（{log.candidates.length} 条，按相似度排序）
            </div>
            {log.candidates.length === 0 ? (
              <div className="empty-cell">没有候选</div>
            ) : (
              <div className="candidate-list">
                {log.candidates.map((candidate) => (
                  <CandidateRow
                    key={candidate.key}
                    candidate={candidate}
                    matched={candidate.key === log.matchedCandidateKey}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="decision-versions">
            <span>向量 {log.embeddingVersion}</span>
            <span>判定 {log.judgeVersion}</span>
            <span>提示词 {log.promptVersion}</span>
            <span>策略 {log.policyVersion}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DecisionLogList({ logs }: { logs: DecisionLog[] }) {
  if (logs.length === 0) {
    return <div className="empty-cell">没有判定日志（存量导入任务不经过过滤管线）</div>;
  }
  return (
    <div>
      {logs.map((log) => (
        <DecisionLogCard key={log.id} log={log} />
      ))}
    </div>
  );
}

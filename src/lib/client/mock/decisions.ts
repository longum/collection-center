/** Mock 过滤管线：为任务生成末端判定日志（查重 + 否定原因检查）。 */
import type {
  CheckType,
  DecisionCandidate,
  DecisionLog,
  DecisionOutcome,
  Judgment,
  TaskStatus,
} from "../types";
import type { MockState, MockTask } from "./core";
import { newId, seededRandom } from "./ids";
import { roundScore, similarity, taskSearchText } from "./text";

export const EMBEDDING_VERSION = "bge-m3@2024-08-01/canonical-v1";
export const JUDGE_VERSION = "Qwen/Qwen3-32B@2025-09-18";
export const POLICY_VERSION = "policy-2026-11-01";
export const DUPLICATE_PROMPT_VERSION = "dup-judge-v3";
export const NEGATIVE_PROMPT_VERSION = "neg-judge-v2";
export const DISCARD_THRESHOLD = 0.9;
export const TOP_K = 10;

export interface DecisionSpec {
  /** 命中的已通过任务（查重）。 */
  duplicateOfTaskId?: string;
  duplicateConfidence?: number;
  /** 命中的人工拒绝任务（否定原因）。 */
  negativeOfTaskId?: string;
  negativeConfidence?: number;
  /** 判定模型故障：记 unavailable。 */
  unavailableCheck?: CheckType;
  failureCode?: string;
}

function candidateText(task: MockTask): string {
  return taskSearchText(task.name, task.steps.map((step) => step.text));
}

function targetText(task: MockTask): { name: string; steps: string[]; materialNames: string[] } {
  return {
    name: task.name,
    steps: task.steps.map((step) => step.text),
    materialNames: task.materials.map((ref) => ref.inputName),
  };
}

function pickCandidates(
  state: MockState,
  target: MockTask,
  statuses: TaskStatus[],
  requireReason: boolean,
): { task: MockTask; score: number }[] {
  const text = candidateText(target);
  return state.tasks
    .filter(
      (task) =>
        !task.hidden &&
        task.id !== target.id &&
        statuses.includes(task.status) &&
        (!requireReason || Boolean(task.negativeReason)),
    )
    .map((task) => ({ task, score: similarity(text, candidateText(task)) }))
    .sort((a, b) => b.score - a.score || a.task.id.localeCompare(b.task.id))
    .slice(0, TOP_K);
}

function toCandidate(
  entry: { task: MockTask; score: number },
  index: number,
  judgment: Judgment | null,
): DecisionCandidate {
  return {
    key: `c${index + 1}`,
    taskId: entry.task.id,
    name: entry.task.name,
    steps: entry.task.steps.map((step) => step.text),
    materialNames: entry.task.materials.map((ref) => ref.inputName),
    status: entry.task.status,
    negativeReason: entry.task.negativeReason,
    score: roundScore(entry.score),
    judgment,
  };
}

function clearJudgment(checkType: CheckType, random: () => number): Judgment {
  const confidence = roundScore(0.02 + random() * 0.12);
  return checkType === "duplicate"
    ? {
        key: "j-clear-duplicate",
        sameIntent: false,
        sameObjects: false,
        appliesSameReason: null,
        confidence,
        basis: "训练意图或操作对象不同，不构成重复",
      }
    : {
        key: "j-clear-negative",
        sameIntent: null,
        sameObjects: null,
        appliesSameReason: false,
        confidence,
        basis: "否定原因不适用于当前任务",
      };
}

export function buildDecisionLogs(
  state: MockState,
  task: MockTask,
  spec: DecisionSpec = {},
  createdAt?: string,
): DecisionLog[] {
  const random = seededRandom(`decision:${task.id}`);
  const at = createdAt ?? task.createdAt;
  const logs: DecisionLog[] = [];
  const target = targetText(task);

  // 1) 查重：只检索已通过任务
  const duplicateEntries = pickCandidates(state, task, ["approved"], false);
  const duplicateMatchIndex = spec.duplicateOfTaskId
    ? duplicateEntries.findIndex((entry) => entry.task.id === spec.duplicateOfTaskId)
    : -1;
  const duplicateUnavailable = spec.unavailableCheck === "duplicate";
  const duplicateConfidence = spec.duplicateConfidence ?? 0.94;

  const duplicateCandidates = duplicateEntries.map((entry, index) =>
    toCandidate(
      entry,
      index,
      index === duplicateMatchIndex
        ? {
            key: `j${index + 1}`,
            sameIntent: true,
            sameObjects: true,
            appliesSameReason: null,
            confidence: duplicateConfidence,
            basis: `与「${entry.task.name}」的训练意图一致，操作对象相同`,
          }
        : clearJudgment("duplicate", random),
    ),
  );

  let duplicateOutcome: DecisionOutcome = "clear";
  if (duplicateUnavailable) {
    duplicateOutcome = "unavailable";
  } else if (duplicateMatchIndex >= 0) {
    duplicateOutcome = "matched";
  }

  const duplicateMatched = duplicateCandidates[duplicateMatchIndex];
  logs.push({
    id: newId(),
    checkType: "duplicate",
    outcome: duplicateOutcome,
    evidence:
      duplicateOutcome === "matched"
        ? `与已通过任务「${duplicateMatched.name}」的训练意图和操作对象均相同（置信度 ${duplicateConfidence.toFixed(2)}，阈值 ${DISCARD_THRESHOLD.toFixed(2)}）`
        : duplicateOutcome === "unavailable"
          ? `判定模型调用失败：${spec.failureCode ?? "JUDGE_TIMEOUT"}`
          : duplicateCandidates.length === 0
            ? "已通过库中没有候选，直接放行"
            : `前 ${duplicateCandidates.length} 个已通过候选中没有训练意图与操作对象同时相同的任务`,
    targetSnapshot: target,
    candidates: duplicateCandidates,
    matchedCandidateKey: duplicateOutcome === "matched" ? duplicateMatched.key : null,
    embeddingVersion: EMBEDDING_VERSION,
    judgeVersion: JUDGE_VERSION,
    promptVersion: DUPLICATE_PROMPT_VERSION,
    policyVersion: POLICY_VERSION,
    createdAt: at,
    latencyMs: 180 + Math.floor(random() * 240),
    failureCode: duplicateOutcome === "unavailable" ? (spec.failureCode ?? "JUDGE_TIMEOUT") : null,
  });

  // 2) 否定原因检查：只检索带原因的人工拒绝任务
  const negativeEntries = pickCandidates(state, task, ["human_rejected"], true);
  const negativeMatchIndex = spec.negativeOfTaskId
    ? negativeEntries.findIndex((entry) => entry.task.id === spec.negativeOfTaskId)
    : -1;
  const negativeUnavailable = spec.unavailableCheck === "negative_reason";
  const negativeConfidence = spec.negativeConfidence ?? 0.92;

  if (duplicateOutcome === "matched") {
    logs.push({
      id: newId(),
      checkType: "negative_reason",
      outcome: "skipped",
      evidence: "查重已命中，否定原因检查跳过",
      targetSnapshot: target,
      candidates: negativeEntries.map((entry, index) => toCandidate(entry, index, null)),
      matchedCandidateKey: null,
      embeddingVersion: EMBEDDING_VERSION,
      judgeVersion: JUDGE_VERSION,
      promptVersion: NEGATIVE_PROMPT_VERSION,
      policyVersion: POLICY_VERSION,
      createdAt: at,
      latencyMs: 0,
      failureCode: null,
    });
    return logs;
  }

  const negativeCandidates = negativeEntries.map((entry, index) =>
    toCandidate(
      entry,
      index,
      index === negativeMatchIndex
        ? {
            key: `j${index + 1}`,
            sameIntent: null,
            sameObjects: null,
            appliesSameReason: true,
            confidence: negativeConfidence,
            basis: `与拒绝原因「${entry.task.negativeReason}」适用同一条否定原因`,
          }
        : clearJudgment("negative_reason", random),
    ),
  );

  let negativeOutcome: DecisionOutcome = "clear";
  if (negativeUnavailable) {
    negativeOutcome = "unavailable";
  } else if (negativeMatchIndex >= 0) {
    negativeOutcome = "matched";
  }
  const negativeMatched = negativeCandidates[negativeMatchIndex];

  logs.push({
    id: newId(),
    checkType: "negative_reason",
    outcome: negativeOutcome,
    evidence:
      negativeOutcome === "matched"
        ? `命中人工拒绝任务「${negativeMatched.name}」的否定原因：${negativeMatched.negativeReason}（置信度 ${negativeConfidence.toFixed(2)}）`
        : negativeOutcome === "unavailable"
          ? `判定模型调用失败：${spec.failureCode ?? "JUDGE_TIMEOUT"}`
          : negativeCandidates.length === 0
            ? "人工拒绝库中没有候选，直接放行"
            : `前 ${negativeCandidates.length} 个人工拒绝候选中没有命中同一条否定原因`,
    targetSnapshot: target,
    candidates: negativeCandidates,
    matchedCandidateKey: negativeOutcome === "matched" ? negativeMatched.key : null,
    embeddingVersion: EMBEDDING_VERSION,
    judgeVersion: JUDGE_VERSION,
    promptVersion: NEGATIVE_PROMPT_VERSION,
    policyVersion: POLICY_VERSION,
    createdAt: at,
    latencyMs: 160 + Math.floor(random() * 260),
    failureCode: negativeOutcome === "unavailable" ? (spec.failureCode ?? "JUDGE_TIMEOUT") : null,
  });

  return logs;
}

/** 机器舍弃依据：末端判定里命中的那一条。 */
export function matchedDecision(task: MockTask): DecisionLog | null {
  return task.decisionLogs.find((log) => log.outcome === "matched") ?? null;
}

export function decisionById(task: MockTask, decisionId: string): DecisionLog | null {
  return task.decisionLogs.find((log) => log.id === decisionId) ?? null;
}

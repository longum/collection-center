/**
 * Mock 生成与规则 Agent：按槽位揭示任务、推进批次状态、发布新规则版本。
 * 真实的 Agent Loop 在后端 Worker 里，这里只模拟可观察的行为。
 */
import type { Category, RuleEntry, RuleVersion, TaskInput } from "../types";
import {
  categoryById,
  isoAt,
  nowIso,
  type MockBatch,
  type MockState,
  type MockTask,
  type SlotKind,
} from "./core";
import { buildDecisionLogs } from "./decisions";
import { newId, seededRandom, stableId } from "./ids";
import { normalizeName, similarity } from "./text";
import { createTask } from "./tasks";

export const GENERATION_MODEL_VERSION = "opencode-go/deepseek-v4.1-flash@2026-11-20";
export const RULE_AGENT_MODEL_VERSION = "opencode-go/deepseek-v4.1-flash@2026-11-20";
export const RULE_AGENT_PROMPT_VERSION = "rule-agent-v2";
export const MAX_RULES = 80;

export interface CandidateTemplate {
  name: string;
  materials: string[];
  steps: { text: string; materialNames: string[] }[];
}

export interface CandidatePool {
  variants: string[];
  templates: CandidateTemplate[];
}

const POOLS: Record<string, CandidatePool> = {
  kitchen: {
    variants: ["陶瓷马克杯", "玻璃水杯", "不锈钢保温杯", "陶瓷碗", "保鲜盒", "抽屉收纳盒"],
    templates: [
      {
        name: "把{{m}}放进抽屉收纳盒",
        materials: ["{{m}}", "抽屉收纳盒"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放进抽屉收纳盒", materialNames: ["{{m}}", "抽屉收纳盒"] },
        ],
      },
      {
        name: "用厨房海绵擦拭{{m}}",
        materials: ["厨房海绵", "{{m}}"],
        steps: [
          { text: "手臂抓取厨房海绵", materialNames: ["厨房海绵"] },
          { text: "手臂用厨房海绵擦拭{{m}}", materialNames: ["厨房海绵", "{{m}}"] },
        ],
      },
      {
        name: "把{{m}}摆到木质托盘",
        materials: ["{{m}}", "木质托盘"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆到木质托盘", materialNames: ["{{m}}", "木质托盘"] },
        ],
      },
      {
        name: "把{{m}}放进冰箱",
        materials: ["{{m}}", "冰箱"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂拉开冰箱门", materialNames: ["冰箱"] },
          { text: "手臂将{{m}}放进冰箱", materialNames: ["{{m}}", "冰箱"] },
          { text: "手臂关上冰箱门", materialNames: ["冰箱"] },
        ],
      },
      {
        name: "把洗洁精瓶放到水槽边",
        materials: ["洗洁精瓶"],
        steps: [
          { text: "手臂抓取洗洁精瓶", materialNames: ["洗洁精瓶"] },
          { text: "手臂将洗洁精瓶放到水槽边", materialNames: ["洗洁精瓶"] },
        ],
      },
    ],
  },
  retail: {
    variants: ["纸箱", "促销立牌", "扫码枪", "分拣筐", "价签"],
    templates: [
      {
        name: "把{{m}}放到商品货架",
        materials: ["{{m}}", "商品货架"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放到商品货架", materialNames: ["{{m}}", "商品货架"] },
        ],
      },
      {
        name: "用扫码枪扫描{{m}}",
        materials: ["扫码枪", "{{m}}"],
        steps: [
          { text: "手臂抓取扫码枪", materialNames: ["扫码枪"] },
          { text: "手臂用扫码枪扫描{{m}}", materialNames: ["扫码枪", "{{m}}"] },
        ],
      },
      {
        name: "把{{m}}摆正到货架层板",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆正到货架层板", materialNames: ["{{m}}"] },
        ],
      },
      {
        name: "把{{m}}放入回收区",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放入回收区", materialNames: ["{{m}}"] },
        ],
      },
    ],
  },
  lab: {
    variants: ["实验室烧杯", "锥形瓶", "试管架", "试剂瓶", "移液枪"],
    templates: [
      {
        name: "把{{m}}放到试管架",
        materials: ["{{m}}", "试管架"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放到试管架", materialNames: ["{{m}}", "试管架"] },
        ],
      },
      {
        name: "把{{m}}放入清洗槽",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放入清洗槽", materialNames: ["{{m}}"] },
        ],
      },
      {
        name: "用记号笔标记{{m}}",
        materials: ["记号笔", "{{m}}"],
        steps: [
          { text: "手臂抓取记号笔", materialNames: ["记号笔"] },
          { text: "手臂用记号笔标记{{m}}", materialNames: ["记号笔", "{{m}}"] },
        ],
      },
      {
        name: "把{{m}}摆到金属托盘",
        materials: ["{{m}}", "金属托盘"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆到金属托盘", materialNames: ["{{m}}", "金属托盘"] },
        ],
      },
    ],
  },
  restaurant: {
    variants: ["菜单夹", "餐巾纸盒", "餐具收纳篮"],
    templates: [
      {
        name: "把{{m}}放到餐桌",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放到餐桌", materialNames: ["{{m}}"] },
        ],
      },
      {
        name: "把{{m}}收回备餐台",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}收回备餐台", materialNames: ["{{m}}"] },
        ],
      },
      {
        name: "整理{{m}}",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆放整齐", materialNames: ["{{m}}"] },
        ],
      },
    ],
  },
  office: {
    variants: ["键盘", "鼠标", "文件夹", "便利贴", "订书机", "笔筒"],
    templates: [
      {
        name: "把{{m}}放回桌面",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放回桌面", materialNames: ["{{m}}"] },
        ],
      },
      {
        name: "把{{m}}放入笔筒",
        materials: ["{{m}}", "笔筒"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放入笔筒", materialNames: ["{{m}}", "笔筒"] },
        ],
      },
      {
        name: "把{{m}}摆到文件架",
        materials: ["{{m}}", "文件架"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆到文件架", materialNames: ["{{m}}", "文件架"] },
        ],
      },
    ],
  },
  coldchain: {
    variants: ["冰袋", "冷链保温箱", "金属托盘"],
    templates: [
      {
        name: "把{{m}}放入冷链保温箱",
        materials: ["{{m}}", "冷链保温箱"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放入冷链保温箱", materialNames: ["{{m}}", "冷链保温箱"] },
        ],
      },
      {
        name: "把{{m}}放到金属托盘",
        materials: ["{{m}}", "金属托盘"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放到金属托盘", materialNames: ["{{m}}", "金属托盘"] },
        ],
      },
    ],
  },
  sports: {
    variants: ["羽毛球", "乒乓球", "球筒", "球盒"],
    templates: [
      {
        name: "把{{m}}放入{{m2}}",
        materials: ["{{m}}", "{{m2}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放入{{m2}}", materialNames: ["{{m}}", "{{m2}}"] },
        ],
      },
      {
        name: "整理{{m}}",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆放整齐", materialNames: ["{{m}}"] },
        ],
      },
    ],
  },
};

const MUTATIONS: [string, string][] = [
  ["放进", "放入"],
  ["放到", "摆放到"],
  ["摆到", "摆放到"],
  ["放入", "放到"],
  ["抓取", "拿起"],
  ["取出", "拿出"],
  ["收回", "放回"],
  ["补充", "添加"],
  ["整理", "归整"],
  ["回收", "收走"],
  ["贴到", "粘贴到"],
  ["插入", "放进"],
  ["端到", "送到"],
  ["摆正", "摆齐"],
  ["擦洗", "擦拭"],
];

function applyVariants(template: CandidateTemplate, first: string, second: string): TaskInput {
  const replace = (text: string) => text.replaceAll("{{m2}}", second).replaceAll("{{m}}", first);
  return {
    name: replace(template.name),
    materials: template.materials.map(replace),
    steps: template.steps.map((step) => ({
      text: replace(step.text),
      materialNames: step.materialNames.map(replace),
    })),
  };
}

const CONTAINER_HINTS = ["盒", "架", "托盘", "箱", "筒", "篮", "垫", "格", "槽", "筐"];

function isContainerLike(name: string): boolean {
  return CONTAINER_HINTS.some((hint) => name.includes(hint));
}

function mutateText(text: string): string {
  for (const [from, to] of MUTATIONS) {
    if (text.includes(from)) return text.replace(from, to);
  }
  return `${text}（同义改写）`;
}

function deriveFromTask(task: MockTask): TaskInput {
  return {
    name: mutateText(task.name),
    materials: task.materials.map((ref) => ref.inputName),
    steps: task.steps.map((step) => ({
      text: mutateText(step.text),
      materialNames: step.materialRefIds
        .map((refId) => task.materials.find((ref) => ref.refId === refId)?.inputName ?? "")
        .filter(Boolean),
    })),
  };
}

function poolFor(state: MockState, category: Category, seedKey: string): CandidatePool {
  const known = POOLS[seedKey];
  if (known) return known;
  const variants = category.materialIds
    .map((id) => state.materials.find((material) => material.id === id)?.name)
    .filter((name): name is string => Boolean(name))
    .slice(0, 6);
  return {
    variants: variants.length > 0 ? variants : ["物品"],
    templates: [
      {
        name: "把{{m}}放到{{m2}}",
        materials: ["{{m}}", "{{m2}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放到{{m2}}", materialNames: ["{{m}}", "{{m2}}"] },
        ],
      },
      {
        name: "整理{{m}}",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}摆放整齐", materialNames: ["{{m}}"] },
        ],
      },
      {
        name: "回收{{m}}",
        materials: ["{{m}}"],
        steps: [
          { text: "手臂抓取{{m}}", materialNames: ["{{m}}"] },
          { text: "手臂将{{m}}放入回收容器", materialNames: ["{{m}}"] },
        ],
      },
    ],
  };
}

function pickFromPool(
  state: MockState,
  category: Category,
  seedKey: string,
  random: () => number,
): TaskInput {
  const pool = poolFor(state, category, seedKey);
  const template = pool.templates[Math.floor(random() * pool.templates.length)];
  const first = pool.variants[Math.floor(random() * pool.variants.length)];
  const usesSecond = template.name.includes("{{m2}}");
  const secondCandidates = usesSecond
    ? pool.variants.filter((name) => name !== first && isContainerLike(name))
    : [];
  const secondPool = secondCandidates.length > 0 ? secondCandidates : pool.variants;
  let second = secondPool[Math.floor(random() * secondPool.length)];
  if (second === first) {
    second = pool.variants[(pool.variants.indexOf(first) + 1) % pool.variants.length];
  }
  return applyVariants(template, first, second);
}

function isDuplicateInBatch(state: MockState, batch: MockBatch, input: TaskInput): boolean {
  const key = normalizeName(input.name);
  return state.tasks.some(
    (task) => task.batchId === batch.id && normalizeName(task.name) === key,
  );
}

/** 揭示一个槽位：决定归宿、生成任务与末端判定日志。 */
export function revealSlot(state: MockState, batch: MockBatch, seq: number): void {
  const category = categoryById(state, batch.categoryId);
  if (!category) return;
  const seedKey = categorySeedKey(state, category.id);
  const random = seededRandom(`${batch.id}:${seq}`);
  const roll = random();

  const approvedAll = state.tasks.filter((task) => task.status === "approved");
  const rejectedAll = state.tasks.filter(
    (task) => task.status === "human_rejected" && Boolean(task.negativeReason),
  );
  // 优先从同分类取样，避免演示数据出现跨场景的违和任务
  const approvedSame = approvedAll.filter((task) => task.categoryId === category.id);
  const rejectedSame = rejectedAll.filter((task) => task.categoryId === category.id);
  const approvedPool = approvedSame.length > 0 ? approvedSame : approvedAll;
  const rejectedPool = rejectedSame.length > 0 ? rejectedSame : rejectedAll;

  let kind: SlotKind = "review";
  let input: TaskInput;
  let duplicateOfTaskId: string | undefined;
  let negativeOfTaskId: string | undefined;

  if (roll < 0.12) {
    kind = "invalid";
    input = { name: "", materials: [], steps: [] };
  } else if (roll < 0.32 && approvedPool.length > 0) {
    kind = "dup";
    const source = approvedPool[Math.floor(random() * approvedPool.length)];
    input = deriveFromTask(source);
    duplicateOfTaskId = source.id;
  } else if (roll < 0.48 && rejectedPool.length > 0) {
    kind = "neg";
    const source = rejectedPool[Math.floor(random() * rejectedPool.length)];
    input = deriveFromTask(source);
    negativeOfTaskId = source.id;
  } else {
    input = pickFromPool(state, category, seedKey, random);
  }

  if (kind !== "invalid" && isDuplicateInBatch(state, batch, input)) {
    kind = "invalid";
  }

  if (kind === "invalid") {
    const invalidCodes = ["MISSING_OUTPUT", "DUPLICATE_IN_BATCH", "INVALID_STRUCTURE"];
    batch.sim.slots.push({
      seq,
      kind: "invalid",
      taskId: null,
      invalidCode: invalidCodes[Math.floor(random() * invalidCodes.length)],
    });
    return;
  }

  const task = createTask(state, {
    categoryId: batch.categoryId,
    batchId: batch.id,
    batchSeq: seq,
    ruleVersionId: batch.ruleVersionId,
    generationModelVersion: GENERATION_MODEL_VERSION,
    name: input.name,
    materials: input.materials,
    steps: input.steps,
    status: kind === "review" ? "pending_review" : "machine_discarded",
    source: "generated",
    createdAt: isoAt(Date.now()),
    discardCheck: kind === "dup" ? "duplicate" : kind === "neg" ? "negative_reason" : null,
  });
  task.decisionLogs = buildDecisionLogs(
    state,
    task,
    { duplicateOfTaskId, negativeOfTaskId },
    task.createdAt,
  );
  batch.sim.slots.push({ seq, kind, taskId: task.id, invalidCode: null });
}

/**
 * 演示分类的 ID 由 `stableId("category:<seedKey>")` 生成，
 * 这里直接反查，保证从 localStorage 恢复状态后仍能命中对应的模板池。
 */
const SEED_KEYS = ["kitchen", "retail", "lab", "restaurant", "office", "coldchain", "sports"];
const ID_TO_SEED_KEY = new Map(SEED_KEYS.map((key) => [stableId(`category:${key}`), key]));
const SEED_KEYS_BY_ID = new Map<string, string>();

export function registerSeedKey(categoryId: string, seedKey: string): void {
  SEED_KEYS_BY_ID.set(categoryId, seedKey);
}

export function categorySeedKey(state: MockState, categoryId: string): string {
  const registered = SEED_KEYS_BY_ID.get(categoryId) ?? ID_TO_SEED_KEY.get(categoryId);
  if (registered) return registered;
  const category = categoryById(state, categoryId);
  return category ? category.name : categoryId;
}

/** 推进批次：生成中揭示槽位，规则更新中到点发布新版本。 */
export function advanceBatch(state: MockState, batch: MockBatch, nowMs: number): boolean {
  let changed = false;
  if (batch.status === "generating") {
    const sim = batch.sim;
    while (sim.revealed < sim.total && nowMs >= sim.nextAtMs) {
      const group = Math.min(sim.groupSize, sim.total - sim.revealed);
      for (let index = 0; index < group; index += 1) {
        revealSlot(state, batch, sim.revealed + 1);
        sim.revealed += 1;
      }
      sim.nextAtMs = nowMs + sim.stepMs;
      changed = true;
      if (sim.failMode === "generation" && sim.failAtSeq != null && sim.revealed >= sim.failAtSeq) {
        batch.status = "generation_failed";
        batch.error = {
          code: "MODEL_UNAVAILABLE",
          failedItemSeq: sim.failAtSeq,
          retryable: true,
        };
        batch.updatedAt = isoAt(nowMs);
        return true;
      }
    }
    if (sim.revealed >= sim.total) {
      batch.status = "reviewing";
      batch.reviewReadyAt = isoAt(nowMs);
      batch.updatedAt = isoAt(nowMs);
      const category = categoryById(state, batch.categoryId);
      if (category) {
        category.runState = "reviewing";
        category.updatedAt = isoAt(nowMs);
      }
      changed = true;
    }
  }

  if (batch.status === "updating_rules" && batch.sim.rulesReadyAtMs != null && nowMs >= batch.sim.rulesReadyAtMs) {
    if (batch.sim.failMode === "rules") {
      batch.status = "rules_failed";
      batch.error = { code: "RULE_AGENT_FAILED", failedItemSeq: null, retryable: true };
      batch.updatedAt = isoAt(nowMs);
      return true;
    }
    publishRuleVersion(state, batch, nowMs);
    changed = true;
  }

  if (changed) batch.updatedAt = isoAt(nowMs);
  return changed;
}

export function advanceAll(state: MockState, nowMs: number): boolean {
  let changed = false;
  for (const batch of state.batches) {
    if (advanceBatch(state, batch, nowMs)) changed = true;
  }
  return changed;
}

function deriveProhibition(reason: string): string {
  const text = reason.trim().replace(/[。.！!？?；;]+$/u, "");
  const prohibition = text.startsWith("不要") ? text : `不要生成${text}`;
  return Array.from(prohibition).slice(0, 500).join("");
}

/** Mock 规则 Agent：读本批未标记漏杀的人工拒绝，合并泛化后产出新版本。 */
export function mockRuleAgent(state: MockState, batch: MockBatch, current: RuleEntry[]): RuleEntry[] {
  const entries = current.map((entry) => ({ ...entry }));
  const rejected = state.tasks.filter(
    (task) =>
      task.batchId === batch.id &&
      task.status === "human_rejected" &&
      Boolean(task.negativeReason) &&
      task.missedCheck === null,
  );
  for (const task of rejected) {
    const reason = task.negativeReason ?? "";
    const covered = entries.some(
      (entry) =>
        similarity(entry.reason, reason) > 0.55 || similarity(entry.prohibition, reason) > 0.55,
    );
    if (covered) continue;
    const prohibition = deriveProhibition(reason);
    if (entries.some((entry) => similarity(entry.prohibition, prohibition) > 0.8)) continue;
    if (entries.length >= MAX_RULES) break;
    entries.push({
      key: `agent-${newId().slice(0, 8)}`,
      prohibition,
      reason: Array.from(reason).slice(0, 500).join(""),
    });
  }
  return entries;
}

export function publishRuleVersion(state: MockState, batch: MockBatch, nowMs: number): RuleVersion {
  const category = categoryById(state, batch.categoryId);
  if (!category) throw new Error("分类不存在");
  const active = state.ruleVersions.find((version) => version.id === category.activeRuleVersionId);
  const maxVersion = state.ruleVersions
    .filter((version) => version.categoryId === category.id)
    .reduce((max, version) => Math.max(max, version.version), 0);
  const content = mockRuleAgent(state, batch, active?.content ?? []);
  const created: RuleVersion = {
    id: newId(),
    categoryId: category.id,
    version: maxVersion + 1,
    source: "agent",
    parentId: category.activeRuleVersionId,
    restoredFromId: null,
    sourceBatchId: batch.id,
    createdBy: null,
    modelVersion: RULE_AGENT_MODEL_VERSION,
    promptVersion: RULE_AGENT_PROMPT_VERSION,
    createdAt: isoAt(nowMs),
    isActive: true,
    content,
  };
  for (const version of state.ruleVersions) {
    if (version.categoryId === category.id) version.isActive = false;
  }
  state.ruleVersions.push(created);
  category.activeRuleVersionId = created.id;
  category.activeRuleVersion = created.version;
  category.activeBatchId = null;
  category.runState = "idle";
  category.updatedAt = isoAt(nowMs);
  batch.resultingRuleVersionId = created.id;
  batch.status = "completed";
  batch.completedAt = isoAt(nowMs);
  batch.error = null;
  batch.updatedAt = isoAt(nowMs);
  return created;
}

export function createSim(total: number, nowMs: number, revealed = 0): MockBatch["sim"] {
  const stepMs = Math.max(120, Math.min(900, Math.round(14000 / Math.max(total, 1))));
  return {
    total,
    revealed,
    nextAtMs: nowMs + stepMs,
    stepMs,
    groupSize: total > 120 ? Math.ceil(total / 120) : 1,
    failMode: null,
    failAtSeq: null,
    rulesReadyAtMs: null,
    slots: [],
  };
}

export function nowIsoForMock(): string {
  return nowIso();
}

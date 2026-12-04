/** Mock 端点实现：签名与 docs/api-contract.md 一致。 */
import { ApiError } from "../errors";
import { taskInputSchema } from "../forms";
import type {
  AuditDetail,
  AuditSummary,
  Batch,
  Category,
  CheckType,
  DecisionTarget,
  EvaluationExportRow,
  EvaluationSnapshot,
  Material,
  MaterialListItem,
  Page,
  RuleDiff,
  RuleEntry,
  RuleEntryInput,
  RuleVersion,
  TaskExportMaterial,
  TaskExportRow,
  TaskInput,
  TaskLibrary,
  TaskStatus,
  TaskSummary,
} from "../types";
import {
  MAX_EXPORT_ROWS,
  auditForTask,
  batchById,
  categoryById,
  computeProgress,
  currentUser,
  fail,
  filterDigest,
  isoAt,
  nowIso,
  nowMs,
  paginate,
  queryBool,
  queryInt,
  queryString,
  requireRole,
  toBatch,
  toRuleSummary,
  toTaskDetail,
  toTaskSummary,
  toUser,
  validationError,
  visibleTasks,
  type MockBatch,
  type MockState,
  type MockTask,
  type Query,
} from "./core";
import { decisionById, matchedDecision } from "./decisions";
import { advanceAll, createSim } from "./generator";
import { newId } from "./ids";
import {
  activeMaterials,
  approvedTaskCount,
  canonicalMaterial,
  createMaterial,
  mergeMaterials,
  searchMaterials,
  sortMaterials,
  toListItem,
  toRefMaterial,
  validateAliases,
  validateQuantity,
} from "./materials";
import { normalizeName } from "./text";
import {
  pendingCount,
  rebuildTaskContent,
  unconfirmedDetails,
} from "./tasks";

export interface HandlerContext {
  state: MockState;
  params: Record<string, string>;
  query: Query;
  body: unknown;
}

export interface HandlerResult {
  status: number;
  body: unknown;
}

export type Handler = (ctx: HandlerContext) => unknown;

export const created = (body: unknown): HandlerResult => ({ status: 201, body });
export const accepted = (body: unknown): HandlerResult => ({ status: 202, body });
export const noContent = (): HandlerResult => ({ status: 204, body: null });

export function isResult(value: unknown): value is HandlerResult {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as HandlerResult).status === "number" &&
    "body" in (value as HandlerResult)
  );
}

/* ------------------------------------------------------------------ */
/* 入参工具                                                            */
/* ------------------------------------------------------------------ */

function bodyObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    fail(400, "BAD_JSON", "请求体必须是 JSON 对象");
  }
  return body as Record<string, unknown>;
}

function textField(
  source: Record<string, unknown>,
  key: string,
  options: { min?: number; max: number; required?: boolean; path?: string },
): string | undefined {
  const path = options.path ?? key;
  const raw = source[key];
  if (raw === undefined || raw === null) {
    if (options.required === false) return undefined;
    validationError([{ path, message: `${path} 不能为空` }]);
  }
  if (typeof raw !== "string") {
    validationError([{ path, message: `${path} 必须是字符串` }]);
  }
  const value = raw.trim();
  const min = options.min ?? 1;
  if (Array.from(value).length < min) {
    validationError([{ path, message: `${path} 至少 ${min} 个字` }]);
  }
  if (Array.from(value).length > options.max) {
    validationError([{ path, message: `${path} 最多 ${options.max} 个字` }]);
  }
  return value;
}

function intField(
  source: Record<string, unknown>,
  key: string,
  options: { min: number; max: number; path?: string },
): number {
  const path = options.path ?? key;
  const raw = source[key];
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    validationError([{ path, message: `${path} 必须是整数` }]);
  }
  if (raw < options.min || raw > options.max) {
    validationError([{ path, message: `${path} 必须在 ${options.min}–${options.max} 之间` }]);
  }
  return raw;
}

function stringArray(source: Record<string, unknown>, key: string, max: number): string[] {
  const raw = source[key];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) validationError([{ path: key, message: `${key} 必须是数组` }]);
  if (raw.length > max) validationError([{ path: key, message: `${key} 最多 ${max} 项` }]);
  return raw.map((item, index) => {
    if (typeof item !== "string") {
      validationError([{ path: `${key}.${index}`, message: `${key} 的元素必须是字符串` }]);
    }
    return item.trim();
  });
}

function revisionField(body: Record<string, unknown>): number {
  return intField(body, "revision", { min: 1, max: 2147483647 });
}

function parseTime(value: string | undefined, key: string): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    validationError([{ path: key, message: `${key} 必须是 RFC 3339 时间` }]);
  }
  return parsed;
}

/* ------------------------------------------------------------------ */
/* 会话                                                                */
/* ------------------------------------------------------------------ */

const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_FAILURES = 5;

export const login: Handler = ({ state, body }) => {
  const input = bodyObject(body);
  const username = (textField(input, "username", { max: 60 }) ?? "").toLowerCase();
  const password = typeof input.password === "string" ? input.password : "";
  if (!username || !password) {
    validationError([{ path: "username", message: "用户名和密码不能为空" }]);
  }

  const now = nowMs();
  state.loginFailures = state.loginFailures.filter((item) => now - item.atMs < LOGIN_WINDOW_MS);
  const recent = state.loginFailures.filter((item) => item.username === username);
  if (recent.length >= LOGIN_MAX_FAILURES) {
    throw new ApiError({
      status: 429,
      code: "RATE_LIMITED",
      message: "登录失败次数过多",
      requestId: `mock-${newId().slice(0, 8)}`,
      retryAfterSeconds: 60,
    });
  }

  const user = state.users.find((item) => item.username === username);
  if (!user || !user.enabled || user.password !== password) {
    state.loginFailures.push({ username, atMs: now });
    fail(401, "INVALID_CREDENTIALS", "用户名或密码不正确");
  }
  state.session = {
    token: newId(),
    userId: user.id,
    expiresAt: isoAt(now + 12 * 60 * 60 * 1000),
  };
  return toUser(user);
};

export const me: Handler = ({ state }) => toUser(currentUser(state));

export const logout: Handler = ({ state }) => {
  currentUser(state);
  state.session = null;
  return noContent();
};

/* ------------------------------------------------------------------ */
/* 分类                                                                */
/* ------------------------------------------------------------------ */

function categoryOr404(state: MockState, id: string): Category {
  const category = categoryById(state, id);
  if (!category) fail(404, "NOT_FOUND", "分类不存在");
  return category;
}

function assertCategoryUnlocked(category: Category): void {
  if (category.activeBatchId) {
    fail(409, "CATEGORY_LOCKED", "分类运行中，已锁定", { activeBatchId: category.activeBatchId });
  }
}

function validateMaterialIds(state: MockState, ids: string[], path: string): string[] {
  const unique = [...new Set(ids)];
  if (unique.length > 500) {
    validationError([{ path, message: "关联物料最多 500 个" }]);
  }
  return unique.map((id, index) => {
    const material = state.materials.find((item) => item.id === id);
    if (!material) {
      validationError([{ path: `${path}.${index}`, message: "物料不存在" }]);
    }
    if (material.mergedIntoId) {
      fail(409, "MATERIAL_MERGED", "物料已被合并", { canonicalId: material.mergedIntoId });
    }
    return id;
  });
}

function validateExamples(value: unknown): TaskInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) validationError([{ path: "examples", message: "样例必须是数组" }]);
  if (value.length > 10) validationError([{ path: "examples", message: "样例最多 10 个" }]);
  return value.map((item, index) => {
    const parsed = taskInputSchema.safeParse(item);
    if (!parsed.success) {
      validationError(
        parsed.error.issues.map((issue) => ({
          path: `examples.${index}.${issue.path.join(".")}`,
          message: issue.message,
        })),
      );
    }
    return parsed.data;
  });
}

function assertNameFree(state: MockState, name: string, excludeId?: string): void {
  const key = normalizeName(name);
  const conflict = state.categories.find(
    (item) => item.id !== excludeId && normalizeName(item.name) === key,
  );
  if (conflict) fail(409, "NAME_CONFLICT", "分类名称已存在", { conflictingName: conflict.name });
}

export const listCategories: Handler = ({ state, query }) => {
  requireRole(state, "task_operations");
  const q = queryString(query, "q");
  const enabled = queryBool(query, "enabled");
  const runState = queryString(query, "runState");
  const items = state.categories
    .filter((category) => {
      if (q && !category.name.toLowerCase().includes(q.toLowerCase())) return false;
      if (enabled !== undefined && category.enabled !== enabled) return false;
      if (runState && category.runState !== runState) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  return paginate(items, query, filterDigest({ q, enabled, runState })) as Page<Category>;
};

export const createCategory: Handler = ({ state, body }) => {
  const user = requireRole(state, "task_operations");
  const input = bodyObject(body);
  const name = textField(input, "name", { max: 120 })!;
  assertNameFree(state, name);
  const sceneDescription = textField(input, "sceneDescription", { max: 4000, min: 0, required: false }) ?? "";
  const positiveGuidance =
    textField(input, "positiveGuidance", { max: 4000, min: 0, required: false }) ?? "";
  const examples = validateExamples(input.examples);
  const materialIds = validateMaterialIds(state, stringArray(input, "materialIds", 500), "materialIds");

  const now = nowIso();
  const categoryId = newId();
  const ruleVersion: RuleVersion = {
    id: newId(),
    categoryId,
    version: 1,
    source: "manual",
    parentId: null,
    restoredFromId: null,
    sourceBatchId: null,
    createdBy: user.id,
    modelVersion: null,
    promptVersion: null,
    createdAt: now,
    isActive: true,
    content: [],
  };
  const category: Category = {
    id: categoryId,
    name,
    enabled: true,
    sceneDescription,
    positiveGuidance,
    examples,
    materialIds,
    revision: 1,
    activeRuleVersionId: ruleVersion.id,
    activeRuleVersion: 1,
    activeBatchId: null,
    runState: "idle",
    createdAt: now,
    updatedAt: now,
  };
  state.categories.push(category);
  state.ruleVersions.push(ruleVersion);
  return created(category);
};

export const getCategory: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  return categoryOr404(state, params.categoryId);
};

export const patchCategory: Handler = ({ state, params, body }) => {
  requireRole(state, "task_operations");
  const category = categoryOr404(state, params.categoryId);
  const input = bodyObject(body);
  const revision = revisionField(input);
  assertCategoryUnlocked(category);
  if (revision !== category.revision) {
    fail(409, "STALE_REVISION", "分类已被修改", { currentRevision: category.revision });
  }

  if (input.name !== undefined) {
    const name = textField(input, "name", { max: 120 })!;
    assertNameFree(state, name, category.id);
    category.name = name;
  }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== "boolean") {
      validationError([{ path: "enabled", message: "enabled 必须是布尔值" }]);
    }
    category.enabled = input.enabled;
  }
  if (input.sceneDescription !== undefined) {
    category.sceneDescription = textField(input, "sceneDescription", {
      max: 4000,
      min: 0,
      required: false,
    }) ?? "";
  }
  if (input.positiveGuidance !== undefined) {
    category.positiveGuidance = textField(input, "positiveGuidance", {
      max: 4000,
      min: 0,
      required: false,
    }) ?? "";
  }
  if (input.examples !== undefined) {
    category.examples = validateExamples(input.examples);
  }
  if (input.materialIds !== undefined) {
    category.materialIds = validateMaterialIds(
      state,
      stringArray(input, "materialIds", 500),
      "materialIds",
    );
  }
  category.revision += 1;
  category.updatedAt = nowIso();
  return category;
};

/* ------------------------------------------------------------------ */
/* 规则版本                                                            */
/* ------------------------------------------------------------------ */

function ruleVersionsOf(state: MockState, categoryId: string): RuleVersion[] {
  return state.ruleVersions
    .filter((version) => version.categoryId === categoryId)
    .sort((a, b) => b.version - a.version);
}

export const listRules: Handler = ({ state, params, query }) => {
  requireRole(state, "task_operations");
  const category = categoryOr404(state, params.categoryId);
  const items = ruleVersionsOf(state, category.id).map(toRuleSummary);
  return paginate(items, query, filterDigest({ categoryId: category.id })) as Page<
    typeof items[number]
  >;
};

export const getRule: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  const category = categoryOr404(state, params.categoryId);
  const version = state.ruleVersions.find(
    (item) => item.id === params.versionId && item.categoryId === category.id,
  );
  if (!version) fail(404, "NOT_FOUND", "规则版本不存在");
  return version;
};

export const diffRules: Handler = ({ state, params, query }) => {
  requireRole(state, "task_operations");
  const category = categoryOr404(state, params.categoryId);
  const fromVersionId = queryString(query, "fromVersionId");
  const toVersionId = queryString(query, "toVersionId");
  if (!fromVersionId || !toVersionId) {
    validationError([{ path: "fromVersionId", message: "fromVersionId 与 toVersionId 必填" }]);
  }
  const from = state.ruleVersions.find(
    (item) => item.id === fromVersionId && item.categoryId === category.id,
  );
  const to = state.ruleVersions.find(
    (item) => item.id === toVersionId && item.categoryId === category.id,
  );
  if (!from || !to) fail(404, "NOT_FOUND", "规则版本不属于该分类");

  const fromMap = new Map(from.content.map((entry) => [entry.key, entry]));
  const toMap = new Map(to.content.map((entry) => [entry.key, entry]));
  const added: RuleEntry[] = [];
  const removed: RuleEntry[] = [];
  const changed: RuleDiff["changed"] = [];
  for (const [key, entry] of toMap) {
    const before = fromMap.get(key);
    if (!before) {
      added.push(entry);
    } else if (before.prohibition !== entry.prohibition || before.reason !== entry.reason) {
      changed.push({ key, before, after: entry });
    }
  }
  for (const [key, entry] of fromMap) {
    if (!toMap.has(key)) removed.push(entry);
  }
  const diff: RuleDiff = {
    fromVersionId: from.id,
    toVersionId: to.id,
    added,
    removed,
    changed,
  };
  return diff;
};

function normalizeRuleContent(
  content: unknown,
  activeContent: RuleEntry[],
): RuleEntry[] {
  if (!Array.isArray(content)) {
    validationError([{ path: "content", message: "content 必须是数组" }]);
  }
  if (content.length > 80) {
    validationError([{ path: "content", message: "每版规则最多 80 条" }]);
  }
  const activeKeys = new Set(activeContent.map((entry) => entry.key));
  const usedKeys = new Set<string>();
  return content.map((raw, index) => {
    if (typeof raw !== "object" || raw === null) {
      validationError([{ path: `content.${index}`, message: "规则条目必须是对象" }]);
    }
    const entry = raw as RuleEntryInput;
    const prohibition = textField(entry as unknown as Record<string, unknown>, "prohibition", {
      max: 500,
      path: `content.${index}.prohibition`,
    })!;
    const reason = textField(entry as unknown as Record<string, unknown>, "reason", {
      max: 500,
      path: `content.${index}.reason`,
    })!;
    let key = typeof entry.key === "string" ? entry.key.trim() : "";
    if (key && !activeKeys.has(key) && usedKeys.has(key)) {
      validationError([{ path: `content.${index}.key`, message: `key「${key}」重复` }]);
    }
    if (!key) {
      do {
        key = `r-${newId().slice(0, 8)}`;
      } while (usedKeys.has(key) || activeKeys.has(key));
    }
    if (usedKeys.has(key)) {
      validationError([{ path: `content.${index}.key`, message: `key「${key}」重复` }]);
    }
    usedKeys.add(key);
    return { key, prohibition, reason };
  });
}

function appendRuleVersion(
  state: MockState,
  category: Category,
  content: RuleEntry[],
  source: RuleVersion["source"],
  options: { restoredFromId?: string | null; createdBy: string },
): RuleVersion {
  const maxVersion = ruleVersionsOf(state, category.id).reduce(
    (max, version) => Math.max(max, version.version),
    0,
  );
  const version: RuleVersion = {
    id: newId(),
    categoryId: category.id,
    version: maxVersion + 1,
    source,
    parentId: category.activeRuleVersionId,
    restoredFromId: options.restoredFromId ?? null,
    sourceBatchId: null,
    createdBy: options.createdBy,
    modelVersion: null,
    promptVersion: null,
    createdAt: nowIso(),
    isActive: true,
    content,
  };
  for (const item of state.ruleVersions) {
    if (item.categoryId === category.id) item.isActive = false;
  }
  state.ruleVersions.push(version);
  category.activeRuleVersionId = version.id;
  category.activeRuleVersion = version.version;
  category.updatedAt = version.createdAt;
  return version;
}

export const createRuleVersion: Handler = ({ state, params, body }) => {
  const user = requireRole(state, "task_operations");
  const category = categoryOr404(state, params.categoryId);
  const input = bodyObject(body);
  const expected = textField(input, "expectedActiveVersionId", { max: 64 })!;
  assertCategoryUnlocked(category);
  if (expected !== category.activeRuleVersionId) {
    fail(409, "RULE_VERSION_CONFLICT", "活动规则版本已变化", {
      activeVersionId: category.activeRuleVersionId,
    });
  }
  const active = state.ruleVersions.find((item) => item.id === category.activeRuleVersionId);
  const content = normalizeRuleContent(input.content, active?.content ?? []);
  return created(appendRuleVersion(state, category, content, "manual", { createdBy: user.id }));
};

export const rollbackRule: Handler = ({ state, params, body }) => {
  const user = requireRole(state, "task_operations");
  const category = categoryOr404(state, params.categoryId);
  const input = bodyObject(body);
  const expected = textField(input, "expectedActiveVersionId", { max: 64 })!;
  const target = state.ruleVersions.find(
    (item) => item.id === params.versionId && item.categoryId === category.id,
  );
  if (!target) fail(404, "NOT_FOUND", "规则版本不存在");
  assertCategoryUnlocked(category);
  if (expected !== category.activeRuleVersionId) {
    fail(409, "RULE_VERSION_CONFLICT", "活动规则版本已变化", {
      activeVersionId: category.activeRuleVersionId,
    });
  }
  return created(
    appendRuleVersion(state, category, target.content.map((entry) => ({ ...entry })), "rollback", {
      restoredFromId: target.id,
      createdBy: user.id,
    }),
  );
};

/* ------------------------------------------------------------------ */
/* 物料                                                                */
/* ------------------------------------------------------------------ */

function materialOr404(state: MockState, id: string): Material {
  const material = state.materials.find((item) => item.id === id);
  if (!material) fail(404, "NOT_FOUND", "物料不存在");
  return material;
}

export const listMaterials: Handler = ({ state, query }) => {
  currentUser(state);
  const q = queryString(query, "q");
  const purchaseStatus = queryString(query, "purchaseStatus");
  const usedByApprovedOnly = queryBool(query, "usedByApprovedOnly");
  const items: MaterialListItem[] = sortMaterials(searchMaterials(state, q))
    .filter((material) => {
      if (purchaseStatus && material.purchaseStatus !== purchaseStatus) return false;
      if (usedByApprovedOnly && approvedTaskCount(state, material.id) === 0) return false;
      return true;
    })
    .map((material) => toListItem(state, material));
  return paginate(
    items,
    query,
    filterDigest({ q, purchaseStatus, usedByApprovedOnly }),
  ) as Page<MaterialListItem>;
};

export const getMaterial: Handler = ({ state, params }) => {
  currentUser(state);
  return materialOr404(state, params.materialId);
};

export const createMaterialEndpoint: Handler = ({ state, body }) => {
  requireRole(state, "material_purchasing");
  const input = bodyObject(body);
  const name = textField(input, "name", { max: 120 })!;
  const aliases = validateAliases(stringArray(input, "aliases", 100));
  const purchaseStatus = input.purchaseStatus === "purchased" ? "purchased" : "unpurchased";
  if (
    input.purchaseStatus !== undefined &&
    input.purchaseStatus !== "purchased" &&
    input.purchaseStatus !== "unpurchased"
  ) {
    validationError([{ path: "purchaseStatus", message: "purchaseStatus 取值不合法" }]);
  }
  const availableQuantity =
    input.availableQuantity === undefined
      ? 0
      : intField(input, "availableQuantity", { min: 0, max: 2147483647 });
  return created(
    createMaterial(state, name, { aliases, purchaseStatus, availableQuantity }),
  );
};

export const patchMaterial: Handler = ({ state, params, body }) => {
  requireRole(state, "material_purchasing");
  const material = materialOr404(state, params.materialId);
  const input = bodyObject(body);
  const revision = revisionField(input);
  if (material.mergedIntoId) {
    fail(409, "MATERIAL_MERGED", "物料已被合并", { canonicalId: material.mergedIntoId });
  }
  if (revision !== material.revision) {
    fail(409, "STALE_REVISION", "物料已被修改", { currentRevision: material.revision });
  }

  const nextName = input.name === undefined ? material.name : textField(input, "name", { max: 120 })!;
  const nextAliases =
    input.aliases === undefined ? material.aliases : validateAliases(stringArray(input, "aliases", 100));
  const keys = [nextName, ...nextAliases].map(normalizeName);
  if (new Set(keys).size !== keys.length) {
    validationError([{ path: "aliases", message: "名称与别名不能重复" }]);
  }
  for (const key of keys) {
    const conflict = activeMaterials(state).find(
      (item) =>
        item.id !== material.id &&
        [item.name, ...item.aliases].some((name) => normalizeName(name) === key),
    );
    if (conflict) {
      fail(409, "NAME_CONFLICT", "名称已被占用", {
        conflictingName: conflict.name,
        materialId: conflict.id,
      });
    }
  }

  if (input.purchaseStatus !== undefined) {
    if (input.purchaseStatus !== "purchased" && input.purchaseStatus !== "unpurchased") {
      validationError([{ path: "purchaseStatus", message: "purchaseStatus 取值不合法" }]);
    }
    material.purchaseStatus = input.purchaseStatus;
  }
  if (input.availableQuantity !== undefined) {
    material.availableQuantity = validateQuantity(
      intField(input, "availableQuantity", { min: 0, max: 2147483647 }),
    );
  }
  material.name = nextName;
  material.aliases = nextAliases;
  material.revision += 1;
  material.updatedAt = nowIso();
  return material;
};

export const mergeMaterial: Handler = ({ state, params, body }) => {
  requireRole(state, "material_purchasing");
  const source = materialOr404(state, params.sourceId);
  const input = bodyObject(body);
  const targetId = textField(input, "targetId", { max: 64 })!;
  const target = materialOr404(state, targetId);
  const sourceRevision = intField(input, "sourceRevision", { min: 1, max: 2147483647 });
  const targetRevision = intField(input, "targetRevision", { min: 1, max: 2147483647 });
  if (source.mergedIntoId) {
    fail(409, "MATERIAL_MERGED", "源物料已被合并", { canonicalId: source.mergedIntoId });
  }
  if (target.mergedIntoId) {
    fail(409, "MATERIAL_MERGED", "目标物料已被合并", { canonicalId: target.mergedIntoId });
  }
  if (sourceRevision !== source.revision) {
    fail(409, "STALE_REVISION", "源物料已被修改", { currentRevision: source.revision });
  }
  if (targetRevision !== target.revision) {
    fail(409, "STALE_REVISION", "目标物料已被修改", { currentRevision: target.revision });
  }
  const result = mergeMaterials(state, source.id, target.id);
  return {
    sourceId: source.id,
    target: result.target,
    affectedTaskCount: result.affectedTaskCount,
    affectedCategoryCount: result.affectedCategoryCount,
  };
};

/* ------------------------------------------------------------------ */
/* 批次                                                                */
/* ------------------------------------------------------------------ */

function batchOr404(state: MockState, id: string): MockBatch {
  const batch = batchById(state, id);
  if (!batch) fail(404, "NOT_FOUND", "批次不存在");
  return batch;
}

export const listBatches: Handler = ({ state, query }) => {
  requireRole(state, "task_operations");
  const categoryId = queryString(query, "categoryId");
  const status = queryString(query, "status");
  const items = state.batches
    .filter((batch) => {
      if (categoryId && batch.categoryId !== categoryId) return false;
      if (status && batch.status !== status) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .map((batch) => toBatch(state, batch));
  return paginate(items, query, filterDigest({ categoryId, status })) as Page<Batch>;
};

export const createBatch: Handler = ({ state, body }) => {
  const user = requireRole(state, "task_operations");
  const input = bodyObject(body);
  const categoryId = textField(input, "categoryId", { max: 64 })!;
  const count = intField(input, "count", { min: 1, max: 2000 });
  const category = categoryOr404(state, categoryId);
  if (!category.enabled) fail(409, "CATEGORY_DISABLED", "分类已停用");
  if (category.activeBatchId) {
    fail(409, "CATEGORY_LOCKED", "分类已有未完成批次", { activeBatchId: category.activeBatchId });
  }
  if (state.faults.indexNotReady) fail(503, "INDEX_NOT_READY", "向量索引未就绪");

  const now = nowMs();
  const batch: MockBatch = {
    id: newId(),
    categoryId: category.id,
    createdBy: user.id,
    status: "generating",
    ruleVersionId: category.activeRuleVersionId,
    resultingRuleVersionId: null,
    requestedCount: count,
    createdAt: isoAt(now),
    startedAt: isoAt(now),
    reviewReadyAt: null,
    submittedAt: null,
    submittedBy: null,
    completedAt: null,
    updatedAt: isoAt(now),
    progress: batchPlaceholder().progress,
    error: null,
    sim: createSim(count, now),
  };
  if (state.faults.generationFail) {
    batch.sim.failMode = "generation";
    batch.sim.failAtSeq = Math.max(1, Math.ceil(count * 0.4));
  }
  state.batches.push(batch);
  category.activeBatchId = batch.id;
  category.runState = "generating";
  category.updatedAt = isoAt(now);
  return created(toBatch(state, batch));
};

function batchPlaceholder(): Batch {
  return {
    id: "",
    categoryId: "",
    createdBy: "",
    status: "generating",
    ruleVersionId: "",
    resultingRuleVersionId: null,
    requestedCount: 0,
    createdAt: "",
    startedAt: null,
    reviewReadyAt: null,
    submittedAt: null,
    submittedBy: null,
    completedAt: null,
    updatedAt: "",
    progress: {
      generatedCount: 0,
      invalidCount: 0,
      filteredCount: 0,
      filterPassedCount: 0,
      machineDiscardedCount: 0,
      pendingReviewCount: 0,
      reviewApprovedCount: 0,
      humanRejectedCount: 0,
      restoredCount: 0,
      reviewApprovalRate: null,
    },
    error: null,
  };
}

export const getBatch: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  const batch = batchOr404(state, params.batchId);
  return toBatch(state, batch);
};

export const retryBatch: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  const batch = batchOr404(state, params.batchId);
  if (batch.status !== "generation_failed" && batch.status !== "rules_failed") {
    fail(409, "BATCH_STATE_CONFLICT", "只有失败批次可以重试");
  }
  const now = nowMs();
  if (batch.status === "generation_failed") {
    batch.status = "generating";
    batch.sim.failMode = null;
    batch.sim.failAtSeq = null;
    batch.sim.nextAtMs = now + 400;
  } else {
    batch.status = "updating_rules";
    batch.sim.failMode = null;
    batch.sim.rulesReadyAtMs = now + 5_000;
  }
  batch.error = null;
  batch.updatedAt = isoAt(now);
  return accepted(toBatch(state, batch));
};

export const submitBatch: Handler = ({ state, params }) => {
  const user = requireRole(state, "task_operations");
  const batch = batchOr404(state, params.batchId);
  if (batch.status !== "reviewing") {
    fail(409, "BATCH_STATE_CONFLICT", "只有待审核批次可以提交");
  }
  const progress = computeProgress(state, batch);
  if (progress.pendingReviewCount > 0) {
    fail(409, "REVIEW_INCOMPLETE", "还有任务未审核", {
      pendingCount: progress.pendingReviewCount,
    });
  }
  const now = nowMs();
  batch.status = "updating_rules";
  batch.submittedAt = isoAt(now);
  batch.submittedBy = user.id;
  batch.updatedAt = isoAt(now);
  batch.sim.rulesReadyAtMs = now + 6_000;
  batch.sim.failMode = state.faults.rulesFail ? "rules" : null;
  const category = categoryById(state, batch.categoryId);
  if (category) {
    category.runState = "updating_rules";
    category.updatedAt = isoAt(now);
  }
  return accepted(toBatch(state, batch));
};

/* ------------------------------------------------------------------ */
/* 审核                                                                */
/* ------------------------------------------------------------------ */

function reviewableTask(state: MockState, taskId: string): MockTask {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.status !== "pending_review" || !task.batchId) {
    fail(404, "NOT_FOUND", "待审核任务不存在");
  }
  const batch = batchById(state, task.batchId);
  if (!batch || batch.status !== "reviewing") fail(404, "NOT_FOUND", "批次尚未开放审核");
  return task;
}

export const listReviewTasks: Handler = ({ state, query }) => {
  requireRole(state, "task_operations");
  const categoryId = queryString(query, "categoryId");
  const batchId = queryString(query, "batchId");
  const openBatches = new Set(
    state.batches.filter((batch) => batch.status === "reviewing").map((batch) => batch.id),
  );
  const items = visibleTasks(state)
    .filter((task) => {
      if (task.status !== "pending_review" || !task.batchId) return false;
      if (!openBatches.has(task.batchId)) return false;
      if (categoryId && task.categoryId !== categoryId) return false;
      if (batchId && task.batchId !== batchId) return false;
      return true;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map(toTaskSummary);
  return paginate(items, query, filterDigest({ categoryId, batchId })) as Page<TaskSummary>;
};

export const getReviewTask: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  const task = reviewableTask(state, params.taskId);
  return toTaskDetail(task);
};

export const confirmMaterial: Handler = ({ state, params, body }) => {
  requireRole(state, "task_operations");
  const task = state.tasks.find((item) => item.id === params.taskId);
  if (!task) fail(404, "NOT_FOUND", "任务不存在");
  if (task.status !== "pending_review" && task.status !== "machine_discarded") {
    fail(409, "TASK_STATE_CONFLICT", "任务状态不允许确认物料");
  }
  if (task.status === "pending_review") {
    const batch = task.batchId ? batchById(state, task.batchId) : null;
    if (!batch || batch.status !== "reviewing") {
      fail(409, "TASK_STATE_CONFLICT", "批次尚未开放审核");
    }
  }
  const input = bodyObject(body);
  const revision = revisionField(input);
  if (revision !== task.revision) {
    fail(409, "STALE_REVISION", "任务已被修改", { currentRevision: task.revision });
  }
  const ref = task.materials.find((item) => item.refId === params.refId);
  if (!ref) fail(404, "NOT_FOUND", "物料引用不存在");
  if (ref.resolution !== "pending") {
    fail(409, "TASK_STATE_CONFLICT", "该引用已确认");
  }

  const choice = input.choice;
  if (choice === "existing") {
    const materialId = textField(input, "materialId", { max: 64 })!;
    const material = state.materials.find((item) => item.id === materialId);
    if (!material) fail(404, "NOT_FOUND", "物料不存在");
    if (material.mergedIntoId) {
      fail(409, "MATERIAL_MERGED", "物料已被合并", { canonicalId: material.mergedIntoId });
    }
    ref.resolution = "confirmed_existing";
    ref.material = toRefMaterial(state, material.id);
    ref.candidates = [
      {
        materialId: material.id,
        name: material.name,
        matchedName: material.name,
        score: 1,
        purchaseStatus: material.purchaseStatus,
        availableQuantity: material.availableQuantity,
      },
      ...ref.candidates.filter((item) => item.materialId !== material.id),
    ].slice(0, 5);
  } else if (choice === "new") {
    const name = textField(input, "name", { max: 120 })!;
    const created = createMaterial(state, name);
    ref.resolution = "confirmed_new";
    ref.material = toRefMaterial(state, created.id);
  } else {
    validationError([{ path: "choice", message: "choice 必须是 existing 或 new" }]);
  }

  task.pendingMaterialCount = pendingCount(task);
  task.revision += 1;
  task.updatedAt = nowIso();
  return toTaskDetail(task);
};

export const decideTask: Handler = ({ state, params, body }) => {
  requireRole(state, "task_operations");
  const task = state.tasks.find((item) => item.id === params.taskId);
  if (!task) fail(404, "NOT_FOUND", "任务不存在");
  if (task.status !== "pending_review") {
    fail(409, "TASK_STATE_CONFLICT", "任务已裁决");
  }
  const batch = task.batchId ? batchById(state, task.batchId) : null;
  if (!batch || batch.status !== "reviewing") {
    fail(409, "TASK_STATE_CONFLICT", "批次尚未开放审核");
  }

  const input = bodyObject(body);
  const revision = revisionField(input);
  if (revision !== task.revision) {
    fail(409, "STALE_REVISION", "任务已被修改", { currentRevision: task.revision });
  }
  const action = input.action;

  if (action === "approve") {
    if (task.pendingMaterialCount > 0) {
      fail(409, "UNCONFIRMED_MATERIALS", "存在待确认的新物料", {
        materials: unconfirmedDetails(task),
      });
    }
    task.status = "approved";
  } else if (action === "edit_approve") {
    const parsed = taskInputSchema.safeParse(input.task);
    if (!parsed.success) {
      validationError(
        parsed.error.issues.map((issue) => ({
          path: `task.${issue.path.join(".")}`,
          message: issue.message,
        })),
      );
    }
    const choices = Array.isArray(input.materialChoices) ? input.materialChoices : [];
    const result = rebuildTaskContent(state, task, parsed.data, choices);
    if (result.unconfirmed.length > 0) {
      fail(409, "UNCONFIRMED_MATERIALS", "存在待确认的新物料", {
        materials: result.unconfirmed,
      });
    }
    task.status = "approved";
  } else if (action === "reject") {
    const negativeReason = textField(input, "negativeReason", { max: 2000 })!;
    const missedCheck = input.missedCheck;
    if (
      missedCheck !== undefined &&
      missedCheck !== null &&
      missedCheck !== "duplicate" &&
      missedCheck !== "negative_reason"
    ) {
      validationError([{ path: "missedCheck", message: "missedCheck 取值不合法" }]);
    }
    task.status = "human_rejected";
    task.negativeReason = negativeReason;
    task.missedCheck = (missedCheck as CheckType | null | undefined) ?? null;
  } else {
    validationError([{ path: "action", message: "action 必须是 approve、edit_approve 或 reject" }]);
  }

  task.revision += 1;
  task.updatedAt = nowIso();
  return toTaskDetail(task);
};

/* ------------------------------------------------------------------ */
/* 审计                                                                */
/* ------------------------------------------------------------------ */

function toAuditDetail(state: MockState, audit: AuditSummary): AuditDetail {
  const task = state.tasks.find((item) => item.id === audit.taskId);
  if (!task) fail(404, "NOT_FOUND", "任务不存在");
  const decision = decisionById(task, audit.decisionId) ?? matchedDecision(task);
  if (!decision) fail(404, "NOT_FOUND", "判定日志不存在");
  return { ...audit, task: toTaskSummary(task), decision };
}

function evaluationSnapshot(
  task: MockTask,
  decisionId: string,
  humanNote: string | null,
): EvaluationSnapshot {
  const decision = decisionById(task, decisionId) ?? matchedDecision(task);
  if (!decision) fail(404, "NOT_FOUND", "判定日志不存在");
  return {
    target: decision.targetSnapshot as unknown as DecisionTarget,
    candidates: decision.candidates,
    policyVersion: decision.policyVersion,
    judgeVersion: decision.judgeVersion,
    promptVersion: decision.promptVersion,
    embeddingVersion: decision.embeddingVersion,
    originalOutcome: decision.outcome,
    matchedCandidateKey: decision.matchedCandidateKey,
    humanNote,
    negativeReason: task.negativeReason,
  };
}

export const createAuditSamples: Handler = ({ state, body }) => {
  const user = requireRole(state, "task_operations");
  const input = bodyObject(body);
  const count = intField(input, "count", { min: 1, max: 100 });
  const categoryId = input.categoryId ? textField(input, "categoryId", { max: 64 }) : undefined;
  const batchId = input.batchId ? textField(input, "batchId", { max: 64 }) : undefined;
  const checkType = input.checkType as CheckType | undefined;
  if (checkType !== undefined && checkType !== "duplicate" && checkType !== "negative_reason") {
    validationError([{ path: "checkType", message: "checkType 取值不合法" }]);
  }

  const sampled = new Set(state.audits.map((audit) => audit.taskId));
  const pool = state.tasks.filter((task) => {
    if (task.hidden || task.status !== "machine_discarded") return false;
    if (sampled.has(task.id)) return false;
    if (categoryId && task.categoryId !== categoryId) return false;
    if (batchId && task.batchId !== batchId) return false;
    if (checkType && task.discardCheck !== checkType) return false;
    return true;
  });

  // 无放回随机抽样
  const shuffled = [...pool];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  const picked = shuffled.slice(0, count);
  const now = nowIso();
  const items: AuditSummary[] = picked.map((task) => {
    const decision = matchedDecision(task);
    if (!decision) fail(500, "INTERNAL_ERROR", "舍弃任务缺少判定日志");
    const audit: AuditSummary = {
      id: newId(),
      taskId: task.id,
      decisionId: decision.id,
      sampledBy: user.id,
      sampledAt: now,
      label: null,
      labelNote: null,
      labeledBy: null,
      labeledAt: null,
      restoredBy: null,
      restoredAt: null,
    };
    state.audits.push(audit);
    task.audit = audit;
    return audit;
  });

  return created({ items, requestedCount: count, actualCount: items.length });
};

export const listAuditSamples: Handler = ({ state, query }) => {
  requireRole(state, "task_operations");
  const categoryId = queryString(query, "categoryId");
  const batchId = queryString(query, "batchId");
  const checkType = queryString(query, "checkType");
  const label = queryString(query, "label") ?? "pending";
  if (label !== "pending" && label !== "correct_discard" && label !== "false_positive") {
    validationError([{ path: "label", message: "label 取值不合法" }]);
  }
  const items = state.audits
    .filter((audit) => {
      const task = state.tasks.find((item) => item.id === audit.taskId);
      if (!task) return false;
      if (categoryId && task.categoryId !== categoryId) return false;
      if (batchId && task.batchId !== batchId) return false;
      if (checkType && task.discardCheck !== checkType) return false;
      if (label === "pending" && audit.label !== null) return false;
      if (label !== "pending" && audit.label !== label) return false;
      return true;
    })
    .sort((a, b) => a.sampledAt.localeCompare(b.sampledAt) || a.id.localeCompare(b.id));
  return paginate(items, query, filterDigest({ categoryId, batchId, checkType, label })) as Page<
    AuditSummary
  >;
};

export const getAuditSample: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  const audit = state.audits.find((item) => item.id === params.sampleId);
  if (!audit) fail(404, "NOT_FOUND", "审计样本不存在");
  return toAuditDetail(state, audit);
};

export const labelAuditSample: Handler = ({ state, params, body }) => {
  const user = requireRole(state, "task_operations");
  const audit = state.audits.find((item) => item.id === params.sampleId);
  if (!audit) fail(404, "NOT_FOUND", "审计样本不存在");
  if (audit.label !== null) fail(409, "AUDIT_ALREADY_LABELED", "样本已标注");
  const input = bodyObject(body);
  const label = input.label;
  if (label !== "correct_discard" && label !== "false_positive") {
    validationError([{ path: "label", message: "label 必须是 correct_discard 或 false_positive" }]);
  }
  const note = textField(input, "note", { max: 2000, min: 0, required: false }) ?? null;
  const now = nowIso();
  audit.label = label;
  audit.labelNote = note;
  audit.labeledBy = user.id;
  audit.labeledAt = now;

  const task = state.tasks.find((item) => item.id === audit.taskId);
  if (task) {
    const decision = decisionById(task, audit.decisionId) ?? matchedDecision(task);
    if (decision) {
      state.evaluations.push({
        id: newId(),
        taskId: task.id,
        auditSampleId: audit.id,
        source: "audit",
        checkType: decision.checkType,
        expectedMatch: label === "correct_discard",
        labeledBy: user.id,
        snapshot: evaluationSnapshot(task, audit.decisionId, note),
        createdAt: now,
      });
    }
  }
  return toAuditDetail(state, audit);
};

export const restoreTask: Handler = ({ state, params, body }) => {
  const user = requireRole(state, "task_operations");
  const task = state.tasks.find((item) => item.id === params.taskId);
  if (!task) fail(404, "NOT_FOUND", "任务不存在");
  if (task.status !== "machine_discarded") {
    fail(409, "TASK_STATE_CONFLICT", "只有机器舍弃的任务可以恢复");
  }
  const input = bodyObject(body);
  const revision = revisionField(input);
  if (revision !== task.revision) {
    fail(409, "STALE_REVISION", "任务已被修改", { currentRevision: task.revision });
  }
  if (input.confirmFalsePositive !== true) {
    validationError([{ path: "confirmFalsePositive", message: "必须确认这是误杀" }]);
  }
  const note = textField(input, "note", { max: 2000, min: 0, required: false }) ?? null;
  if (task.pendingMaterialCount > 0) {
    fail(409, "UNCONFIRMED_MATERIALS", "存在待确认的新物料", {
      materials: unconfirmedDetails(task),
    });
  }

  const now = nowIso();
  let audit = auditForTask(state, task.id);
  if (audit && audit.label === "correct_discard") {
    fail(409, "AUDIT_NOT_FALSE_POSITIVE", "样本已标注为舍弃正确");
  }
  if (!audit) {
    const decision = matchedDecision(task);
    if (!decision) fail(500, "INTERNAL_ERROR", "舍弃任务缺少判定日志");
    audit = {
      id: newId(),
      taskId: task.id,
      decisionId: decision.id,
      sampledBy: user.id,
      sampledAt: now,
      label: "false_positive",
      labelNote: note,
      labeledBy: user.id,
      labeledAt: now,
      restoredBy: null,
      restoredAt: null,
    };
    state.audits.push(audit);
    task.audit = audit;
    state.evaluations.push({
      id: newId(),
      taskId: task.id,
      auditSampleId: audit.id,
      source: "audit",
      checkType: decision.checkType,
      expectedMatch: false,
      labeledBy: user.id,
      snapshot: evaluationSnapshot(task, audit.decisionId, note),
      createdAt: now,
    });
  } else if (audit.label === null) {
    audit.label = "false_positive";
    audit.labelNote = note;
    audit.labeledBy = user.id;
    audit.labeledAt = now;
    const decision = decisionById(task, audit.decisionId) ?? matchedDecision(task);
    if (decision) {
      state.evaluations.push({
        id: newId(),
        taskId: task.id,
        auditSampleId: audit.id,
        source: "audit",
        checkType: decision.checkType,
        expectedMatch: false,
        labeledBy: user.id,
        snapshot: evaluationSnapshot(task, audit.decisionId, note),
        createdAt: now,
      });
    }
  }
  audit.restoredBy = user.id;
  audit.restoredAt = now;

  task.status = "approved";
  task.revision += 1;
  task.updatedAt = now;
  return toTaskDetail(task);
};

/* ------------------------------------------------------------------ */
/* 任务库                                                              */
/* ------------------------------------------------------------------ */

const LIBRARY_STATUS: Record<TaskLibrary, TaskStatus> = {
  approved: "approved",
  "human-rejected": "human_rejected",
  "machine-discarded": "machine_discarded",
};

function libraryOr404(library: string): TaskLibrary {
  if (library === "approved" || library === "human-rejected" || library === "machine-discarded") {
    return library;
  }
  fail(404, "NOT_FOUND", "任务库不存在");
}

function filterLibraryTasks(state: MockState, library: TaskLibrary, query: Query): MockTask[] {
  const status = LIBRARY_STATUS[library];
  const q = queryString(query, "q");
  const categoryId = queryString(query, "categoryId");
  const batchId = queryString(query, "batchId");
  const materialId = queryString(query, "materialId");
  const createdFrom = parseTime(queryString(query, "createdFrom"), "createdFrom");
  const createdTo = parseTime(queryString(query, "createdTo"), "createdTo");
  const negativeReason = queryString(query, "negativeReason");
  const checkType = queryString(query, "checkType");

  if (negativeReason && library !== "human-rejected") {
    validationError([{ path: "negativeReason", message: "否定原因筛选只适用于人工拒绝库" }]);
  }
  if (checkType && library !== "machine-discarded") {
    validationError([{ path: "checkType", message: "检查类型筛选只适用于机器舍弃库" }]);
  }

  return visibleTasks(state)
    .filter((task) => {
      if (task.status !== status) return false;
      if (q && !task.name.toLowerCase().includes(q.toLowerCase())) return false;
      if (categoryId && task.categoryId !== categoryId) return false;
      if (batchId && task.batchId !== batchId) return false;
      if (materialId) {
        const uses = task.materials.some(
          (ref) => ref.material && canonicalMaterial(state, ref.material.id)?.id === materialId,
        );
        if (!uses) return false;
      }
      const createdAt = Date.parse(task.createdAt);
      if (createdFrom !== undefined && createdAt < createdFrom) return false;
      if (createdTo !== undefined && createdAt >= createdTo) return false;
      if (
        negativeReason &&
        !(task.negativeReason ?? "").toLowerCase().includes(negativeReason.toLowerCase())
      ) {
        return false;
      }
      if (checkType && task.discardCheck !== checkType) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export const listLibraryTasks: Handler = ({ state, params, query }) => {
  requireRole(state, "task_operations");
  const library = libraryOr404(params.library);
  const items = filterLibraryTasks(state, library, query).map(toTaskSummary);
  return paginate(
    items,
    query,
    filterDigest({
      library,
      q: queryString(query, "q"),
      categoryId: queryString(query, "categoryId"),
      batchId: queryString(query, "batchId"),
      materialId: queryString(query, "materialId"),
      createdFrom: queryString(query, "createdFrom"),
      createdTo: queryString(query, "createdTo"),
      negativeReason: queryString(query, "negativeReason"),
      checkType: queryString(query, "checkType"),
    }),
  ) as Page<TaskSummary>;
};

export const getLibraryTask: Handler = ({ state, params }) => {
  requireRole(state, "task_operations");
  const library = libraryOr404(params.library);
  const task = state.tasks.find((item) => item.id === params.taskId);
  if (!task || task.status !== LIBRARY_STATUS[library]) fail(404, "NOT_FOUND", "任务不在该库中");
  return toTaskDetail(task);
};

function toExportRow(state: MockState, task: MockTask): TaskExportRow {
  const category = categoryById(state, task.categoryId);
  const materials: TaskExportMaterial[] = [];
  const seen = new Set<string>();
  for (const ref of task.materials) {
    const canonical = ref.material ? canonicalMaterial(state, ref.material.id) : null;
    if (canonical) {
      if (seen.has(canonical.id)) continue;
      seen.add(canonical.id);
      materials.push({
        materialId: canonical.id,
        name: canonical.name,
        purchaseStatus: canonical.purchaseStatus,
        availableQuantity: canonical.availableQuantity,
        unresolvedRefId: null,
      });
    } else {
      if (seen.has(ref.refId)) continue;
      seen.add(ref.refId);
      materials.push({
        materialId: null,
        name: ref.inputName,
        purchaseStatus: null,
        availableQuantity: null,
        unresolvedRefId: ref.refId,
      });
    }
  }

  const steps = task.steps.map((step) => {
    const materialIds: string[] = [];
    const unresolvedRefIds: string[] = [];
    for (const refId of step.materialRefIds) {
      const ref = task.materials.find((item) => item.refId === refId);
      if (!ref) continue;
      const canonical = ref.material ? canonicalMaterial(state, ref.material.id) : null;
      if (canonical) {
        if (!materialIds.includes(canonical.id)) materialIds.push(canonical.id);
      } else if (!unresolvedRefIds.includes(refId)) {
        unresolvedRefIds.push(refId);
      }
    }
    return { seq: step.seq, text: step.text, materialIds, unresolvedRefIds };
  });

  const row: TaskExportRow = {
    schemaVersion: 1,
    id: task.id,
    categoryId: task.categoryId,
    categoryName: category?.name ?? "",
    name: task.name,
    status: task.status,
    source: task.source,
    batchId: task.batchId,
    ruleVersionId: task.ruleVersionId,
    generationModelVersion: task.generationModelVersion,
    negativeReason: task.negativeReason,
    missedCheck: task.missedCheck,
    materials,
    steps,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
  if (task.discardCheck) {
    const decision = matchedDecision(task);
    if (decision) row.discardDecision = decision;
  }
  return row;
}

export interface DownloadPayload {
  filename: string;
  lines: string[];
}

export const exportLibraryTasks: Handler = ({ state, params, query }) => {
  requireRole(state, "task_operations");
  const library = libraryOr404(params.library);
  const tasks = filterLibraryTasks(state, library, query);
  if (tasks.length > MAX_EXPORT_ROWS) {
    fail(422, "EXPORT_LIMIT_EXCEEDED", "导出超过上限", { maxRows: MAX_EXPORT_ROWS });
  }
  const date = new Date().toISOString().slice(0, 10);
  return {
    filename: `tasks-${library}-${date}.ndjson`,
    lines: tasks.map((task) => JSON.stringify(toExportRow(state, task))),
  } satisfies DownloadPayload;
};

export const exportEvaluation: Handler = ({ state, query }) => {
  requireRole(state, "task_operations");
  const source = queryString(query, "source");
  const checkType = queryString(query, "checkType");
  const createdFrom = parseTime(queryString(query, "createdFrom"), "createdFrom");
  const createdTo = parseTime(queryString(query, "createdTo"), "createdTo");
  const rows = state.evaluations.filter((item) => {
    if (source && item.source !== source) return false;
    if (checkType && item.checkType !== checkType) return false;
    const createdAt = Date.parse(item.createdAt);
    if (createdFrom !== undefined && createdAt < createdFrom) return false;
    if (createdTo !== undefined && createdAt >= createdTo) return false;
    return true;
  });
  if (rows.length > MAX_EXPORT_ROWS) {
    fail(422, "EXPORT_LIMIT_EXCEEDED", "导出超过上限", { maxRows: MAX_EXPORT_ROWS });
  }
  const date = new Date().toISOString().slice(0, 10);
  const lines = rows.map((item) => {
    const row: EvaluationExportRow = {
      schemaVersion: 1,
      id: item.id,
      taskId: item.taskId,
      source: item.source,
      checkType: item.checkType,
      expectedMatch: item.expectedMatch,
      labeledBy: item.labeledBy,
      createdAt: item.createdAt,
      snapshot: item.snapshot as unknown as Record<string, unknown>,
    };
    return JSON.stringify(row);
  });
  return { filename: `evaluation-${date}.ndjson`, lines } satisfies DownloadPayload;
};

/* ------------------------------------------------------------------ */
/* Mock 自管理（仅演示用）                                             */
/* ------------------------------------------------------------------ */

export const resetMock: Handler = () => {
  return { ok: true };
};

export const setFaults: Handler = ({ state, body }) => {
  const input = bodyObject(body);
  const next = { ...state.faults };
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    if (typeof input[key] === "boolean") next[key] = input[key] as boolean;
  }
  state.faults = next;
  return { faults: state.faults };
};

export const getFaults: Handler = ({ state }) => ({ faults: state.faults });

export const advanceMock: Handler = ({ state }) => {
  advanceAll(state, nowMs());
  return { ok: true };
};

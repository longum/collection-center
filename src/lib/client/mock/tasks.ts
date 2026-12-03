/** Mock 任务域：建任务、解析物料引用、编辑后通过时重建内容。 */
import type {
  CheckType,
  MaterialChoice,
  MaterialRef,
  TaskInput,
  TaskSource,
  TaskStatus,
  TaskStep,
  UnconfirmedMaterialDetail,
} from "../types";
import { fail, nowIso, validationError, type MockState, type MockTask } from "./core";
import { newId } from "./ids";
import { createMaterial, resolveName, toRefMaterial } from "./materials";
import { normalizeName } from "./text";

export interface CreateTaskOptions {
  id?: string;
  categoryId: string;
  batchId: string | null;
  batchSeq: number | null;
  ruleVersionId: string | null;
  generationModelVersion: string | null;
  name: string;
  materials?: string[];
  steps: { text: string; materialNames: string[] }[];
  status: TaskStatus;
  source: TaskSource;
  createdAt?: string;
  negativeReason?: string | null;
  missedCheck?: CheckType | null;
  discardCheck?: CheckType | null;
  hidden?: boolean;
}

export function taskMaterialNames(input: TaskInput): string[] {
  const seen = new Map<string, string>();
  for (const name of input.materials) {
    const key = normalizeName(name);
    if (!seen.has(key)) seen.set(key, name.trim());
  }
  for (const step of input.steps) {
    for (const name of step.materialNames) {
      const key = normalizeName(name);
      if (!seen.has(key)) seen.set(key, name.trim());
    }
  }
  return [...seen.values()];
}

function buildRef(state: MockState, inputName: string): MaterialRef {
  const resolution = resolveName(state, inputName);
  let materialId: string | null = resolution.material?.id ?? null;
  let kind: MaterialRef["resolution"] = resolution.resolution;
  if (resolution.resolution === "auto_created") {
    const created = createMaterial(state, inputName);
    materialId = created.id;
  }
  return {
    refId: newId(),
    inputName,
    resolution: kind,
    material: materialId ? toRefMaterial(state, materialId) : null,
    candidates: resolution.candidates,
  };
}

export function pendingCount(task: MockTask): number {
  return task.materials.filter((ref) => ref.resolution === "pending").length;
}

export function buildSteps(task: MockTask, input: TaskInput): TaskStep[] {
  const byName = new Map<string, string>();
  for (const ref of task.materials) byName.set(normalizeName(ref.inputName), ref.refId);
  return input.steps.map((step, index) => ({
    seq: index + 1,
    text: step.text,
    materialRefIds: step.materialNames
      .map((name) => byName.get(normalizeName(name)))
      .filter((refId): refId is string => Boolean(refId)),
  }));
}

export function toInput(task: MockTask): TaskInput {
  return {
    name: task.name,
    materials: task.materials.map((ref) => ref.inputName),
    steps: task.steps.map((step) => ({
      text: step.text,
      materialNames: step.materialRefIds
        .map((refId) => task.materials.find((ref) => ref.refId === refId)?.inputName ?? "")
        .filter(Boolean),
    })),
  };
}

export function createTask(state: MockState, options: CreateTaskOptions): MockTask {
  const createdAt = options.createdAt ?? nowIso();
  const input: TaskInput = {
    name: options.name.trim(),
    materials: (options.materials ?? []).map((name) => name.trim()),
    steps: options.steps.map((step) => ({
      text: step.text.trim(),
      materialNames: step.materialNames.map((name) => name.trim()),
    })),
  };
  const task: MockTask = {
    id: options.id ?? newId(),
    name: input.name,
    categoryId: options.categoryId,
    batchId: options.batchId,
    batchSeq: options.batchSeq,
    status: options.status,
    source: options.source,
    revision: 1,
    createdAt,
    updatedAt: createdAt,
    pendingMaterialCount: 0,
    negativeReason: options.negativeReason ?? null,
    missedCheck: options.missedCheck ?? null,
    discardCheck: options.discardCheck ?? null,
    ruleVersionId: options.ruleVersionId,
    generationModelVersion: options.generationModelVersion,
    materials: [],
    steps: [],
    decisionLogs: [],
    audit: null,
    hidden: options.hidden ?? false,
    input,
  };
  task.materials = taskMaterialNames(input).map((name) => buildRef(state, name));
  task.steps = buildSteps(task, input);
  task.pendingMaterialCount = pendingCount(task);
  state.tasks.push(task);
  return task;
}

export interface RebuildResult {
  unconfirmed: UnconfirmedMaterialDetail[];
}

/**
 * 编辑后通过：名称未变的物料保留原引用（含已确认结果），
 * 新增或改名的物料重新解析，需要确认的交给 materialChoices。
 * 先做一遍不落库的解析，存在未确认项时整体拒绝，不产生部分修改。
 */
export function rebuildTaskContent(
  state: MockState,
  task: MockTask,
  input: TaskInput,
  choices: MaterialChoice[] = [],
): RebuildResult {
  const previous = new Map<string, MaterialRef>();
  for (const ref of task.materials) previous.set(normalizeName(ref.inputName), ref);

  const choiceByName = new Map<string, MaterialChoice>();
  for (const choice of choices) choiceByName.set(normalizeName(choice.inputName), choice);

  const names = taskMaterialNames(input);
  const plan: (
    | { kind: "keep"; ref: MaterialRef }
    | { kind: "existing"; name: string; materialId: string }
    | { kind: "new"; name: string; createName: string }
    | { kind: "resolve"; name: string }
    | { kind: "unconfirmed"; detail: UnconfirmedMaterialDetail }
  )[] = [];
  const unconfirmed: UnconfirmedMaterialDetail[] = [];

  for (const name of names) {
    const key = normalizeName(name);
    const existing = previous.get(key);
    if (existing) {
      plan.push({ kind: "keep", ref: existing });
      continue;
    }
    const choice = choiceByName.get(key);
    if (choice && choice.choice === "existing") {
      const material = state.materials.find((item) => item.id === choice.materialId);
      if (!material) {
        validationError([{ path: "materialChoices", message: `物料 ${choice.materialId} 不存在` }]);
      }
      if (material.mergedIntoId) {
        fail(409, "MATERIAL_MERGED", "所选物料已被合并", { canonicalId: material.mergedIntoId });
      }
      plan.push({ kind: "existing", name, materialId: material.id });
      continue;
    }
    if (choice && choice.choice === "new") {
      plan.push({ kind: "new", name, createName: choice.name });
      continue;
    }
    const resolution = resolveName(state, name);
    if (resolution.resolution === "pending") {
      const detail: UnconfirmedMaterialDetail = {
        inputName: name,
        refId: null,
        candidates: resolution.candidates,
      };
      plan.push({ kind: "unconfirmed", detail });
      unconfirmed.push(detail);
      continue;
    }
    plan.push({ kind: "resolve", name });
  }

  if (unconfirmed.length > 0) {
    return { unconfirmed };
  }

  const refs: MaterialRef[] = [];
  for (const step of plan) {
    if (step.kind === "keep") {
      refs.push(step.ref);
    } else if (step.kind === "existing") {
      const material = state.materials.find((item) => item.id === step.materialId)!;
      refs.push({
        refId: newId(),
        inputName: step.name,
        resolution: "confirmed_existing",
        material: toRefMaterial(state, material.id),
        candidates: [
          {
            materialId: material.id,
            name: material.name,
            matchedName: material.name,
            score: 1,
            purchaseStatus: material.purchaseStatus,
            availableQuantity: material.availableQuantity,
          },
        ],
      });
    } else if (step.kind === "new") {
      const created = createMaterial(state, step.createName);
      refs.push({
        refId: newId(),
        inputName: step.name,
        resolution: "confirmed_new",
        material: toRefMaterial(state, created.id),
        candidates: [],
      });
    } else if (step.kind === "resolve") {
      refs.push(buildRef(state, step.name));
    }
  }

  task.name = input.name.trim();
  task.input = {
    name: input.name.trim(),
    materials: names,
    steps: input.steps.map((step) => ({
      text: step.text.trim(),
      materialNames: step.materialNames.map((name) => name.trim()),
    })),
  };
  task.materials = refs;
  task.steps = buildSteps(task, task.input);
  task.pendingMaterialCount = pendingCount(task);
  return { unconfirmed: [] };
}

export function unconfirmedDetails(task: MockTask): UnconfirmedMaterialDetail[] {
  return task.materials
    .filter((ref) => ref.resolution === "pending")
    .map((ref) => ({
      inputName: ref.inputName,
      refId: ref.refId,
      candidates: ref.candidates,
    }));
}

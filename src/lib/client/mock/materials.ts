/** Mock 物料域：名称空间、解析、合并与采购统计。 */
import type {
  Material,
  MaterialHit,
  MaterialListItem,
  MaterialRefMaterial,
  PurchaseStatus,
} from "../types";
import { fail, nowIso, validationError, type MockState } from "./core";
import { newId } from "./ids";
import { normalizeName, roundScore, similarity } from "./text";

export const MATCH_THRESHOLD = 0.85;
export const MATCH_GAP = 0.1;
export const NEW_THRESHOLD = 0.4;
export const MAX_CANDIDATES = 5;

export function activeMaterials(state: MockState): Material[] {
  return state.materials.filter((material) => material.mergedIntoId === null);
}

export function canonicalMaterial(state: MockState, id: string | null): Material | null {
  let current = id ? state.materials.find((material) => material.id === id) : undefined;
  let guard = 0;
  while (current && current.mergedIntoId && guard < 10) {
    const next = state.materials.find((material) => material.id === current?.mergedIntoId);
    if (!next) break;
    current = next;
    guard += 1;
  }
  return current ?? null;
}

export function allNames(material: Material): string[] {
  return [material.name, ...material.aliases];
}

export function findNameConflict(
  state: MockState,
  key: string,
  excludeMaterialId?: string,
): { material: Material; matchedName: string } | null {
  for (const material of activeMaterials(state)) {
    if (excludeMaterialId && material.id === excludeMaterialId) continue;
    for (const name of allNames(material)) {
      if (normalizeName(name) === key) return { material, matchedName: name };
    }
  }
  return null;
}

export function approvedTaskCount(state: MockState, materialId: string): number {
  let count = 0;
  for (const task of state.tasks) {
    if (task.hidden || task.status !== "approved") continue;
    const uses = task.materials.some((ref) => {
      if (!ref.material) return false;
      return canonicalMaterial(state, ref.material.id)?.id === materialId;
    });
    if (uses) count += 1;
  }
  return count;
}

export function toListItem(state: MockState, material: Material): MaterialListItem {
  return { ...material, approvedTaskCount: approvedTaskCount(state, material.id) };
}

export function toRefMaterial(state: MockState, id: string): MaterialRefMaterial | null {
  const material = canonicalMaterial(state, id);
  if (!material) return null;
  return {
    id: material.id,
    name: material.name,
    purchaseStatus: material.purchaseStatus,
    availableQuantity: material.availableQuantity,
  };
}

export function searchMaterials(state: MockState, q: string | undefined): Material[] {
  const list = activeMaterials(state);
  if (!q) return list;
  const key = normalizeName(q);
  return list.filter((material) =>
    allNames(material).some((name) => normalizeName(name).includes(key)),
  );
}

export function sortMaterials(materials: Material[]): Material[] {
  return [...materials].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, "zh-Hans-CN");
    if (byName !== 0) return byName;
    return a.id.localeCompare(b.id);
  });
}

export interface NameResolution {
  resolution: "matched" | "pending" | "auto_created";
  material: Material | null;
  candidates: MaterialHit[];
}

/** 与架构一致的解析口径：精确匹配 → 相似度阈值 → 待确认 / 自动新建。 */
export function resolveName(state: MockState, inputName: string): NameResolution {
  const key = normalizeName(inputName);
  const exact = findNameConflict(state, key);
  if (exact) {
    return {
      resolution: "matched",
      material: exact.material,
      candidates: [toHit(exact.material, exact.matchedName, 1)],
    };
  }

  const scored = new Map<string, { material: Material; matchedName: string; score: number }>();
  for (const material of activeMaterials(state)) {
    let best: { matchedName: string; score: number } | null = null;
    for (const name of allNames(material)) {
      const score = similarity(key, name);
      if (!best || score > best.score) best = { matchedName: name, score };
    }
    if (best && best.score > 0) {
      scored.set(material.id, { material, matchedName: best.matchedName, score: best.score });
    }
  }

  const ranked = [...scored.values()]
    .sort((a, b) => b.score - a.score || a.material.id.localeCompare(b.material.id))
    .slice(0, MAX_CANDIDATES);
  const candidates = ranked.map((item) => toHit(item.material, item.matchedName, item.score));

  if (Array.from(key).length <= 2) {
    return { resolution: "pending", material: null, candidates };
  }
  const top = ranked[0];
  const second = ranked[1];
  if (top && top.score >= MATCH_THRESHOLD && (!second || top.score - second.score >= MATCH_GAP)) {
    return { resolution: "matched", material: top.material, candidates };
  }
  if (!top || top.score < NEW_THRESHOLD) {
    return { resolution: "auto_created", material: null, candidates };
  }
  return { resolution: "pending", material: null, candidates };
}

function toHit(material: Material, matchedName: string, score: number): MaterialHit {
  return {
    materialId: material.id,
    name: material.name,
    matchedName,
    score: roundScore(score),
    purchaseStatus: material.purchaseStatus,
    availableQuantity: material.availableQuantity,
  };
}

export interface CreateMaterialOptions {
  aliases?: string[];
  purchaseStatus?: PurchaseStatus;
  availableQuantity?: number;
  id?: string;
  createdAt?: string;
}

export function createMaterial(state: MockState, name: string, options: CreateMaterialOptions = {}): Material {
  const trimmed = name.trim();
  if (!trimmed || Array.from(trimmed).length > 120) {
    validationError([{ path: "name", message: "物料名称需为 1–120 个字" }]);
  }
  const aliases = (options.aliases ?? []).map((alias) => alias.trim());
  if (aliases.length > 100) {
    validationError([{ path: "aliases", message: "别名最多 100 个" }]);
  }
  const keys = [trimmed, ...aliases].map(normalizeName);
  if (new Set(keys).size !== keys.length) {
    validationError([{ path: "aliases", message: "名称与别名不能重复" }]);
  }
  for (const key of keys) {
    const conflict = findNameConflict(state, key);
    if (conflict) {
      fail(409, "NAME_CONFLICT", "名称已被占用", {
        conflictingName: conflict.matchedName,
        materialId: conflict.material.id,
      });
    }
  }
  const quantity = options.availableQuantity ?? 0;
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) {
    validationError([{ path: "availableQuantity", message: "可用数量需为 0–2147483647 的整数" }]);
  }
  const createdAt = options.createdAt ?? nowIso();
  const material: Material = {
    id: options.id ?? newId(),
    name: trimmed,
    aliases,
    availableQuantity: quantity,
    purchaseStatus: options.purchaseStatus ?? "unpurchased",
    revision: 1,
    mergedIntoId: null,
    createdAt,
    updatedAt: createdAt,
  };
  state.materials.push(material);
  return material;
}

export function validateAliases(aliases: string[]): string[] {
  if (aliases.length > 100) {
    validationError([{ path: "aliases", message: "别名最多 100 个" }]);
  }
  return aliases.map((alias) => {
    const trimmed = alias.trim();
    if (!trimmed || Array.from(trimmed).length > 120) {
      validationError([{ path: "aliases", message: "别名需为 1–120 个字" }]);
    }
    return trimmed;
  });
}

export function validateQuantity(quantity: number): number {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) {
    validationError([{ path: "availableQuantity", message: "可用数量需为 0–2147483647 的整数" }]);
  }
  return quantity;
}

/** 合并重复物料：任务引用、分类关联与别名都改到目标。 */
export function mergeMaterials(
  state: MockState,
  sourceId: string,
  targetId: string,
): { target: Material; affectedTaskCount: number; affectedCategoryCount: number } {
  const source = state.materials.find((material) => material.id === sourceId);
  const target = state.materials.find((material) => material.id === targetId);
  if (!source || !target) fail(404, "NOT_FOUND", "物料不存在");
  if (sourceId === targetId) {
    validationError([{ path: "targetId", message: "不能合并到自身" }]);
  }
  if (source.mergedIntoId) {
    fail(409, "MATERIAL_MERGED", "源物料已被合并", { canonicalId: source.mergedIntoId });
  }
  if (target.mergedIntoId) {
    fail(409, "MATERIAL_MERGED", "目标物料已被合并", { canonicalId: target.mergedIntoId });
  }

  const now = nowIso();
  let affectedTaskCount = 0;
  for (const task of state.tasks) {
    let touched = false;
    for (const ref of task.materials) {
      if (ref.material?.id === sourceId) {
        ref.material = {
          id: target.id,
          name: target.name,
          purchaseStatus: target.purchaseStatus,
          availableQuantity: target.availableQuantity,
        };
        touched = true;
      }
    }
    if (touched) {
      affectedTaskCount += 1;
      task.updatedAt = now;
    }
  }

  let affectedCategoryCount = 0;
  for (const category of state.categories) {
    if (!category.materialIds.includes(sourceId)) continue;
    affectedCategoryCount += 1;
    const next = new Set(category.materialIds.map((id) => (id === sourceId ? targetId : id)));
    category.materialIds = [...next];
    category.updatedAt = now;
  }

  const mergedNames = [source.name, ...source.aliases];
  const existing = new Set(target.aliases.map(normalizeName));
  for (const name of mergedNames) {
    if (!existing.has(normalizeName(name)) && normalizeName(name) !== normalizeName(target.name)) {
      target.aliases.push(name);
      existing.add(normalizeName(name));
    }
  }
  if (target.aliases.length > 100) {
    target.aliases = target.aliases.slice(0, 100);
  }
  target.revision += 1;
  target.updatedAt = now;
  source.mergedIntoId = targetId;
  source.revision += 1;
  source.updatedAt = now;

  return { target, affectedTaskCount, affectedCategoryCount };
}

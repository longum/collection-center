/** Mock 状态的加载、持久化与重置。浏览器里存 localStorage，测试里只在内存。 */
import { MOCK_SCHEMA_VERSION, MOCK_STORAGE_KEY, type MockState } from "./core";
import { buildSeedState } from "./fixtures";

const MAX_PERSIST_CHARS = 3_500_000;

let state: MockState | null = null;
let persistDisabled = false;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function loadFromStorage(): MockState | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(MOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MockState;
    if (parsed.schema !== MOCK_SCHEMA_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getState(): MockState {
  if (!state) {
    state = loadFromStorage() ?? buildSeedState();
  }
  return state;
}

/** 写入 localStorage；数据过大或超出配额时退回内存态。 */
export function persistState(): void {
  const store = storage();
  if (!store || !state) return;
  if (persistDisabled) return;
  try {
    const raw = JSON.stringify(state);
    if (raw.length > MAX_PERSIST_CHARS) {
      persistDisabled = true;
      return;
    }
    store.setItem(MOCK_STORAGE_KEY, raw);
  } catch {
    persistDisabled = true;
  }
}

export function resetState(referenceMs?: number): MockState {
  state = buildSeedState(referenceMs);
  persistDisabled = false;
  const store = storage();
  if (store) {
    try {
      store.removeItem(MOCK_STORAGE_KEY);
    } catch {
      /* 忽略 */
    }
  }
  persistState();
  return state;
}

/** 测试用：直接替换状态。 */
export function setState(next: MockState): void {
  state = next;
}

export function isPersisting(): boolean {
  return !persistDisabled;
}

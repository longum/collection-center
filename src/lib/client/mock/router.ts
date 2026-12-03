/** Mock 路由：把 (method, path) 分发到端点实现，并模拟延迟、故障与幂等键。 */
import { ApiError } from "../errors";
import type { Query } from "./core";
import { fail, nowMs } from "./core";
import { advanceAll } from "./generator";
import * as handlers from "./handlers";
import type { DownloadPayload, Handler, HandlerContext } from "./handlers";
import { getState, persistState, resetState } from "./storage";

export interface MockRequestSpec {
  method: "GET" | "POST" | "PATCH";
  path: string;
  query?: Query;
  body?: unknown;
  idempotencyKey?: string;
}

interface Route {
  method: string;
  pattern: string;
  handler: Handler;
  download?: boolean;
}

const routes: Route[] = [
  // 会话
  { method: "POST", pattern: "/auth/login", handler: handlers.login },
  { method: "GET", pattern: "/auth/me", handler: handlers.me },
  { method: "POST", pattern: "/auth/logout", handler: handlers.logout },

  // 分类与规则
  { method: "GET", pattern: "/categories", handler: handlers.listCategories },
  { method: "POST", pattern: "/categories", handler: handlers.createCategory },
  { method: "GET", pattern: "/categories/:categoryId", handler: handlers.getCategory },
  { method: "PATCH", pattern: "/categories/:categoryId", handler: handlers.patchCategory },
  { method: "GET", pattern: "/categories/:categoryId/rules", handler: handlers.listRules },
  { method: "GET", pattern: "/categories/:categoryId/rules/diff", handler: handlers.diffRules },
  { method: "POST", pattern: "/categories/:categoryId/rules", handler: handlers.createRuleVersion },
  {
    method: "POST",
    pattern: "/categories/:categoryId/rules/:versionId/rollback",
    handler: handlers.rollbackRule,
  },
  { method: "GET", pattern: "/categories/:categoryId/rules/:versionId", handler: handlers.getRule },

  // 物料
  { method: "GET", pattern: "/materials", handler: handlers.listMaterials },
  { method: "POST", pattern: "/materials", handler: handlers.createMaterialEndpoint },
  { method: "GET", pattern: "/materials/:materialId", handler: handlers.getMaterial },
  { method: "PATCH", pattern: "/materials/:materialId", handler: handlers.patchMaterial },
  { method: "POST", pattern: "/materials/:sourceId/merge", handler: handlers.mergeMaterial },

  // 批次
  { method: "GET", pattern: "/batches", handler: handlers.listBatches },
  { method: "POST", pattern: "/batches", handler: handlers.createBatch },
  { method: "GET", pattern: "/batches/:batchId", handler: handlers.getBatch },
  { method: "POST", pattern: "/batches/:batchId/retry", handler: handlers.retryBatch },
  { method: "POST", pattern: "/batches/:batchId/submit", handler: handlers.submitBatch },

  // 审核
  { method: "GET", pattern: "/review/tasks", handler: handlers.listReviewTasks },
  { method: "GET", pattern: "/review/tasks/:taskId", handler: handlers.getReviewTask },
  { method: "POST", pattern: "/review/tasks/:taskId/decision", handler: handlers.decideTask },
  {
    method: "POST",
    pattern: "/tasks/:taskId/materials/:refId/confirm",
    handler: handlers.confirmMaterial,
  },

  // 审计
  { method: "POST", pattern: "/audit/samples", handler: handlers.createAuditSamples },
  { method: "GET", pattern: "/audit/samples", handler: handlers.listAuditSamples },
  { method: "GET", pattern: "/audit/samples/:sampleId", handler: handlers.getAuditSample },
  { method: "POST", pattern: "/audit/samples/:sampleId/label", handler: handlers.labelAuditSample },
  {
    method: "POST",
    pattern: "/tasks/machine-discarded/:taskId/restore",
    handler: handlers.restoreTask,
  },
  {
    method: "GET",
    pattern: "/audit/evaluation/export",
    handler: handlers.exportEvaluation,
    download: true,
  },

  // 任务库
  {
    method: "GET",
    pattern: "/tasks/:library/export",
    handler: handlers.exportLibraryTasks,
    download: true,
  },
  { method: "GET", pattern: "/tasks/:library", handler: handlers.listLibraryTasks },
  { method: "GET", pattern: "/tasks/:library/:taskId", handler: handlers.getLibraryTask },

  // mock 自管理
  { method: "POST", pattern: "/__mock/reset", handler: handlers.resetMock },
  { method: "POST", pattern: "/__mock/faults", handler: handlers.setFaults },
  { method: "GET", pattern: "/__mock/faults", handler: handlers.getFaults },
  { method: "POST", pattern: "/__mock/advance", handler: handlers.advanceMock },
];

function matchPattern(pattern: string, path: string): Record<string, string> | null {
  const expected = pattern.split("/").filter(Boolean);
  const actual = path.split("/").filter(Boolean);
  if (expected.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < expected.length; index += 1) {
    const part = expected[index];
    if (part.startsWith(":")) {
      params[part.slice(1)] = decodeURIComponent(actual[index]);
    } else if (part !== actual[index]) {
      return null;
    }
  }
  return params;
}

function findRoute(method: string, path: string): { route: Route; params: Record<string, string> } {
  for (const route of routes) {
    if (route.method !== method) continue;
    const params = matchPattern(route.pattern, path);
    if (params) return { route, params };
  }
  return fail(404, "NOT_FOUND", `mock 未实现 ${method} ${path}`);
}

let latencyMs = 90;

export function setMockLatency(ms: number): void {
  latencyMs = Math.max(0, ms);
}

async function delay(): Promise<void> {
  if (latencyMs <= 0) return;
  // 页面隐藏时浏览器会节流定时器，这里直接放行，避免演示数据在后台标签页里卡住
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  await new Promise((resolve) => setTimeout(resolve, latencyMs + Math.random() * 60));
}

const idempotencyStore = new Map<string, { hash: string; status: number; body: unknown }>();

function isMockAdmin(path: string): boolean {
  return path.startsWith("/__mock/");
}

function applyFaults(path: string): void {
  if (isMockAdmin(path)) return;
  const state = getState();
  if (state.faults.rateLimited) {
    throw new ApiError({
      status: 429,
      code: "RATE_LIMITED",
      message: "请求过于频繁",
      requestId: `mock-${Math.random().toString(36).slice(2, 10)}`,
      retryAfterSeconds: 5,
    });
  }
  if (state.faults.serverError) {
    fail(500, "INTERNAL_ERROR", "模拟的服务器内部错误");
  }
}

function requiresIdempotency(spec: MockRequestSpec): boolean {
  if (spec.method === "GET") return false;
  if (spec.path.startsWith("/auth/")) return false;
  if (isMockAdmin(spec.path)) return false;
  return true;
}

function runHandler(spec: MockRequestSpec, params: Record<string, string>): unknown {
  const state = getState();
  const context: HandlerContext = {
    state,
    params,
    query: spec.query ?? {},
    body: spec.body,
  };
  const { route } = findRoute(spec.method, spec.path);
  const result = route.handler(context);
  if (handlers.isResult(result)) return result;
  return { status: 200, body: result };
}

export async function mockRequest<T>(spec: MockRequestSpec): Promise<T> {
  await delay();
  const { params } = findRoute(spec.method, spec.path);
  applyFaults(spec.path);

  if (spec.path === "/__mock/reset") {
    resetState();
    idempotencyStore.clear();
    return { ok: true } as T;
  }

  const state = getState();
  advanceAll(state, nowMs());

  const mutating = requiresIdempotency(spec);
  const storeKey = mutating
    ? `${state.session?.userId ?? "anon"}|${spec.method}|${spec.path}|${spec.idempotencyKey}`
    : null;
  const hash = JSON.stringify(spec.body ?? null);
  if (mutating) {
    if (!spec.idempotencyKey) {
      fail(400, "IDEMPOTENCY_KEY_REQUIRED", "缺少 Idempotency-Key");
    }
    const cached = idempotencyStore.get(storeKey!);
    if (cached) {
      if (cached.hash !== hash) {
        fail(409, "IDEMPOTENCY_KEY_REUSED", "幂等键被用于不同的请求");
      }
      return structuredClone(cached.body) as T;
    }
  }

  const result = runHandler(spec, params) as { status: number; body: unknown };
  // 与真实接口一致：响应是值的副本，客户端持有它不会影响 mock 状态
  const body = structuredClone(result.body);
  if (mutating && result.status < 300) {
    idempotencyStore.set(storeKey!, { hash, status: result.status, body });
  }
  persistState();
  return body as T;
}

export interface MockDownloadResult {
  blob: Blob;
  filename: string;
  rowCount: number;
}

export async function mockDownload(spec: MockRequestSpec): Promise<MockDownloadResult> {
  await delay();
  const { route, params } = findRoute(spec.method, spec.path);
  if (!route.download) fail(404, "NOT_FOUND", "该端点不支持下载");
  applyFaults(spec.path);
  const state = getState();
  if (state.faults.exportInterrupt) {
    throw new ApiError({
      status: 200,
      code: "EXPORT_INTERRUPTED",
      message: "导出传输中断",
      requestId: `mock-${Math.random().toString(36).slice(2, 10)}`,
    });
  }
  advanceAll(state, nowMs());
  const payload = runHandler(spec, params) as { status: number; body: DownloadPayload };
  const lines = payload.body.lines;
  const text = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  persistState();
  return {
    blob: new Blob([text], { type: "application/x-ndjson; charset=utf-8" }),
    filename: payload.body.filename,
    rowCount: lines.length,
  };
}

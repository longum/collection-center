/**
 * 数据模式切换：`NEXT_PUBLIC_DATA_MODE=mock|api`，默认 api（同源 `/api`，带 Cookie）。
 * 只有显式设置 `mock` 时才启用本地 fixtures。
 * 页面只调用 `request` / `download`，不关心背后是 mock 还是真实接口。
 */
import { ApiError } from "./errors";
import { countNdjsonRows, httpDownload, httpRequest, type RequestSpec } from "./http";
import { mockDownload, mockRequest } from "./mock/router";
import type { DownloadResult } from "./types";

export const DATA_MODE: "mock" | "api" =
  process.env.NEXT_PUBLIC_DATA_MODE === "mock" ? "mock" : "api";

export function isMockMode(): boolean {
  return DATA_MODE === "mock";
}

export function newIdempotencyKey(): string {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef && typeof cryptoRef.randomUUID === "function") {
    return cryptoRef.randomUUID();
  }
  return `key-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function request<T>(spec: RequestSpec): Promise<T> {
  try {
    if (isMockMode()) {
      return await mockRequest<T>({
        method: spec.method,
        path: spec.path,
        query: normalizeQuery(spec.query),
        body: spec.body,
        idempotencyKey: spec.idempotencyKey,
      });
    }
    return await httpRequest<T>(spec);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && spec.path !== "/auth/login") {
      notifyUnauthorized(error);
    }
    throw error;
  }
}

export async function download(spec: RequestSpec): Promise<DownloadResult> {
  if (isMockMode()) {
    const result = await mockDownload({
      method: spec.method,
      path: spec.path,
      query: normalizeQuery(spec.query),
    });
    const text = await result.blob.text();
    return {
      blob: result.blob,
      filename: result.filename,
      rowCount: countNdjsonRows(text),
    };
  }
  return httpDownload(spec);
}

function normalizeQuery(
  query: RequestSpec["query"],
): Record<string, string | undefined> | undefined {
  if (!query) return undefined;
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(query)) {
    result[key] = value === undefined || value === null ? undefined : String(value);
  }
  return result;
}

/** 401 时通知会话层跳转登录。 */
type UnauthorizedListener = (error: ApiError) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export function notifyUnauthorized(error: ApiError): void {
  for (const listener of unauthorizedListeners) listener(error);
}

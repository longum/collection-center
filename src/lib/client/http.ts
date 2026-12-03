/** 真实 API 传输层：按 docs/api-contract.md 封装 fetch、错误体与幂等键。 */
import { ApiError } from "./errors";
import type { DownloadResult } from "./types";

export type QueryValue = string | number | boolean | undefined | null;
export type QueryInput = Record<string, QueryValue>;

export interface RequestSpec {
  method: "GET" | "POST" | "PATCH";
  path: string;
  query?: QueryInput;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

const API_BASE = "/api";

export function buildQuery(query?: QueryInput): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

function headersFor(spec: RequestSpec): Headers {
  const headers = new Headers({ Accept: "application/json" });
  if (spec.body !== undefined) headers.set("Content-Type", "application/json");
  const isAuth = spec.path.startsWith("/auth/");
  if (spec.method !== "GET" && !isAuth && spec.idempotencyKey) {
    headers.set("Idempotency-Key", spec.idempotencyKey);
  }
  return headers;
}

function retryAfter(response: Response): number | null {
  const value = response.headers.get("Retry-After");
  if (!value) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? seconds : null;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return ApiError.fromBody(response.status, body, retryAfter(response));
}

export async function httpRequest<T>(spec: RequestSpec): Promise<T> {
  const url = `${API_BASE}${spec.path}${buildQuery(spec.query)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: spec.method,
      headers: headersFor(spec),
      body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
      credentials: "same-origin",
      cache: "no-store",
      signal: spec.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "网络请求失败",
    });
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

function filenameFromDisposition(response: Response, fallback: string): string {
  const disposition = response.headers.get("Content-Disposition");
  if (!disposition) return fallback;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  if (!match) return fallback;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export async function httpDownload(spec: RequestSpec): Promise<DownloadResult> {
  const url = `${API_BASE}${spec.path}${buildQuery(spec.query)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: new Headers({ Accept: "application/x-ndjson" }),
      credentials: "same-origin",
      cache: "no-store",
      signal: spec.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError({ status: 0, code: "NETWORK_ERROR", message: "网络请求失败" });
  }

  if (!response.ok) throw await toApiError(response);

  const filename = filenameFromDisposition(
    response,
    `${spec.path.split("/").filter(Boolean).pop() ?? "export"}.ndjson`,
  );

  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ApiError({ status: 0, code: "EXPORT_INTERRUPTED", message: "导出传输中断" });
  }

  return {
    blob: new Blob([text], { type: "application/x-ndjson; charset=utf-8" }),
    filename,
    rowCount: countNdjsonRows(text),
  };
}

/** 校验 NDJSON 完整性并统计行数；非空文件必须以 LF 结尾。 */
export function countNdjsonRows(text: string): number {
  if (text.length === 0) return 0;
  if (!text.endsWith("\n")) {
    throw new ApiError({
      status: 0,
      code: "EXPORT_INTERRUPTED",
      message: "导出文件不完整",
    });
  }
  return text.slice(0, -1).split("\n").filter((line) => line.length > 0).length;
}

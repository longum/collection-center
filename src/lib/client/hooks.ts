"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ApiError, isAbortError } from "./errors";
import type { Page } from "./types";

/* ------------------------------------------------------------------ */
/* 一次性加载                                                          */
/* ------------------------------------------------------------------ */

export interface AsyncState<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  reload: () => void;
  setData: Dispatch<SetStateAction<T | null>>;
}

export function useAsync<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  deps: unknown[],
  options: { enabled?: boolean } = {},
): AsyncState<T> {
  const enabled = options.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(enabled);
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    fetcherRef
      .current(controller.signal)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isAbortError(err)) return;
        setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, enabled]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  return { data, error, loading, reload, setData };
}

/* ------------------------------------------------------------------ */
/* 轮询                                                                */
/* ------------------------------------------------------------------ */

const BACKOFF_MS = [2000, 4000, 8000, 16000, 30000];

export interface PollingState<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  refreshing: boolean;
  /** 页面隐藏时暂停。 */
  paused: boolean;
  /** 401/403/404 后停止轮询。 */
  stopped: boolean;
  lastUpdatedAt: number | null;
  refresh: () => void;
  setData: Dispatch<SetStateAction<T | null>>;
}

/**
 * 按契约实现进度轮询：
 * 打开或重获焦点立即请求；进行中每 intervalMs 一次；页面隐藏暂停；
 * 网络错误按 2/4/8/16 秒退避至最多 30 秒；401/403/404 停止。
 */
export function usePolling<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: {
    intervalMs?: number;
    enabled?: boolean;
    /** 返回 true 时停止高频轮询（例如批次进入审核或完成）。 */
    stopWhen?: (data: T) => boolean;
    deps?: unknown[];
  } = {},
): PollingState<T> {
  const { intervalMs = 2000, enabled = true, stopWhen, deps = [] } = options;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(enabled);
  const [refreshing, setRefreshing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const stopWhenRef = useRef(stopWhen);
  stopWhenRef.current = stopWhen;
  const dataRef = useRef<T | null>(null);
  const tickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let inFlight = false;
    let backoff = 0;
    let stoppedLocal = false;
    let hidden = typeof document !== "undefined" && document.visibilityState !== "visible";

    const shouldPoll = () => {
      if (!enabled || stoppedLocal || hidden) return false;
      const current = dataRef.current;
      if (current && stopWhenRef.current?.(current)) return false;
      return true;
    };

    const schedule = (delay: number) => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (!shouldPoll()) return;
      timer = setTimeout(() => {
        void tick();
      }, delay);
    };

    const tick = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      controller?.abort();
      controller = new AbortController();
      setRefreshing(true);
      try {
        const result = await fetcherRef.current(controller.signal);
        if (cancelled) return;
        dataRef.current = result;
        setData(result);
        setError(null);
        setLastUpdatedAt(Date.now());
        backoff = 0;
        schedule(intervalMs);
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        setError(err);
        if (err instanceof ApiError && err.stopsPolling) {
          stoppedLocal = true;
          setStopped(true);
        } else {
          const delay = BACKOFF_MS[Math.min(backoff, BACKOFF_MS.length - 1)];
          backoff = Math.min(backoff + 1, BACKOFF_MS.length - 1);
          schedule(delay);
        }
      } finally {
        inFlight = false;
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    tickRef.current = () => {
      void tick();
    };

    void tick();

    const onVisibility = () => {
      hidden = document.visibilityState !== "visible";
      setPaused(hidden);
      if (hidden) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else {
        void tick();
      }
    };
    const onFocus = () => {
      if (!hidden) void tick();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      tickRef.current = null;
      if (timer) clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, intervalMs, ...deps]);

  const refresh = useCallback(() => {
    tickRef.current?.();
  }, []);

  return { data, error, loading, refreshing, paused, stopped, lastUpdatedAt, refresh, setData };
}

/* ------------------------------------------------------------------ */
/* 游标分页列表                                                        */
/* ------------------------------------------------------------------ */

export interface PagedListState<T> {
  items: T[];
  error: unknown;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  reload: () => void;
  loadMore: () => void;
  /** 追加或替换单项（审核裁决后局部刷新）。 */
  replace: (item: T, matcher: (candidate: T) => boolean) => void;
  remove: (matcher: (candidate: T) => boolean) => void;
}

export function usePagedList<T>(
  fetcher: (cursor: string | undefined, signal: AbortSignal) => Promise<Page<T>>,
  deps: unknown[],
  options: { enabled?: boolean; limit?: number } = {},
): PagedListState<T> {
  const enabled = options.enabled ?? true;
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    fetcherRef
      .current(undefined, controller.signal)
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.nextCursor);
        setHasMore(page.nextCursor !== null);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isAbortError(err)) return;
        setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, enabled]);

  const loadMore = useCallback(() => {
    if (!cursor || loadingMore) return;
    const controller = new AbortController();
    setLoadingMore(true);
    fetcherRef
      .current(cursor, controller.signal)
      .then((page) => {
        setItems((previous) => [...previous, ...page.items]);
        setCursor(page.nextCursor);
        setHasMore(page.nextCursor !== null);
        setError(null);
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setError(err);
      })
      .finally(() => setLoadingMore(false));
  }, [cursor, loadingMore]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  const replace = useCallback((item: T, matcher: (candidate: T) => boolean) => {
    setItems((previous) => previous.map((candidate) => (matcher(candidate) ? item : candidate)));
  }, []);

  const remove = useCallback((matcher: (candidate: T) => boolean) => {
    setItems((previous) => previous.filter((candidate) => !matcher(candidate)));
  }, []);

  return { items, error, loading, loadingMore, hasMore, reload, loadMore, replace, remove };
}

/* ------------------------------------------------------------------ */
/* 变更操作                                                            */
/* ------------------------------------------------------------------ */

export function useMutation<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>,
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const actionRef = useRef(action);
  actionRef.current = action;

  const run = useCallback(async (...args: TArgs): Promise<TResult> => {
    setPending(true);
    setError(null);
    try {
      return await actionRef.current(...args);
    } catch (err) {
      setError(err);
      throw err;
    } finally {
      setPending(false);
    }
  }, []);

  return { run, pending, error, setError };
}

/* ------------------------------------------------------------------ */
/* 杂项                                                                */
/* ------------------------------------------------------------------ */

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · 任务生成系统`;
    return () => {
      document.title = previous;
    };
  }, [title]);
}

/** ESC 关闭抽屉/对话框。 */
export function useEscapeKey(enabled: boolean, onEscape: () => void): void {
  const handlerRef = useRef(onEscape);
  handlerRef.current = onEscape;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handlerRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}

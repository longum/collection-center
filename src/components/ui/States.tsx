"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { describeError, errorCode, errorRequestId } from "@/lib/client/errors";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";

export function LoadingState({ label = "加载中…" }: { label?: string }) {
  return (
    <div className="loading-row" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="stack-2" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="skeleton" style={{ height: 26, opacity: 1 - index * 0.12 }} />
      ))}
    </div>
  );
}

export function EmptyState({
  title = "暂无数据",
  description,
  icon = "inbox",
  action,
}: {
  title?: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
}) {
  return (
    <div className="state">
      <span className="state-icon">
        <Icon name={icon} size={18} />
      </span>
      <div className="state-title">{title}</div>
      {description ? <div className="state-desc">{description}</div> : null}
      {action ? <div className="state-actions">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title = "加载失败",
}: {
  error: unknown;
  onRetry?: () => void;
  title?: ReactNode;
}) {
  const requestId = errorRequestId(error);
  return (
    <div className="state error" role="alert">
      <span className="state-icon">
        <Icon name="alert" size={18} />
      </span>
      <div className="state-title">{title}</div>
      <div className="state-desc">{describeError(error)}</div>
      <div className="state-meta">
        {errorCode(error)}
        {requestId ? ` · ${requestId}` : ""}
      </div>
      {onRetry ? (
        <div className="state-actions">
          <Button size="sm" icon="refresh" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function ForbiddenState({
  description = "当前角色没有权限访问这个页面。",
  backHref = "/",
  backLabel = "返回工作台",
}: {
  description?: ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="state error" role="alert">
      <span className="state-icon">
        <Icon name="lock" size={18} />
      </span>
      <div className="state-title">403 · 没有访问权限</div>
      <div className="state-desc">{description}</div>
      <div className="state-actions">
        <Link href={backHref} className="btn btn-sm">
          {backLabel}
        </Link>
      </div>
    </div>
  );
}

export function NotFoundState({
  title = "404 · 页面不存在",
  description = "地址可能已失效，或者数据已被移除。",
  backHref = "/",
  backLabel = "返回工作台",
}: {
  title?: ReactNode;
  description?: ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="state">
      <span className="state-icon">
        <Icon name="search" size={18} />
      </span>
      <div className="state-title">{title}</div>
      <div className="state-desc">{description}</div>
      <div className="state-actions">
        <Link href={backHref} className="btn btn-sm">
          {backLabel}
        </Link>
      </div>
    </div>
  );
}

export function PollIndicator({
  paused,
  stopped,
  lastUpdatedAt,
}: {
  paused: boolean;
  stopped: boolean;
  lastUpdatedAt: number | null;
}) {
  const label = stopped
    ? "轮询已停止"
    : paused
      ? "页面隐藏，已暂停轮询"
      : lastUpdatedAt
        ? `每 2 秒刷新 · ${new Date(lastUpdatedAt).toLocaleTimeString("zh-CN", { hour12: false })}`
        : "轮询中";
  return (
    <span className={`poll-indicator${paused || stopped ? " paused" : ""}`}>
      <span className="pulse" />
      {label}
    </span>
  );
}

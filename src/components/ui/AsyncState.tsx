"use client";

import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Result, Spin } from "antd";
import type { ReactNode } from "react";
import { describeError, errorCode } from "@/lib/client/errors";

export function PageLoading({ label = "加载中…" }: { label?: string }) {
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: 240, gap: 12 }}>
      <Spin size="large" description={label}>
        <div style={{ width: 1, height: 1 }} />
      </Spin>
    </div>
  );
}

export function LoadError({
  error,
  onRetry,
  title = "加载失败",
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <Alert
      type="error"
      showIcon
      title={title}
      description={
        <div>
          <div>{describeError(error)}</div>
          <div style={{ marginTop: 4, fontSize: 12, opacity: 0.75 }}>
            错误码 {errorCode(error)}
          </div>
        </div>
      }
      action={
        onRetry ? (
          <Button size="small" icon={<ReloadOutlined />} onClick={onRetry}>
            重试
          </Button>
        ) : undefined
      }
    />
  );
}

export function Forbidden({ description }: { description?: ReactNode }) {
  return (
    <Result
      status="403"
      title="403"
      subTitle={description ?? "当前账号没有访问这个页面的权限。"}
      extra={
        <Button type="primary" href="/">
          回到工作台
        </Button>
      }
    />
  );
}

export function NotFound({ title = "404", description }: { title?: string; description?: ReactNode }) {
  return (
    <Result
      status="404"
      title={title}
      subTitle={description ?? "页面不存在，或数据已被移动。"}
      extra={
        <Button type="primary" href="/">
          回到工作台
        </Button>
      }
    />
  );
}

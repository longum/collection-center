"use client";

import { ReloadOutlined } from "@ant-design/icons";
import { Button, Result, Typography } from "antd";
import { describeError, errorCode, errorRequestId } from "@/lib/client/errors";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: 24 }}>
      <Result
        status="500"
        title="页面出错了"
        subTitle={
          <>
            <div>{describeError(error)}</div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {errorCode(error)}
              {errorRequestId(error) ? ` · ${errorRequestId(error)}` : ""}
              {error.digest ? ` · ${error.digest}` : ""}
            </Typography.Text>
          </>
        }
        extra={
          <Button type="primary" icon={<ReloadOutlined />} onClick={reset}>
            重试
          </Button>
        }
      />
    </div>
  );
}

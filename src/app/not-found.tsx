"use client";

import { Button, Result } from "antd";

export default function NotFound() {
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: 24 }}>
      <Result
        status="404"
        title="404 · 页面不存在"
        subTitle="地址可能已失效，或者数据已被移除。"
        extra={
          <Button type="primary" href="/">
            返回工作台
          </Button>
        }
      />
    </div>
  );
}

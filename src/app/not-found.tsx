"use client";

import Link from "next/link";

export default function NotFound() {
  return (
    <div className="error-page">
      <div className="error-card stack-4" style={{ textAlign: "center" }}>
        <div>
          <h1 className="text-lg">404 · 页面不存在</h1>
          <p className="muted text-xs" style={{ marginTop: 6 }}>
            地址可能已失效，或者数据已被移除。
          </p>
        </div>
        <Link href="/" className="btn btn-primary">
          返回工作台
        </Link>
      </div>
    </div>
  );
}

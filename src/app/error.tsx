"use client";

import { Button } from "@/components/ui/Button";
import { describeError, errorCode, errorRequestId } from "@/lib/client/errors";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="error-page">
      <div className="error-card stack-4">
        <div>
          <h1 className="text-lg">页面出错了</h1>
          <p className="muted text-xs" style={{ marginTop: 6 }}>
            {describeError(error)}
          </p>
          <p className="state-meta">
            {errorCode(error)}
            {errorRequestId(error) ? ` · ${errorRequestId(error)}` : ""}
            {error.digest ? ` · ${error.digest}` : ""}
          </p>
        </div>
        <div className="row-end">
          <Button variant="primary" icon="refresh" onClick={reset}>
            重试
          </Button>
        </div>
      </div>
    </div>
  );
}

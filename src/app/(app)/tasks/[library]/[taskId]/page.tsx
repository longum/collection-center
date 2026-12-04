"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { RestoreTaskDialog } from "@/components/domain/RestoreTaskDialog";
import { TaskDetailView } from "@/components/domain/TaskDetailView";
import { RequireRole } from "@/components/layout/RequireRole";
import { Button } from "@/components/ui/Button";
import { Notice, PageHeader } from "@/components/ui/Card";
import { NotFoundState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { ApiError, describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { LIBRARY_LABELS, shortId } from "@/lib/client/labels";
import type { MaterialRef, TaskLibrary } from "@/lib/client/types";

function isLibrary(value: string): value is TaskLibrary {
  return value === "approved" || value === "human-rejected" || value === "machine-discarded";
}

function LibraryTaskDetail({ library, taskId }: { library: TaskLibrary; taskId: string }) {
  const toast = useToast();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<MaterialRef | null>(null);

  const state = useAsync(
    useCallback((signal: AbortSignal) => api.tasks.get(library, taskId, signal), [library, taskId]),
    [library, taskId],
  );

  const categoryState = useAsync(
    useCallback(
      (signal: AbortSignal) =>
        state.data ? api.categories.get(state.data.categoryId, signal) : Promise.resolve(null),
      [state.data?.categoryId],
    ),
    [state.data?.categoryId],
    { enabled: Boolean(state.data) },
  );

  const confirmMaterial = useMutation(
    async (input: {
      refId: string;
      choice: { choice: "existing"; materialId: string } | { choice: "new"; name: string };
    }) =>
      api.review.confirmMaterial(taskId, input.refId, {
        revision: state.data?.revision ?? 1,
        ...input.choice,
      }),
  );

  if (state.loading && !state.data) return <div className="loading-row">正在加载任务…</div>;
  if (state.error) {
    const notFound = state.error instanceof ApiError && state.error.isNotFound;
    if (notFound) {
      return (
        <NotFoundState
          title="404 · 任务不在这个库"
          description="任务的归宿可能已经变化，或者地址有误。"
          backHref={`/tasks/${library}`}
          backLabel={`返回${LIBRARY_LABELS[library]}`}
        />
      );
    }
    return (
      <div className="stack-4">
        <PageHeader title="任务详情" breadcrumb={[{ label: LIBRARY_LABELS[library], href: `/tasks/${library}` }]} />
        <Notice tone="danger">{describeError(state.error)}</Notice>
        <Button icon="refresh" onClick={state.reload}>
          重试
        </Button>
      </div>
    );
  }

  const task = state.data;
  if (!task) return null;

  const canRestore = library === "machine-discarded" && task.status === "machine_discarded";
  const canConfirm = library === "machine-discarded" && task.status === "machine_discarded";

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="数据 / 任务归宿"
        title={LIBRARY_LABELS[library]}
        description={`任务 ${task.id}`}
        breadcrumb={[
          { label: LIBRARY_LABELS[library], href: `/tasks/${library}` },
          { label: task.name },
        ]}
        actions={
          <>
            <Button icon="refresh" onClick={state.reload} loading={state.loading}>
              刷新
            </Button>
            {task.audit ? (
              <Link href={`/audit/${task.audit.id}`} className="btn">
                审计样本
              </Link>
            ) : null}
            {canRestore ? (
              <Button variant="primary" icon="undo" onClick={() => setRestoreOpen(true)}>
                确认误杀并恢复
              </Button>
            ) : null}
          </>
        }
      />

      {library === "machine-discarded" ? (
        <Notice tone="info" title="机器舍弃库只用于审计和恢复">
          机器舍弃的任务不作为否定依据。恢复后任务直接进入已通过任务库，原始舍弃判定日志保留。
          {task.audit?.label === "correct_discard" ? (
            <>
              {" "}
              该样本已标注为<strong>舍弃正确</strong>，不能再恢复。
            </>
          ) : null}
        </Notice>
      ) : null}

      {library === "human-rejected" ? (
        <Notice tone="info" title="人工拒绝库是过滤管线的否定依据">
          过滤时从人工拒绝任务读取原始原因；带判定漏杀标记的任务只用于评估判定模型，不进入规则 Agent 的输入。
        </Notice>
      ) : null}

      <TaskDetailView
        task={task}
        categoryName={categoryState.data?.name}
        batchLabel={task.batchId ? shortId(task.batchId) : undefined}
        canConfirm={canConfirm}
        onConfirmMaterial={(ref) => setConfirmTarget(ref)}
      />

      <RestoreTaskDialog
        open={restoreOpen}
        task={task}
        hasAuditSample={Boolean(task.audit)}
        onClose={() => setRestoreOpen(false)}
        onRestored={(restored) => {
          toast.success("任务已恢复", "已进入已通过任务库，可立即检索和导出。");
          state.setData(restored);
        }}
      />

      <MaterialConfirmDialog
        open={Boolean(confirmTarget)}
        refItem={confirmTarget}
        onClose={() => setConfirmTarget(null)}
        pending={confirmMaterial.pending}
        error={confirmMaterial.error}
        onSubmit={(choice) => {
          if (!confirmTarget) return;
          void confirmMaterial
            .run({ refId: confirmTarget.refId, choice })
            .then((updated) => {
              toast.success("物料已确认", confirmTarget.inputName);
              setConfirmTarget(null);
              state.setData(updated);
            })
            .catch((error: unknown) => {
              toast.error("确认失败", describeError(error));
            });
        }}
      />
    </div>
  );
}

export default function LibraryTaskPage() {
  const params = useParams<{ library: string; taskId: string }>();
  useDocumentTitle("任务详情");

  if (!isLibrary(params.library)) {
    return (
      <RequireRole roles={["task_operations"]}>
        <NotFoundState
          title="404 · 任务库不存在"
          backHref="/tasks/approved"
          backLabel="打开已通过任务库"
        />
      </RequireRole>
    );
  }

  return (
    <RequireRole roles={["task_operations"]}>
      <LibraryTaskDetail library={params.library} taskId={params.taskId} />
    </RequireRole>
  );
}

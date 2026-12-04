"use client";

import { UndoOutlined } from "@ant-design/icons";
import { Alert, App, Button, Space } from "antd";
import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import { MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { RestoreTaskDialog } from "@/components/domain/RestoreTaskDialog";
import { TaskDetailView } from "@/components/domain/TaskDetailView";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, NotFound, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { api } from "@/lib/client/api";
import { ApiError, describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { LIBRARY_LABELS, shortId } from "@/lib/client/labels";
import type { MaterialRef, TaskLibrary } from "@/lib/client/types";

function isLibrary(value: string): value is TaskLibrary {
  return value === "approved" || value === "human-rejected" || value === "machine-discarded";
}

function LibraryTaskDetail({ library, taskId }: { library: TaskLibrary; taskId: string }) {
  const { message } = App.useApp();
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

  if (state.loading && !state.data) return <PageLoading label="正在加载任务…" />;
  if (state.error) {
    const notFound = state.error instanceof ApiError && state.error.isNotFound;
    if (notFound) {
      return (
        <RequireRole roles={["task_operations"]}>
          <NotFound
            title="404 · 任务不在这个库"
            description="任务的归宿可能已经变化，或者地址有误。"
          />
        </RequireRole>
      );
    }
    return (
      <PageStack>
        <PageHeader
          title="任务详情"
          backHref={`/tasks/${library}`}
          backLabel={`返回${LIBRARY_LABELS[library]}`}
        />
        <LoadError error={state.error} onRetry={state.reload} />
      </PageStack>
    );
  }

  const task = state.data;
  if (!task) return null;

  const canRestore = library === "machine-discarded" && task.status === "machine_discarded";
  const canConfirm = library === "machine-discarded" && task.status === "machine_discarded";

  return (
    <PageStack>
      <PageHeader
        title="任务详情"
        description={
          <>
            {LIBRARY_LABELS[library]} · <span className="mono">{shortId(task.id)}</span> ·{" "}
            {categoryState.data?.name ?? ""}
          </>
        }
        backHref={`/tasks/${library}`}
        backLabel={`返回${LIBRARY_LABELS[library]}`}
        breadcrumb={[
          { title: "任务库", href: "/tasks/approved" },
          { title: LIBRARY_LABELS[library], href: `/tasks/${library}` },
          { title: task.name },
        ]}
        extra={
          <>
            <Button onClick={state.reload} loading={state.loading}>
              刷新
            </Button>
            {task.audit ? <Button href={`/audit/${task.audit.id}`}>审计样本</Button> : null}
            {canRestore ? (
              <Button type="primary" icon={<UndoOutlined />} onClick={() => setRestoreOpen(true)}>
                确认误杀并恢复
              </Button>
            ) : null}
          </>
        }
      />

      {library === "machine-discarded" ? (
        <Alert
          type="info"
          showIcon
          title="机器舍弃库只用于审计和恢复"
          description={
            task.audit?.label === "correct_discard"
              ? "机器舍弃的任务不作为否定依据。该样本已标注为舍弃正确，不能再恢复。"
              : "恢复后任务直接进入已通过任务库，原始舍弃判定日志保留。"
          }
        />
      ) : null}

      {library === "human-rejected" ? (
        <Alert
          type="info"
          showIcon
          title="人工拒绝库是过滤管线的否定依据"
          description="过滤时从人工拒绝任务读取原始原因；带判定漏杀标记的任务只用于评估判定模型，不进入规则 Agent 的输入。"
        />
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
          message.success("任务已恢复，已进入已通过任务库");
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
              message.success(`物料「${confirmTarget.inputName}」已确认`);
              setConfirmTarget(null);
              state.setData(updated);
            })
            .catch((error: unknown) => message.error(describeError(error)));
        }}
      />
    </PageStack>
  );
}

export default function LibraryTaskPage() {
  const params = useParams<{ library: string; taskId: string }>();
  useDocumentTitle("任务详情");

  if (!isLibrary(params.library)) {
    return (
      <RequireRole roles={["task_operations"]}>
        <NotFound title="404 · 任务库不存在" />
      </RequireRole>
    );
  }

  return (
    <RequireRole roles={["task_operations"]}>
      <LibraryTaskDetail library={params.library} taskId={params.taskId} />
    </RequireRole>
  );
}

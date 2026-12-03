"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { TaskDetailView } from "@/components/domain/TaskDetailView";
import { TaskEditor } from "@/components/domain/TaskEditor";
import { RequireRole } from "@/components/layout/RequireRole";
import { Button } from "@/components/ui/Button";
import { Card, KeyValue, Notice, PageHeader } from "@/components/ui/Card";
import { Field, Textarea, TextInput } from "@/components/ui/Form";
import { Drawer, Modal } from "@/components/ui/Overlay";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { ApiError, describeError, fieldErrorMap } from "@/lib/client/errors";
import { rejectFormSchema, taskInputSchema, zodFieldErrors } from "@/lib/client/forms";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { MISSED_CHECK_LABELS, shortId } from "@/lib/client/labels";
import type {
  CheckType,
  MaterialChoice,
  MaterialRef,
  TaskDetail,
  TaskInput,
  TaskSummary,
  UnconfirmedMaterialDetail,
} from "@/lib/client/types";

function toInput(task: TaskDetail): TaskInput {
  return {
    name: task.name,
    materials: task.materials.map((ref) => ref.inputName),
    steps: task.steps.map((step) => ({
      text: step.text,
      materialNames: step.materialRefIds
        .map((refId) => task.materials.find((ref) => ref.refId === refId)?.inputName ?? "")
        .filter(Boolean),
    })),
  };
}

function RejectDialog({
  open,
  onClose,
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: { negativeReason: string; missedCheck: CheckType | null }) => void;
  pending: boolean;
  error: unknown;
}) {
  const [reason, setReason] = useState("");
  const [missedCheck, setMissedCheck] = useState<"" | CheckType>("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setReason("");
      setMissedCheck("");
      setErrors({});
    }
  }, [open]);

  const submit = () => {
    const parsed = rejectFormSchema.safeParse({ negativeReason: reason, missedCheck });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    onSubmit({
      negativeReason: parsed.data.negativeReason,
      missedCheck: parsed.data.missedCheck === "" ? null : parsed.data.missedCheck,
    });
  };

  return (
    <Modal
      open={open}
      onClose={pending ? () => undefined : onClose}
      title="拒绝任务"
      sub="拒绝原因必填，会随任务保存并作为后续否定原因检查与规则更新的依据。"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button variant="danger" onClick={submit} loading={pending}>
            确认拒绝
          </Button>
        </>
      }
    >
      <div className="stack-4">
        <Field
          label="否定原因"
          required
          error={errors.negativeReason}
          hint="写清为什么这条任务不该生成，1–2000 字。规则 Agent 会据此归纳否定规则。"
        >
          <Textarea
            value={reason}
            rows={5}
            maxLength={2000}
            invalid={Boolean(errors.negativeReason)}
            placeholder="例如：需要本体移动才能完成，超出机械臂能力范围"
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>

        <div className="field">
          <span className="field-label">判定漏杀标记（可选）</span>
          <span className="field-hint">
            如果这条任务本该被自动过滤掉，勾选对应标记，用于评估判定模型；带标记的任务不进入规则 Agent 的输入。
          </span>
          <div className="stack-2" style={{ marginTop: 4 }}>
            {(
              [
                { value: "", label: "不标记" },
                { value: "duplicate", label: `漏杀：${MISSED_CHECK_LABELS.duplicate}` },
                { value: "negative_reason", label: `漏杀：${MISSED_CHECK_LABELS.negative_reason}` },
              ] as const
            ).map((option) => (
              <label key={option.value} className="checkbox">
                <input
                  type="radio"
                  name="missed-check"
                  checked={missedCheck === option.value}
                  onChange={() => setMissedCheck(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="consequence danger">
          <div className="strong">操作后果</div>
          <ul>
            <li>任务立即进入人工拒绝库，可在任务库检索与导出</li>
            <li>否定原因会成为后续否定原因检查的检索依据</li>
            <li>提交批次后，规则 Agent 会用未标记漏杀的原因更新否定规则</li>
            <li>裁决后不可撤销</li>
          </ul>
        </div>

        {error ? <Notice tone="danger">{describeError(error)}</Notice> : null}
      </div>
    </Modal>
  );
}

function EditApproveDrawer({
  open,
  task,
  onClose,
  onSubmit,
  pending,
  error,
  unconfirmed,
  onClearUnconfirmed,
}: {
  open: boolean;
  task: TaskDetail;
  onClose: () => void;
  onSubmit: (input: { task: TaskInput; materialChoices: MaterialChoice[] }) => void;
  pending: boolean;
  error: unknown;
  unconfirmed: UnconfirmedMaterialDetail[];
  onClearUnconfirmed: () => void;
}) {
  const [value, setValue] = useState<TaskInput>(() => toInput(task));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<
    Record<string, { mode: "existing" | "new"; materialId?: string; name?: string }>
  >({});

  useEffect(() => {
    if (open) {
      setValue(toInput(task));
      setErrors({});
      setChoices({});
    }
  }, [open, task]);

  useEffect(() => {
    setChoices((previous) => {
      const next = { ...previous };
      for (const item of unconfirmed) {
        if (!next[item.inputName]) {
          next[item.inputName] = {
            mode: item.candidates.length > 0 ? "existing" : "new",
            materialId: item.candidates[0]?.materialId,
            name: item.inputName,
          };
        }
      }
      return next;
    });
  }, [unconfirmed]);

  const submit = () => {
    const parsed = taskInputSchema.safeParse(value);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    const materialChoices: MaterialChoice[] = [];
    for (const item of unconfirmed) {
      const choice = choices[item.inputName];
      if (!choice) continue;
      if (choice.mode === "existing" && choice.materialId) {
        materialChoices.push({
          inputName: item.inputName,
          choice: "existing",
          materialId: choice.materialId,
        });
      } else if (choice.mode === "new" && choice.name?.trim()) {
        materialChoices.push({ inputName: item.inputName, choice: "new", name: choice.name.trim() });
      }
    }
    onSubmit({ task: parsed.data, materialChoices });
  };

  return (
    <Drawer
      open={open}
      onClose={pending ? () => undefined : onClose}
      title="编辑后通过"
      sub="保存修改并确认通过，任务跳过自动过滤，直接进入已通过任务库。"
      wide
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button variant="primary" onClick={submit} loading={pending}>
            保存并通过
          </Button>
        </>
      }
    >
      <div className="stack-4">
        {unconfirmed.length > 0 ? (
          <Card title="需要确认的新物料" sub="保存前必须确认这些物料是已有物料还是新物料">
            <div className="stack-3">
              {unconfirmed.map((item) => {
                const choice = choices[item.inputName] ?? { mode: "new" };
                return (
                  <div key={item.inputName} className="material-row pending">
                    <div className="material-main stack-2">
                      <div className="material-name">{item.inputName}</div>
                      <div className="row" role="radiogroup" aria-label={`${item.inputName} 确认方式`}>
                        <label className="checkbox">
                          <input
                            type="radio"
                            checked={choice.mode === "existing"}
                            disabled={item.candidates.length === 0}
                            onChange={() =>
                              setChoices({
                                ...choices,
                                [item.inputName]: {
                                  mode: "existing",
                                  materialId: item.candidates[0]?.materialId,
                                },
                              })
                            }
                          />
                          <span>关联已有物料</span>
                        </label>
                        <label className="checkbox">
                          <input
                            type="radio"
                            checked={choice.mode === "new"}
                            onChange={() =>
                              setChoices({
                                ...choices,
                                [item.inputName]: { mode: "new", name: item.inputName },
                              })
                            }
                          />
                          <span>确认为新物料</span>
                        </label>
                      </div>
                      {choice.mode === "existing" ? (
                        item.candidates.length === 0 ? (
                          <span className="field-hint">没有候选，只能确认为新物料。</span>
                        ) : (
                          <div className="candidate-list">
                            {item.candidates.map((candidate) => (
                              <label key={candidate.materialId} className="candidate">
                                <span className="row" style={{ gap: 6 }}>
                                  <input
                                    type="radio"
                                    name={`choice-${item.inputName}`}
                                    checked={choice.materialId === candidate.materialId}
                                    onChange={() =>
                                      setChoices({
                                        ...choices,
                                        [item.inputName]: {
                                          mode: "existing",
                                          materialId: candidate.materialId,
                                        },
                                      })
                                    }
                                  />
                                  <span>{candidate.name}</span>
                                </span>
                                <span className="mono muted-2">{candidate.score.toFixed(3)}</span>
                              </label>
                            ))}
                          </div>
                        )
                      ) : (
                        <TextInput
                          value={choice.name ?? ""}
                          maxLength={120}
                          onChange={(event) =>
                            setChoices({
                              ...choices,
                              [item.inputName]: { mode: "new", name: event.target.value },
                            })
                          }
                        />
                      )}
                    </div>
                  </div>
                );
              })}
              <Button size="sm" variant="ghost" onClick={onClearUnconfirmed}>
                重新解析
              </Button>
            </div>
          </Card>
        ) : null}

        <TaskEditor value={value} onChange={setValue} errors={errors} disabled={pending} />

        {error ? <Notice tone="danger">{describeError(error)}</Notice> : null}
      </div>
    </Drawer>
  );
}

function ReviewDetail({ taskId }: { taskId: string }) {
  const router = useRouter();
  const toast = useToast();

  const [rejectOpen, setRejectOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<UnconfirmedMaterialDetail[]>([]);
  const [confirmTarget, setConfirmTarget] = useState<MaterialRef | null>(null);

  const taskState = useAsync(
    useCallback((signal: AbortSignal) => api.review.getTask(taskId, signal), [taskId]),
    [taskId],
  );
  const queueState = useAsync(
    useCallback((signal: AbortSignal) => api.review.listTasks({ limit: 100 }, signal), []),
    [],
  );

  const task = taskState.data;
  const queue: TaskSummary[] = queueState.data?.items ?? [];

  const categoryState = useAsync(
    useCallback(
      (signal: AbortSignal) =>
        task ? api.categories.get(task.categoryId, signal) : Promise.resolve(null),
      [task?.categoryId],
    ),
    [task?.categoryId],
    { enabled: Boolean(task) },
  );
  const batchState = useAsync(
    useCallback(
      (signal: AbortSignal) =>
        task?.batchId ? api.batches.get(task.batchId, signal) : Promise.resolve(null),
      [task?.batchId],
    ),
    [task?.batchId],
    { enabled: Boolean(task?.batchId) },
  );

  const decide = useMutation(
    async (input: Parameters<typeof api.review.decide>[1]) => api.review.decide(taskId, input),
  );
  const confirmMaterial = useMutation(
    async (input: { refId: string; choice: { choice: "existing"; materialId: string } | { choice: "new"; name: string } }) =>
      api.review.confirmMaterial(taskId, input.refId, {
        revision: task?.revision ?? 1,
        ...input.choice,
      }),
  );

  const currentIndex = useMemo(
    () => queue.findIndex((item) => item.id === taskId),
    [queue, taskId],
  );
  const nextTask = useMemo(() => {
    if (currentIndex < 0) return queue[0] ?? null;
    return queue[currentIndex + 1] ?? null;
  }, [queue, currentIndex]);

  const goNext = useCallback(
    (message: string) => {
      toast.success(message);
      if (nextTask) {
        router.push(`/review/${nextTask.id}`);
      } else {
        queueState.reload();
        taskState.reload();
      }
    },
    [nextTask, router, toast, queueState, taskState],
  );

  const approve = useCallback(async () => {
    if (!task) return;
    try {
      await decide.run({ revision: task.revision, action: "approve" });
      goNext("已通过，任务进入已通过任务库");
    } catch (error) {
      if (error instanceof ApiError && error.code === "UNCONFIRMED_MATERIALS") {
        toast.error("还有待确认的新物料", "请先在物料列表里确认，再通过。");
      } else {
        toast.error("通过失败", describeError(error));
      }
    }
  }, [task, decide, goNext, toast]);

  // 键盘快捷键：A 通过 / R 拒绝 / E 编辑
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (rejectOpen || editOpen || confirmTarget) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "a" || event.key === "A") {
        event.preventDefault();
        void approve();
      } else if (event.key === "r" || event.key === "R") {
        event.preventDefault();
        setRejectOpen(true);
      } else if (event.key === "e" || event.key === "E") {
        event.preventDefault();
        setEditOpen(true);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [approve, rejectOpen, editOpen, confirmTarget]);

  if (taskState.loading && !task) return <LoadingState label="正在加载任务…" />;
  if (taskState.error) {
    const notFound = taskState.error instanceof ApiError && taskState.error.isNotFound;
    return (
      <div className="stack-4">
        <PageHeader title="审核任务" breadcrumb={[{ label: "人工审核", href: "/review" }]} />
        {notFound ? (
          <EmptyState
            title="这条任务已不在审核队列"
            description="可能已经裁决，或所属批次尚未开放审核。"
            icon="review"
            action={
              <Link href="/review" className="btn btn-sm">
                返回审核队列
              </Link>
            }
          />
        ) : (
          <ErrorState error={taskState.error} onRetry={taskState.reload} />
        )}
      </div>
    );
  }
  if (!task) return null;

  const category = categoryState.data;
  const batch = batchState.data;
  const pendingMaterials = task.pendingMaterialCount > 0;

  return (
    <div className="stack-4">
      <PageHeader
        title="审核任务"
        description={
          queue.length > 0
            ? `队列共 ${queue.length} 条${currentIndex >= 0 ? `，当前第 ${currentIndex + 1} 条` : ""}`
            : undefined
        }
        breadcrumb={[
          { label: "人工审核", href: "/review" },
          { label: task.name },
        ]}
        actions={
          <>
            {batch ? (
              <Link href={`/batches/${batch.id}`} className="btn">
                批次 {shortId(batch.id)}
              </Link>
            ) : null}
            <Button icon="refresh" onClick={taskState.reload} loading={taskState.loading}>
              刷新
            </Button>
          </>
        }
      />

      {queue.length === 0 && !queueState.loading ? (
        <Notice tone="success" title="审核队列已清空">
          所有已开放批次的任务都裁决完了。
          {batch ? (
            <>
              {" "}
              可以<Link href={`/batches/${batch.id}`}> 提交批次</Link>触发规则更新。
            </>
          ) : null}
        </Notice>
      ) : null}

      <div className="grid-2" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(280px, 1fr)" }}>
        <TaskDetailView
          task={task}
          categoryName={category?.name}
          batchLabel={task.batchId ? shortId(task.batchId) : undefined}
          canConfirm
          onConfirmMaterial={(ref) => setConfirmTarget(ref)}
        />

        <div className="stack-4">
          <Card title="裁决" sub="裁决立即生效并落库">
            <div className="stack-3">
              {pendingMaterials ? (
                <Notice tone="warn" title="还有待确认的新物料">
                  先在左侧物料列表里点「确认物料」，否则无法通过。
                </Notice>
              ) : null}

              <Button
                variant="primary"
                icon="check"
                block
                loading={decide.pending}
                disabled={pendingMaterials}
                onClick={() => void approve()}
              >
                通过
              </Button>
              <Button icon="edit" block disabled={decide.pending} onClick={() => setEditOpen(true)}>
                编辑后通过
              </Button>
              <Button
                variant="danger"
                icon="x"
                block
                disabled={decide.pending}
                onClick={() => setRejectOpen(true)}
              >
                拒绝并填写原因
              </Button>

              <div className="muted text-xs">
                快捷键：<code>A</code> 通过 · <code>E</code> 编辑后通过 · <code>R</code> 拒绝
              </div>

              {nextTask ? (
                <div className="row-between">
                  <span className="muted text-xs truncate">下一条：{nextTask.name}</span>
                  <Link href={`/review/${nextTask.id}`} className="btn btn-sm">
                    跳过
                  </Link>
                </div>
              ) : null}
            </div>
          </Card>

          <Card title="上下文">
            <KeyValue
              items={[
                {
                  label: "分类",
                  value: category ? (
                    <Link href={`/categories/${category.id}`}>{category.name}</Link>
                  ) : (
                    shortId(task.categoryId)
                  ),
                },
                {
                  label: "批次",
                  value: task.batchId ? (
                    <Link href={`/batches/${task.batchId}`}>{shortId(task.batchId)}</Link>
                  ) : (
                    "—"
                  ),
                },
                { label: "槽位", value: task.batchSeq ?? "—" },
                {
                  label: "本批待审",
                  value: batch ? batch.progress.pendingReviewCount : "—",
                },
                {
                  label: "本批通过率",
                  value: batch
                    ? batch.progress.reviewApprovalRate == null
                      ? "—"
                      : `${(batch.progress.reviewApprovalRate * 100).toFixed(1)}%`
                    : "—",
                },
              ]}
            />
          </Card>

          <Card title="裁决规则">
            <ul className="stack-2 text-xs muted" style={{ paddingLeft: 18, margin: 0 }}>
              <li>通过：任务直接进入已通过任务库</li>
              <li>编辑后通过：保存修改并直接入库，跳过自动过滤</li>
              <li>拒绝：必须填写否定原因，任务进入人工拒绝库</li>
              <li>整批审完后才能提交，触发规则 Agent 更新否定规则</li>
            </ul>
          </Card>
        </div>
      </div>

      <RejectDialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        pending={decide.pending}
        error={decide.error}
        onSubmit={(input) => {
          void decide
            .run({
              revision: task.revision,
              action: "reject",
              negativeReason: input.negativeReason,
              missedCheck: input.missedCheck,
            })
            .then(() => {
              setRejectOpen(false);
              goNext("已拒绝，原因已保存");
            })
            .catch((error: unknown) => {
              toast.error("拒绝失败", describeError(error));
            });
        }}
      />

      <EditApproveDrawer
        open={editOpen}
        task={task}
        onClose={() => {
          setEditOpen(false);
          setUnconfirmed([]);
        }}
        pending={decide.pending}
        error={decide.error}
        unconfirmed={unconfirmed}
        onClearUnconfirmed={() => setUnconfirmed([])}
        onSubmit={(input) => {
          void decide
            .run({
              revision: task.revision,
              action: "edit_approve",
              task: input.task,
              materialChoices: input.materialChoices,
            })
            .then(() => {
              setEditOpen(false);
              setUnconfirmed([]);
              goNext("已编辑并通过");
            })
            .catch((error: unknown) => {
              if (error instanceof ApiError && error.code === "UNCONFIRMED_MATERIALS") {
                const details = error.details.materials;
                if (Array.isArray(details)) {
                  setUnconfirmed(details as UnconfirmedMaterialDetail[]);
                }
                toast.error("需要确认新物料", "在抽屉顶部选择已有物料或确认为新物料后再保存。");
                return;
              }
              toast.error("保存失败", describeError(error));
            });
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
              taskState.setData(updated);
            })
            .catch((error: unknown) => {
              toast.error("确认失败", describeError(error));
              if (error instanceof ApiError && error.code === "STALE_REVISION") {
                taskState.reload();
              }
            });
        }}
      />
    </div>
  );
}

export default function ReviewTaskPage() {
  const params = useParams<{ taskId: string }>();
  useDocumentTitle("审核任务");
  return (
    <RequireRole roles={["task_operations"]}>
      <ReviewDetail taskId={params.taskId} />
    </RequireRole>
  );
}

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DecisionLogCard } from "@/components/domain/DecisionLogView";
import { RestoreTaskDialog } from "@/components/domain/RestoreTaskDialog";
import { RequireRole } from "@/components/layout/RequireRole";
import { AuditLabelBadge, TaskStatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, KeyValue, Notice, PageHeader } from "@/components/ui/Card";
import { Field, Textarea } from "@/components/ui/Form";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { auditLabelFormSchema, zodFieldErrors } from "@/lib/client/forms";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { formatDateTime, shortId } from "@/lib/client/labels";
import type { AuditDetail, TaskDetail } from "@/lib/client/types";

function AuditSampleDetail({ sampleId }: { sampleId: string }) {
  const toast = useToast();
  const [label, setLabel] = useState<"correct_discard" | "false_positive">("correct_discard");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [restoreOpen, setRestoreOpen] = useState(false);

  const state = useAsync(
    useCallback((signal: AbortSignal) => api.audit.get(sampleId, signal), [sampleId]),
    [sampleId],
  );

  const detail: AuditDetail | null = state.data;

  const labelMutation = useMutation(async () =>
    api.audit.label(sampleId, { label, note: note.trim() || undefined }),
  );

  useEffect(() => {
    if (detail?.labelNote) setNote(detail.labelNote);
  }, [detail?.labelNote]);

  const submitLabel = () => {
    const parsed = auditLabelFormSchema.safeParse({ label, note });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    void labelMutation
      .run()
      .then((updated) => {
        toast.success(
          updated.label === "false_positive" ? "已标注为误杀" : "已标注为舍弃正确",
          "标注已追加到评估集。",
        );
        state.setData(updated);
      })
      .catch((error: unknown) => {
        toast.error("标注失败", describeError(error));
        state.reload();
      });
  };

  if (state.loading && !detail) return <LoadingState label="正在加载审计样本…" />;
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!detail) return null;

  const task = detail.task;
  const taskHref =
    task.status === "machine_discarded"
      ? `/tasks/machine-discarded/${task.id}`
      : `/tasks/approved/${task.id}`;

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="数据 / 舍弃审计"
        title="审计样本"
        description="查看当时的舍弃依据，判定舍弃正确还是误杀。确认误杀后可以恢复为已通过。"
        breadcrumb={[{ label: "机器舍弃审计", href: "/audit" }, { label: shortId(detail.id) }]}
        actions={
          <>
            <Button icon="refresh" onClick={state.reload} loading={state.loading}>
              刷新
            </Button>
            <Link href={taskHref} className="btn">
              打开任务
            </Link>
          </>
        }
      />

      <div className="grid-2" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(280px, 1fr)" }}>
        <div className="stack-4">
          <Card title="被舍弃的任务">
            <div className="stack-3">
              <div className="row-wrap" style={{ gap: 8 }}>
                <Link href={taskHref} className="text-lg strong">
                  {task.name}
                </Link>
                <TaskStatusBadge status={task.status} />
                {task.discardCheck ? (
                  <span className="tag">
                    命中类型：{task.discardCheck === "duplicate" ? "查重" : "否定原因"}
                  </span>
                ) : null}
              </div>
              <KeyValue
                items={[
                  { label: "任务 ID", value: <span className="mono">{task.id}</span> },
                  { label: "创建时间", value: formatDateTime(task.createdAt) },
                  { label: "修订号", value: task.revision },
                  {
                    label: "待确认物料",
                    value: task.pendingMaterialCount > 0 ? `${task.pendingMaterialCount} 个` : "无",
                  },
                ]}
              />
              {task.pendingMaterialCount > 0 ? (
                <Notice tone="warn" title="任务有待确认的新物料">
                  恢复前必须先确认这些物料。
                  <Link href={`/tasks/machine-discarded/${task.id}`}> 打开任务确认</Link>
                </Notice>
              ) : null}
            </div>
          </Card>

          <Card title="舍弃依据" sub="抽样时保存的原始判定日志">
            <DecisionLogCard log={detail.decision} />
          </Card>
        </div>

        <div className="stack-4">
          <Card title="标注" sub="标注后不可修改，并会追加到评估集">
            <div className="stack-3">
              <div className="row-between">
                <span className="muted text-xs">当前状态</span>
                <AuditLabelBadge label={detail.label} />
              </div>

              {detail.label ? (
                <>
                  <KeyValue
                    items={[
                      { label: "标注时间", value: formatDateTime(detail.labeledAt) },
                      { label: "备注", value: detail.labelNote ?? "—" },
                    ]}
                  />
                  {detail.label === "false_positive" ? (
                    task.status === "machine_discarded" ? (
                      <Button variant="primary" icon="undo" block onClick={() => setRestoreOpen(true)}>
                        确认误杀并恢复
                      </Button>
                    ) : (
                      <Notice tone="success">
                        已恢复为已通过任务（{formatDateTime(detail.restoredAt)}）。
                      </Notice>
                    )
                  ) : (
                    <Notice tone="info">已标注为舍弃正确，不能再恢复。</Notice>
                  )}
                </>
              ) : (
                <>
                  <div className="field">
                    <span className="field-label">判定结论</span>
                    <div className="stack-2" style={{ marginTop: 4 }}>
                      <label className="checkbox">
                        <input
                          type="radio"
                          name="audit-label"
                          checked={label === "correct_discard"}
                          onChange={() => setLabel("correct_discard")}
                        />
                        <span>
                          舍弃正确
                          <span className="checkbox-desc">机器判定没问题，这条任务确实该舍弃</span>
                        </span>
                      </label>
                      <label className="checkbox">
                        <input
                          type="radio"
                          name="audit-label"
                          checked={label === "false_positive"}
                          onChange={() => setLabel("false_positive")}
                        />
                        <span>
                          误杀
                          <span className="checkbox-desc">这条任务本该通过，机器判错了</span>
                        </span>
                      </label>
                    </div>
                  </div>

                  <Field label="备注（可选）" error={errors.note} hint="最多 2000 字，会进入评估集快照">
                    <Textarea
                      value={note}
                      rows={4}
                      maxLength={2000}
                      placeholder="说明判断依据，例如操作对象其实不同"
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </Field>

                  <div className="consequence">
                    <div className="strong">操作后果</div>
                    <ul>
                      <li>标注立即生效且不可修改</li>
                      <li>会追加一条评估样本，供判定模型改动前验证</li>
                      <li>标为误杀后可以恢复任务；标为舍弃正确则不能恢复</li>
                    </ul>
                  </div>

                  <Button
                    variant="primary"
                    block
                    loading={labelMutation.pending}
                    onClick={submitLabel}
                  >
                    提交标注
                  </Button>
                </>
              )}
            </div>
          </Card>

          <Card title="抽样信息">
            <KeyValue
              items={[
                { label: "样本 ID", value: <span className="mono">{detail.id}</span> },
                { label: "抽样时间", value: formatDateTime(detail.sampledAt) },
                { label: "判定日志", value: <span className="mono">{shortId(detail.decisionId)}</span> },
                { label: "恢复时间", value: formatDateTime(detail.restoredAt) },
              ]}
            />
          </Card>
        </div>
      </div>

      <RestoreTaskDialog
        open={restoreOpen}
        task={task}
        hasAuditSample
        onClose={() => setRestoreOpen(false)}
        onRestored={(restored: TaskDetail) => {
          toast.success("任务已恢复", "已进入已通过任务库，可立即检索和导出。");
          state.reload();
          void restored;
        }}
      />
    </div>
  );
}

export default function AuditSamplePage() {
  const params = useParams<{ sampleId: string }>();
  useDocumentTitle("审计样本");
  return (
    <RequireRole roles={["task_operations"]}>
      <AuditSampleDetail sampleId={params.sampleId} />
    </RequireRole>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useMutation } from "@/lib/client/hooks";
import type { TaskDetail, TaskSummary } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Field, Textarea } from "../ui/Form";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Overlay";
import { Notice } from "../ui/Card";

export function RestoreTaskDialog({
  open,
  task,
  onClose,
  onRestored,
  hasAuditSample = false,
}: {
  open: boolean;
  task: TaskSummary | null;
  onClose: () => void;
  onRestored: (detail: TaskDetail) => void;
  hasAuditSample?: boolean;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setNote("");
      setError(null);
    }
  }, [open, task?.id]);

  const restore = useMutation(async () => {
    if (!task) throw new Error("缺少任务");
    return api.audit.restoreTask(task.id, {
      revision: task.revision,
      confirmFalsePositive: true,
      note: note.trim() || undefined,
    });
  });

  if (!task) return null;

  return (
    <Modal
      open={open}
      onClose={restore.pending ? () => undefined : onClose}
      title="确认误杀并恢复"
      sub={`任务「${task.name}」将直接进入已通过任务库。`}
      footer={
        <>
          <Button onClick={onClose} disabled={restore.pending}>
            取消
          </Button>
          <Button
            variant="primary"
            loading={restore.pending}
            onClick={() => {
              void restore
                .run()
                .then((detail) => {
                  onRestored(detail);
                  onClose();
                })
                .catch((err: unknown) => setError(err));
            }}
          >
            确认恢复
          </Button>
        </>
      }
    >
      <div className="stack-4">
        <Field
          label="恢复说明（可选）"
          hint="会写进审计样本的标注备注，最多 2000 字。"
        >
          <Textarea
            value={note}
            rows={3}
            maxLength={2000}
            placeholder="例如：操作对象与候选不同，判定把对象判成相同"
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>

        <div className="consequence">
          <div className="row" style={{ gap: 6 }}>
            <Icon name="alert" size={13} />
            <span className="strong">操作后果</span>
          </div>
          <ul>
            <li>任务直接进入已通过任务库，可立即检索和导出</li>
            <li>原始舍弃判定日志与命中类型保留，可回查</li>
            <li>
              {hasAuditSample
                ? "审计样本会被标记为误杀，并追加一条评估样本"
                : "没有审计记录时，会原子地补一条误杀样本并恢复"}
            </li>
            <li>恢复后任务不再出现在机器舍弃库</li>
          </ul>
        </div>

        {task.pendingMaterialCount > 0 ? (
          <Notice tone="warn" title="还有待确认的新物料">
            恢复前必须先确认这些物料，否则会被拒绝。
          </Notice>
        ) : null}

        {error ? <Notice tone="danger">{describeError(error)}</Notice> : null}
      </div>
    </Modal>
  );
}

"use client";

import { Alert, App, Form, Input, Modal, Space, Typography } from "antd";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useMutation } from "@/lib/client/hooks";
import type { TaskDetail, TaskSummary } from "@/lib/client/types";

interface RestoreValues {
  note: string;
}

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
  const { message } = App.useApp();
  const [form] = Form.useForm<RestoreValues>();
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      form.resetFields();
      setError(null);
    }
  }, [open, task?.id, form]);

  const restore = useMutation(async (values: RestoreValues) => {
    if (!task) throw new Error("缺少任务");
    return api.audit.restoreTask(task.id, {
      revision: task.revision,
      confirmFalsePositive: true,
      note: values.note.trim() || undefined,
    });
  });

  if (!task) return null;

  return (
    <Modal
      open={open}
      onCancel={restore.pending ? undefined : onClose}
      title="确认误杀并恢复"
      width={560}
      centered
      okText="确认恢复"
      cancelText="取消"
      okButtonProps={{ loading: restore.pending }}
      onOk={() => form.submit()}
    >
      <Form<RestoreValues>
        form={form}
        layout="vertical"
        initialValues={{ note: "" }}
        onFinish={(values) => {
          void restore
            .run(values)
            .then((detail) => {
              message.success("任务已恢复，进入已通过任务库");
              onRestored(detail);
              onClose();
            })
            .catch((err: unknown) => setError(err));
        }}
      >
        <Typography.Paragraph type="secondary">
          任务「{task.name}」将直接进入已通过任务库。
        </Typography.Paragraph>
        <Form.Item
          label="恢复说明（可选）"
          name="note"
          extra="会写进审计样本的标注备注，最多 2000 字。"
        >
          <Input.TextArea
            rows={3}
            maxLength={2000}
            placeholder="例如：操作对象与候选不同，判定把对象判成相同"
          />
        </Form.Item>
        <Alert
          type="warning"
          showIcon
          title="操作后果"
          description={
            <Space orientation="vertical" size={2}>
              <span>任务直接进入已通过任务库，可立即检索和导出。</span>
              <span>原始舍弃判定日志与命中类型保留，可回查。</span>
              <span>
                {hasAuditSample
                  ? "审计样本会被标记为误杀，并追加一条评估样本。"
                  : "没有审计记录时，会原子地补一条误杀样本并恢复。"}
              </span>
              <span>恢复后任务不再出现在机器舍弃库。</span>
            </Space>
          }
        />
        {task.pendingMaterialCount > 0 ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            title="还有待确认的新物料，恢复前必须先确认这些物料，否则会被拒绝。"
          />
        ) : null}
        {error ? <Alert type="error" showIcon title={describeError(error)} style={{ marginTop: 12 }} /> : null}
      </Form>
    </Modal>
  );
}

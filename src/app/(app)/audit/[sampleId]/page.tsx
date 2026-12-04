"use client";

import { UndoOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Space,
  Tag,
  Typography,
} from "antd";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DecisionLogCard } from "@/components/domain/DecisionLogView";
import { RestoreTaskDialog } from "@/components/domain/RestoreTaskDialog";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { AuditLabelTag, TaskStatusTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import { formatDateTime, shortId } from "@/lib/client/labels";
import type { AuditDetail, TaskDetail } from "@/lib/client/types";

type LabelValue = "correct_discard" | "false_positive";

interface LabelValues {
  label: LabelValue;
  note: string;
}

function AuditSampleDetail({ sampleId }: { sampleId: string }) {
  const { message } = App.useApp();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [labelOpen, setLabelOpen] = useState(false);
  const [form] = Form.useForm<LabelValues>();

  const state = useAsync(
    useCallback((signal: AbortSignal) => api.audit.get(sampleId, signal), [sampleId]),
    [sampleId],
  );

  const detail: AuditDetail | null = state.data;

  const labelMutation = useMutation(async (values: LabelValues) =>
    api.audit.label(sampleId, { label: values.label, note: values.note.trim() || undefined }),
  );

  useEffect(() => {
    if (detail?.labelNote) form.setFieldValue("note", detail.labelNote);
  }, [detail?.labelNote, form]);

  if (state.loading && !detail) return <PageLoading label="正在加载审计样本…" />;
  if (state.error) return <LoadError error={state.error} onRetry={state.reload} />;
  if (!detail) return null;

  const task = detail.task;
  const taskHref =
    task.status === "machine_discarded"
      ? `/tasks/machine-discarded/${task.id}`
      : `/tasks/approved/${task.id}`;

  return (
    <PageStack>
      <PageHeader
        title="审计样本"
        description="查看当时的舍弃依据，判定舍弃正确还是误杀。确认误杀后可以恢复为已通过。"
        backHref="/audit"
        backLabel="返回审计列表"
        breadcrumb={[
          { title: "机器舍弃审计", href: "/audit" },
          { title: shortId(detail.id) },
        ]}
        extra={
          <>
            <Button onClick={state.reload} loading={state.loading}>
              刷新
            </Button>
            <Button href={taskHref}>打开任务</Button>
          </>
        }
      />

      <div className="split-grid">
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card title="被舍弃的任务">
            <Space orientation="vertical" size={12} style={{ width: "100%" }}>
              <Space wrap size={8}>
                <Link href={taskHref}>
                  <Typography.Text strong style={{ fontSize: 16 }}>
                    {task.name}
                  </Typography.Text>
                </Link>
                <TaskStatusTag status={task.status} />
                {task.discardCheck ? (
                  <Tag color={task.discardCheck === "duplicate" ? "blue" : "orange"}>
                    命中类型：{task.discardCheck === "duplicate" ? "查重" : "否定原因"}
                  </Tag>
                ) : null}
              </Space>
              <Descriptions column={{ xs: 1, md: 2 }} size="small">
                <Descriptions.Item label="任务 ID">
                  <span className="mono">{task.id}</span>
                </Descriptions.Item>
                <Descriptions.Item label="创建时间">{formatDateTime(task.createdAt)}</Descriptions.Item>
                <Descriptions.Item label="修订号">{task.revision}</Descriptions.Item>
                <Descriptions.Item label="待确认物料">
                  {task.pendingMaterialCount > 0 ? `${task.pendingMaterialCount} 个` : "无"}
                </Descriptions.Item>
              </Descriptions>
              {task.pendingMaterialCount > 0 ? (
                <Alert
                  type="warning"
                  showIcon
                  title="任务有待确认的新物料，恢复前必须先确认这些物料。"
                  action={
                    <Button size="small" href={`/tasks/machine-discarded/${task.id}`}>
                      打开任务确认
                    </Button>
                  }
                />
              ) : null}
            </Space>
          </Card>

          <Card title="舍弃依据" extra="抽样时保存的原始判定日志">
            <DecisionLogCard log={detail.decision} defaultOpen />
          </Card>
        </Space>

        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card title="标注" extra="标注后不可修改，并会追加到评估集">
            <Space orientation="vertical" size={12} style={{ width: "100%" }}>
              <Flex justify="space-between" align="center">
                <Typography.Text type="secondary">当前状态</Typography.Text>
                <AuditLabelTag label={detail.label} />
              </Flex>

              {detail.label ? (
                <>
                  <Descriptions column={1} size="small">
                    <Descriptions.Item label="标注时间">{formatDateTime(detail.labeledAt)}</Descriptions.Item>
                    <Descriptions.Item label="备注">{detail.labelNote ?? "—"}</Descriptions.Item>
                  </Descriptions>
                  {detail.label === "false_positive" ? (
                    task.status === "machine_discarded" ? (
                      <Button
                        type="primary"
                        icon={<UndoOutlined />}
                        block
                        onClick={() => setRestoreOpen(true)}
                      >
                        确认误杀并恢复
                      </Button>
                    ) : (
                      <Alert
                        type="success"
                        showIcon
                        title={`已恢复为已通过任务（${formatDateTime(detail.restoredAt)}）`}
                      />
                    )
                  ) : (
                    <Alert type="info" showIcon title="已标注为舍弃正确，不能再恢复。" />
                  )}
                </>
              ) : (
                <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                  <Alert
                    type="info"
                    showIcon
                    title="这条样本还没有标注"
                    description="标注后立即生效且不可修改，会追加到评估集供判定模型改动前验证。"
                  />
                  <Button type="primary" block onClick={() => setLabelOpen(true)}>
                    标注样本
                  </Button>
                </Space>
              )}
            </Space>
          </Card>


          <Card title="抽样信息">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="样本 ID">
                <span className="mono">{detail.id}</span>
              </Descriptions.Item>
              <Descriptions.Item label="抽样时间">{formatDateTime(detail.sampledAt)}</Descriptions.Item>
              <Descriptions.Item label="判定日志">
                <span className="mono">{shortId(detail.decisionId)}</span>
              </Descriptions.Item>
              <Descriptions.Item label="恢复时间">{formatDateTime(detail.restoredAt)}</Descriptions.Item>
            </Descriptions>
          </Card>
        </Space>
      </div>

      <Modal
        open={labelOpen}
        onCancel={labelMutation.pending ? undefined : () => setLabelOpen(false)}
        title="标注审计样本"
        width={560}
        centered
        okText="提交标注"
        cancelText="取消"
        okButtonProps={{ loading: labelMutation.pending }}
        onOk={() => form.submit()}
      >
        <Form<LabelValues>
          form={form}
          layout="vertical"
          initialValues={{ label: "correct_discard", note: "" }}
          onFinish={(values) => {
            void labelMutation
              .run(values)
              .then((updated) => {
                message.success(
                  updated.label === "false_positive"
                    ? "已标注为误杀，标注已追加到评估集"
                    : "已标注为舍弃正确，标注已追加到评估集",
                );
                setLabelOpen(false);
                state.setData(updated);
              })
              .catch((error: unknown) => {
                message.error(describeError(error));
                state.reload();
              });
          }}
        >
          <Form.Item label="判定结论" name="label">
            <Radio.Group
              options={[
                { value: "correct_discard", label: "舍弃正确（机器判定没问题，这条任务确实该舍弃）" },
                { value: "false_positive", label: "误杀（这条任务本该通过，机器判错了）" },
              ]}
            />
          </Form.Item>
          <Form.Item label="备注（可选）" name="note" extra="最多 2000 字，会进入评估集快照。">
            <Input.TextArea
              rows={4}
              maxLength={2000}
              showCount
              placeholder="说明判断依据，例如操作对象其实不同"
            />
          </Form.Item>
          <Alert
            type="warning"
            showIcon
            title="操作后果"
            description="标注立即生效且不可修改；会追加一条评估样本；标为误杀后可以恢复任务，标为舍弃正确则不能恢复。"
          />
        </Form>
      </Modal>

      <RestoreTaskDialog
        open={restoreOpen}
        task={task}
        hasAuditSample
        onClose={() => setRestoreOpen(false)}
        onRestored={(restored: TaskDetail) => {
          message.success("任务已恢复，已进入已通过任务库");
          state.reload();
          void restored;
        }}
      />
    </PageStack>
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

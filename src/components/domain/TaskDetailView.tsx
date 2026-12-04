"use client";

import { Card, Descriptions, Empty, Space, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { formatDateTime, formatShortDateTime, shortId } from "@/lib/client/labels";
import type { AuditSummary, MaterialRef, TaskDetail } from "@/lib/client/types";
import {
  AuditLabelTag,
  MissedCheckTag,
  SourceTag,
  TaskStatusTag,
} from "../ui/Status";
import { DecisionLogList } from "./DecisionLogView";
import { MaterialRefList } from "./MaterialRefList";

function AuditBlock({ audit }: { audit: AuditSummary }) {
  return (
    <Space orientation="vertical" size={8} style={{ width: "100%" }}>
      <Space size={8}>
        <Typography.Text strong>审计记录</Typography.Text>
        <AuditLabelTag label={audit.label} />
      </Space>
      <Descriptions column={2} size="small">
        <Descriptions.Item label="抽样时间">{formatDateTime(audit.sampledAt)}</Descriptions.Item>
        <Descriptions.Item label="标注时间">{formatDateTime(audit.labeledAt)}</Descriptions.Item>
        <Descriptions.Item label="标注备注">{audit.labelNote ?? "—"}</Descriptions.Item>
        <Descriptions.Item label="恢复时间">{formatDateTime(audit.restoredAt)}</Descriptions.Item>
      </Descriptions>
    </Space>
  );
}

export function TaskDetailView({
  task,
  categoryName,
  batchLabel,
  onConfirmMaterial,
  canConfirm = false,
  showDecisionLogs = true,
  headerExtra,
}: {
  task: TaskDetail;
  categoryName?: string;
  batchLabel?: string;
  onConfirmMaterial?: (ref: MaterialRef) => void;
  canConfirm?: boolean;
  showDecisionLogs?: boolean;
  headerExtra?: React.ReactNode;
}) {
  const stepColumns: ColumnsType<TaskDetail["steps"][number]> = [
    {
      title: "序号",
      dataIndex: "seq",
      width: 70,
      render: (value: number) => <span className="mono">{String(value).padStart(2, "0")}</span>,
    },
    {
      title: "步骤",
      dataIndex: "text",
      render: (_, step) => (
        <div>
          <div>{step.text}</div>
          <Space wrap size={4} style={{ marginTop: 4 }}>
            {step.materialRefIds.map((refId) => {
              const ref = task.materials.find((item) => item.refId === refId);
              return ref ? <Tag key={refId}>{ref.inputName}</Tag> : null;
            })}
          </Space>
        </div>
      ),
    },
  ];

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <Space orientation="vertical" size={8} style={{ width: "100%" }}>
          <Space wrap size={8}>
            <Typography.Title level={5} style={{ margin: 0 }}>
              {task.name}
            </Typography.Title>
            <TaskStatusTag status={task.status} />
            <SourceTag source={task.source} />
            {task.discardCheck ? (
              <Tag color={task.discardCheck === "duplicate" ? "blue" : "orange"}>
                机器舍弃：{task.discardCheck === "duplicate" ? "查重命中" : "否定原因命中"}
              </Tag>
            ) : null}
            {task.missedCheck ? <MissedCheckTag checkType={task.missedCheck} /> : null}
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            <span className="mono">{task.id}</span> · 修订号 {task.revision} · 创建{" "}
            {formatShortDateTime(task.createdAt)} · 更新 {formatShortDateTime(task.updatedAt)}
          </Typography.Text>
          {headerExtra}
        </Space>
      </Card>

      {task.pendingMaterialCount > 0 ? (
        <Card size="small" style={{ borderColor: "#faad14" }}>
          <Space size={8}>
            <Tag color="warning">待确认</Tag>
            <Typography.Text>
              有 {task.pendingMaterialCount} 个待确认的新物料，需要先确认是已有物料还是新物料，才能通过或恢复。
            </Typography.Text>
          </Space>
        </Card>
      ) : null}

      {task.negativeReason ? (
        <Card size="small" title="否定原因">
          <Typography.Paragraph style={{ marginBottom: 0 }}>{task.negativeReason}</Typography.Paragraph>
        </Card>
      ) : null}

      <Card title={`步骤（${task.steps.length}）`} styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="seq"
          size="small"
          columns={stepColumns}
          dataSource={task.steps}
          pagination={false}
        />
      </Card>

      <Card title={`物料（${task.materials.length}）`} extra="含采购状态与可用数量，供审核与采购参考">
        <MaterialRefList refs={task.materials} onConfirm={onConfirmMaterial} canConfirm={canConfirm} />
      </Card>

      <Card title="生成信息">
        <Descriptions column={{ xs: 1, md: 2 }} size="small">
          <Descriptions.Item label="分类">{categoryName ?? shortId(task.categoryId)}</Descriptions.Item>
          <Descriptions.Item label="来源">
            <SourceTag source={task.source} />
          </Descriptions.Item>
          <Descriptions.Item label="批次 / 槽位">
            {task.batchId ? `${batchLabel ?? shortId(task.batchId)} · 槽位 ${task.batchSeq ?? "—"}` : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="规则版本">
            <span className="mono">{task.ruleVersionId ? shortId(task.ruleVersionId) : "—"}</span>
          </Descriptions.Item>
          <Descriptions.Item label="生成模型">{task.generationModelVersion ?? "—"}</Descriptions.Item>
          <Descriptions.Item label="创建时间">{formatDateTime(task.createdAt)}</Descriptions.Item>
          <Descriptions.Item label="更新时间">{formatDateTime(task.updatedAt)}</Descriptions.Item>
        </Descriptions>
      </Card>

      {task.audit ? (
        <Card>
          <AuditBlock audit={task.audit} />
        </Card>
      ) : null}

      {showDecisionLogs ? (
        <Card title={`判定日志（${task.decisionLogs.length}）`} extra="末端过滤的检索候选、判定结论与依据">
          {task.decisionLogs.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="没有判定日志（存量导入任务不经过过滤管线）"
            />
          ) : (
            <DecisionLogList logs={task.decisionLogs} defaultOpen={false} />
          )}
        </Card>
      ) : null}
    </Space>
  );
}

"use client";

import {
  Alert,
  Card,
  Collapse,
  Descriptions,
  Empty,
  Flex,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { formatScore, formatShortDateTime } from "@/lib/client/labels";
import type { DecisionCandidate, DecisionLog, DecisionTarget } from "@/lib/client/types";
import { CheckTypeTag, OutcomeTag, TaskStatusTag } from "../ui/Status";

/** 契约把快照定义为开放 record，展示时只读取已知字段。 */
function readTarget(log: DecisionLog): DecisionTarget {
  const snapshot = log.targetSnapshot;
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const steps = Array.isArray(snapshot.steps)
    ? snapshot.steps
        .map((step) => {
          if (typeof step === "string") return step;
          if (step && typeof step === "object" && typeof (step as { text?: unknown }).text === "string") {
            return (step as { text: string }).text;
          }
          return "";
        })
        .filter(Boolean)
    : [];
  const materialNames = strings(snapshot.materialNames);
  return {
    name: typeof snapshot.name === "string" ? snapshot.name : "",
    steps,
    materialNames: materialNames.length > 0 ? materialNames : strings(snapshot.materials),
  };
}

const candidateColumns: ColumnsType<DecisionCandidate> = [
  {
    title: "候选",
    dataIndex: "name",
    render: (_, candidate) => (
      <Space orientation="vertical" size={0}>
        <Space size={6} wrap>
          <Typography.Text strong>{candidate.name}</Typography.Text>
          {candidate.status ? <TaskStatusTag status={candidate.status} /> : null}
        </Space>
        <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
          {candidate.key}
        </Typography.Text>
        {candidate.negativeReason ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            否定原因：{candidate.negativeReason}
          </Typography.Text>
        ) : null}
      </Space>
    ),
  },
  {
    title: "相似度",
    dataIndex: "score",
    width: 90,
    align: "right",
    render: (value: number) => <span className="mono">{formatScore(value)}</span>,
  },
  {
    title: "判定",
    key: "judgment",
    render: (_, candidate) => {
      const judgment = candidate.judgment;
      if (!judgment) return <Tag>未判定</Tag>;
      return (
        <Space orientation="vertical" size={2} style={{ fontSize: 12 }}>
          <Space size={8} wrap>
            {judgment.sameIntent !== null ? (
              <Tag color={judgment.sameIntent ? "warning" : "default"}>
                意图相同：{judgment.sameIntent ? "是" : "否"}
              </Tag>
            ) : null}
            {judgment.sameObjects !== null ? (
              <Tag color={judgment.sameObjects ? "warning" : "default"}>
                对象相同：{judgment.sameObjects ? "是" : "否"}
              </Tag>
            ) : null}
            {judgment.appliesSameReason !== null ? (
              <Tag color={judgment.appliesSameReason ? "warning" : "default"}>
                同一原因：{judgment.appliesSameReason ? "是" : "否"}
              </Tag>
            ) : null}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              置信度 {formatScore(judgment.confidence)}
            </Typography.Text>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            依据：{judgment.basis}
          </Typography.Text>
        </Space>
      );
    },
  },
];

export function DecisionLogCard({
  log,
  defaultOpen = true,
}: {
  log: DecisionLog;
  defaultOpen?: boolean;
}) {
  const target = readTarget(log);
  return (
    <Card
      size="small"
      title={
        <Space size={8} wrap>
          <CheckTypeTag checkType={log.checkType} />
          <OutcomeTag outcome={log.outcome} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            <span className="mono">{formatShortDateTime(log.createdAt)}</span> · {log.latencyMs} ms
          </Typography.Text>
        </Space>
      }
    >
      <Space orientation="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Paragraph style={{ marginBottom: 0 }}>{log.evidence}</Typography.Paragraph>
        {log.failureCode ? (
          <Alert type="error" showIcon title={`故障码：${log.failureCode}`} />
        ) : null}

        <Descriptions size="small" column={1} bordered>
          <Descriptions.Item label="判定对象">
            <Typography.Text strong>{target.name}</Typography.Text>
            <div style={{ marginTop: 4 }}>
              {target.steps.map((step, index) => (
                <div key={index} style={{ fontSize: 12, color: "rgba(128,128,128,1)" }}>
                  {index + 1}. {step}
                </div>
              ))}
            </div>
            <Space wrap size={4} style={{ marginTop: 6 }}>
              {target.materialNames.map((name) => (
                <Tag key={name}>{name}</Tag>
              ))}
            </Space>
          </Descriptions.Item>
        </Descriptions>

        <Collapse
          size="small"
          defaultActiveKey={defaultOpen ? ["candidates"] : []}
          items={[
            {
              key: "candidates",
              label: `检索候选（${log.candidates.length} 条，按相似度排序）`,
              children:
                log.candidates.length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有候选" />
                ) : (
                  <Table<DecisionCandidate>
                    rowKey="key"
                    size="small"
                    columns={candidateColumns}
                    dataSource={log.candidates}
                    pagination={false}
                    rowClassName={(candidate) =>
                      candidate.key === log.matchedCandidateKey ? "ant-table-row-selected" : ""
                    }
                  />
                ),
            },
          ]}
        />

        <Flex gap={6} wrap>
          <Tag className="mono">向量 {log.embeddingVersion}</Tag>
          <Tag className="mono">判定 {log.judgeVersion}</Tag>
          <Tag className="mono">提示词 {log.promptVersion}</Tag>
          <Tag className="mono">策略 {log.policyVersion}</Tag>
        </Flex>
      </Space>
    </Card>
  );
}

export function DecisionLogList({ logs, defaultOpen = true }: { logs: DecisionLog[]; defaultOpen?: boolean }) {
  if (logs.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="没有判定日志（存量导入任务不经过过滤管线）"
      />
    );
  }
  return (
    <Space orientation="vertical" size={12} style={{ width: "100%" }}>
      {logs.map((log) => (
        <DecisionLogCard key={log.id} log={log} defaultOpen={defaultOpen} />
      ))}
    </Space>
  );
}

"use client";

import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Flex, Input, Space, Typography } from "antd";
import type { RuleEntryInput } from "@/lib/client/types";

export const MAX_RULE_ENTRIES = 80;

export function RuleContentEditor({
  value,
  onChange,
  errors = {},
  disabled = false,
}: {
  value: RuleEntryInput[];
  onChange: (next: RuleEntryInput[]) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
}) {
  const update = (index: number, patch: Partial<RuleEntryInput>) => {
    onChange(value.map((entry, itemIndex) => (itemIndex === index ? { ...entry, ...patch } : entry)));
  };

  return (
    <Space orientation="vertical" size={12} style={{ width: "100%" }}>
      <Flex justify="space-between" align="center">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          共 <strong>{value.length}</strong> / {MAX_RULE_ENTRIES} 条 · 禁令与原因各 1–500 字
        </Typography.Text>
        <Button
          size="small"
          icon={<PlusOutlined />}
          disabled={disabled || value.length >= MAX_RULE_ENTRIES}
          onClick={() => onChange([...value, { prohibition: "", reason: "" }])}
        >
          添加规则
        </Button>
      </Flex>

      {value.length === 0 ? (
        <Alert
          type="info"
          showIcon
          title="空规则表示生成时不注入任何否定要求"
          description="保存后会产生一个新的规则版本。"
        />
      ) : null}

      {value.length >= MAX_RULE_ENTRIES - 5 ? (
        <Alert
          type="warning"
          showIcon
          title="规则接近上限"
          description="规则 Agent 会合并语义重复项；人工编辑也请尽量泛化。"
        />
      ) : null}

      {value.map((entry, index) => (
        <Card
          key={index}
          size="small"
          title={`规则 ${index + 1}`}
          extra={
            <Button
              size="small"
              danger
              type="text"
              icon={<DeleteOutlined />}
              disabled={disabled}
              onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            >
              删除
            </Button>
          }
        >
          <Space orientation="vertical" size={12} style={{ width: "100%" }}>
            <div>
              <Typography.Text strong>key</Typography.Text>
              <Input
                className="mono"
                value={entry.key ?? ""}
                maxLength={120}
                disabled={disabled}
                placeholder="留空自动生成"
                status={errors[`${index}.key`] ? "error" : undefined}
                onChange={(event) => update(index, { key: event.target.value })}
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                语义延续的条目保留原 key；新增条目可留空，由服务生成。
              </Typography.Text>
              {errors[`${index}.key`] ? (
                <Typography.Text type="danger" style={{ fontSize: 12 }}>
                  {errors[`${index}.key`]}
                </Typography.Text>
              ) : null}
            </div>
            <div>
              <Typography.Text strong>
                禁令 <Typography.Text type="danger">*</Typography.Text>
              </Typography.Text>
              <Input.TextArea
                value={entry.prohibition}
                maxLength={500}
                rows={2}
                disabled={disabled}
                placeholder="不要生成什么"
                status={errors[`${index}.prohibition`] ? "error" : undefined}
                onChange={(event) => update(index, { prohibition: event.target.value })}
              />
              {errors[`${index}.prohibition`] ? (
                <Typography.Text type="danger" style={{ fontSize: 12 }}>
                  {errors[`${index}.prohibition`]}
                </Typography.Text>
              ) : null}
            </div>
            <div>
              <Typography.Text strong>
                原因 <Typography.Text type="danger">*</Typography.Text>
              </Typography.Text>
              <Input.TextArea
                value={entry.reason}
                maxLength={500}
                rows={2}
                disabled={disabled}
                placeholder="为什么不要生成"
                status={errors[`${index}.reason`] ? "error" : undefined}
                onChange={(event) => update(index, { reason: event.target.value })}
              />
              {errors[`${index}.reason`] ? (
                <Typography.Text type="danger" style={{ fontSize: 12 }}>
                  {errors[`${index}.reason`]}
                </Typography.Text>
              ) : null}
            </div>
          </Space>
        </Card>
      ))}
    </Space>
  );
}

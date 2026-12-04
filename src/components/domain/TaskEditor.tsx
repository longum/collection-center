"use client";

import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Flex, Input, Select, Space, Tag, Typography } from "antd";
import type { TaskInput } from "@/lib/client/types";

/**
 * 任务编辑表单：名称、物料、步骤。
 * 校验错误按 zod 路径（如 steps.0.text）映射到具体字段。
 */
export function TaskEditor({
  value,
  onChange,
  errors = {},
  disabled = false,
}: {
  value: TaskInput;
  onChange: (next: TaskInput) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
}) {
  const updateStep = (index: number, patch: Partial<TaskInput["steps"][number]>) => {
    onChange({
      ...value,
      steps: value.steps.map((step, stepIndex) =>
        stepIndex === index ? { ...step, ...patch } : step,
      ),
    });
  };

  const moveStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= value.steps.length) return;
    const steps = [...value.steps];
    const [moved] = steps.splice(index, 1);
    steps.splice(target, 0, moved);
    onChange({ ...value, steps });
  };

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <div>
        <Typography.Text strong>
          任务名称 <Typography.Text type="danger">*</Typography.Text>
        </Typography.Text>
        <Input
          value={value.name}
          disabled={disabled}
          maxLength={120}
          status={errors.name ? "error" : undefined}
          placeholder="例如：把陶瓷马克杯放进抽屉收纳盒"
          onChange={(event) => onChange({ ...value, name: event.target.value })}
          style={{ marginTop: 6 }}
        />
        {errors.name ? (
          <Typography.Text type="danger" style={{ fontSize: 12 }}>
            {errors.name}
          </Typography.Text>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            场景作为标签，不写进名称；名称要能对应真人真实作业。
          </Typography.Text>
        )}
      </div>

      <div>
        <Typography.Text strong>
          任务物料 <Typography.Text type="danger">*</Typography.Text>
        </Typography.Text>
        <Select
          mode="tags"
          value={value.materials}
          disabled={disabled}
          placeholder="输入物料名后回车添加"
          tokenSeparators={[",", "，"]}
          status={errors.materials ? "error" : undefined}
          onChange={(materials: string[]) => {
            const removed = value.materials.filter((name) => !materials.includes(name));
            onChange({
              ...value,
              materials,
              steps: value.steps.map((step) => ({
                ...step,
                materialNames: step.materialNames.filter((name) => !removed.includes(name)),
              })),
            });
          }}
          style={{ width: "100%", marginTop: 6 }}
          tagRender={({ label, closable, onClose }) => (
            <Tag closable={closable && !disabled} onClose={onClose} style={{ marginInlineEnd: 4 }}>
              {label}
            </Tag>
          )}
        />
        {errors.materials ? (
          <Typography.Text type="danger" style={{ fontSize: 12 }}>
            {errors.materials}
          </Typography.Text>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            任务可以没有物料，但步骤引用的物料必须在这里声明。
          </Typography.Text>
        )}
      </div>

      <div>
        <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
          <Typography.Text strong>
            步骤（{value.steps.length}） <Typography.Text type="danger">*</Typography.Text>
          </Typography.Text>
          <Button
            size="small"
            icon={<PlusOutlined />}
            disabled={disabled || value.steps.length >= 50}
            onClick={() =>
              onChange({ ...value, steps: [...value.steps, { text: "", materialNames: [] }] })
            }
          >
            添加步骤
          </Button>
        </Flex>
        {errors.steps ? (
          <Typography.Text type="danger" style={{ fontSize: 12 }}>
            {errors.steps}
          </Typography.Text>
        ) : null}

        <Space orientation="vertical" size={10} style={{ width: "100%" }}>
          {value.steps.map((step, index) => (
            <div
              key={index}
              style={{
                border: "1px solid rgba(128,128,128,0.22)",
                borderRadius: 8,
                padding: 12,
              }}
            >
              <Flex gap={10} align="flex-start">
                <div
                  className="mono"
                  style={{ width: 22, flex: "0 0 22px", paddingTop: 8, color: "#1677ff" }}
                >
                  {String(index + 1).padStart(2, "0")}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Input
                    value={step.text}
                    disabled={disabled}
                    maxLength={300}
                    status={errors[`steps.${index}.text`] ? "error" : undefined}
                    placeholder="一步只做一个动作，以「手臂…」开头"
                    onChange={(event) => updateStep(index, { text: event.target.value })}
                  />
                  {errors[`steps.${index}.text`] ? (
                    <Typography.Text type="danger" style={{ fontSize: 12 }}>
                      {errors[`steps.${index}.text`]}
                    </Typography.Text>
                  ) : null}
                  {value.materials.length > 0 ? (
                    <div style={{ marginTop: 8 }}>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        引用物料：
                      </Typography.Text>
                      <Checkbox.Group
                        value={step.materialNames}
                        disabled={disabled}
                        options={value.materials.map((name) => ({ label: name, value: name }))}
                        onChange={(names) =>
                          updateStep(index, { materialNames: names as string[] })
                        }
                      />
                    </div>
                  ) : null}
                </div>
                <Space direction="vertical" size={4}>
                  <Button
                    size="small"
                    type="text"
                    icon={<ArrowUpOutlined />}
                    aria-label="上移"
                    disabled={disabled || index === 0}
                    onClick={() => moveStep(index, -1)}
                  />
                  <Button
                    size="small"
                    type="text"
                    icon={<ArrowDownOutlined />}
                    aria-label="下移"
                    disabled={disabled || index === value.steps.length - 1}
                    onClick={() => moveStep(index, 1)}
                  />
                  <Button
                    size="small"
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    aria-label="删除步骤"
                    disabled={disabled || value.steps.length <= 1}
                    onClick={() =>
                      onChange({ ...value, steps: value.steps.filter((_, i) => i !== index) })
                    }
                  />
                </Space>
              </Flex>
            </div>
          ))}
        </Space>
      </div>

      <Alert
        type="info"
        showIcon
        title="编辑后通过的任务跳过自动过滤"
        description="直接进入已通过任务库；名称未变的物料保留原确认结果，新增或改名的物料会重新解析。"
      />
    </Space>
  );
}

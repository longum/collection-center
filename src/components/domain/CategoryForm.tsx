"use client";

import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Collapse,
  Form,
  Input,
  Space,
  Switch,
  Typography,
} from "antd";
import { useState } from "react";
import { describeError } from "@/lib/client/errors";
import { categoryFormSchema } from "@/lib/client/forms";
import type {
  Category,
  CategoryCreateInput,
  CategoryPatchInput,
  TaskInput,
} from "@/lib/client/types";
import { MaterialMultiSelect, useMaterialsByIds } from "./MaterialPicker";
import { TaskEditor } from "./TaskEditor";

export interface CategoryFormValue {
  name: string;
  sceneDescription: string;
  positiveGuidance: string;
  enabled: boolean;
  examples: TaskInput[];
  materialIds: string[];
}

export function emptyCategoryForm(): CategoryFormValue {
  return {
    name: "",
    sceneDescription: "",
    positiveGuidance: "",
    enabled: true,
    examples: [],
    materialIds: [],
  };
}

export function categoryToForm(category: Category): CategoryFormValue {
  return {
    name: category.name,
    sceneDescription: category.sceneDescription,
    positiveGuidance: category.positiveGuidance,
    enabled: category.enabled,
    examples: category.examples,
    materialIds: category.materialIds,
  };
}

function ExamplesField({
  value = [],
  onChange,
  disabled,
}: {
  value?: TaskInput[];
  onChange?: (next: TaskInput[]) => void;
  disabled?: boolean;
}) {
  return (
    <Space orientation="vertical" size={10} style={{ width: "100%" }}>
      {value.length === 0 ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          样例会作为提示词里的优秀示例，最多 10 个。
        </Typography.Text>
      ) : (
        <Collapse
          size="small"
          items={value.map((example, index) => ({
            key: String(index),
            label: `样例 ${index + 1}${example.name ? ` · ${example.name}` : ""}`,
            extra: (
              <Button
                size="small"
                danger
                type="text"
                icon={<DeleteOutlined />}
                disabled={disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange?.(value.filter((_, itemIndex) => itemIndex !== index));
                }}
              >
                删除
              </Button>
            ),
            children: (
              <TaskEditor
                value={example}
                disabled={disabled}
                onChange={(next) =>
                  onChange?.(
                    value.map((item, itemIndex) => (itemIndex === index ? next : item)),
                  )
                }
              />
            ),
          }))}
        />
      )}
      <Button
        size="small"
        icon={<PlusOutlined />}
        disabled={disabled || value.length >= 10}
        onClick={() =>
          onChange?.([...value, { name: "", materials: [], steps: [{ text: "", materialNames: [] }] }])
        }
      >
        添加样例
      </Button>
    </Space>
  );
}

export function CategoryForm({
  mode,
  initial,
  category,
  locked = false,
  pending = false,
  error,
  onSubmit,
  onCancel,
  formId = "category-form",
}: {
  mode: "create" | "edit";
  initial: CategoryFormValue;
  category?: Category;
  locked?: boolean;
  pending?: boolean;
  error?: unknown;
  onSubmit: (payload: CategoryCreateInput | CategoryPatchInput) => void;
  onCancel?: () => void;
  formId?: string;
}) {
  const [form] = Form.useForm<CategoryFormValue>();
  const [examples, setExamples] = useState<TaskInput[]>(initial.examples);
  const resolved = useMaterialsByIds(initial.materialIds);
  const disabled = locked || pending;

  const submit = (values: CategoryFormValue) => {
    const enabled = mode === "edit" ? Boolean(values.enabled) : true;
    const parsed = categoryFormSchema.safeParse({
      name: values.name,
      sceneDescription: values.sceneDescription,
      positiveGuidance: values.positiveGuidance,
      enabled,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      form.setFields([
        {
          name: (issue.path[0] as keyof CategoryFormValue) ?? "name",
          errors: [issue.message],
        },
      ]);
      return;
    }
    const base = {
      name: parsed.data.name,
      sceneDescription: parsed.data.sceneDescription,
      positiveGuidance: parsed.data.positiveGuidance,
      examples,
      materialIds: values.materialIds ?? [],
    };
    if (mode === "create") {
      onSubmit(base);
    } else if (category) {
      onSubmit({ revision: category.revision, enabled, ...base });
    }
  };

  return (
    <Form<CategoryFormValue>
      id={formId}
      form={form}
      layout="vertical"
      initialValues={{ ...initial, examples: initial.examples }}
      onFinish={submit}
      disabled={disabled}
      requiredMark="optional"
    >
      {locked ? (
        <Alert
          type="warning"
          showIcon
          title="分类正在运行，配置已冻结"
          description="生成中、审核中或规则更新中的分类不能修改配置、启停或手动改规则。等本批完成并生效后自动解锁。"
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <button type="submit" aria-hidden tabIndex={-1} style={{ display: "none" }} />
      <Form.Item
        label="分类名称"
        name="name"
        rules={[
          { required: true, message: "请输入分类名称" },
          { max: 120, message: "分类名称最多 120 个字符" },
        ]}
        extra="1–120 字，全局唯一"
      >
        <Input maxLength={120} placeholder="例如：商超理货" />
      </Form.Item>

      <Form.Item
        label="场景描述"
        name="sceneDescription"
        rules={[{ max: 4000, message: "场景描述最多 4000 个字符" }]}
        extra="描述这个分类覆盖的真实场景与典型物料，最多 4000 字"
      >
        <Input.TextArea rows={4} maxLength={4000} showCount placeholder="真实作业场景、典型物料与约束" />
      </Form.Item>

      <Form.Item
        label="正向生成指引"
        name="positiveGuidance"
        rules={[{ max: 4000, message: "正向生成指引最多 4000 个字符" }]}
        extra="希望生成什么类型的任务、步骤数量、是否要求双臂协同等，最多 4000 字"
      >
        <Input.TextArea rows={4} maxLength={4000} showCount placeholder="希望模型生成什么样的任务" />
      </Form.Item>

      <Form.Item
        label="关联物料"
        name="materialIds"
        extra="生成时按名称键排序注入物料目录，最多 500 个；未关联的物料仍可由检索工具查到。"
      >
        <MaterialMultiSelect
          initialOptions={resolved.items}
          disabled={disabled}
        />
      </Form.Item>

      <Form.Item label={`优秀样例（${examples.length} / 10）`}>
        <ExamplesField value={examples} onChange={setExamples} disabled={disabled} />
      </Form.Item>

      {mode === "edit" ? (
        <Form.Item
          label="启用分类"
          name="enabled"
          valuePropName="checked"
          extra="停用后不能发起新批次；已有数据与历史批次不受影响。"
        >
          <Switch checkedChildren="启用" unCheckedChildren="停用" />
        </Form.Item>
      ) : null}

      {error ? (
        <Alert
          type="error"
          showIcon
          title={describeError(error)}
          style={{ marginBottom: 16 }}
        />
      ) : null}

      {onCancel ? (
        <Space>
          <Button onClick={onCancel} disabled={pending}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={pending} disabled={locked}>
            {mode === "create" ? "创建分类" : "保存配置"}
          </Button>
        </Space>
      ) : null}
    </Form>
  );
}

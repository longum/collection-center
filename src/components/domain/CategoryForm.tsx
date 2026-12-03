"use client";

import { useEffect, useState } from "react";
import { categoryFormSchema, zodFieldErrors } from "@/lib/client/forms";
import { describeError } from "@/lib/client/errors";
import type { Category, CategoryCreateInput, CategoryPatchInput, TaskInput } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Checkbox, Field, Textarea, TextInput } from "../ui/Form";
import { Notice } from "../ui/Card";
import { TaskEditor } from "./TaskEditor";
import { MaterialMultiPicker, useMaterialsByIds, type MaterialOption } from "./MaterialPicker";

export interface CategoryFormValue {
  name: string;
  sceneDescription: string;
  positiveGuidance: string;
  enabled: boolean;
  examples: TaskInput[];
  materials: MaterialOption[];
}

export function emptyCategoryForm(): CategoryFormValue {
  return {
    name: "",
    sceneDescription: "",
    positiveGuidance: "",
    enabled: true,
    examples: [],
    materials: [],
  };
}

export function categoryToForm(category: Category): CategoryFormValue {
  return {
    name: category.name,
    sceneDescription: category.sceneDescription,
    positiveGuidance: category.positiveGuidance,
    enabled: category.enabled,
    examples: category.examples,
    materials: [],
  };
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
}: {
  mode: "create" | "edit";
  initial: CategoryFormValue;
  category?: Category;
  locked?: boolean;
  pending?: boolean;
  error?: unknown;
  onSubmit: (payload: CategoryCreateInput | CategoryPatchInput) => void;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState<CategoryFormValue>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showExamples, setShowExamples] = useState(initial.examples.length > 0);
  const materialIds = category?.materialIds ?? [];
  const resolved = useMaterialsByIds(mode === "edit" ? materialIds : []);

  useEffect(() => {
    if (mode === "edit" && resolved.items.length > 0 && value.materials.length === 0) {
      setValue((previous) => ({ ...previous, materials: resolved.items }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved.items.length]);

  const disabled = locked || pending;

  const submit = () => {
    const parsed = categoryFormSchema.safeParse({
      name: value.name,
      sceneDescription: value.sceneDescription,
      positiveGuidance: value.positiveGuidance,
      enabled: value.enabled,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    const base = {
      name: parsed.data.name,
      sceneDescription: parsed.data.sceneDescription,
      positiveGuidance: parsed.data.positiveGuidance,
      examples: value.examples,
      materialIds: value.materials.map((item) => item.id),
    };
    if (mode === "create") {
      onSubmit(base);
    } else if (category) {
      onSubmit({ revision: category.revision, enabled: parsed.data.enabled, ...base });
    }
  };

  return (
    <div className="stack-4">
      {locked ? (
        <Notice tone="warn" title="分类正在运行，配置已冻结">
          生成中、审核中或规则更新中的分类不能修改配置、启停或手动改规则。等本批完成并生效后自动解锁。
        </Notice>
      ) : null}

      <div className="form-grid">
        <Field
          label="分类名称"
          required
          htmlFor="category-name"
          error={errors.name}
          hint="1–120 字，全局唯一"
          className="span-2"
        >
          <TextInput
            id="category-name"
            value={value.name}
            maxLength={120}
            disabled={disabled}
            invalid={Boolean(errors.name)}
            onChange={(event) => setValue({ ...value, name: event.target.value })}
          />
        </Field>

        <Field
          label="场景描述"
          htmlFor="scene"
          error={errors.sceneDescription}
          hint="描述这个分类覆盖的真实场景与典型物料，最多 4000 字"
          className="span-2"
        >
          <Textarea
            id="scene"
            value={value.sceneDescription}
            maxLength={4000}
            rows={4}
            disabled={disabled}
            invalid={Boolean(errors.sceneDescription)}
            onChange={(event) => setValue({ ...value, sceneDescription: event.target.value })}
          />
        </Field>

        <Field
          label="正向生成指引"
          htmlFor="guidance"
          error={errors.positiveGuidance}
          hint="希望生成什么类型的任务、步骤数量、是否要求双臂协同等，最多 4000 字"
          className="span-2"
        >
          <Textarea
            id="guidance"
            value={value.positiveGuidance}
            maxLength={4000}
            rows={4}
            disabled={disabled}
            invalid={Boolean(errors.positiveGuidance)}
            onChange={(event) => setValue({ ...value, positiveGuidance: event.target.value })}
          />
        </Field>
      </div>

      <div className="field">
        <span className="field-label">关联物料</span>
        <span className="field-hint">
          生成时按名称键排序注入物料目录，最多 500 个；未关联的物料仍可由检索工具查到。
        </span>
        {mode === "edit" && resolved.loading ? (
          <div className="muted text-xs">正在加载已关联物料…</div>
        ) : (
          <MaterialMultiPicker
            value={value.materials}
            onChange={(materials) => setValue({ ...value, materials })}
            disabled={disabled}
          />
        )}
        {resolved.error ? (
          <span className="field-error">加载关联物料失败</span>
        ) : null}
      </div>

      <div className="field">
        <div className="row-between">
          <span className="field-label">优秀样例（{value.examples.length} / 10）</span>
          <Button
            size="sm"
            icon={showExamples ? "chevronDown" : "chevronRight"}
            onClick={() => setShowExamples((current) => !current)}
          >
            {showExamples ? "收起" : "展开"}
          </Button>
        </div>
        {showExamples ? (
          <div className="stack-3" style={{ marginTop: 6 }}>
            {value.examples.map((example, index) => (
              <div key={index} className="card">
                <div className="card-header">
                  <h3>样例 {index + 1}</h3>
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    icon="trash"
                    disabled={disabled}
                    onClick={() =>
                      setValue({
                        ...value,
                        examples: value.examples.filter((_, itemIndex) => itemIndex !== index),
                      })
                    }
                  >
                    删除
                  </Button>
                </div>
                <div className="card-body">
                  <TaskEditor
                    value={example}
                    disabled={disabled}
                    onChange={(next) =>
                      setValue({
                        ...value,
                        examples: value.examples.map((item, itemIndex) =>
                          itemIndex === index ? next : item,
                        ),
                      })
                    }
                  />
                </div>
              </div>
            ))}
            <Button
              size="sm"
              icon="plus"
              disabled={disabled || value.examples.length >= 10}
              onClick={() =>
                setValue({
                  ...value,
                  examples: [
                    ...value.examples,
                    { name: "", materials: [], steps: [{ text: "", materialNames: [] }] },
                  ],
                })
              }
            >
              添加样例
            </Button>
          </div>
        ) : (
          <span className="field-hint">样例会作为提示词里的优秀示例，最多 10 个。</span>
        )}
      </div>

      {mode === "edit" ? (
        <Checkbox
          label="启用分类"
          description="停用后不能发起新批次；已有数据与历史批次不受影响。"
          checked={value.enabled}
          disabled={disabled}
          onChange={(event) => setValue({ ...value, enabled: event.target.checked })}
        />
      ) : null}

      {error ? <Notice tone="danger">{describeError(error)}</Notice> : null}

      <div className="form-actions">
        {onCancel ? (
          <Button onClick={onCancel} disabled={pending}>
            取消
          </Button>
        ) : null}
        <Button variant="primary" onClick={submit} loading={pending} disabled={locked}>
          {mode === "create" ? "创建分类" : "保存配置"}
        </Button>
      </div>
    </div>
  );
}

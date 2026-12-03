"use client";

import { useState } from "react";
import type { TaskInput } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Field, TextInput } from "../ui/Form";
import { Icon } from "../ui/Icon";
import { Notice } from "../ui/Card";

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
  const [materialDraft, setMaterialDraft] = useState("");

  const addMaterial = () => {
    const name = materialDraft.trim();
    if (!name) return;
    if (value.materials.some((item) => item === name)) {
      setMaterialDraft("");
      return;
    }
    onChange({ ...value, materials: [...value.materials, name] });
    setMaterialDraft("");
  };

  const removeMaterial = (name: string) => {
    onChange({
      ...value,
      materials: value.materials.filter((item) => item !== name),
      steps: value.steps.map((step) => ({
        ...step,
        materialNames: step.materialNames.filter((item) => item !== name),
      })),
    });
  };

  const updateStep = (index: number, patch: Partial<TaskInput["steps"][number]>) => {
    onChange({
      ...value,
      steps: value.steps.map((step, stepIndex) =>
        stepIndex === index ? { ...step, ...patch } : step,
      ),
    });
  };

  const toggleStepMaterial = (index: number, name: string) => {
    const step = value.steps[index];
    const exists = step.materialNames.includes(name);
    updateStep(index, {
      materialNames: exists
        ? step.materialNames.filter((item) => item !== name)
        : [...step.materialNames, name],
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
    <div className="stack-4">
      <Field
        label="任务名称"
        required
        error={errors.name}
        hint="场景作为标签，不写进名称；名称要能对应真人真实作业。"
      >
        <TextInput
          value={value.name}
          disabled={disabled}
          maxLength={120}
          invalid={Boolean(errors.name)}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </Field>

      <div className="field">
        <span className="field-label">
          任务物料
          <span className="req">*</span>
        </span>
        <div className="row">
          <TextInput
            value={materialDraft}
            disabled={disabled}
            placeholder="输入物料名后回车添加"
            maxLength={120}
            onChange={(event) => setMaterialDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addMaterial();
              }
            }}
          />
          <Button icon="plus" onClick={addMaterial} disabled={disabled || !materialDraft.trim()}>
            添加
          </Button>
        </div>
        {value.materials.length === 0 ? (
          <span className="field-hint">还没有物料。任务可以没有物料，但步骤引用的物料必须在这里声明。</span>
        ) : (
          <div className="row-wrap" style={{ marginTop: 4 }}>
            {value.materials.map((name, index) => (
              <span key={name} className="tag">
                {name}
                <button
                  type="button"
                  onClick={() => removeMaterial(name)}
                  disabled={disabled}
                  aria-label={`移除物料 ${name}`}
                  style={{
                    background: "none",
                    border: 0,
                    cursor: "pointer",
                    color: "inherit",
                    padding: 0,
                    display: "flex",
                  }}
                >
                  <Icon name="x" size={11} />
                </button>
                {errors[`materials.${index}`] ? (
                  <span className="field-error">{errors[`materials.${index}`]}</span>
                ) : null}
              </span>
            ))}
          </div>
        )}
        {errors.materials ? <span className="field-error">{errors.materials}</span> : null}
      </div>

      <div className="field">
        <div className="row-between">
          <span className="field-label">
            步骤（{value.steps.length}）
            <span className="req">*</span>
          </span>
          <Button
            size="sm"
            icon="plus"
            disabled={disabled || value.steps.length >= 50}
            onClick={() =>
              onChange({ ...value, steps: [...value.steps, { text: "", materialNames: [] }] })
            }
          >
            添加步骤
          </Button>
        </div>
        {errors.steps ? <span className="field-error">{errors.steps}</span> : null}
        <div className="stack-2" style={{ marginTop: 4 }}>
          {value.steps.map((step, index) => (
            <div key={index} className="step-item" style={{ alignItems: "flex-start" }}>
              <span className="step-seq">{index + 1}</span>
              <div className="step-text stack-2">
                <TextInput
                  value={step.text}
                  disabled={disabled}
                  maxLength={300}
                  placeholder="一步只做一个动作，以「手臂…」开头"
                  invalid={Boolean(errors[`steps.${index}.text`])}
                  onChange={(event) => updateStep(index, { text: event.target.value })}
                />
                {errors[`steps.${index}.text`] ? (
                  <span className="field-error">{errors[`steps.${index}.text`]}</span>
                ) : null}
                {value.materials.length > 0 ? (
                  <div className="row-wrap">
                    <span className="muted text-xs">引用物料：</span>
                    {value.materials.map((name) => (
                      <label key={name} className="checkbox" style={{ fontSize: 12 }}>
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={step.materialNames.includes(name)}
                          onChange={() => toggleStepMaterial(index, name)}
                        />
                        <span>{name}</span>
                      </label>
                    ))}
                  </div>
                ) : null}
                {errors[`steps.${index}.materialNames`] ? (
                  <span className="field-error">{errors[`steps.${index}.materialNames`]}</span>
                ) : null}
              </div>
              <div className="stack-2">
                <Button
                  size="sm"
                  variant="ghost"
                  icon="chevronDown"
                  aria-label="下移"
                  disabled={disabled || index === value.steps.length - 1}
                  onClick={() => moveStep(index, 1)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  icon="trash"
                  aria-label="删除步骤"
                  disabled={disabled || value.steps.length <= 1}
                  onClick={() =>
                    onChange({ ...value, steps: value.steps.filter((_, i) => i !== index) })
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <Notice tone="info">
        编辑后通过的任务跳过自动过滤，直接进入已通过任务库；名称未变的物料保留原确认结果，新增或改名的物料会重新解析。
      </Notice>
    </div>
  );
}

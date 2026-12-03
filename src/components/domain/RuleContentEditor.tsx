"use client";

import type { RuleEntryInput } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Field, Textarea, TextInput } from "../ui/Form";
import { Notice } from "../ui/Card";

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

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  return (
    <div className="stack-3">
      <div className="row-between">
        <span className="muted text-xs">
          共 <strong className="tabular">{value.length}</strong> / {MAX_RULE_ENTRIES} 条 · 禁令与原因各 1–500 字
        </span>
        <Button
          size="sm"
          icon="plus"
          disabled={disabled || value.length >= MAX_RULE_ENTRIES}
          onClick={() => onChange([...value, { prohibition: "", reason: "" }])}
        >
          添加规则
        </Button>
      </div>

      {value.length === 0 ? (
        <Notice tone="info">
          空规则表示生成时不注入任何否定要求。保存后会产生一个新的规则版本。
        </Notice>
      ) : null}

      {value.length >= MAX_RULE_ENTRIES - 5 ? (
        <Notice tone="warn">
          规则接近上限。规则 Agent 会合并语义重复项，避免规则无限膨胀；人工编辑也请尽量泛化。
        </Notice>
      ) : null}

      <div className="stack-3">
        {value.map((entry, index) => (
          <div key={index} className="card">
            <div className="card-header">
              <h3>规则 {index + 1}</h3>
              <div className="row">
                <Button
                  size="sm"
                  variant="ghost"
                  icon="chevronDown"
                  aria-label="下移"
                  disabled={disabled || index === value.length - 1}
                  onClick={() => move(index, 1)}
                />
                <Button
                  size="sm"
                  variant="danger-ghost"
                  icon="trash"
                  disabled={disabled}
                  onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
                >
                  删除
                </Button>
              </div>
            </div>
            <div className="card-body stack-3">
              <Field
                label="key"
                hint="语义延续的条目保留原 key；新增条目可留空，由服务生成。"
                error={errors[`${index}.key`]}
              >
                <TextInput
                  className="mono"
                  value={entry.key ?? ""}
                  maxLength={120}
                  disabled={disabled}
                  placeholder="留空自动生成"
                  invalid={Boolean(errors[`${index}.key`])}
                  onChange={(event) => update(index, { key: event.target.value })}
                />
              </Field>
              <Field label="禁令" required error={errors[`${index}.prohibition`]}>
                <Textarea
                  value={entry.prohibition}
                  maxLength={500}
                  rows={2}
                  disabled={disabled}
                  placeholder="不要生成什么"
                  invalid={Boolean(errors[`${index}.prohibition`])}
                  onChange={(event) => update(index, { prohibition: event.target.value })}
                />
              </Field>
              <Field label="原因" required error={errors[`${index}.reason`]}>
                <Textarea
                  value={entry.reason}
                  maxLength={500}
                  rows={2}
                  disabled={disabled}
                  placeholder="为什么不要生成"
                  invalid={Boolean(errors[`${index}.reason`])}
                  onChange={(event) => update(index, { reason: event.target.value })}
                />
              </Field>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

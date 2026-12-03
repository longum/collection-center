"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { materialFormSchema, zodFieldErrors } from "@/lib/client/forms";
import { useDebouncedValue, useMutation } from "@/lib/client/hooks";
import type { Material, MaterialListItem, MaterialMergeResult, PurchaseStatus } from "@/lib/client/types";
import { PurchaseStatusBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Card";
import { Field, SearchInput, Select, TextInput } from "../ui/Form";
import { Icon } from "../ui/Icon";
import { Drawer, Modal } from "../ui/Overlay";
import { LoadingState } from "../ui/States";
import { useToast } from "../ui/Toast";

function AliasEditor({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const name = draft.trim();
    if (!name || value.includes(name) || value.length >= 100) {
      setDraft("");
      return;
    }
    onChange([...value, name]);
    setDraft("");
  };
  return (
    <div className="stack-2">
      <div className="row">
        <TextInput
          value={draft}
          disabled={disabled}
          maxLength={120}
          placeholder="输入别名后回车添加"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button icon="plus" onClick={add} disabled={disabled || !draft.trim()}>
          添加
        </Button>
      </div>
      {value.length > 0 ? (
        <div className="row-wrap">
          {value.map((alias) => (
            <span key={alias} className="tag">
              {alias}
              {!disabled ? (
                <button
                  type="button"
                  aria-label={`移除别名 ${alias}`}
                  onClick={() => onChange(value.filter((item) => item !== alias))}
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
              ) : null}
            </span>
          ))}
        </div>
      ) : (
        <span className="field-hint">别名与主名共用一个名称空间，最多 100 个。</span>
      )}
    </div>
  );
}

export function MaterialEditDrawer({
  open,
  mode,
  material,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  material: Material | MaterialListItem | null;
  onClose: () => void;
  onSaved: (material: Material) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [aliases, setAliases] = useState<string[]>([]);
  const [purchaseStatus, setPurchaseStatus] = useState<PurchaseStatus>("unpurchased");
  const [quantity, setQuantity] = useState("0");
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setName(material?.name ?? "");
    setAliases(material?.aliases ?? []);
    setPurchaseStatus(material?.purchaseStatus ?? "unpurchased");
    setQuantity(String(material?.availableQuantity ?? 0));
    setErrors({});
  }, [open, material]);

  const save = useMutation(async () => {
    const payload = {
      name,
      aliases,
      purchaseStatus,
      availableQuantity: Number(quantity),
    };
    if (mode === "create") return api.materials.create(payload);
    if (!material) throw new Error("缺少物料");
    return api.materials.patch(material.id, { revision: material.revision, ...payload });
  });

  const submit = async () => {
    const parsed = materialFormSchema.safeParse({
      name,
      aliases,
      purchaseStatus,
      availableQuantity: Number(quantity),
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    if (!Number.isInteger(Number(quantity))) {
      setErrors({ availableQuantity: "可用数量必须是整数" });
      return;
    }
    setErrors({});
    try {
      const saved = await save.run();
      toast.success(mode === "create" ? "物料已创建" : "物料已保存", saved.name);
      onSaved(saved);
      onClose();
    } catch (error) {
      setErrors(fieldErrorMap(error));
      toast.error("保存失败", describeError(error));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "新建物料" : `编辑物料 · ${material?.name ?? ""}`}
      sub="采购状态与可用数量分别维护；已采购的物料可以暂时无库存。"
      footer={
        <>
          <Button onClick={onClose} disabled={save.pending}>
            取消
          </Button>
          <Button variant="primary" onClick={submit} loading={save.pending}>
            {mode === "create" ? "创建" : "保存"}
          </Button>
        </>
      }
    >
      <div className="stack-4">
        <Field label="物料名称" required error={errors.name} hint="1–120 字，与所有别名共用唯一名称空间">
          <TextInput
            value={name}
            maxLength={120}
            invalid={Boolean(errors.name)}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        <div className="field">
          <span className="field-label">别名</span>
          <AliasEditor value={aliases} onChange={setAliases} disabled={save.pending} />
          {errors.aliases ? <span className="field-error">{errors.aliases}</span> : null}
        </div>

        <div className="form-grid">
          <Field label="采购状态" error={errors.purchaseStatus}>
            <Select
              value={purchaseStatus}
              onChange={(event) => setPurchaseStatus(event.target.value as PurchaseStatus)}
            >
              <option value="unpurchased">未采购</option>
              <option value="purchased">已采购</option>
            </Select>
          </Field>
          <Field
            label="可用数量"
            error={errors.availableQuantity}
            hint="0–2147483647 的整数"
          >
            <TextInput
              type="number"
              min={0}
              step={1}
              value={quantity}
              invalid={Boolean(errors.availableQuantity)}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </Field>
        </div>

        {save.error ? <Notice tone="danger">{describeError(save.error)}</Notice> : null}
      </div>
    </Drawer>
  );
}

export function MaterialMergeDialog({
  open,
  source,
  onClose,
  onMerged,
}: {
  open: boolean;
  source: Material | MaterialListItem | null;
  onClose: () => void;
  onMerged: (result: MaterialMergeResult) => void;
}) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MaterialListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [result, setResult] = useState<MaterialMergeResult | null>(null);
  const debounced = useDebouncedValue(query, 250);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTargetId(null);
    setResult(null);
  }, [open, source?.id]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearching(true);
    api.materials
      .list({ q: debounced || undefined, limit: 20 })
      .then((page) => {
        if (cancelled) return;
        setResults(page.items.filter((item) => item.id !== source?.id));
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, debounced, source?.id]);

  const merge = useMutation(async () => {
    if (!source || !targetId) throw new Error("请选择目标物料");
    const target = results.find((item) => item.id === targetId);
    if (!target) throw new Error("目标物料不在候选中，请重新搜索");
    return api.materials.merge(source.id, {
      targetId: target.id,
      sourceRevision: source.revision,
      targetRevision: target.revision,
    });
  });

  if (!source) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`合并物料 · ${source.name}`}
      sub="把重复物料合并成一个 ID，相关任务与分类关联随之更新。"
      wide
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={merge.pending}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void merge
                  .run()
                  .then((merged) => {
                    setResult(merged);
                    onMerged(merged);
                    toast.success(
                      "合并完成",
                      `影响 ${merged.affectedTaskCount} 个任务、${merged.affectedCategoryCount} 个分类。`,
                    );
                  })
                  .catch((error: unknown) => {
                    toast.error("合并失败", describeError(error));
                  });
              }}
              loading={merge.pending}
              disabled={!targetId}
            >
              确认合并
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="stack-3">
          <Notice tone="success" title="合并完成">
            「{source.name}」已合并到「{result.target.name}」。
          </Notice>
          <div className="card">
            <div className="card-body">
              <dl className="kv">
                <dt>目标物料</dt>
                <dd>{result.target.name}</dd>
                <dt>影响任务数</dt>
                <dd className="tabular">{result.affectedTaskCount}</dd>
                <dt>影响分类数</dt>
                <dd className="tabular">{result.affectedCategoryCount}</dd>
                <dt>目标别名</dt>
                <dd>{result.target.aliases.join("、") || "—"}</dd>
              </dl>
            </div>
          </div>
          <Notice tone="info">
            源记录保留重定向，不再出现在物料列表；采购状态与库存沿用目标物料，可随后编辑。
          </Notice>
        </div>
      ) : (
        <div className="stack-4">
          <Field label="合并到" required hint="搜索目标物料的名称或别名">
            <SearchInput value={query} onChange={setQuery} placeholder="搜索目标物料" />
          </Field>

          {searching ? (
            <LoadingState label="搜索中…" />
          ) : results.length === 0 ? (
            <div className="empty-cell">没有可选的目标物料</div>
          ) : (
            <div className="candidate-list" role="listbox" aria-label="目标物料">
              {results.map((material) => (
                <label
                  key={material.id}
                  className={`candidate${targetId === material.id ? " matched" : ""}`}
                  style={{ cursor: "pointer" }}
                >
                  <span className="row" style={{ gap: 6, minWidth: 0 }}>
                    <input
                      type="radio"
                      name="merge-target"
                      checked={targetId === material.id}
                      onChange={() => setTargetId(material.id)}
                    />
                    <span className="truncate">
                      <span className="strong">{material.name}</span>
                      {material.aliases.length > 0 ? (
                        <span className="muted">（{material.aliases.join("、")}）</span>
                      ) : null}
                    </span>
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    <PurchaseStatusBadge status={material.purchaseStatus} />
                    <span className="muted text-xs tabular">库存 {material.availableQuantity}</span>
                    <span className="muted text-xs tabular">使用 {material.approvedTaskCount}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="consequence danger">
            <div className="row" style={{ gap: 6 }}>
              <Icon name="alert" size={13} />
              <span className="strong">操作后果</span>
            </div>
            <ul>
              <li>源物料的所有任务引用、步骤引用和分类关联都会改到目标物料</li>
              <li>源物料的主名与别名并入目标物料的别名，源记录保留重定向且不再可编辑</li>
              <li>采购状态与可用数量沿用目标物料；合并不可撤销，只能再次合并</li>
              <li>任务文本与步骤不改写，历史候选快照保持原样</li>
            </ul>
          </div>

          {merge.error ? <Notice tone="danger">{describeError(merge.error)}</Notice> : null}
        </div>
      )}
    </Modal>
  );
}

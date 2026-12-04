"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { useDebouncedValue } from "@/lib/client/hooks";
import { PURCHASE_STATUS_LABELS } from "@/lib/client/labels";
import type { MaterialListItem, MaterialRef } from "@/lib/client/types";
import { PurchaseStatusBadge, ResolutionBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Field, SearchInput, TextInput } from "../ui/Form";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Overlay";
import { LoadingState } from "../ui/States";

export function MaterialRefList({
  refs,
  onConfirm,
  canConfirm = false,
}: {
  refs: MaterialRef[];
  onConfirm?: (ref: MaterialRef) => void;
  canConfirm?: boolean;
}) {
  if (refs.length === 0) {
    return <div className="empty-cell">任务没有声明物料</div>;
  }
  return (
    <div className="stack-2">
      {refs.map((ref) => {
        const pending = ref.resolution === "pending";
        return (
          <div key={ref.refId} className={`material-row${pending ? " pending" : ""}`}>
            <div className="material-main">
              <div className="row" style={{ gap: 6 }}>
                <span className="material-name">{ref.inputName}</span>
                <ResolutionBadge resolution={ref.resolution} />
              </div>
              <div className="material-meta">
                {ref.material ? (
                  <>
                    <span>
                      物料：<strong>{ref.material.name}</strong>
                    </span>
                    <PurchaseStatusBadge status={ref.material.purchaseStatus} />
                    <span className="tabular">可用数量 {ref.material.availableQuantity}</span>
                  </>
                ) : (
                  <span>尚未关联到物料主数据</span>
                )}
              </div>
              {ref.candidates.length > 0 ? (
                <div className="candidate-list">
                  {ref.candidates.map((candidate) => (
                    <div key={candidate.materialId} className="candidate">
                      <span className="truncate">
                        {candidate.name}
                        {candidate.matchedName !== candidate.name ? (
                          <span className="muted">（命中「{candidate.matchedName}」）</span>
                        ) : null}
                      </span>
                      <span className="row" style={{ gap: 6 }}>
                        <span className="muted text-xs">
                          {PURCHASE_STATUS_LABELS[candidate.purchaseStatus]} · 库存{" "}
                          {candidate.availableQuantity}
                        </span>
                        <span className="mono muted-2">{candidate.score.toFixed(3)}</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            {pending && canConfirm && onConfirm ? (
              <Button size="sm" variant="primary" onClick={() => onConfirm(ref)}>
                确认物料
              </Button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function MaterialConfirmDialog({
  open,
  refItem,
  onClose,
  onSubmit,
  pending = false,
  error,
  initialMode,
}: {
  open: boolean;
  refItem: MaterialRef | null;
  onClose: () => void;
  onSubmit: (choice: { choice: "existing"; materialId: string } | { choice: "new"; name: string }) => void;
  pending?: boolean;
  error?: unknown;
  initialMode?: "existing" | "new";
}) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [results, setResults] = useState<MaterialListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<unknown>(null);
  const debounced = useDebouncedValue(query, 250);

  useEffect(() => {
    if (!open || !refItem) return;
    setMode(initialMode ?? (refItem.candidates.length > 0 ? "existing" : "new"));
    setQuery("");
    setNewName(refItem.inputName);
    setSelectedId(refItem.candidates[0]?.materialId ?? null);
  }, [open, refItem, initialMode]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearching(true);
    api.materials
      .list({ q: debounced || undefined, limit: 20 })
      .then((page) => {
        if (cancelled) return;
        setResults(page.items);
        setSearchError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setSearchError(err);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, debounced]);

  if (!refItem) return null;

  const fieldErrors = fieldErrorMap(error);
  // 未输入搜索词时先展示解析时的候选，避免出现空列表
  const candidateOptions = refItem.candidates.map((candidate) => ({
    id: candidate.materialId,
    name: candidate.name,
    aliases: [] as string[],
    purchaseStatus: candidate.purchaseStatus,
    availableQuantity: candidate.availableQuantity,
    score: candidate.score,
  }));
  const options = debounced.trim()
    ? results.map((material) => ({
        id: material.id,
        name: material.name,
        aliases: material.aliases,
        purchaseStatus: material.purchaseStatus,
        availableQuantity: material.availableQuantity,
        score: null as number | null,
      }))
    : candidateOptions;

  return (
    <Modal
      open={open}
      onClose={pending ? () => undefined : onClose}
      title={`确认物料「${refItem.inputName}」`}
      sub="名称解析相似度不足，需要人工判断是已有物料还是新物料。"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button
            variant="primary"
            loading={pending}
            disabled={mode === "existing" ? !selectedId : newName.trim().length === 0}
            onClick={() => {
              if (mode === "existing" && selectedId) {
                onSubmit({ choice: "existing", materialId: selectedId });
              } else if (mode === "new") {
                onSubmit({ choice: "new", name: newName.trim() });
              }
            }}
          >
            确认
          </Button>
        </>
      }
    >
      <div className="stack-4">
        <div className="row" role="radiogroup" aria-label="确认方式">
          <label className="checkbox">
            <input
              type="radio"
              name="confirm-mode"
              checked={mode === "existing"}
              onChange={() => setMode("existing")}
            />
            <span>关联到已有物料</span>
          </label>
          <label className="checkbox">
            <input
              type="radio"
              name="confirm-mode"
              checked={mode === "new"}
              onChange={() => setMode("new")}
            />
            <span>确认为新物料</span>
          </label>
        </div>

        {mode === "existing" ? (
          <div className="stack-2">
            <Field
              label="搜索物料"
              hint="默认展示解析时的候选；输入名称或别名可搜索其他活跃物料"
            >
              <SearchInput value={query} onChange={setQuery} placeholder="输入名称或别名" />
            </Field>
            {searching ? (
              <LoadingState label="搜索中…" />
            ) : searchError ? (
              <div className="field-error">{describeError(searchError)}</div>
            ) : options.length === 0 ? (
              <div className="empty-cell">
                {debounced.trim()
                  ? "没有匹配的物料，可改为确认新物料"
                  : "解析时没有候选，请搜索或改为确认新物料"}
              </div>
            ) : (
              <div className="candidate-list" role="listbox" aria-label="候选物料">
                {options.map((material) => (
                  <label
                    key={material.id}
                    className={`candidate${selectedId === material.id ? " matched" : ""}`}
                    style={{ cursor: "pointer" }}
                  >
                    <span className="row" style={{ gap: 6, minWidth: 0 }}>
                      <input
                        type="radio"
                        name="material-choice"
                        checked={selectedId === material.id}
                        onChange={() => setSelectedId(material.id)}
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
                      {material.score !== null ? (
                        <span className="mono muted-2">{material.score.toFixed(3)}</span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {fieldErrors.materialId ? (
              <div className="field-error">{fieldErrors.materialId}</div>
            ) : null}
          </div>
        ) : (
          <div className="stack-2">
            <Field
              label="新物料名称"
              required
              hint="新物料默认未采购、可用数量为 0；名称与已有物料或别名冲突时会被拒绝。"
              error={fieldErrors.name}
            >
              <TextInput
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                maxLength={120}
                invalid={Boolean(fieldErrors.name)}
              />
            </Field>
            <div className="notice warn">
              <span className="notice-icon">
                <Icon name="alert" size={14} />
              </span>
              <div className="notice-body">
                确认后会立即创建物料主数据，并进入采购视图（只统计已通过任务的使用数）。
              </div>
            </div>
          </div>
        )}

        {error ? <div className="field-error">{describeError(error)}</div> : null}
      </div>
    </Modal>
  );
}

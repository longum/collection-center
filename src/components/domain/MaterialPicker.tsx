"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useDebouncedValue } from "@/lib/client/hooks";
import type { MaterialListItem } from "@/lib/client/types";
import { PurchaseStatusBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { SearchInput } from "../ui/Form";
import { Icon } from "../ui/Icon";
import { LoadingState } from "../ui/States";

export interface MaterialOption {
  id: string;
  name: string;
  aliases: string[];
  purchaseStatus: MaterialListItem["purchaseStatus"];
  availableQuantity: number;
}

function toOption(material: MaterialListItem): MaterialOption {
  return {
    id: material.id,
    name: material.name,
    aliases: material.aliases,
    purchaseStatus: material.purchaseStatus,
    availableQuantity: material.availableQuantity,
  };
}

/** 按 ID 批量取物料名称（分页拉取，最多 5 页）。 */
export function useMaterialsByIds(ids: string[]): {
  items: MaterialOption[];
  loading: boolean;
  error: unknown;
} {
  const [items, setItems] = useState<MaterialOption[]>([]);
  const [loading, setLoading] = useState(ids.length > 0);
  const [error, setError] = useState<unknown>(null);
  const key = ids.join(",");

  useEffect(() => {
    if (ids.length === 0) {
      setItems([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const wanted = new Set(ids);
    const found = new Map<string, MaterialOption>();

    const run = async () => {
      let cursor: string | undefined;
      for (let page = 0; page < 5; page += 1) {
        const result = await api.materials.list({ limit: 100, cursor });
        for (const material of result.items) {
          if (wanted.has(material.id)) found.set(material.id, toOption(material));
        }
        if (!result.nextCursor || found.size === wanted.size) break;
        cursor = result.nextCursor;
      }
    };

    run()
      .then(() => {
        if (cancelled) return;
        setItems(ids.map((id) => found.get(id)).filter((item): item is MaterialOption => Boolean(item)));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { items, loading, error };
}

/** 多选物料：搜索 + 已选 chips。 */
export function MaterialMultiPicker({
  value,
  onChange,
  disabled = false,
  max = 500,
}: {
  value: MaterialOption[];
  onChange: (next: MaterialOption[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MaterialOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const debounced = useDebouncedValue(query, 250);

  useEffect(() => {
    let cancelled = false;
    setSearching(true);
    api.materials
      .list({ q: debounced || undefined, limit: 20 })
      .then((page) => {
        if (cancelled) return;
        setResults(page.items.map(toOption));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  const selectedIds = new Set(value.map((item) => item.id));
  const candidates = results.filter((item) => !selectedIds.has(item.id));

  return (
    <div className="stack-2">
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="搜索物料名称或别名"
        disabled={disabled}
      />
      {value.length > 0 ? (
        <div className="row-wrap">
          {value.map((item) => (
            <span key={item.id} className="tag">
              {item.name}
              {!disabled ? (
                <button
                  type="button"
                  aria-label={`移除 ${item.name}`}
                  onClick={() => onChange(value.filter((entry) => entry.id !== item.id))}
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
          <span className="muted text-xs">
            已选 {value.length} / {max}
          </span>
        </div>
      ) : (
        <span className="field-hint">还没有关联物料。生成时会按关联目录注入提示词。</span>
      )}

      {searching ? (
        <LoadingState label="搜索中…" />
      ) : error ? (
        <div className="field-error">{describeError(error)}</div>
      ) : candidates.length === 0 ? (
        <div className="empty-cell">没有可添加的物料</div>
      ) : (
        <div className="candidate-list">
          {candidates.map((item) => (
            <div key={item.id} className="candidate">
              <span className="truncate">
                <span className="strong">{item.name}</span>
                {item.aliases.length > 0 ? (
                  <span className="muted">（{item.aliases.join("、")}）</span>
                ) : null}
              </span>
              <span className="row" style={{ gap: 6 }}>
                <PurchaseStatusBadge status={item.purchaseStatus} />
                <Button
                  size="sm"
                  icon="plus"
                  disabled={disabled || value.length >= max}
                  onClick={() => onChange([...value, item])}
                >
                  添加
                </Button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

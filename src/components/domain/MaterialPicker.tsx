"use client";

import { Select, Spin, Tag, Typography } from "antd";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { useDebouncedValue } from "@/lib/client/hooks";
import type { MaterialListItem } from "@/lib/client/types";
import { PurchaseStatusTag } from "../ui/Status";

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

/** 多选物料：远程搜索 + 已选标签。 */
export function MaterialMultiSelect({
  value = [],
  onChange,
  initialOptions = [],
  disabled = false,
  max = 500,
}: {
  value?: string[];
  onChange?: (next: string[]) => void;
  initialOptions?: MaterialOption[];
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
      .list({ q: debounced || undefined, limit: 30 })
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

  const optionMap = useMemo(() => {
    const map = new Map<string, MaterialOption>();
    for (const option of [...initialOptions, ...results]) map.set(option.id, option);
    return map;
  }, [initialOptions, results]);

  return (
    <div>
      <Select
        mode="multiple"
        value={value}
        disabled={disabled}
        showSearch
        filterOption={false}
        onSearch={setQuery}
        onChange={(ids: string[]) => onChange?.(ids.slice(0, max))}
        placeholder="搜索并选择物料名称或别名"
        style={{ width: "100%" }}
        maxTagCount="responsive"
        notFoundContent={searching ? <Spin size="small" /> : "没有匹配的物料"}
        options={[...optionMap.values()].map((option) => ({
          value: option.id,
          label: option.name,
          option,
        }))}
        optionRender={(option) => {
          const material = option.data.option as MaterialOption;
          return (
            <div>
              <div>{material.name}</div>
              <div style={{ fontSize: 12, opacity: 0.65 }}>
                {material.aliases.length > 0 ? material.aliases.join("、") : "无别名"} · 可用{" "}
                {material.availableQuantity}
              </div>
            </div>
          );
        }}
        tagRender={({ label, closable, onClose }) => (
          <Tag closable={closable && !disabled} onClose={onClose} style={{ marginInlineEnd: 4 }}>
            {label}
          </Tag>
        )}
      />
      <div style={{ marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          已选 {value.length} / {max}
        </Typography.Text>
        {value.map((id) => {
          const material = optionMap.get(id);
          return material ? <PurchaseStatusTag key={id} status={material.purchaseStatus} /> : null;
        })}
        {searching ? <Spin size="small" /> : null}
        {error ? (
          <Typography.Text type="danger" style={{ fontSize: 12 }}>
            物料搜索失败
          </Typography.Text>
        ) : null}
      </div>
    </div>
  );
}

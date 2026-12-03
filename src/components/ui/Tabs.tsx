"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";

export interface TabItem {
  key: string;
  label: ReactNode;
  count?: number;
  icon?: Parameters<typeof Icon>[0]["name"];
}

export function Tabs({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          className={`tab${value === item.key ? " active" : ""}`}
          onClick={() => onChange(item.key)}
        >
          {item.icon ? <Icon name={item.icon} size={14} /> : null}
          {item.label}
          {item.count !== undefined ? <span className="tab-count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function CopyId({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const short = value.length > 8 ? value.slice(0, 8) : value;

  return (
    <button
      type="button"
      className="id-chip"
      title={`${label ?? "ID"}：${value}（点击复制）`}
      onClick={() => {
        void navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <Icon name="check" size={11} /> : <Icon name="copy" size={11} />}
      {copied ? "已复制" : short}
    </button>
  );
}

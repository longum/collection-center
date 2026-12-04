"use client";

import { App, Alert, Button, Empty, Input, Modal, Radio, Space, Spin, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { useDebouncedValue } from "@/lib/client/hooks";
import { formatScore } from "@/lib/client/labels";
import type { MaterialListItem, MaterialRef } from "@/lib/client/types";
import { PurchaseStatusTag, ResolutionTag } from "../ui/Status";

export function MaterialRefList({
  refs,
  onConfirm,
  canConfirm = false,
}: {
  refs: MaterialRef[];
  onConfirm?: (ref: MaterialRef) => void;
  canConfirm?: boolean;
}) {
  const columns: ColumnsType<MaterialRef> = [
    {
      title: "提交名称",
      dataIndex: "inputName",
      render: (_, ref) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text strong>{ref.inputName}</Typography.Text>
          {ref.candidates.length > 0 ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              候选：{ref.candidates.map((candidate) => candidate.name).join("、")}
            </Typography.Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: "解析",
      dataIndex: "resolution",
      width: 120,
      render: (resolution: MaterialRef["resolution"]) => <ResolutionTag resolution={resolution} />,
    },
    {
      title: "关联物料",
      key: "material",
      render: (_, ref) => (ref.material ? ref.material.name : "尚未关联到物料主数据"),
    },
    {
      title: "采购状态",
      key: "purchase",
      width: 110,
      render: (_, ref) =>
        ref.material ? <PurchaseStatusTag status={ref.material.purchaseStatus} /> : <Tag>待确认</Tag>,
    },
    {
      title: "可用数量",
      key: "quantity",
      align: "right",
      width: 100,
      render: (_, ref) => <span className="mono">{ref.material ? ref.material.availableQuantity : "—"}</span>,
    },
    ...(canConfirm && onConfirm
      ? [
          {
            title: "操作",
            key: "action",
            width: 110,
            render: (_: unknown, ref: MaterialRef) =>
              ref.resolution === "pending" ? (
                <Button size="small" type="primary" onClick={() => onConfirm(ref)}>
                  确认物料
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <Table<MaterialRef>
      rowKey="refId"
      size="small"
      columns={columns}
      dataSource={refs}
      pagination={false}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="任务没有声明物料" /> }}
    />
  );
}

interface CandidateOption {
  id: string;
  name: string;
  aliases: string[];
  purchaseStatus: MaterialListItem["purchaseStatus"];
  availableQuantity: number;
  score: number | null;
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
  const fieldErrors = fieldErrorMap(error);

  useEffect(() => {
    if (!open || !refItem) return;
    setMode(initialMode ?? (refItem.candidates.length > 0 ? "existing" : "new"));
    setQuery("");
    setNewName(refItem.inputName);
    setSelectedId(refItem.candidates[0]?.materialId ?? null);
    setSearchError(null);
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

  const options = useMemo<CandidateOption[]>(() => {
    if (!refItem) return [];
    if (debounced.trim()) {
      return results.map((material) => ({
        id: material.id,
        name: material.name,
        aliases: material.aliases,
        purchaseStatus: material.purchaseStatus,
        availableQuantity: material.availableQuantity,
        score: null,
      }));
    }
    return refItem.candidates.map((candidate) => ({
      id: candidate.materialId,
      name: candidate.name,
      aliases: [],
      purchaseStatus: candidate.purchaseStatus,
      availableQuantity: candidate.availableQuantity,
      score: candidate.score,
    }));
  }, [refItem, debounced, results]);

  if (!refItem) return null;

  const canSubmit = mode === "existing" ? Boolean(selectedId) : newName.trim().length > 0;

  return (
    <Modal
      open={open}
      onCancel={pending ? undefined : onClose}
      title={`确认物料「${refItem.inputName}」`}
      width={620}
      centered
      footer={
        <Space>
          <Button onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button
            type="primary"
            loading={pending}
            disabled={!canSubmit}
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
        </Space>
      }
    >
      <Space orientation="vertical" size={16} style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          title="名称解析相似度不足，需要人工判断是已有物料还是新物料。"
        />
        <Radio.Group
          value={mode}
          onChange={(event) => setMode(event.target.value as "existing" | "new")}
          options={[
            { value: "existing", label: "关联到已有物料" },
            { value: "new", label: "确认为新物料" },
          ]}
          optionType="button"
        />

        {mode === "existing" ? (
          <div>
            <Input
              allowClear
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="输入名称或别名搜索其他活跃物料"
            />
            <div style={{ marginTop: 10 }}>
              {searching ? (
                <Spin />
              ) : searchError ? (
                <Alert type="error" showIcon title={describeError(searchError)} />
              ) : options.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    debounced.trim() ? "没有匹配的物料，可改为确认新物料" : "解析时没有候选，请搜索或改为确认新物料"
                  }
                />
              ) : (
                <Radio.Group
                  value={selectedId}
                  onChange={(event) => setSelectedId(event.target.value as string)}
                  style={{ width: "100%" }}
                >
                  <Space orientation="vertical" size={6} style={{ width: "100%" }}>
                    {options.map((material) => (
                      <Radio
                        key={material.id}
                        value={material.id}
                        style={{
                          width: "100%",
                          border:
                            selectedId === material.id
                              ? "1px solid #1677ff"
                              : "1px solid rgba(128,128,128,0.2)",
                          borderRadius: 8,
                          padding: "8px 10px",
                          marginInlineEnd: 0,
                        }}
                      >
                        <Space wrap size={8}>
                          <Typography.Text strong>{material.name}</Typography.Text>
                          {material.aliases.length > 0 ? (
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {material.aliases.join("、")}
                            </Typography.Text>
                          ) : null}
                          <PurchaseStatusTag status={material.purchaseStatus} />
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            库存 {material.availableQuantity}
                          </Typography.Text>
                          {material.score !== null ? (
                            <span className="mono" style={{ fontSize: 12 }}>
                              {formatScore(material.score)}
                            </span>
                          ) : null}
                        </Space>
                      </Radio>
                    ))}
                  </Space>
                </Radio.Group>
              )}
            </div>
            {fieldErrors.materialId ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {fieldErrors.materialId}
              </Typography.Text>
            ) : null}
          </div>
        ) : (
          <div>
            <Typography.Text strong>
              新物料名称 <Typography.Text type="danger">*</Typography.Text>
            </Typography.Text>
            <Input
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              maxLength={120}
              status={fieldErrors.name ? "error" : undefined}
              style={{ marginTop: 6 }}
            />
            {fieldErrors.name ? (
              <Typography.Text type="danger" style={{ fontSize: 12 }}>
                {fieldErrors.name}
              </Typography.Text>
            ) : null}
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 8 }}
              title="确认后会立即创建物料主数据，并进入采购视图（只统计已通过任务的使用数）。"
            />
          </div>
        )}

        {error ? <Alert type="error" showIcon title={describeError(error)} /> : null}
      </Space>
    </Modal>
  );
}

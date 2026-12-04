"use client";

import {
  App,
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError, fieldErrorMap } from "@/lib/client/errors";
import { materialFormSchema } from "@/lib/client/forms";
import { useDebouncedValue, useMutation } from "@/lib/client/hooks";
import type {
  Material,
  MaterialListItem,
  MaterialMergeResult,
  PurchaseStatus,
} from "@/lib/client/types";
import { PurchaseStatusTag } from "../ui/Status";

interface MaterialFormValues {
  name: string;
  aliases: string[];
  purchaseStatus: PurchaseStatus;
  availableQuantity: number;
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
  const { message } = App.useApp();
  const [form] = Form.useForm<MaterialFormValues>();

  useEffect(() => {
    if (!open) return;
    form.setFieldsValue({
      name: material?.name ?? "",
      aliases: material?.aliases ?? [],
      purchaseStatus: material?.purchaseStatus ?? "unpurchased",
      availableQuantity: material?.availableQuantity ?? 0,
    });
    form.setFields([]);
  }, [open, material, form]);

  const save = useMutation(async (values: MaterialFormValues) => {
    const payload = {
      name: values.name.trim(),
      aliases: values.aliases ?? [],
      purchaseStatus: values.purchaseStatus,
      availableQuantity: values.availableQuantity,
    };
    if (mode === "create") return api.materials.create(payload);
    if (!material) throw new Error("缺少物料");
    return api.materials.patch(material.id, { revision: material.revision, ...payload });
  });

  const submit = async (values: MaterialFormValues) => {
    const parsed = materialFormSchema.safeParse({
      name: values.name,
      aliases: values.aliases ?? [],
      purchaseStatus: values.purchaseStatus,
      availableQuantity: values.availableQuantity,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      form.setFields([{ name: issue.path[0] as keyof MaterialFormValues, errors: [issue.message] }]);
      return;
    }
    try {
      const saved = await save.run(values);
      message.success(`${mode === "create" ? "物料已创建" : "物料已保存"}「${saved.name}」`);
      onSaved(saved);
      onClose();
    } catch (error) {
      const fields = fieldErrorMap(error);
      form.setFields(
        Object.entries(fields).map(([name, errors]) => ({
          name: name as keyof MaterialFormValues,
          errors: [errors],
        })),
      );
      message.error(describeError(error));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={mode === "create" ? "新建物料" : `编辑物料 · ${material?.name ?? ""}`}
      size={520}
      destroyOnHidden
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button onClick={onClose} disabled={save.pending}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" form="material-form" loading={save.pending}>
            {mode === "create" ? "创建" : "保存"}
          </Button>
        </Flex>
      }
    >
      <Alert
        type="info"
        showIcon
        title="采购状态与可用数量分别维护"
        description="已采购的物料可以暂时零库存。"
        style={{ marginBottom: 16 }}
      />
      <Form<MaterialFormValues>
        id="material-form"
        form={form}
        layout="vertical"
        requiredMark="optional"
        onFinish={(values) => void submit(values)}
      >
        <Form.Item
          label="物料名称"
          name="name"
          rules={[
            { required: true, message: "请输入物料名称" },
            { max: 120, message: "物料名称最多 120 个字符" },
          ]}
          extra="1–120 字，与所有别名共用唯一名称空间"
        >
          <Input maxLength={120} placeholder="例如：陶瓷马克杯" />
        </Form.Item>
        <Form.Item
          label="别名"
          name="aliases"
          extra="别名与主名共用一个名称空间，最多 100 个；输入后回车添加。"
        >
          <Select
            mode="tags"
            placeholder="输入别名后回车添加"
            tokenSeparators={[",", "，"]}
            maxCount={100}
            tagRender={({ label, closable, onClose }) => (
              <Tag closable={closable} onClose={onClose} style={{ marginInlineEnd: 4 }}>
                {label}
              </Tag>
            )}
          />
        </Form.Item>
        <Flex gap={12}>
          <Form.Item label="采购状态" name="purchaseStatus" style={{ flex: 1 }} required>
            <Select
              options={[
                { value: "unpurchased", label: "未采购" },
                { value: "purchased", label: "已采购" },
              ]}
            />
          </Form.Item>
          <Form.Item
            label="可用数量"
            name="availableQuantity"
            style={{ flex: 1 }}
            extra="0–2147483647 的整数"
            rules={[{ required: true, message: "请输入可用数量" }]}
          >
            <InputNumber min={0} max={2147483647} precision={0} style={{ width: "100%" }} />
          </Form.Item>
        </Flex>
      </Form>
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
  const { message, modal } = App.useApp();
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
  const target = results.find((item) => item.id === targetId) ?? null;

  const confirmMerge = () => {
    if (!target) return;
    modal.confirm({
      title: `把「${source.name}」合并到「${target.name}」？`,
      content:
        "源物料的任务引用、步骤引用和分类关联都会改到目标物料；源物料转为重定向且不再出现在列表。合并不可撤销。",
      okText: "确认合并",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const merged = await merge.run();
          setResult(merged);
          onMerged(merged);
          message.success(
            `合并完成，影响 ${merged.affectedTaskCount} 个任务、${merged.affectedCategoryCount} 个分类`,
          );
        } catch (error) {
          message.error(describeError(error));
        }
      },
    });
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={720}
      centered
      styles={{ body: { maxHeight: "60vh", overflowY: "auto" } }}
      title={`合并物料 · ${source.name}`}
      okText={result ? "完成" : "确认合并"}
      cancelText="取消"
      okButtonProps={{ danger: !result, disabled: !result && !targetId, loading: merge.pending }}
      onOk={() => (result ? onClose() : confirmMerge())}
    >
      {result ? (
        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
          <Alert
            type="success"
            showIcon
            title={`「${source.name}」已合并到「${result.target.name}」`}
          />
          <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label="目标物料">{result.target.name}</Descriptions.Item>
            <Descriptions.Item label="影响任务数">{result.affectedTaskCount}</Descriptions.Item>
            <Descriptions.Item label="影响分类数">{result.affectedCategoryCount}</Descriptions.Item>
            <Descriptions.Item label="目标别名">
              {result.target.aliases.join("、") || "—"}
            </Descriptions.Item>
          </Descriptions>
          <Alert
            type="info"
            showIcon
            title="源记录保留重定向，不再出现在物料列表；采购状态与库存沿用目标物料。"
          />
        </Space>
      ) : (
        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
          <div>
            <Typography.Text strong>合并到</Typography.Text>
            <Input
              allowClear
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索目标物料的名称或别名"
              style={{ marginTop: 6 }}
            />
          </div>
          {searching ? (
            <Spin />
          ) : results.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有可选的目标物料" />
          ) : (
            <Radio.Group
              value={targetId}
              onChange={(event) => setTargetId(event.target.value as string)}
              style={{ width: "100%" }}
            >
              <Space orientation="vertical" size={6} style={{ width: "100%" }}>
                {results.map((material) => (
                  <Radio
                    key={material.id}
                    value={material.id}
                    style={{
                      width: "100%",
                      border: "1px solid rgba(128,128,128,0.2)",
                      borderRadius: 8,
                      padding: "8px 10px",
                      marginInlineEnd: 0,
                    }}
                  >
                    <Space wrap size={8}>
                      <Typography.Text strong>{material.name}</Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {material.aliases.length > 0 ? material.aliases.join("、") : "无别名"}
                      </Typography.Text>
                      <PurchaseStatusTag status={material.purchaseStatus} />
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        库存 {material.availableQuantity} · 使用 {material.approvedTaskCount}
                      </Typography.Text>
                    </Space>
                  </Radio>
                ))}
              </Space>
            </Radio.Group>
          )}
          <Alert
            type="warning"
            showIcon
            title="操作后果"
            description="源物料的所有任务引用、步骤引用和分类关联都会改到目标物料；源物料的主名与别名并入目标物料的别名，源记录保留重定向且不再可编辑；合并不可撤销。"
          />
          {merge.error ? (
            <Alert type="error" showIcon title={describeError(merge.error)} />
          ) : null}
        </Space>
      )}
    </Modal>
  );
}

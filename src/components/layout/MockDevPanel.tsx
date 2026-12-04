"use client";

import { App, Alert, Button, Checkbox, Drawer, Space, Typography } from "antd";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";

const FAULTS: { key: string; label: string; description: string }[] = [
  { key: "serverError", label: "所有请求返回 500", description: "验证错误提示与重试入口。" },
  { key: "rateLimited", label: "所有请求返回 429", description: "验证限流提示与 Retry-After 展示。" },
  { key: "exportInterrupt", label: "导出传输中断", description: "验证 NDJSON 导出的传输错误处理。" },
  { key: "indexNotReady", label: "发起批次返回 503 INDEX_NOT_READY", description: "验证向量索引未就绪时的提示。" },
  { key: "generationFail", label: "新批次生成到 40% 时失败", description: "验证生成失败后的重试流程。" },
  { key: "rulesFail", label: "提交批次后规则更新失败", description: "验证分类保持锁定与规则重试。" },
];

export function MockDevPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const [faults, setFaults] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api.mock
      .getFaults()
      .then((result) => {
        if (!cancelled) setFaults(result.faults);
      })
      .catch(() => {
        if (!cancelled) setFaults({});
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const toggle = async (key: string, value: boolean) => {
    setPending(true);
    try {
      const result = await api.mock.setFaults({ [key]: value });
      setFaults(result.faults);
      message.info(value ? `已开启：${FAULTS.find((item) => item.key === key)?.label}` : "已关闭故障注入");
    } catch (error) {
      message.error(describeError(error));
    } finally {
      setPending(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      await api.mock.reset();
      setFaults({});
      message.success("演示数据已重置");
      onClose();
      window.location.reload();
    } catch (error) {
      message.error(describeError(error));
    } finally {
      setResetting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="演示控制台"
      size={440}
      footer={
        <Space style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button onClick={onClose}>关闭</Button>
          <Button danger icon={<span aria-hidden>↻</span>} loading={resetting} onClick={reset}>
            重置演示数据
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" size={16} style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          title="当前是 mock 模式"
          description="所有页面都读本地演示数据，状态保存在浏览器 localStorage。发起批次、提交审核、规则更新都会按时间自动推进。"
        />
        <div>
          <Typography.Text strong>故障注入</Typography.Text>
          <Space orientation="vertical" size={10} style={{ width: "100%", marginTop: 10 }}>
            {FAULTS.map((item) => (
              <Checkbox
                key={item.key}
                checked={Boolean(faults[item.key])}
                disabled={pending}
                onChange={(event) => void toggle(item.key, event.target.checked)}
              >
                <div>{item.label}</div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {item.description}
                </Typography.Text>
              </Checkbox>
            ))}
          </Space>
        </div>
        <div>
          <Typography.Text strong>演示账号</Typography.Text>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            任务运营：ops / ops123456；物料采买：buyer / buyer123456。
          </Typography.Paragraph>
        </div>
      </Space>
    </Drawer>
  );
}

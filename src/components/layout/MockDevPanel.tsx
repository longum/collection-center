"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Form";
import { Drawer } from "../ui/Overlay";
import { useToast } from "../ui/Toast";
import { Notice } from "../ui/Card";

const FAULTS: { key: string; label: string; description: string }[] = [
  {
    key: "serverError",
    label: "所有请求返回 500",
    description: "验证错误提示与重试入口。",
  },
  {
    key: "rateLimited",
    label: "所有请求返回 429",
    description: "验证限流提示与 Retry-After 展示。",
  },
  {
    key: "exportInterrupt",
    label: "导出传输中断",
    description: "验证 NDJSON 导出的传输错误处理。",
  },
  {
    key: "indexNotReady",
    label: "发起批次返回 503 INDEX_NOT_READY",
    description: "验证向量索引未就绪时的提示。",
  },
  {
    key: "generationFail",
    label: "新批次生成到 40% 时失败",
    description: "验证生成失败后的重试流程。",
  },
  {
    key: "rulesFail",
    label: "提交批次后规则更新失败",
    description: "验证分类保持锁定与规则重试。",
  },
];

export function MockDevPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [faults, setFaults] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const state = window.localStorage.getItem("cc.mock.faults");
    if (state) {
      try {
        setFaults(JSON.parse(state) as Record<string, boolean>);
      } catch {
        setFaults({});
      }
    }
  }, [open]);

  const toggle = async (key: string, value: boolean) => {
    const next = { ...faults, [key]: value };
    setFaults(next);
    window.localStorage.setItem("cc.mock.faults", JSON.stringify(next));
    setPending(true);
    try {
      await api.mock.setFaults({ [key]: value });
      toast.info(value ? `已开启：${FAULTS.find((item) => item.key === key)?.label}` : "已关闭故障注入");
    } catch (error) {
      toast.error("设置失败", describeError(error));
    } finally {
      setPending(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      await api.mock.reset();
      window.localStorage.removeItem("cc.mock.faults");
      setFaults({});
      toast.success("演示数据已重置", "所有分类、批次、任务与审计样本恢复到初始状态。");
      onClose();
      window.location.reload();
    } catch (error) {
      toast.error("重置失败", describeError(error));
    } finally {
      setResetting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="演示控制台"
      sub="仅在 NEXT_PUBLIC_DATA_MODE=mock 时可用，用于演示异常与重置数据。"
      footer={
        <>
          <Button onClick={onClose}>关闭</Button>
          <Button variant="danger" icon="refresh" loading={resetting} onClick={reset}>
            重置演示数据
          </Button>
        </>
      }
    >
      <div className="stack-4">
        <Notice tone="info" title="当前是 mock 模式">
          所有页面都读本地演示数据，状态保存在浏览器 localStorage。发起批次、提交审核、规则更新都会按时间自动推进。
        </Notice>

        <div className="stack-2">
          <div className="strong">故障注入</div>
          {FAULTS.map((item) => (
            <Checkbox
              key={item.key}
              label={item.label}
              description={item.description}
              checked={Boolean(faults[item.key])}
              disabled={pending}
              onChange={(event) => void toggle(item.key, event.target.checked)}
            />
          ))}
        </div>

        <div className="stack-2">
          <div className="strong">演示账号</div>
          <div className="text-xs muted">
            任务运营：ops / ops123456；物料采买：buyer / buyer123456。
          </div>
        </div>
      </div>
    </Drawer>
  );
}

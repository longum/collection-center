"use client";

import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Divider, Flex, Form, Input, Space, Typography } from "antd";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { useSession } from "@/lib/client/auth";
import { describeError } from "@/lib/client/errors";
import { useDocumentTitle } from "@/lib/client/hooks";
import { isMockMode } from "@/lib/client/transport";

const DEMO_ACCOUNTS = isMockMode()
  ? [
      { username: "ops", password: "ops123456", role: "任务运营" },
      { username: "buyer", password: "buyer123456", role: "物料采买" },
    ]
  : [
      { username: "operator", password: "operator-pass-2026", role: "任务运营" },
      { username: "buyer", password: "buyer-pass-2026", role: "物料采买" },
    ];

interface LoginValues {
  username: string;
  password: string;
}

function LoginForm() {
  const { login, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { message } = App.useApp();
  const [form] = Form.useForm<LoginValues>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const next = searchParams.get("next") || "/";

  useDocumentTitle("登录");

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, next, router]);

  const submit = async (values: LoginValues) => {
    setFormError(null);
    setPending(true);
    try {
      await login(values.username.trim(), values.password);
      message.success("登录成功");
      router.replace(next);
    } catch (error) {
      setFormError(describeError(error));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-theme">
        <ThemeToggle compact />
      </div>
      <Card className="login-card" variant="borderless" style={{ boxShadow: "0 12px 40px rgba(15, 23, 42, 0.12)" }}>
        <Space orientation="vertical" size={4} style={{ marginBottom: 20 }}>
          <Space align="center" size={10}>
            <span className="app-brand-mark">任</span>
            <Typography.Title level={4} style={{ margin: 0 }}>
              任务生成系统
            </Typography.Title>
          </Space>
          <Typography.Text type="secondary">
            具身智能机器人训练任务生产线
          </Typography.Text>
        </Space>

        <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
          登录控制台
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 20 }}>
          使用内部账号进入。登录后按角色展示任务生产或物料采购工作区。
        </Typography.Paragraph>

        {formError ? (
          <Alert type="error" showIcon title={formError} style={{ marginBottom: 16 }} />
        ) : null}

        <Form<LoginValues>
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => void submit(values)}
          initialValues={{ username: "", password: "" }}
        >
          <Form.Item
            label="用户名"
            name="username"
            rules={[
              { required: true, message: "请输入用户名" },
              { max: 120, message: "用户名最多 120 个字符" },
            ]}
          >
            <Input
              autoFocus
              autoComplete="username"
              prefix={<UserOutlined style={{ opacity: 0.45 }} />}
              placeholder="请输入用户名"
            />
          </Form.Item>
          <Form.Item
            label="密码"
            name="password"
            rules={[{ required: true, message: "请输入密码" }]}
          >
            <Input.Password
              autoComplete="current-password"
              prefix={<LockOutlined style={{ opacity: 0.45 }} />}
              placeholder="请输入密码"
            />
          </Form.Item>
          <Form.Item style={{ marginBottom: 8 }}>
            <Button type="primary" htmlType="submit" block loading={pending}>
              登录
            </Button>
          </Form.Item>
        </Form>

        {process.env.NODE_ENV !== "production" ? (
          <>
            <Divider plain style={{ margin: "16px 0" }}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                可用账号{isMockMode() ? "（mock 模式）" : ""}
              </Typography.Text>
            </Divider>
            <Space orientation="vertical" size={6} style={{ width: "100%" }}>
              {DEMO_ACCOUNTS.map((account) => (
                <Flex key={account.username} justify="space-between" align="center" gap={8}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {account.role}：<span className="mono">{account.username}</span> /{" "}
                    <span className="mono">{account.password}</span>
                  </Typography.Text>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      form.setFieldsValue({ username: account.username, password: account.password });
                      setFormError(null);
                    }}
                  >
                    填入
                  </Button>
                </Flex>
              ))}
            </Space>
          </>
        ) : null}

        <Divider style={{ margin: "16px 0 12px" }} />
        <Flex justify="space-between">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            内部系统 · 请勿外传数据
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            v3 · antd
          </Typography.Text>
        </Flex>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="login-shell" />}>
      <LoginForm />
    </Suspense>
  );
}

"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Form";
import { Notice } from "@/components/ui/Card";
import { useSession } from "@/lib/client/auth";
import { describeError } from "@/lib/client/errors";
import { loginSchema, zodFieldErrors } from "@/lib/client/forms";
import { useDocumentTitle } from "@/lib/client/hooks";
import { isMockMode } from "@/lib/client/transport";

const DEMO_ACCOUNTS = [
  { username: "ops", password: "ops123456", role: "任务运营" },
  { username: "buyer", password: "buyer123456", role: "物料采买" },
];

function LoginForm() {
  const { login, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useDocumentTitle("登录");

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, next, router]);

  const submit = async () => {
    const parsed = loginSchema.safeParse({ username, password });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    try {
      await login(parsed.data.username, parsed.data.password);
      router.replace(next);
    } catch (error) {
      setFormError(describeError(error));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <span className="brand-mark">任</span>
          <div>
            <h1>任务生成系统</h1>
            <div className="muted text-xs">具身智能机器人训练任务生产线</div>
          </div>
        </div>

        <form
          className="stack-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label="用户名" htmlFor="username" required error={errors.username}>
            <TextInput
              id="username"
              name="username"
              autoComplete="username"
              value={username}
              invalid={Boolean(errors.username)}
              onChange={(event) => setUsername(event.target.value)}
            />
          </Field>
          <Field label="密码" htmlFor="password" required error={errors.password}>
            <TextInput
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              invalid={Boolean(errors.password)}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>

          {formError ? <Notice tone="danger">{formError}</Notice> : null}

          <Button type="submit" variant="primary" size="lg" block loading={pending}>
            登录
          </Button>
        </form>

        {isMockMode() ? (
          <div className="demo-accounts">
            <div className="strong" style={{ color: "var(--ink-2)" }}>
              演示账号（mock 模式）
            </div>
            {DEMO_ACCOUNTS.map((account) => (
              <div key={account.username} className="demo-row">
                <span>
                  {account.role}：<code>{account.username}</code> / <code>{account.password}</code>
                </span>
                <Button
                  size="sm"
                  variant="link"
                  onClick={() => {
                    setUsername(account.username);
                    setPassword(account.password);
                    setErrors({});
                    setFormError(null);
                  }}
                >
                  填入
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="login-page" />}>
      <LoginForm />
    </Suspense>
  );
}

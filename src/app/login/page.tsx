"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Form";
import { Notice } from "@/components/ui/Card";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { useSession } from "@/lib/client/auth";
import { describeError } from "@/lib/client/errors";
import { loginSchema, zodFieldErrors } from "@/lib/client/forms";
import { useDocumentTitle } from "@/lib/client/hooks";
import { isMockMode } from "@/lib/client/transport";

const DEMO_ACCOUNTS = [
  { username: "operator", password: "operator-pass-2026", role: "任务运营" },
  { username: "buyer", password: "buyer-pass-2026", role: "物料采买" },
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
      <aside className="login-aside">
        <div>
          <div className="login-mark">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 7l9-4 9 4-9 4-9-4zm0 5l9 4 9-4M3 17l9 4 9-4" />
            </svg>
          </div>
          <h2>把每一条训练任务，做成可追溯的生产记录。</h2>
          <p>
            分类规则、批次生成、末端过滤、人工裁决与物料采购在同一条流水线上协作。
            数字、版本与判定依据都可回查。
          </p>
        </div>
        <div>
          <div className="login-specs">
            <div>
              <strong>3</strong>
              任务归宿
            </div>
            <div>
              <strong>2s</strong>
              进度轮询
            </div>
            <div>
              <strong>A/B</strong>
              双主题
            </div>
          </div>
          <div style={{ marginTop: 18, fontSize: 10, letterSpacing: "0.08em", color: "var(--rail-muted)" }}>
            任务生成系统 · 内部使用
          </div>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-card">
          <div className="row-between" style={{ marginBottom: 26 }}>
            <div className="login-brand" style={{ marginBottom: 0 }}>
              <span className="brand-mark">任</span>
              <div>
                <h1>任务生成系统</h1>
                <div className="muted" style={{ fontSize: 11 }}>具身智能机器人训练任务生产线</div>
              </div>
            </div>
            <ThemeToggle compact />
          </div>

          <h2 style={{ fontSize: 22, fontWeight: 730, letterSpacing: "-0.03em", marginBottom: 6 }}>
            登录控制台
          </h2>
          <p className="login-lead">
            使用内部账号进入。登录后按角色展示任务生产或物料采购工作区。
          </p>

          <form
            className="login-form"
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

          {process.env.NODE_ENV !== "production" ? (
            <div className="demo-accounts">
              <div className="strong" style={{ color: "var(--ink-2)", marginBottom: 4 }}>
                可用账号{isMockMode() ? "（mock 模式）" : ""}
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

          <div className="login-meta">
            <span>内部系统 · 请勿外传数据</span>
            <span className="mono">v2 · UI</span>
          </div>
        </div>
      </main>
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

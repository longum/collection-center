"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSession } from "@/lib/client/auth";
import { ROLE_LABELS } from "@/lib/client/labels";
import { isMockMode } from "@/lib/client/transport";
import type { Role } from "@/lib/client/types";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { useToast } from "../ui/Toast";
import { MockDevPanel } from "./MockDevPanel";
import styles from "./shell.module.css";

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  roles: Role[];
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "总览",
    items: [{ href: "/", label: "工作台", icon: "dashboard", roles: ["task_operations", "material_purchasing"] }],
  },
  {
    group: "任务生产",
    items: [
      { href: "/categories", label: "分类管理", icon: "category", roles: ["task_operations"] },
      { href: "/rules", label: "规则版本", icon: "rule", roles: ["task_operations"] },
      { href: "/batches", label: "任务生成", icon: "batch", roles: ["task_operations"] },
      { href: "/review", label: "人工审核", icon: "review", roles: ["task_operations"] },
      { href: "/audit", label: "机器舍弃审计", icon: "audit", roles: ["task_operations"] },
    ],
  },
  {
    group: "任务库",
    items: [
      { href: "/tasks/approved", label: "已通过任务", icon: "library", roles: ["task_operations"] },
      { href: "/tasks/human-rejected", label: "人工拒绝库", icon: "library", roles: ["task_operations"] },
      { href: "/tasks/machine-discarded", label: "机器舍弃库", icon: "library", roles: ["task_operations"] },
    ],
  },
  {
    group: "物料",
    items: [
      {
        href: "/materials",
        label: "物料管理",
        icon: "material",
        roles: ["task_operations", "material_purchasing"],
      },
      {
        href: "/materials/purchasing",
        label: "采购视图",
        icon: "cart",
        roles: ["task_operations", "material_purchasing"],
      },
    ],
  },
];

function activeHref(pathname: string, hrefs: string[]): string | null {
  const matches = hrefs.filter(
    (href) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`)),
  );
  if (matches.length === 0) return null;
  return matches.sort((a, b) => b.length - a.length)[0];
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, status, logout } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [devOpen, setDevOpen] = useState(false);

  useEffect(() => {
    if (status === "anonymous") {
      const next = encodeURIComponent(pathname || "/");
      router.replace(`/login?next=${next}`);
    }
  }, [status, pathname, router]);

  const visibleNav = useMemo(() => {
    if (!user) return [];
    return NAV.map((group) => ({
      group: group.group,
      items: group.items.filter((item) => item.roles.includes(user.role)),
    })).filter((group) => group.items.length > 0);
  }, [user]);

  const current = useMemo(
    () => activeHref(pathname, visibleNav.flatMap((group) => group.items.map((item) => item.href))),
    [pathname, visibleNav],
  );

  if (status !== "authenticated" || !user) {
    return (
      <div className={styles.guardLoading}>
        <span className="spinner" aria-hidden="true" />
        <span>{status === "loading" ? "正在校验会话…" : "正在跳转到登录页…"}</span>
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <span className={styles.brandMark}>任</span>
          <div>
            <div className={styles.brandText}>任务生成系统</div>
            <div className={styles.brandSub}>具身智能训练数据</div>
          </div>
        </div>
        <nav className={styles.nav} aria-label="主导航">
          {visibleNav.map((group) => (
            <div key={group.group}>
              <div className={styles.groupLabel}>{group.group}</div>
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`${styles.navItem}${current === item.href ? ` ${styles.navItemActive}` : ""}`}
                  aria-current={current === item.href ? "page" : undefined}
                >
                  <Icon name={item.icon} size={15} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className={styles.sidebarFooter}>
          {isMockMode() ? (
            <Button size="sm" icon="flask" onClick={() => setDevOpen(true)} block>
              演示控制台
            </Button>
          ) : null}
          <div className="muted text-xs">内部系统 · 请勿外传数据</div>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <span className={`${styles.modeTag}${isMockMode() ? ` ${styles.mock}` : ""}`}>
              <Icon name={isMockMode() ? "flask" : "link"} size={12} />
              {isMockMode() ? "演示数据（mock）" : "已连接后端 API"}
            </span>
            <span className="muted text-xs truncate">
              {isMockMode()
                ? "当前使用本地演示数据，可完整点通全流程；接入后端后切换 NEXT_PUBLIC_DATA_MODE=api。"
                : "数据来自真实接口。"}
            </span>
          </div>
          <div className={styles.topbarRight}>
            <div className={styles.user}>
              <Icon name="user" size={15} />
              <span className={styles.userName}>{user.username}</span>
              <span className="badge accent">{ROLE_LABELS[user.role]}</span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              icon="logout"
              onClick={() => {
                void logout().then(() => {
                  toast.info("已退出登录");
                  router.replace("/login");
                });
              }}
            >
              退出
            </Button>
          </div>
        </header>
        <main className={styles.content}>{children}</main>
      </div>

      {isMockMode() ? <MockDevPanel open={devOpen} onClose={() => setDevOpen(false)} /> : null}
    </div>
  );
}

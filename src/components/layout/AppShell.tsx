"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "@/lib/client/auth";
import { ROLE_LABELS, RUN_STATE_LABELS } from "@/lib/client/labels";
import { isMockMode } from "@/lib/client/transport";
import type { Category, Role } from "@/lib/client/types";
import { api } from "@/lib/client/api";
import { useAsync } from "@/lib/client/hooks";
import { Icon, type IconName } from "../ui/Icon";
import { useToast } from "../ui/Toast";
import { ContextSidebar } from "./ContextSidebar";
import { MockDevPanel } from "./MockDevPanel";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./shell.module.css";

interface RailItem {
  href: string;
  label: string;
  icon: IconName;
  roles: Role[];
}

const RAIL: RailItem[] = [
  { href: "/", label: "工作台", icon: "dashboard", roles: ["task_operations", "material_purchasing"] },
  { href: "/categories", label: "分类与规则", icon: "category", roles: ["task_operations"] },
  { href: "/batches", label: "任务生成", icon: "batch", roles: ["task_operations"] },
  { href: "/review", label: "人工审核", icon: "review", roles: ["task_operations"] },
  { href: "/tasks/approved", label: "任务库", icon: "library", roles: ["task_operations"] },
  { href: "/audit", label: "机器舍弃审计", icon: "audit", roles: ["task_operations"] },
  { href: "/materials", label: "物料与采购", icon: "material", roles: ["task_operations", "material_purchasing"] },
];

const COMMANDS: { href: string; label: string; group: string; keywords: string; roles: Role[] }[] = [
  { href: "/", label: "工作台", group: "总览", keywords: "dashboard 总览 指标", roles: ["task_operations"] },
  { href: "/categories", label: "分类与规则", group: "配置", keywords: "分类 规则 版本 锁定", roles: ["task_operations"] },
  { href: "/rules", label: "规则版本总览", group: "配置", keywords: "规则 回滚 diff", roles: ["task_operations"] },
  { href: "/batches", label: "任务生成", group: "任务生产", keywords: "批次 发起 生成 过滤", roles: ["task_operations"] },
  { href: "/review", label: "人工审核", group: "任务生产", keywords: "审核 裁决 通过 拒绝", roles: ["task_operations"] },
  { href: "/tasks/approved", label: "已通过任务库", group: "任务库", keywords: "任务 库 导出", roles: ["task_operations"] },
  { href: "/tasks/human-rejected", label: "人工拒绝库", group: "任务库", keywords: "拒绝 否定原因", roles: ["task_operations"] },
  { href: "/tasks/machine-discarded", label: "机器舍弃库", group: "任务库", keywords: "舍弃 查重 审计", roles: ["task_operations"] },
  { href: "/audit", label: "机器舍弃审计", group: "任务库", keywords: "审计 样本 标注 评估集", roles: ["task_operations"] },
  { href: "/materials", label: "物料与采购", group: "物料", keywords: "物料 目录 别名 合并", roles: ["task_operations", "material_purchasing"] },
  { href: "/materials/purchasing", label: "采购清单", group: "物料", keywords: "采购 库存 使用数", roles: ["task_operations", "material_purchasing"] },
];

function railActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/tasks/approved") return pathname.startsWith("/tasks") || pathname.startsWith("/audit");
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface Crumb {
  eyebrow: string;
  short: string;
}

function crumbOf(pathname: string, role: Role): Crumb {
  if (pathname === "/") return { eyebrow: role === "material_purchasing" ? "采购 / 总览" : "运营 / 总览", short: "工作台" };
  if (pathname.startsWith("/categories/new")) return { eyebrow: "配置 / 分类治理", short: "新建分类" };
  if (pathname.startsWith("/categories/")) return { eyebrow: "配置 / 分类治理", short: "分类与规则" };
  if (pathname.startsWith("/categories")) return { eyebrow: "配置 / 分类治理", short: "分类与规则" };
  if (pathname.startsWith("/rules")) return { eyebrow: "配置 / 规则", short: "规则版本" };
  if (pathname.startsWith("/batches/")) return { eyebrow: "生产 / 批次监控", short: "批次详情" };
  if (pathname.startsWith("/batches")) return { eyebrow: "生产 / 批次监控", short: "任务生成" };
  if (pathname.startsWith("/review/")) return { eyebrow: "生产 / 人工裁决", short: "审核任务" };
  if (pathname.startsWith("/review")) return { eyebrow: "生产 / 人工裁决", short: "人工审核" };
  if (pathname.startsWith("/tasks")) return { eyebrow: "数据 / 任务归宿", short: "任务库" };
  if (pathname.startsWith("/audit")) return { eyebrow: "数据 / 舍弃审计", short: "机器舍弃审计" };
  if (pathname.startsWith("/materials/purchasing")) return { eyebrow: "数据 / 物料主数据", short: "采购清单" };
  if (pathname.startsWith("/materials")) return { eyebrow: "数据 / 物料主数据", short: "物料与采购" };
  return { eyebrow: "运营 / 总览", short: "工作台" };
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, status, logout } = useSession();
  const pathname = usePathname() || "/";
  const router = useRouter();
  const toast = useToast();
  const [devOpen, setDevOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const paletteInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem("cc-sidebar") === "collapsed");
    } catch {
      /* 忽略 */
    }
  }, []);

  useEffect(() => {
    if (status === "anonymous") {
      const next = encodeURIComponent(pathname || "/");
      router.replace(`/login?next=${next}`);
    }
  }, [status, pathname, router]);

  const toggleSide = useCallback(() => {
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem("cc-sidebar", next ? "collapsed" : "expanded");
      } catch {
        /* 忽略 */
      }
      return next;
    });
  }, []);

  const openPalette = useCallback(() => {
    setPaletteQuery("");
    setPaletteOpen(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        setPaletteQuery("");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      const timer = window.setTimeout(() => paletteInput.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [paletteOpen]);

  const visibleRail = useMemo(() => {
    if (!user) return [];
    return RAIL.filter((item) => item.roles.includes(user.role));
  }, [user]);

  const commands = useMemo(() => {
    if (!user) return [];
    const term = paletteQuery.trim().toLowerCase();
    return COMMANDS.filter((item) => item.roles.includes(user.role)).filter(
      (item) =>
        !term ||
        item.label.toLowerCase().includes(term) ||
        item.keywords.toLowerCase().includes(term) ||
        item.group.includes(term),
    );
  }, [user, paletteQuery]);

  const categoriesState = useAsync(
    useCallback((signal: AbortSignal) => api.categories.list({ limit: 100 }, signal), []),
    [],
    { enabled: status === "authenticated" && user?.role === "task_operations" },
  );

  const lockedCategories = useMemo(
    () => (categoriesState.data?.items ?? []).filter((category) => category.activeBatchId !== null),
    [categoriesState.data],
  );
  const locked: Category | null = lockedCategories[0] ?? null;

  if (status !== "authenticated" || !user) {
    return (
      <div className={styles.guardLoading}>
        <span className="spinner" aria-hidden="true" />
        <span>{status === "loading" ? "正在校验会话…" : "正在跳转到登录页…"}</span>
      </div>
    );
  }

  const crumb = crumbOf(pathname, user.role);
  const lockLabel = locked
    ? `${
        locked.runState === "reviewing"
          ? "审核锁定"
          : locked.runState === "generating"
            ? "生成锁定"
            : locked.runState === "updating_rules"
              ? "规则更新中"
              : RUN_STATE_LABELS[locked.runState]
      }`
    : null;

  return (
    <div className={styles.shell} data-collapsed={collapsed ? "true" : "false"}>
      <aside className={styles.rail} aria-label="主导航">
        <Link href="/" className={styles.railBrand} aria-label="任务生成系统">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 7l9-4 9 4-9 4-9-4zm0 5l9 4 9-4M3 17l9 4 9-4" />
          </svg>
        </Link>
        <nav className={styles.railNav}>
          {visibleRail.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              aria-label={item.label}
              aria-current={railActive(pathname, item.href) ? "page" : undefined}
              className={`${styles.railItem}${railActive(pathname, item.href) ? ` ${styles.railItemActive}` : ""}`}
            >
              <Icon name={item.icon} size={19} />
            </Link>
          ))}
        </nav>
        <div className={styles.railFoot}>
          {isMockMode() ? (
            <button
              type="button"
              className={styles.railItem}
              title="演示控制台"
              aria-label="演示控制台"
              onClick={() => setDevOpen(true)}
            >
              <Icon name="flask" size={18} />
            </button>
          ) : null}
          <span className={styles.railAvatar} title={`${user.username} · ${ROLE_LABELS[user.role]}`}>
            {user.username.slice(0, 1).toUpperCase()}
          </span>
        </div>
      </aside>

      <header className={styles.topbar}>
        <button
          type="button"
          className={styles.iconButton}
          onClick={toggleSide}
          aria-label="展开或收起上下文栏"
          title="展开或收起上下文栏"
        >
          <Icon name="panel" size={15} />
        </button>
        <span className={styles.productName}>任务生成系统</span>
        <span className={styles.crumb}>
          <span className={styles.crumbSep}>／</span> {crumb.short}
        </span>
        <span className={styles.topSpacer} />

        {locked && lockLabel ? (
          <Link href={`/batches/${locked.activeBatchId}`} className={styles.lockInline}>
            <Icon name="lock" size={14} />
            {locked.name} · {lockLabel}
          </Link>
        ) : null}

        <button type="button" className={styles.commandTrigger} onClick={openPalette} aria-label="打开全局命令面板">
          <Icon name="search" size={15} />
          <span className={styles.commandLabel}>搜索</span>
          <kbd className={styles.kbd}>⌘K</kbd>
        </button>

        <ThemeToggle />

        <div className={styles.userWrap}>
          <button
            type="button"
            className={styles.userButton}
            onClick={() => setMenuOpen((value) => !value)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <span className={styles.userAvatar}>{user.username.slice(0, 1).toUpperCase()}</span>
            <span className={styles.userName}>{user.username}</span>
            <Icon name="chevronDown" size={13} />
          </button>
          {menuOpen ? (
            <>
              <button
                type="button"
                className={styles.menuBackdrop}
                aria-label="关闭用户菜单"
                onClick={() => setMenuOpen(false)}
              />
              <div className={styles.userMenu} role="menu">
                <div className={styles.userMenuHead}>
                  <strong>{user.username}</strong>
                  <span>{ROLE_LABELS[user.role]}</span>
                </div>
                <div className={styles.userMenuDivider} />
                <div className={styles.userMenuItem}>
                  <span>使用模式</span>
                  <span className={styles.userMenuMuted}>
                    {isMockMode() ? "本地演示数据" : "已连接后端 API"}
                  </span>
                </div>
                <div className={styles.userMenuItem}>
                  <span>主题</span>
                  <ThemeToggle compact />
                </div>
                <div className={styles.userMenuDivider} />
                <button
                  type="button"
                  className={styles.userMenuButton}
                  onClick={() => {
                    setMenuOpen(false);
                    void logout().then(() => {
                      toast.info("已退出登录");
                      router.replace("/login");
                    });
                  }}
                >
                  <Icon name="logout" size={14} />
                  退出登录
                </button>
              </div>
            </>
          ) : null}
        </div>
      </header>

      {!collapsed ? (
        <aside className={styles.side} aria-label="上下文导航">
          <ContextSidebar pathname={pathname} />
        </aside>
      ) : null}

      <main className={styles.main}>
        <div className={styles.page}>{children}</div>
      </main>

      {paletteOpen ? (
        <div
          className={styles.paletteOverlay}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPaletteOpen(false);
          }}
        >
          <div className={styles.palette} role="dialog" aria-modal="true" aria-label="全局命令">
            <div className={styles.paletteInputWrap}>
              <Icon name="search" size={16} />
              <input
                ref={paletteInput}
                value={paletteQuery}
                onChange={(event) => setPaletteQuery(event.target.value)}
                placeholder="输入模块名称或关键词"
                aria-label="搜索命令"
                onKeyDown={(event) => {
                  if (event.key === "Escape") setPaletteOpen(false);
                  if (event.key === "Enter" && commands[0]) {
                    setPaletteOpen(false);
                    router.push(commands[0].href);
                  }
                }}
              />
              <kbd className={styles.kbd}>ESC</kbd>
            </div>
            <div className={styles.paletteList}>
              {commands.length === 0 ? (
                <div className={styles.paletteEmpty}>没有匹配的模块</div>
              ) : (
                commands.map((item) => (
                  <button
                    key={item.href}
                    type="button"
                    className={styles.paletteItem}
                    onClick={() => {
                      setPaletteOpen(false);
                      router.push(item.href);
                    }}
                  >
                    <span>
                      <strong>{item.label}</strong>
                      <span className={styles.paletteGroup}>{item.group}</span>
                    </span>
                    <span className={styles.palettePath}>{item.href}</span>
                  </button>
                ))
              )}
            </div>
            <div className={styles.paletteFoot}>
              <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
              <span>{crumb.eyebrow}</span>
            </div>
          </div>
        </div>
      ) : null}

      {isMockMode() ? <MockDevPanel open={devOpen} onClose={() => setDevOpen(false)} /> : null}
    </div>
  );
}


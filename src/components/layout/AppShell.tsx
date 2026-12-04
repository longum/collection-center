"use client";

import {
  AppstoreOutlined,
  AuditOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  BugOutlined,
  LogoutOutlined,
  MoonOutlined,
  ShopOutlined,
  SunOutlined,
  ThunderboltOutlined,
  UserOutlined,
} from "@ant-design/icons";
import {
  App,
  Avatar,
  Breadcrumb,
  Button,
  Dropdown,
  Flex,
  Input,
  Layout,
  Menu,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  type MenuProps,
} from "antd";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSession } from "@/lib/client/auth";
import { isMockMode } from "@/lib/client/transport";
import { LIBRARY_SHORT_LABELS, ROLE_LABELS } from "@/lib/client/labels";
import { useThemeMode } from "./ThemeProvider";
import { MockDevPanel } from "./MockDevPanel";

const { Sider, Header, Content } = Layout;

interface NavLeaf {
  key: string;
  label: string;
  icon: ReactNode;
  roles: ("task_operations" | "material_purchasing")[];
  keywords?: string;
}

const OPS = "task_operations" as const;
const BUYER = "material_purchasing" as const;

const NAV: { key: string; label: string; children: NavLeaf[] }[] = [
  {
    key: "overview",
    label: "总览",
    children: [
      { key: "/", label: "工作台", icon: <DashboardOutlined />, roles: [OPS, BUYER], keywords: "dashboard 指标" },
    ],
  },
  {
    key: "production",
    label: "任务生产",
    children: [
      { key: "/categories", label: "分类与规则", icon: <AppstoreOutlined />, roles: [OPS], keywords: "分类 规则 配置" },
      { key: "/rules", label: "规则版本", icon: <ExperimentOutlined />, roles: [OPS], keywords: "diff 回滚 版本" },
      { key: "/batches", label: "任务生成", icon: <ThunderboltOutlined />, roles: [OPS], keywords: "批次 发起 进度" },
      { key: "/review", label: "人工审核", icon: <AuditOutlined />, roles: [OPS], keywords: "裁决 通过 拒绝" },
      { key: "/audit", label: "机器舍弃审计", icon: <BugOutlined />, roles: [OPS], keywords: "抽样 标注 评估集" },
    ],
  },
  {
    key: "library",
    label: "任务库",
    children: [
      { key: "/tasks/approved", label: "已通过", icon: <DatabaseOutlined />, roles: [OPS], keywords: "任务库 导出" },
      { key: "/tasks/human-rejected", label: "人工拒绝", icon: <DatabaseOutlined />, roles: [OPS], keywords: "否定原因" },
      { key: "/tasks/machine-discarded", label: "机器舍弃", icon: <DatabaseOutlined />, roles: [OPS], keywords: "查重 恢复" },
    ],
  },
  {
    key: "materials",
    label: "物料",
    children: [
      { key: "/materials", label: "物料管理", icon: <ShopOutlined />, roles: [OPS, BUYER], keywords: "别名 合并 库存" },
      { key: "/materials/purchasing", label: "采购视图", icon: <ShopOutlined />, roles: [OPS, BUYER], keywords: "采购 未采购" },
    ],
  },
];

function selectedKey(pathname: string): string {
  if (pathname === "/") return "/";
  if (pathname.startsWith("/tasks/")) {
    const library = pathname.split("/")[2];
    return `/tasks/${library}`;
  }
  if (pathname.startsWith("/categories")) return "/categories";
  if (pathname.startsWith("/rules")) return "/rules";
  if (pathname.startsWith("/batches")) return "/batches";
  if (pathname.startsWith("/review")) return "/review";
  if (pathname.startsWith("/audit")) return "/audit";
  if (pathname.startsWith("/materials/purchasing")) return "/materials/purchasing";
  if (pathname.startsWith("/materials")) return "/materials";
  return pathname;
}

function breadcrumbFor(pathname: string): { title: ReactNode }[] {
  const link = (href: string, text: string) => ({ title: <Link href={href}>{text}</Link> });
  if (pathname === "/") return [];
  if (pathname.startsWith("/categories/")) return [link("/categories", "分类与规则"), { title: "分类详情" }];
  if (pathname === "/categories") return [{ title: "分类与规则" }];
  if (pathname === "/rules") return [link("/categories", "分类与规则"), { title: "规则版本" }];
  if (pathname.startsWith("/batches/")) return [link("/batches", "任务生成"), { title: "批次详情" }];
  if (pathname === "/batches") return [{ title: "任务生成" }];
  if (pathname.startsWith("/review/")) return [link("/review", "人工审核"), { title: "审核任务" }];
  if (pathname === "/review") return [{ title: "人工审核" }];
  if (pathname.startsWith("/tasks/")) {
    const [, , library, taskId] = pathname.split("/");
    const short = LIBRARY_SHORT_LABELS[library as keyof typeof LIBRARY_SHORT_LABELS];
    const items: { title: ReactNode }[] = [link("/tasks/approved", "任务库")];
    if (short) items.push(taskId ? link(`/tasks/${library}`, short) : { title: short });
    if (taskId) items.push({ title: "任务详情" });
    return items;
  }
  if (pathname.startsWith("/materials/purchasing")) return [link("/materials", "物料管理"), { title: "采购视图" }];
  if (pathname === "/materials") return [{ title: "物料管理" }];
  if (pathname.startsWith("/audit/")) return [link("/audit", "机器舍弃审计"), { title: "审计样本" }];
  if (pathname === "/audit") return [{ title: "机器舍弃审计" }];
  return [];
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, status, logout } = useSession();
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { message, modal } = App.useApp();
  const { mode, toggle } = useThemeMode();
  const [devOpen, setDevOpen] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (status === "anonymous") {
      const next = encodeURIComponent(pathname || "/");
      router.replace(`/login?next=${next}`);
    }
  }, [status, pathname, router]);

  const leaves = useMemo(() => {
    if (!user) return [];
    return NAV.flatMap((group) => group.children.filter((leaf) => leaf.roles.includes(user.role)));
  }, [user]);

  const menuItems = useMemo<MenuProps["items"]>(() => {
    if (!user) return [];
    return NAV.map((group) => ({
      key: group.key,
      type: "group" as const,
      label: group.label,
      children: group.children
        .filter((leaf) => leaf.roles.includes(user.role))
        .map((leaf) => ({ key: leaf.key, icon: leaf.icon, label: leaf.label })),
    })).filter((group) => (group.children as unknown[]).length > 0);
  }, [user]);

  const onSearch = () => {
    const term = search.trim().toLowerCase();
    if (!term) return;
    const match = leaves.find(
      (leaf) =>
        leaf.label.toLowerCase().includes(term) ||
        (leaf.keywords ?? "").toLowerCase().includes(term),
    );
    if (match) {
      setSearch("");
      router.push(match.key);
    } else {
      message.info("没有匹配的页面，试试「批次」「物料」或「审核」");
    }
  };

  if (status !== "authenticated" || !user) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: "100vh" }}>
        <Space orientation="vertical" align="center" size={12}>
          <Spin size="large" />
          <Typography.Text type="secondary">
            {status === "loading" ? "正在校验会话…" : "正在跳转到登录页…"}
          </Typography.Text>
        </Space>
      </div>
    );
  }

  const userMenu: MenuProps["items"] = [
    {
      key: "profile",
      label: (
        <div style={{ padding: "2px 0" }}>
          <div style={{ fontWeight: 600 }}>{user.username}</div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {ROLE_LABELS[user.role]}
          </Typography.Text>
        </div>
      ),
      disabled: true,
    },
    { type: "divider" },
    {
      key: "theme",
      icon: mode === "dark" ? <SunOutlined /> : <MoonOutlined />,
      label: mode === "dark" ? "切换到浅色" : "切换到深色",
      onClick: toggle,
    },
    ...(isMockMode()
      ? [{ key: "mock", icon: <BugOutlined />, label: "演示控制台", onClick: () => setDevOpen(true) }]
      : []),
    { type: "divider" as const },
    {
      key: "logout",
      icon: <LogoutOutlined />,
      danger: true,
      label: "退出登录",
      onClick: () => {
        modal.confirm({
          title: "退出登录？",
          content: "退出后需要重新输入账号密码。",
          okText: "退出",
          cancelText: "取消",
          okButtonProps: { danger: true },
          onOk: async () => {
            await logout();
            message.success("已退出登录");
            router.replace("/login");
          },
        });
      },
    },
  ];

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider
        width={208}
        className="app-sider"
        style={{ position: "fixed", insetInlineStart: 0, top: 0, bottom: 0, height: "100vh", zIndex: 20 }}
      >
        <Link href="/" className="app-brand" aria-label="任务生成系统">
          <span className="app-brand-mark">任</span>
          <span>任务生成系统</span>
        </Link>
        <Menu
          mode="inline"
          selectedKeys={[selectedKey(pathname)]}
          items={menuItems}
          onClick={({ key }) => router.push(key)}
          style={{ borderInlineEnd: 0, paddingBottom: 48 }}
        />
      </Sider>

      <Layout style={{ marginInlineStart: 208 }}>
        <Header className="app-header" style={{ position: "sticky", top: 0, zIndex: 10 }}>
          <Flex align="center" gap={16} style={{ height: "100%" }}>
            <Breadcrumb separator="/" items={breadcrumbFor(pathname)} style={{ flex: "0 1 auto", minWidth: 0 }} />
            <div style={{ flex: "1 1 auto" }} />
            <Input
              allowClear
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onPressEnter={onSearch}
              placeholder="搜索页面"
              prefix={<DashboardOutlined style={{ opacity: 0.45 }} />}
              style={{ width: 200 }}
              aria-label="全局搜索"
            />
            <Tooltip title={mode === "dark" ? "切换到浅色主题" : "切换到深色主题"}>
              <Button
                icon={mode === "dark" ? <SunOutlined /> : <MoonOutlined />}
                aria-label="切换主题"
                onClick={toggle}
              />
            </Tooltip>
            <Dropdown menu={{ items: userMenu }} trigger={["click"]} placement="bottomRight">
              <Button type="text" style={{ paddingInline: 6, height: 40 }}>
                <Space size={8}>
                  <Avatar size={26} icon={<UserOutlined />} style={{ backgroundColor: "#1677ff" }}>
                    {user.username.slice(0, 1).toUpperCase()}
                  </Avatar>
                  <span style={{ maxWidth: 110, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {user.username}
                  </span>
                  {isMockMode() ? (
                    <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                      mock
                    </Tag>
                  ) : null}
                </Space>
              </Button>
            </Dropdown>
          </Flex>
        </Header>
        <Content className="app-content">{children}</Content>
      </Layout>

      {isMockMode() ? <MockDevPanel open={devOpen} onClose={() => setDevOpen(false)} /> : null}
    </Layout>
  );
}

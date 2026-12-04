"use client";

import { MoonOutlined, SunOutlined } from "@ant-design/icons";
import { Button, Tooltip } from "antd";
import { useThemeMode } from "./ThemeProvider";

/** 顶部主题切换：图标 + 可访问名称，切换不刷新页面。 */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { mode, toggle } = useThemeMode();
  const nextLabel = mode === "dark" ? "浅色" : "深色";

  return (
    <Tooltip title={`切换到${nextLabel}主题`}>
      <Button
        data-theme-toggle=""
        icon={mode === "dark" ? <SunOutlined /> : <MoonOutlined />}
        onClick={toggle}
        aria-label={`切换到${nextLabel}主题`}
      >
        {compact ? null : nextLabel}
      </Button>
    </Tooltip>
  );
}

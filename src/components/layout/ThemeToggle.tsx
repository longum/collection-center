"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "../ui/Icon";

export const THEME_STORAGE_KEY = "cc-theme";

type Theme = "light" | "dark";

function readTheme(): Theme {
  const attr = document.documentElement.dataset.theme;
  if (attr === "dark" || attr === "light") return attr;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    /* localStorage 不可用时回退浅色 */
  }
  return "light";
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* 忽略存储失败 */
  }
}

/** 顶部主题切换：图标 + 文案，切换不刷新页面。 */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(readTheme());
    setMounted(true);
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = readTheme() === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  }, []);

  const nextLabel = theme === "dark" ? "浅色" : "深色";

  return (
    <button
      type="button"
      className="icon-text-btn"
      data-theme-toggle=""
      onClick={toggle}
      aria-label={`切换到${nextLabel}主题`}
      title={`切换到${nextLabel}主题`}
    >
      <Icon name={mounted && theme === "dark" ? "sun" : "moon"} size={14} />
      {compact ? null : <span>{nextLabel}</span>}
    </button>
  );
}

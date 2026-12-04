"use client";

import { App as AntdApp, ConfigProvider, theme as antdTheme } from "antd";
import zhCN from "antd/locale/zh_CN";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export const THEME_STORAGE_KEY = "cc-theme";

export type ThemeMode = "light" | "dark";

interface ThemeContextValue {
  mode: ThemeMode;
  toggle: () => void;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readMode(): ThemeMode {
  if (typeof document === "undefined") return "light";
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

function applyMode(mode: ThemeMode) {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  document.documentElement.style.backgroundColor = mode === "dark" ? "#0f1115" : "#f5f7fa";
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    /* 忽略存储失败 */
  }
}

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "SF Pro SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif';

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("light");

  useIsomorphicLayoutEffect(() => {
    setModeState(readMode());
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    applyMode(next);
    setModeState(next);
  }, []);

  const toggle = useCallback(() => {
    setModeState((previous) => {
      const next: ThemeMode = previous === "dark" ? "light" : "dark";
      applyMode(next);
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(() => ({ mode, toggle, setMode }), [mode, toggle, setMode]);

  const themeConfig = useMemo(
    () => ({
      algorithm: mode === "dark" ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: "#1677ff",
        colorLink: "#1677ff",
        borderRadius: 6,
        borderRadiusLG: 8,
        controlHeight: 34,
        controlHeightLG: 38,
        controlHeightSM: 28,
        fontSize: 13,
        fontFamily: FONT_FAMILY,
        colorBgLayout: mode === "dark" ? "#0f1115" : "#f5f7fa",
        wireframe: false,
      },
      components: {
        Layout: {
          headerHeight: 56,
          headerPadding: "0 24px",
          headerBg: mode === "dark" ? "#141414" : "#ffffff",
          siderBg: mode === "dark" ? "#141414" : "#ffffff",
        },
        Menu: {
          itemHeight: 38,
          itemBorderRadius: 6,
          itemMarginInline: 8,
          subMenuItemBg: "transparent",
        },
        Table: {
          headerBg: mode === "dark" ? "#1a1a1a" : "#f7f9fc",
          headerSplitColor: "transparent",
          cellPaddingBlock: 10,
          cellPaddingInline: 12,
        },
      },
    }),
    [mode],
  );

  return (
    <ThemeContext.Provider value={value}>
      <ConfigProvider locale={zhCN} theme={themeConfig}>
        <AntdApp>{children}</AntdApp>
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}

export function useThemeMode(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useThemeMode 必须在 ThemeProvider 内使用");
  return context;
}

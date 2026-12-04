import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/Toast";
import { SessionProvider } from "@/lib/client/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "任务生成系统",
  description: "具身智能机器人训练任务生成与管理系统",
};

const THEME_SCRIPT = `(function(){try{var key='cc-theme';var stored=window.localStorage.getItem(key);var theme=stored==='dark'||stored==='light'?stored:'light';document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;}catch(e){document.documentElement.dataset.theme='light';}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <SessionProvider>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      </body>
    </html>
  );
}

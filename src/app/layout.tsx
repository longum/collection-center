import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/Toast";
import { SessionProvider } from "@/lib/client/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "任务生成系统",
  description: "具身智能机器人训练任务生成与管理系统",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <SessionProvider>
          <ToastProvider>{children}</ToastProvider>
        </SessionProvider>
      </body>
    </html>
  );
}

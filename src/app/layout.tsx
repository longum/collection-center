import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Collection Center",
  description: "具身智能机器人任务生成与采集管理中心",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

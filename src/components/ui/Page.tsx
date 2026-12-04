"use client";

import { ArrowLeftOutlined } from "@ant-design/icons";
import { Breadcrumb, Button, Flex, Space, Typography } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

export interface CrumbItem {
  title: string;
  href?: string;
}

export function PageHeader({
  title,
  description,
  extra,
  breadcrumb,
  backHref,
  backLabel = "返回",
}: {
  title: ReactNode;
  description?: ReactNode;
  extra?: ReactNode;
  breadcrumb?: CrumbItem[];
  backHref?: string;
  backLabel?: string;
}) {
  const router = useRouter();

  return (
    <div style={{ marginBottom: 16 }}>
      {breadcrumb && breadcrumb.length > 0 ? (
        <Breadcrumb
          separator="/"
          style={{ marginBottom: 8 }}
          items={breadcrumb.map((item) => ({
            title: item.href ? <Link href={item.href}>{item.title}</Link> : item.title,
          }))}
        />
      ) : null}
      <Flex align="flex-start" justify="space-between" gap={16} wrap>
        <div style={{ minWidth: 0 }}>
          <Space align="center" size={10} wrap>
            {backHref ? (
              <Button
                icon={<ArrowLeftOutlined />}
                aria-label={backLabel}
                title={backLabel}
                onClick={() => router.push(backHref)}
              />
            ) : null}
            <Typography.Title level={4} style={{ margin: 0 }}>
              {title}
            </Typography.Title>
          </Space>
          {description ? (
            <Typography.Paragraph type="secondary" style={{ margin: "6px 0 0" }}>
              {description}
            </Typography.Paragraph>
          ) : null}
        </div>
        {extra ? (
          <Space wrap size={8}>
            {extra}
          </Space>
        ) : null}
      </Flex>
    </div>
  );
}

export function PageStack({ children }: { children: ReactNode }) {
  return <div className="page-stack">{children}</div>;
}

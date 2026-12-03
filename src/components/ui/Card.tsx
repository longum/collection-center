import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

export function Card({
  title,
  sub,
  actions,
  children,
  footer,
  bodyClassName,
  className,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  bodyClassName?: string;
  className?: string;
}) {
  return (
    <section className={`card${className ? ` ${className}` : ""}`}>
      {title || actions ? (
        <header className="card-header">
          <div>
            <h2>{title}</h2>
            {sub ? <div className="card-sub">{sub}</div> : null}
          </div>
          {actions ? <div className="row">{actions}</div> : null}
        </header>
      ) : null}
      <div className={`card-body${bodyClassName ? ` ${bodyClassName}` : ""}`}>{children}</div>
      {footer ? <footer className="card-footer">{footer}</footer> : null}
    </section>
  );
}

export function Metric({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "accent" | "warn" | "danger";
  icon?: Parameters<typeof Icon>[0]["name"];
}) {
  return (
    <div className={`metric${tone ? ` ${tone}` : ""}`}>
      <div className="metric-label">
        {icon ? <Icon name={icon} size={13} /> : null}
        {label}
      </div>
      <div className="metric-value">{value}</div>
      {hint ? <div className="metric-hint">{hint}</div> : null}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: { label: string; href?: string }[];
}) {
  return (
    <div>
      {breadcrumb && breadcrumb.length > 0 ? (
        <nav className="breadcrumb" aria-label="面包屑">
          {breadcrumb.map((item, index) => (
            <span key={`${item.label}-${index}`} className="row" style={{ gap: 6 }}>
              {item.href ? <Link href={item.href}>{item.label}</Link> : <span>{item.label}</span>}
              {index < breadcrumb.length - 1 ? <Icon name="chevronRight" size={12} /> : null}
            </span>
          ))}
        </nav>
      ) : null}
      <div className="page-header">
        <div>
          <h1>{title}</h1>
          {description ? <div className="page-desc">{description}</div> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </div>
    </div>
  );
}

export function KeyValue({
  items,
  inline = false,
}: {
  items: { label: ReactNode; value: ReactNode }[];
  inline?: boolean;
}) {
  return (
    <dl className={`kv${inline ? " inline" : ""}`}>
      {items.map((item, index) => (
        <div key={index} style={{ display: "contents" }}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({
  tone = "neutral",
  title,
  children,
  icon,
}: {
  tone?: "neutral" | "info" | "warn" | "danger" | "success";
  title?: ReactNode;
  children?: ReactNode;
  icon?: Parameters<typeof Icon>[0]["name"];
}) {
  const defaultIcon =
    tone === "danger" || tone === "warn" ? "alert" : tone === "success" ? "check" : "info";
  return (
    <div className={`notice ${tone}`}>
      <span className="notice-icon">
        <Icon name={icon ?? defaultIcon} size={14} />
      </span>
      <div className="notice-body">
        {title ? <div className="notice-title">{title}</div> : null}
        {children}
      </div>
    </div>
  );
}

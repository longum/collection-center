"use client";

import type { ReactNode } from "react";
import { Button } from "./Button";
import { EmptyState, ErrorState, LoadingState } from "./States";

export interface Column<T> {
  key: string;
  header: ReactNode;
  width?: string;
  align?: "left" | "right";
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  dense?: boolean;
  caption?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error,
  onRetry,
  empty,
  onRowClick,
  selectedKey,
  dense = false,
  caption,
}: DataTableProps<T>) {
  if (loading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (rows.length === 0) return <>{empty ?? <EmptyState title="暂无数据" />}</>;

  return (
    <div className="table-wrap">
      <table className={`table${dense ? " dense" : ""}`}>
        {caption ? <caption className="visually-hidden">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                style={{ width: column.width }}
                className={column.align === "right" ? "col-num" : undefined}
                scope="col"
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const key = rowKey(row);
            return (
              <tr
                key={key}
                className={[
                  onRowClick ? "clickable" : "",
                  selectedKey === key ? "selected" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={
                  onRowClick
                    ? (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onRowClick(row);
                        }
                      }
                    : undefined
                }
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={column.align === "right" ? "col-num" : undefined}
                  >
                    {column.render(row, index)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  loaded,
  hasMore,
  loadingMore,
  onLoadMore,
  total,
}: {
  loaded: number;
  hasMore: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  total?: number;
}) {
  return (
    <div className="pagination">
      <span>
        已加载 <strong className="tabular">{loaded}</strong> 条
        {total !== undefined ? ` / 共 ${total} 条` : ""}
      </span>
      {hasMore ? (
        <Button size="sm" onClick={onLoadMore} loading={loadingMore}>
          加载更多
        </Button>
      ) : (
        <span className="muted-2">没有更多了</span>
      )}
    </div>
  );
}

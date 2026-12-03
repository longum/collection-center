"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "./Icon";

export type ToastTone = "info" | "success" | "error";

interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastValue {
  push: (toast: { tone?: ToastTone; title: string; description?: string }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const remove = useCallback((id: string) => {
    setItems((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    ({ tone = "info", title, description }: { tone?: ToastTone; title: string; description?: string }) => {
      counter.current += 1;
      const id = `toast-${counter.current}`;
      setItems((previous) => [...previous.slice(-3), { id, tone, title, description }]);
      setTimeout(() => remove(id), tone === "error" ? 8000 : 4500);
    },
    [remove],
  );

  const value = useMemo<ToastValue>(
    () => ({
      push,
      success: (title, description) => push({ tone: "success", title, description }),
      error: (title, description) => push({ tone: "error", title, description }),
      info: (title, description) => push({ tone: "info", title, description }),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" role="region" aria-label="通知">
        {items.map((item) => (
          <div key={item.id} className={`toast ${item.tone}`} role="status">
            <Icon name={item.tone === "error" ? "alert" : item.tone === "success" ? "check" : "info"} size={15} />
            <div className="toast-body">
              <div className="toast-title">{item.title}</div>
              {item.description ? <div className="toast-desc">{item.description}</div> : null}
            </div>
            <button type="button" onClick={() => remove(item.id)} aria-label="关闭通知">
              <Icon name="x" size={13} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast 必须在 ToastProvider 内使用");
  return context;
}

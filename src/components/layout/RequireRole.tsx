"use client";

import type { ReactNode } from "react";
import { useSession } from "@/lib/client/auth";
import { ROLE_LABELS } from "@/lib/client/labels";
import type { Role } from "@/lib/client/types";
import { ForbiddenState, LoadingState } from "../ui/States";

/** 按角色控制页面可见性；无权限时渲染 403 而不是空白页。 */
export function RequireRole({
  roles,
  children,
  description,
}: {
  roles: Role[];
  children: ReactNode;
  description?: string;
}) {
  const { user, status } = useSession();
  if (status === "loading") return <LoadingState label="正在校验权限…" />;
  if (!user) return null;
  if (!roles.includes(user.role)) {
    return (
      <ForbiddenState
        description={
          description ??
          `该页面仅对${roles.map((role) => ROLE_LABELS[role]).join("、")}开放，当前账号是${
            ROLE_LABELS[user.role]
          }。`
        }
      />
    );
  }
  return <>{children}</>;
}

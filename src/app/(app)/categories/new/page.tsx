"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CategoryForm, emptyCategoryForm } from "@/components/domain/CategoryForm";
import { RequireRole } from "@/components/layout/RequireRole";
import { Card, PageHeader } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client/api";
import { describeError } from "@/lib/client/errors";
import { useDocumentTitle, useMutation } from "@/lib/client/hooks";
import type { CategoryCreateInput } from "@/lib/client/types";

function NewCategory() {
  const router = useRouter();
  const toast = useToast();
  const [form] = useState(emptyCategoryForm);

  const create = useMutation(async (payload: CategoryCreateInput) => api.categories.create(payload));

  return (
    <div className="stack-4">
      <PageHeader
        eyebrow="配置 / 分类治理"
        title="新建分类"
        description="新建后会同时生成一条空的规则 v01，分类处于空闲状态。"
        breadcrumb={[{ label: "分类与规则", href: "/categories" }, { label: "新建" }]}
      />
      <Card>
        <CategoryForm
          mode="create"
          initial={form}
          pending={create.pending}
          error={create.error}
          onCancel={() => router.push("/categories")}
          onSubmit={(payload) => {
            void create
              .run(payload as CategoryCreateInput)
              .then((category) => {
                toast.success("分类已创建", `${category.name} · 规则 v${category.activeRuleVersion}`);
                router.push(`/categories/${category.id}`);
              })
              .catch((error: unknown) => {
                toast.error("创建失败", describeError(error));
              });
          }}
        />
      </Card>
    </div>
  );
}

export default function NewCategoryPage() {
  useDocumentTitle("新建分类");
  return (
    <RequireRole roles={["task_operations"]}>
      <NewCategory />
    </RequireRole>
  );
}

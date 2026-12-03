/** 端点封装：签名与 docs/api-contract.md 的表一一对应。 */
import type { QueryInput } from "./http";
import { newIdempotencyKey, request, download } from "./transport";
import type {
  AuditDetail,
  AuditLabelInput,
  AuditListQuery,
  AuditSampleCreateInput,
  AuditSampleCreateResult,
  AuditSummary,
  Batch,
  BatchCreateInput,
  BatchListQuery,
  Category,
  CategoryCreateInput,
  CategoryListQuery,
  CategoryPatchInput,
  DownloadResult,
  EvaluationExportQuery,
  Material,
  MaterialConfirmInput,
  MaterialCreateInput,
  MaterialListItem,
  MaterialListQuery,
  MaterialMergeInput,
  MaterialMergeResult,
  MaterialPatchInput,
  Page,
  RestoreInput,
  ReviewDecisionInput,
  ReviewListQuery,
  RuleDiff,
  RuleEntryInput,
  RuleVersion,
  RuleVersionSummary,
  TaskDetail,
  TaskInput,
  TaskLibrary,
  TaskListQuery,
  TaskSummary,
  User,
} from "./types";

export interface CallOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

function mutationOptions(options?: CallOptions) {
  return {
    idempotencyKey: options?.idempotencyKey ?? newIdempotencyKey(),
    signal: options?.signal,
  };
}

function listQuery(query: Record<string, unknown> | undefined): QueryInput {
  return (query ?? {}) as QueryInput;
}

export const api = {
  auth: {
    login(input: { username: string; password: string }): Promise<User> {
      return request<User>({ method: "POST", path: "/auth/login", body: input });
    },
    me(signal?: AbortSignal): Promise<User> {
      return request<User>({ method: "GET", path: "/auth/me", signal });
    },
    logout(): Promise<void> {
      return request<void>({ method: "POST", path: "/auth/logout" });
    },
  },

  categories: {
    list(query?: CategoryListQuery, signal?: AbortSignal): Promise<Page<Category>> {
      return request<Page<Category>>({
        method: "GET",
        path: "/categories",
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    get(categoryId: string, signal?: AbortSignal): Promise<Category> {
      return request<Category>({ method: "GET", path: `/categories/${categoryId}`, signal });
    },
    create(input: CategoryCreateInput, options?: CallOptions): Promise<Category> {
      return request<Category>({
        method: "POST",
        path: "/categories",
        body: input,
        ...mutationOptions(options),
      });
    },
    patch(categoryId: string, input: CategoryPatchInput, options?: CallOptions): Promise<Category> {
      return request<Category>({
        method: "PATCH",
        path: `/categories/${categoryId}`,
        body: input,
        ...mutationOptions(options),
      });
    },
    listRules(
      categoryId: string,
      query?: { limit?: number; cursor?: string },
      signal?: AbortSignal,
    ): Promise<Page<RuleVersionSummary>> {
      return request<Page<RuleVersionSummary>>({
        method: "GET",
        path: `/categories/${categoryId}/rules`,
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    getRule(categoryId: string, versionId: string, signal?: AbortSignal): Promise<RuleVersion> {
      return request<RuleVersion>({
        method: "GET",
        path: `/categories/${categoryId}/rules/${versionId}`,
        signal,
      });
    },
    diffRules(
      categoryId: string,
      fromVersionId: string,
      toVersionId: string,
      signal?: AbortSignal,
    ): Promise<RuleDiff> {
      return request<RuleDiff>({
        method: "GET",
        path: `/categories/${categoryId}/rules/diff`,
        query: { fromVersionId, toVersionId },
        signal,
      });
    },
    createRuleVersion(
      categoryId: string,
      input: { expectedActiveVersionId: string; content: RuleEntryInput[] },
      options?: CallOptions,
    ): Promise<RuleVersion> {
      return request<RuleVersion>({
        method: "POST",
        path: `/categories/${categoryId}/rules`,
        body: input,
        ...mutationOptions(options),
      });
    },
    rollbackRule(
      categoryId: string,
      versionId: string,
      expectedActiveVersionId: string,
      options?: CallOptions,
    ): Promise<RuleVersion> {
      return request<RuleVersion>({
        method: "POST",
        path: `/categories/${categoryId}/rules/${versionId}/rollback`,
        body: { expectedActiveVersionId },
        ...mutationOptions(options),
      });
    },
  },

  materials: {
    list(query?: MaterialListQuery, signal?: AbortSignal): Promise<Page<MaterialListItem>> {
      return request<Page<MaterialListItem>>({
        method: "GET",
        path: "/materials",
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    get(materialId: string, signal?: AbortSignal): Promise<Material> {
      return request<Material>({ method: "GET", path: `/materials/${materialId}`, signal });
    },
    create(input: MaterialCreateInput, options?: CallOptions): Promise<Material> {
      return request<Material>({
        method: "POST",
        path: "/materials",
        body: input,
        ...mutationOptions(options),
      });
    },
    patch(materialId: string, input: MaterialPatchInput, options?: CallOptions): Promise<Material> {
      return request<Material>({
        method: "PATCH",
        path: `/materials/${materialId}`,
        body: input,
        ...mutationOptions(options),
      });
    },
    merge(
      sourceId: string,
      input: MaterialMergeInput,
      options?: CallOptions,
    ): Promise<MaterialMergeResult> {
      return request<MaterialMergeResult>({
        method: "POST",
        path: `/materials/${sourceId}/merge`,
        body: input,
        ...mutationOptions(options),
      });
    },
  },

  batches: {
    list(query?: BatchListQuery, signal?: AbortSignal): Promise<Page<Batch>> {
      return request<Page<Batch>>({
        method: "GET",
        path: "/batches",
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    create(input: BatchCreateInput, options?: CallOptions): Promise<Batch> {
      return request<Batch>({
        method: "POST",
        path: "/batches",
        body: input,
        ...mutationOptions(options),
      });
    },
    get(batchId: string, signal?: AbortSignal): Promise<Batch> {
      return request<Batch>({ method: "GET", path: `/batches/${batchId}`, signal });
    },
    retry(batchId: string, options?: CallOptions): Promise<Batch> {
      return request<Batch>({
        method: "POST",
        path: `/batches/${batchId}/retry`,
        body: {},
        ...mutationOptions(options),
      });
    },
    submit(batchId: string, options?: CallOptions): Promise<Batch> {
      return request<Batch>({
        method: "POST",
        path: `/batches/${batchId}/submit`,
        body: {},
        ...mutationOptions(options),
      });
    },
  },

  review: {
    listTasks(query?: ReviewListQuery, signal?: AbortSignal): Promise<Page<TaskSummary>> {
      return request<Page<TaskSummary>>({
        method: "GET",
        path: "/review/tasks",
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    getTask(taskId: string, signal?: AbortSignal): Promise<TaskDetail> {
      return request<TaskDetail>({ method: "GET", path: `/review/tasks/${taskId}`, signal });
    },
    decide(taskId: string, input: ReviewDecisionInput, options?: CallOptions): Promise<TaskDetail> {
      return request<TaskDetail>({
        method: "POST",
        path: `/review/tasks/${taskId}/decision`,
        body: input,
        ...mutationOptions(options),
      });
    },
    confirmMaterial(
      taskId: string,
      refId: string,
      input: MaterialConfirmInput,
      options?: CallOptions,
    ): Promise<TaskDetail> {
      return request<TaskDetail>({
        method: "POST",
        path: `/tasks/${taskId}/materials/${refId}/confirm`,
        body: input,
        ...mutationOptions(options),
      });
    },
  },

  audit: {
    createSamples(
      input: AuditSampleCreateInput,
      options?: CallOptions,
    ): Promise<AuditSampleCreateResult> {
      return request<AuditSampleCreateResult>({
        method: "POST",
        path: "/audit/samples",
        body: input,
        ...mutationOptions(options),
      });
    },
    list(query?: AuditListQuery, signal?: AbortSignal): Promise<Page<AuditSummary>> {
      return request<Page<AuditSummary>>({
        method: "GET",
        path: "/audit/samples",
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    get(sampleId: string, signal?: AbortSignal): Promise<AuditDetail> {
      return request<AuditDetail>({ method: "GET", path: `/audit/samples/${sampleId}`, signal });
    },
    label(sampleId: string, input: AuditLabelInput, options?: CallOptions): Promise<AuditDetail> {
      return request<AuditDetail>({
        method: "POST",
        path: `/audit/samples/${sampleId}/label`,
        body: input,
        ...mutationOptions(options),
      });
    },
    restoreTask(taskId: string, input: RestoreInput, options?: CallOptions): Promise<TaskDetail> {
      return request<TaskDetail>({
        method: "POST",
        path: `/tasks/machine-discarded/${taskId}/restore`,
        body: input,
        ...mutationOptions(options),
      });
    },
    exportEvaluation(query?: EvaluationExportQuery, signal?: AbortSignal): Promise<DownloadResult> {
      return download({
        method: "GET",
        path: "/audit/evaluation/export",
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
  },

  tasks: {
    list(
      library: TaskLibrary,
      query?: TaskListQuery,
      signal?: AbortSignal,
    ): Promise<Page<TaskSummary>> {
      return request<Page<TaskSummary>>({
        method: "GET",
        path: `/tasks/${library}`,
        query: listQuery(query as Record<string, unknown>),
        signal,
      });
    },
    get(library: TaskLibrary, taskId: string, signal?: AbortSignal): Promise<TaskDetail> {
      return request<TaskDetail>({
        method: "GET",
        path: `/tasks/${library}/${taskId}`,
        signal,
      });
    },
    export(library: TaskLibrary, query?: TaskListQuery, signal?: AbortSignal): Promise<DownloadResult> {
      const { limit: _limit, cursor: _cursor, ...filters } = query ?? {};
      return download({
        method: "GET",
        path: `/tasks/${library}/export`,
        query: listQuery(filters as Record<string, unknown>),
        signal,
      });
    },
  },

  mock: {
    reset(): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>({ method: "POST", path: "/__mock/reset", body: {} });
    },
    getFaults(): Promise<{ faults: Record<string, boolean> }> {
      return request<{ faults: Record<string, boolean> }>({
        method: "GET",
        path: "/__mock/faults",
      });
    },
    setFaults(faults: Record<string, boolean>): Promise<{ faults: Record<string, boolean> }> {
      return request<{ faults: Record<string, boolean> }>({
        method: "POST",
        path: "/__mock/faults",
        body: faults,
      });
    },
    advance(): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>({ method: "POST", path: "/__mock/advance", body: {} });
    },
  },
};

export type { TaskInput };

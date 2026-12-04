"use client";

import { ArrowRightOutlined, CheckOutlined, EditOutlined, CloseOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Progress,
  Radio,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DecisionLogCard } from "@/components/domain/DecisionLogView";
import { MaterialRefList, MaterialConfirmDialog } from "@/components/domain/MaterialRefList";
import { TaskEditor } from "@/components/domain/TaskEditor";
import { RequireRole } from "@/components/layout/RequireRole";
import { LoadError, NotFound, PageLoading } from "@/components/ui/AsyncState";
import { PageHeader, PageStack } from "@/components/ui/Page";
import { SourceTag, TaskStatusTag } from "@/components/ui/Status";
import { api } from "@/lib/client/api";
import { ApiError, describeError } from "@/lib/client/errors";
import { rejectFormSchema, taskInputSchema, zodFieldErrors } from "@/lib/client/forms";
import { useAsync, useDocumentTitle, useMutation } from "@/lib/client/hooks";
import {
  CHECK_TYPE_LABELS,
  MISSED_CHECK_LABELS,
  formatPercent,
  formatScore,
  shortId,
} from "@/lib/client/labels";
import type {
  CheckType,
  DecisionLog,
  MaterialChoice,
  MaterialRef,
  TaskDetail,
  TaskInput,
  TaskSummary,
  UnconfirmedMaterialDetail,
} from "@/lib/client/types";

function toInput(task: TaskDetail): TaskInput {
  return {
    name: task.name,
    materials: task.materials.map((ref) => ref.inputName),
    steps: task.steps.map((step) => ({
      text: step.text,
      materialNames: step.materialRefIds
        .map((refId) => task.materials.find((ref) => ref.refId === refId)?.inputName ?? "")
        .filter(Boolean),
    })),
  };
}

interface RejectValues {
  negativeReason: string;
  missedCheck: "" | CheckType;
}

function RejectModal({
  open,
  onClose,
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: { negativeReason: string; missedCheck: CheckType | null }) => void;
  pending: boolean;
  error: unknown;
}) {
  const [form] = Form.useForm<RejectValues>();

  useEffect(() => {
    if (open) form.resetFields();
  }, [open, form]);

  return (
    <Modal
      open={open}
      onCancel={pending ? undefined : onClose}
      title="拒绝任务"
      width={620}
      centered
      okText="确认拒绝"
      cancelText="取消"
      okButtonProps={{ danger: true, loading: pending }}
      onOk={() => form.submit()}
    >
      <Form<RejectValues>
        form={form}
        layout="vertical"
        initialValues={{ negativeReason: "", missedCheck: "" }}
        onFinish={(values) => {
          const parsed = rejectFormSchema.safeParse(values);
          if (!parsed.success) {
            const issue = parsed.error.issues[0];
            form.setFields([{ name: issue.path[0] as keyof RejectValues, errors: [issue.message] }]);
            return;
          }
          onSubmit({
            negativeReason: parsed.data.negativeReason,
            missedCheck: parsed.data.missedCheck === "" ? null : parsed.data.missedCheck,
          });
        }}
      >
        <Form.Item
          label="否定原因"
          name="negativeReason"
          rules={[
            { required: true, message: "请填写否定原因" },
            { max: 2000, message: "否定原因最多 2000 个字符" },
          ]}
          extra="写清为什么这条任务不该生成，1–2000 字。规则 Agent 会据此归纳否定规则。"
        >
          <Input.TextArea
            rows={5}
            maxLength={2000}
            showCount
            placeholder="例如：需要本体移动才能完成，超出机械臂能力范围"
          />
        </Form.Item>
        <Form.Item
          label="判定漏杀标记（可选）"
          name="missedCheck"
          extra="如果这条任务本该被自动过滤掉，勾选对应标记，用于评估判定模型；带标记的任务不进入规则 Agent 的输入。"
        >
          <Radio.Group
            options={[
              { value: "", label: "不标记" },
              { value: "duplicate", label: `漏杀：${MISSED_CHECK_LABELS.duplicate}` },
              { value: "negative_reason", label: `漏杀：${MISSED_CHECK_LABELS.negative_reason}` },
            ]}
          />
        </Form.Item>
        <Alert
          type="warning"
          showIcon
          title="操作后果"
          description="任务立即进入人工拒绝库，可在任务库检索与导出；否定原因会成为后续否定原因检查的检索依据；裁决后不可撤销。"
        />
        {error ? <Alert type="error" showIcon title={describeError(error)} style={{ marginTop: 12 }} /> : null}
      </Form>
    </Modal>
  );
}

function EditApproveDrawer({
  open,
  task,
  onClose,
  onSubmit,
  pending,
  error,
  unconfirmed,
  onClearUnconfirmed,
}: {
  open: boolean;
  task: TaskDetail;
  onClose: () => void;
  onSubmit: (input: { task: TaskInput; materialChoices: MaterialChoice[] }) => void;
  pending: boolean;
  error: unknown;
  unconfirmed: UnconfirmedMaterialDetail[];
  onClearUnconfirmed: () => void;
}) {
  const [value, setValue] = useState<TaskInput>(() => toInput(task));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<
    Record<string, { mode: "existing" | "new"; materialId?: string; name?: string }>
  >({});

  useEffect(() => {
    if (open) {
      setValue(toInput(task));
      setErrors({});
      setChoices({});
    }
  }, [open, task]);

  useEffect(() => {
    setChoices((previous) => {
      const next = { ...previous };
      for (const item of unconfirmed) {
        if (!next[item.inputName]) {
          next[item.inputName] = {
            mode: item.candidates.length > 0 ? "existing" : "new",
            materialId: item.candidates[0]?.materialId,
            name: item.inputName,
          };
        }
      }
      return next;
    });
  }, [unconfirmed]);

  const submit = () => {
    const parsed = taskInputSchema.safeParse(value);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    const materialChoices: MaterialChoice[] = [];
    for (const item of unconfirmed) {
      const choice = choices[item.inputName];
      if (!choice) continue;
      if (choice.mode === "existing" && choice.materialId) {
        materialChoices.push({
          inputName: item.inputName,
          choice: "existing",
          materialId: choice.materialId,
        });
      } else if (choice.mode === "new" && choice.name?.trim()) {
        materialChoices.push({ inputName: item.inputName, choice: "new", name: choice.name.trim() });
      }
    }
    onSubmit({ task: parsed.data, materialChoices });
  };

  return (
    <Drawer
      open={open}
      onClose={pending ? () => undefined : onClose}
      title="编辑后通过"
      size={720}
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="primary" onClick={submit} loading={pending}>
            保存并通过
          </Button>
        </Flex>
      }
    >
      <Space orientation="vertical" size={16} style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          title="保存修改并确认通过"
          description="任务跳过自动过滤，直接进入已通过任务库。"
        />
        {unconfirmed.length > 0 ? (
          <Card title="需要确认的新物料" extra="保存前必须确认">
            <Space orientation="vertical" size={12} style={{ width: "100%" }}>
              {unconfirmed.map((item) => {
                const choice = choices[item.inputName] ?? { mode: "new" };
                return (
                  <Card key={item.inputName} size="small" title={item.inputName}>
                    <Radio.Group
                      value={choice.mode}
                      onChange={(event) => {
                        const mode = event.target.value as "existing" | "new";
                        setChoices({
                          ...choices,
                          [item.inputName]:
                            mode === "existing"
                              ? {
                                  mode,
                                  materialId: item.candidates[0]?.materialId,
                                }
                              : { mode, name: item.inputName },
                        });
                      }}
                      options={[
                        {
                          value: "existing",
                          label: "关联已有物料",
                          disabled: item.candidates.length === 0,
                        },
                        { value: "new", label: "确认为新物料" },
                      ]}
                    />
                    {choice.mode === "existing" ? (
                      item.candidates.length === 0 ? (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          没有候选，只能确认为新物料。
                        </Typography.Text>
                      ) : (
                        <Radio.Group
                          value={choice.materialId}
                          onChange={(event) =>
                            setChoices({
                              ...choices,
                              [item.inputName]: {
                                mode: "existing",
                                materialId: event.target.value as string,
                              },
                            })
                          }
                          style={{ width: "100%", marginTop: 8 }}
                        >
                          <Space orientation="vertical" size={4} style={{ width: "100%" }}>
                            {item.candidates.map((candidate) => (
                              <Radio key={candidate.materialId} value={candidate.materialId}>
                                {candidate.name}{" "}
                                <span className="mono" style={{ fontSize: 12, opacity: 0.6 }}>
                                  {formatScore(candidate.score)}
                                </span>
                              </Radio>
                            ))}
                          </Space>
                        </Radio.Group>
                      )
                    ) : (
                      <Input
                        value={choice.name ?? ""}
                        maxLength={120}
                        onChange={(event) =>
                          setChoices({
                            ...choices,
                            [item.inputName]: { mode: "new", name: event.target.value },
                          })
                        }
                        style={{ marginTop: 8 }}
                      />
                    )}
                  </Card>
                );
              })}
              <Button size="small" type="text" onClick={onClearUnconfirmed}>
                重新解析
              </Button>
            </Space>
          </Card>
        ) : null}

        <TaskEditor value={value} onChange={setValue} errors={errors} disabled={pending} />
        {error ? <Alert type="error" showIcon title={describeError(error)} /> : null}
      </Space>
    </Drawer>
  );
}

function ReviewDetail({ taskId }: { taskId: string }) {
  const router = useRouter();
  const { message, modal } = App.useApp();

  const [rejectOpen, setRejectOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<UnconfirmedMaterialDetail[]>([]);
  const [confirmTarget, setConfirmTarget] = useState<MaterialRef | null>(null);

  const taskState = useAsync(
    useCallback((signal: AbortSignal) => api.review.getTask(taskId, signal), [taskId]),
    [taskId],
  );
  const queueState = useAsync(
    useCallback((signal: AbortSignal) => api.review.listTasks({ limit: 100 }, signal), []),
    [],
  );

  const task = taskState.data;
  const queue: TaskSummary[] = queueState.data?.items ?? [];

  const categoryState = useAsync(
    useCallback(
      (signal: AbortSignal) => (task ? api.categories.get(task.categoryId, signal) : Promise.resolve(null)),
      [task?.categoryId],
    ),
    [task?.categoryId],
    { enabled: Boolean(task) },
  );
  const batchState = useAsync(
    useCallback(
      (signal: AbortSignal) => (task?.batchId ? api.batches.get(task.batchId, signal) : Promise.resolve(null)),
      [task?.batchId],
    ),
    [task?.batchId],
    { enabled: Boolean(task?.batchId) },
  );

  const decide = useMutation(async (input: Parameters<typeof api.review.decide>[1]) =>
    api.review.decide(taskId, input),
  );
  const confirmMaterial = useMutation(
    async (input: {
      refId: string;
      choice: { choice: "existing"; materialId: string } | { choice: "new"; name: string };
    }) =>
      api.review.confirmMaterial(taskId, input.refId, {
        revision: task?.revision ?? 1,
        ...input.choice,
      }),
  );
  const submitBatch = useMutation(async (batchId: string) => api.batches.submit(batchId));

  const currentIndex = useMemo(() => queue.findIndex((item) => item.id === taskId), [queue, taskId]);
  const nextTask = useMemo(() => {
    if (currentIndex < 0) return queue[0] ?? null;
    return queue[currentIndex + 1] ?? null;
  }, [queue, currentIndex]);

  const goNext = useCallback(
    (text: string) => {
      message.success(text);
      queueState.reload();
      if (nextTask) {
        router.push(`/review/${nextTask.id}`);
      } else {
        taskState.reload();
      }
    },
    [nextTask, router, message, queueState, taskState],
  );

  const approve = useCallback(async () => {
    if (!task) return;
    try {
      await decide.run({ revision: task.revision, action: "approve" });
      goNext("已通过，任务进入已通过任务库");
    } catch (error) {
      if (error instanceof ApiError && error.code === "UNCONFIRMED_MATERIALS") {
        message.error("还有待确认的新物料，请先在物料列表里确认，再通过");
      } else {
        message.error(describeError(error));
      }
    }
  }, [task, decide, goNext, message]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (rejectOpen || editOpen || confirmTarget) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "a" || event.key === "A") {
        event.preventDefault();
        void approve();
      } else if (event.key === "r" || event.key === "R") {
        event.preventDefault();
        setRejectOpen(true);
      } else if (event.key === "e" || event.key === "E") {
        event.preventDefault();
        setEditOpen(true);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [approve, rejectOpen, editOpen, confirmTarget]);

  if (taskState.loading && !task) return <PageLoading label="正在加载任务…" />;
  if (taskState.error) {
    const notFound = taskState.error instanceof ApiError && taskState.error.isNotFound;
    return (
      <PageStack>
        <PageHeader
          title="人工审核"
          backHref="/review"
          backLabel="返回审核队列"
          breadcrumb={[{ title: "人工审核", href: "/review" }, { title: "审核任务" }]}
        />
        {notFound ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="这条任务已不在审核队列，可能已经裁决或批次尚未开放审核。"
          >
            <Button href="/review">返回审核队列</Button>
          </Empty>
        ) : (
          <LoadError error={taskState.error} onRetry={taskState.reload} />
        )}
      </PageStack>
    );
  }
  if (!task) return null;

  const category = categoryState.data;
  const batch = batchState.data;
  const pendingMaterials = task.pendingMaterialCount > 0;
  const pendingRefs = task.materials.filter((ref) => ref.resolution === "pending");
  const decided = batch
    ? batch.progress.reviewApprovedCount + batch.progress.humanRejectedCount
    : 0;
  const totalReview = batch
    ? batch.progress.reviewApprovedCount + batch.progress.humanRejectedCount + batch.progress.pendingReviewCount
    : 0;

  const submitBlocked = !batch || batch.progress.pendingReviewCount > 0 || batch.status !== "reviewing";
  const submitTip = !batch
    ? "存量任务没有批次"
    : batch.progress.pendingReviewCount > 0
      ? `还有 ${batch.progress.pendingReviewCount} 条未审核`
      : "提交整批并触发规则更新";

  const confirmSubmitBatch = () => {
    if (!batch) return;
    if (submitBlocked) {
      message.warning(submitTip);
      return;
    }
    modal.confirm({
      title: "提交整批审核？",
      content: "提交将触发规则 Agent 更新否定规则；新版生效前分类保持锁定。",
      okText: "确认提交",
      cancelText: "取消",
      onOk: async () => {
        try {
          await submitBatch.run(batch.id);
          message.success("已提交整批，规则更新中");
          batchState.reload();
        } catch (error) {
          message.error(describeError(error));
        }
      },
    });
  };

  const decisionColumns: ColumnsType<DecisionLog> = [
    {
      title: "检查",
      dataIndex: "checkType",
      width: 140,
      render: (value: CheckType) => CHECK_TYPE_LABELS[value],
    },
    {
      title: "结论",
      dataIndex: "outcome",
      width: 100,
      render: (value: DecisionLog["outcome"]) => <Tag>{value}</Tag>,
    },
    {
      title: "耗时",
      dataIndex: "latencyMs",
      width: 90,
      align: "right",
      render: (value: number) => <span className="mono">{value} ms</span>,
    },
    {
      title: "证据",
      dataIndex: "evidence",
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {value}
        </Typography.Text>
      ),
    },
  ];

  return (
    <PageStack>
      <PageHeader
        title="审核任务"
        description={
          <>
            {category?.name ?? shortId(task.categoryId)} ·{" "}
            <span className="mono">{task.batchId ? shortId(task.batchId) : "存量任务"}</span>
            {batch ? (
              <>
                {" "}
                · 规则 <span className="mono">v{String(category?.activeRuleVersion ?? 0).padStart(2, "0")}</span>
              </>
            ) : null}
            {queue.length > 0 ? ` · 队列 ${queue.length} 条` : ""}
          </>
        }
        backHref="/review"
        backLabel="返回审核队列"
        breadcrumb={[{ title: "人工审核", href: "/review" }, { title: task.name }]}
        extra={
          <>
            {batch ? <Button href={`/batches/${batch.id}`}>查看批次</Button> : null}
            <Button onClick={taskState.reload} loading={taskState.loading}>
              刷新
            </Button>
          </>
        }
      />

      <Card size="small">
        <Flex justify="space-between" align="center" wrap gap={12}>
          <Space wrap size={12}>
            <Tag color="warning">{batch?.status === "updating_rules" ? "规则更新中" : "审核锁定"}</Tag>
            {batch ? (
              <>
                <span className="mono" style={{ fontSize: 14 }}>
                  {decided} / {totalReview}
                </span>
                <Progress
                  percent={totalReview === 0 ? 0 : Math.round((decided / totalReview) * 100)}
                  size="small"
                  style={{ width: 200 }}
                  showInfo={false}
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  待审 {batch.progress.pendingReviewCount} · 通过 {batch.progress.reviewApprovedCount} · 拒绝{" "}
                  {batch.progress.humanRejectedCount} · 通过率{" "}
                  {formatPercent(batch.progress.reviewApprovalRate)}
                </Typography.Text>
              </>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                存量任务不在批次审核进度内
              </Typography.Text>
            )}
          </Space>
          <Space>
            {nextTask ? (
              <Button href={`/review/${nextTask.id}`}>跳过 · 下一条</Button>
            ) : null}
            <Tooltip title={submitTip}>
              <Button type="primary" disabled={submitBlocked} onClick={confirmSubmitBatch}>
                提交整批
              </Button>
            </Tooltip>
          </Space>
        </Flex>
      </Card>

      <div className="split-grid">
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card
            title={task.name}
            extra={<TaskStatusTag status={task.status} />}
          >
            <Space orientation="vertical" size={8} style={{ width: "100%" }}>
              <Space wrap size={6}>
                <SourceTag source={task.source} />
                {task.missedCheck ? <Tag color="warning">漏杀标记</Tag> : null}
                {task.pendingMaterialCount > 0 ? (
                  <Tag color="warning">待确认 {task.pendingMaterialCount} 个物料</Tag>
                ) : null}
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  <span className="mono">
                    T-{shortId(task.id)} · 槽位 {task.batchSeq ?? "—"} · r{task.revision}
                  </span>
                </Typography.Text>
              </Space>
              <div>
                {task.steps.map((step) => (
                  <Flex
                    key={step.seq}
                    gap={12}
                    style={{
                      width: "100%",
                      borderBottom: "1px solid rgba(128,128,128,0.16)",
                      padding: "8px 0",
                    }}
                  >
                    <span className="mono" style={{ width: 24, color: "#1677ff", flex: "0 0 24px" }}>
                      {String(step.seq).padStart(2, "0")}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div>{step.text}</div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {step.materialRefIds
                          .map((refId) => task.materials.find((ref) => ref.refId === refId)?.inputName)
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </Typography.Text>
                    </div>
                  </Flex>
                ))}
              </div>
            </Space>
          </Card>

          <Card
            title="判定日志"
            extra={`末端过滤 · 判定版本 ${task.decisionLogs[0]?.judgeVersion ?? "—"}`}
            styles={{ body: { padding: 12 } }}
          >
            {task.decisionLogs.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有判定日志（存量导入任务不经过过滤管线）"
              />
            ) : (
              <Space orientation="vertical" size={12} style={{ width: "100%" }}>
                <Table<DecisionLog>
                  rowKey="id"
                  size="small"
                  columns={decisionColumns}
                  dataSource={task.decisionLogs}
                  pagination={false}
                />
                <Space orientation="vertical" size={8} style={{ width: "100%" }}>
                  {task.decisionLogs.map((log) => (
                    <DecisionLogCard key={log.id} log={log} defaultOpen={false} />
                  ))}
                </Space>
              </Space>
            )}
          </Card>
        </Space>

        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Card
            title="物料核对"
            extra={
              pendingMaterials ? (
                <Tag color="warning">待确认 {task.pendingMaterialCount}</Tag>
              ) : (
                <Tag color="success">已核对</Tag>
              )
            }
            styles={{ body: { padding: 12 } }}
          >
            <MaterialRefList
              refs={task.materials}
              canConfirm
              onConfirm={(ref) => setConfirmTarget(ref)}
            />
            {pendingRefs.length > 0 ? (
              <Space orientation="vertical" size={8} style={{ width: "100%", marginTop: 12 }}>
                {pendingRefs.map((ref) => {
                  const candidate = ref.candidates[0];
                  return (
                    <Alert
                      key={ref.refId}
                      type="warning"
                      showIcon
                      title={`疑似同物：${ref.inputName}`}
                      description={
                        candidate
                          ? `候选规范名「${candidate.name}」 · 相似度 ${formatScore(
                              candidate.score,
                            )} · 可用 ${candidate.availableQuantity}`
                          : "没有候选，只能确认为新物料。"
                      }
                      action={
                        <Button size="small" type="primary" onClick={() => setConfirmTarget(ref)}>
                          确认
                        </Button>
                      }
                    />
                  );
                })}
              </Space>
            ) : null}
          </Card>

          <Card title="本条裁决" extra="裁决保存后任务立即入库">
            <Space orientation="vertical" size={12} style={{ width: "100%" }}>
              {pendingMaterials ? (
                <Alert type="warning" showIcon title="还有待确认的新物料，先在上方物料核对里确认，否则无法通过。" />
              ) : null}
              <Space wrap>
                <Button
                  type="primary"
                  icon={<CheckOutlined />}
                  loading={decide.pending}
                  disabled={pendingMaterials}
                  onClick={() => void approve()}
                >
                  通过
                </Button>
                <Button icon={<EditOutlined />} disabled={decide.pending} onClick={() => setEditOpen(true)}>
                  编辑后通过
                </Button>
                <Button danger icon={<CloseOutlined />} disabled={decide.pending} onClick={() => setRejectOpen(true)}>
                  拒绝
                </Button>
              </Space>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                快捷键：<Tag className="mono">A</Tag> 通过 · <Tag className="mono">E</Tag> 编辑后通过 ·{" "}
                <Tag className="mono">R</Tag> 拒绝
              </Typography.Text>
              {nextTask ? (
                <Flex justify="space-between" align="center">
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    下一条：{nextTask.name}
                  </Typography.Text>
                  <Button size="small" href={`/review/${nextTask.id}`}>
                    跳过 <ArrowRightOutlined />
                  </Button>
                </Flex>
              ) : null}
            </Space>
          </Card>

          <Card title="复核上下文">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="分类">
                {category ? <Link href={`/categories/${category.id}`}>{category.name}</Link> : shortId(task.categoryId)}
              </Descriptions.Item>
              <Descriptions.Item label="批次">
                {task.batchId ? (
                  <Link href={`/batches/${task.batchId}`} className="mono">
                    {shortId(task.batchId)}
                  </Link>
                ) : (
                  "—"
                )}
              </Descriptions.Item>
              <Descriptions.Item label="本批待审">
                <span className="mono">{batch ? batch.progress.pendingReviewCount : "—"}</span>
              </Descriptions.Item>
              <Descriptions.Item label="本批通过率">
                <span className="mono">{batch ? formatPercent(batch.progress.reviewApprovalRate) : "—"}</span>
              </Descriptions.Item>
              <Descriptions.Item label="任务 ID">
                <span className="mono" style={{ fontSize: 12 }}>
                  {task.id}
                </span>
              </Descriptions.Item>
            </Descriptions>
          </Card>

          {queue.length === 0 && !queueState.loading ? (
            <Alert
              type="success"
              showIcon
              title="审核队列已清空"
              description={
                batch
                  ? "所有已开放批次的任务都裁决完了，可以去批次详情提交整批。"
                  : "所有已开放批次的任务都裁决完了。"
              }
              action={
                batch ? (
                  <Button size="small" href={`/batches/${batch.id}`}>
                    提交批次
                  </Button>
                ) : undefined
              }
            />
          ) : null}
        </Space>
      </div>

      <RejectModal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        pending={decide.pending}
        error={decide.error}
        onSubmit={(input) => {
          void decide
            .run({
              revision: task.revision,
              action: "reject",
              negativeReason: input.negativeReason,
              missedCheck: input.missedCheck,
            })
            .then(() => {
              setRejectOpen(false);
              goNext("已拒绝，原因已保存");
            })
            .catch((error: unknown) => message.error(describeError(error)));
        }}
      />

      <EditApproveDrawer
        open={editOpen}
        task={task}
        onClose={() => {
          setEditOpen(false);
          setUnconfirmed([]);
        }}
        pending={decide.pending}
        error={decide.error}
        unconfirmed={unconfirmed}
        onClearUnconfirmed={() => setUnconfirmed([])}
        onSubmit={(input) => {
          void decide
            .run({
              revision: task.revision,
              action: "edit_approve",
              task: input.task,
              materialChoices: input.materialChoices,
            })
            .then(() => {
              setEditOpen(false);
              setUnconfirmed([]);
              goNext("已编辑并通过");
            })
            .catch((error: unknown) => {
              if (error instanceof ApiError && error.code === "UNCONFIRMED_MATERIALS") {
                const details = error.details.materials;
                if (Array.isArray(details)) {
                  setUnconfirmed(details as UnconfirmedMaterialDetail[]);
                }
                message.error("需要确认新物料，在抽屉顶部选择已有物料或确认为新物料后再保存");
                return;
              }
              message.error(describeError(error));
            });
        }}
      />

      <MaterialConfirmDialog
        open={Boolean(confirmTarget)}
        refItem={confirmTarget}
        onClose={() => setConfirmTarget(null)}
        pending={confirmMaterial.pending}
        error={confirmMaterial.error}
        onSubmit={(choice) => {
          if (!confirmTarget) return;
          void confirmMaterial
            .run({ refId: confirmTarget.refId, choice })
            .then((updated) => {
              message.success(`物料「${confirmTarget.inputName}」已确认`);
              setConfirmTarget(null);
              taskState.setData(updated);
            })
            .catch((error: unknown) => {
              message.error(describeError(error));
              if (error instanceof ApiError && error.code === "STALE_REVISION") {
                taskState.reload();
              }
            });
        }}
      />
    </PageStack>
  );
}

export default function ReviewTaskPage() {
  const params = useParams<{ taskId: string }>();
  useDocumentTitle("审核任务");
  return (
    <RequireRole roles={["task_operations"]}>
      <ReviewDetail taskId={params.taskId} />
    </RequireRole>
  );
}

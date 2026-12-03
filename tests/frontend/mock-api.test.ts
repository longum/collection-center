/**
 * 前端 mock 数据层测试：按 docs/api-contract.md 校验端点行为。
 * 运行：pnpm exec tsx --test tests/frontend
 */
import assert from "node:assert/strict";
import test from "node:test";

import { api } from "../../src/lib/client/api";
import { ApiError } from "../../src/lib/client/errors";
import { setMockLatency } from "../../src/lib/client/mock/router";
import { getState, resetState } from "../../src/lib/client/mock/storage";
import type { TaskDetail } from "../../src/lib/client/types";

setMockLatency(0);

async function loginAs(username: "ops" | "buyer") {
  const password = username === "ops" ? "ops123456" : "buyer123456";
  return api.auth.login({ username, password });
}

async function expectError(promise: Promise<unknown>, status: number, code: string) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof ApiError, `期望 ApiError，实际 ${String(error)}`);
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    return error;
  }
  throw new Error(`期望 ${status} ${code}，但请求成功`);
}

function freshState() {
  return resetState();
}

test("登录：凭据错误 401，正确返回用户", async () => {
  freshState();
  await expectError(
    api.auth.login({ username: "ops", password: "wrong" }),
    401,
    "INVALID_CREDENTIALS",
  );
  const user = await loginAs("ops");
  assert.equal(user.role, "task_operations");
  const me = await api.auth.me();
  assert.equal(me.username, "ops");
});

test("权限：采购不能读分类，运营不能改物料", async () => {
  freshState();
  await loginAs("buyer");
  await expectError(api.categories.list(), 403, "FORBIDDEN");
  await expectError(api.batches.list(), 403, "FORBIDDEN");
  const materials = await api.materials.list();
  assert.ok(materials.items.length > 0);

  freshState();
  await loginAs("ops");
  await expectError(
    api.materials.create({ name: "测试物料" }),
    403,
    "FORBIDDEN",
  );
});

test("分类：列表筛选、游标分页与锁定", async () => {
  freshState();
  await loginAs("ops");
  const all = await api.categories.list({ limit: 100 });
  assert.equal(all.items.length, 7);

  const locked = all.items.filter((category) => category.activeBatchId !== null);
  assert.ok(locked.length >= 4, "应覆盖生成中/审核中/规则更新中/失败");

  const idle = await api.categories.list({ runState: "idle" });
  assert.ok(idle.items.every((category) => category.runState === "idle"));

  const firstPage = await api.categories.list({ limit: 2 });
  assert.equal(firstPage.items.length, 2);
  assert.ok(firstPage.nextCursor);
  const secondPage = await api.categories.list({ limit: 2, cursor: firstPage.nextCursor! });
  assert.equal(secondPage.items.length, 2);
  assert.notEqual(secondPage.items[0].id, firstPage.items[0].id);

  // 游标绑定筛选摘要：换筛选必须报 INVALID_CURSOR
  await expectError(
    api.categories.list({ limit: 2, cursor: firstPage.nextCursor!, runState: "idle" }),
    400,
    "INVALID_CURSOR",
  );

  const kitchen = all.items.find((category) => category.name === "住宅厨房")!;
  const retail = all.items.find((category) => category.name === "商超理货")!;

  // 运行中的分类冻结配置
  await expectError(
    api.categories.patch(retail.id, { revision: retail.revision, enabled: false }),
    409,
    "CATEGORY_LOCKED",
  );

  // 空闲分类可改，修订号递增
  const patched = await api.categories.patch(kitchen.id, {
    revision: kitchen.revision,
    sceneDescription: "更新后的场景描述",
  });
  assert.equal(patched.revision, kitchen.revision + 1);

  // 旧修订号重放被拒
  await expectError(
    api.categories.patch(kitchen.id, { revision: kitchen.revision, enabled: false }),
    409,
    "STALE_REVISION",
  );
});

test("分类：新建带空规则 v1，重名 409", async () => {
  freshState();
  await loginAs("ops");
  const created = await api.categories.create({
    name: "医疗耗材整理",
    sceneDescription: "手术室外的耗材整理",
  });
  assert.equal(created.activeRuleVersion, 1);
  assert.equal(created.runState, "idle");
  assert.equal(created.enabled, true);
  const rules = await api.categories.listRules(created.id);
  assert.equal(rules.items.length, 1);
  assert.deepEqual(rules.items[0].source, "manual");

  await expectError(api.categories.create({ name: "住宅厨房" }), 409, "NAME_CONFLICT");
});

test("规则版本：diff、手动新版本、回滚与冲突", async () => {
  freshState();
  await loginAs("ops");
  const categories = await api.categories.list({ limit: 100 });
  const kitchen = categories.items.find((category) => category.name === "住宅厨房")!;
  const versions = await api.categories.listRules(kitchen.id, { limit: 100 });
  assert.equal(versions.items.length, 4);
  const byVersion = new Map(versions.items.map((version) => [version.version, version]));

  const v2 = await api.categories.getRule(kitchen.id, byVersion.get(2)!.id);
  const v3 = await api.categories.getRule(kitchen.id, byVersion.get(3)!.id);
  const diff = await api.categories.diffRules(kitchen.id, v2.id, v3.id);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0].key, "k-avoid-knife");
  assert.equal(diff.changed.length, 1);
  assert.equal(diff.changed[0].key, "k-no-fridge-hold");
  assert.equal(diff.removed.length, 0);

  // 手动编辑产生新版本
  const active = await api.categories.getRule(kitchen.id, kitchen.activeRuleVersionId);
  const manual = await api.categories.createRuleVersion(kitchen.id, {
    expectedActiveVersionId: kitchen.activeRuleVersionId,
    content: [
      ...active.content,
      { prohibition: "不要生成需要双手同时托举的任务", reason: "双臂协同稳定性不足" },
    ],
  });
  assert.equal(manual.version, 5);
  assert.equal(manual.source, "manual");
  assert.equal(manual.content.length, active.content.length + 1);
  assert.ok(manual.content.at(-1)!.key.startsWith("r-"), "新条目由服务生成 key");

  // 活动版本变化后旧指针冲突
  await expectError(
    api.categories.createRuleVersion(kitchen.id, {
      expectedActiveVersionId: kitchen.activeRuleVersionId,
      content: [],
    }),
    409,
    "RULE_VERSION_CONFLICT",
  );

  // 回滚生成新版本号
  const rolled = await api.categories.rollbackRule(kitchen.id, v2.id, manual.id);
  assert.equal(rolled.version, 6);
  assert.equal(rolled.source, "rollback");
  assert.equal(rolled.restoredFromId, v2.id);
  assert.deepEqual(
    rolled.content.map((entry) => entry.key),
    v2.content.map((entry) => entry.key),
  );

  const refreshed = await api.categories.get(kitchen.id);
  assert.equal(refreshed.activeRuleVersion, 6);
});

test("规则版本：运行中的分类被锁定", async () => {
  freshState();
  await loginAs("ops");
  const categories = await api.categories.list({ limit: 100 });
  const retail = categories.items.find((category) => category.name === "商超理货")!;
  await expectError(
    api.categories.createRuleVersion(retail.id, {
      expectedActiveVersionId: retail.activeRuleVersionId,
      content: [],
    }),
    409,
    "CATEGORY_LOCKED",
  );
});

test("物料：搜索、采购视图统计与合并", async () => {
  freshState();
  await loginAs("buyer");
  const all = await api.materials.list({ limit: 100 });
  assert.ok(all.items.every((material) => material.mergedIntoId === null), "只列活跃物料");

  const cups = await api.materials.list({ q: "马克杯" });
  assert.ok(cups.items.some((material) => material.name === "陶瓷马克杯"));
  assert.ok(
    cups.items.every((material) =>
      [material.name, ...material.aliases].some((name) => name.includes("马克杯")),
    ),
  );

  const purchasing = await api.materials.list({ usedByApprovedOnly: true, limit: 100 });
  assert.ok(purchasing.items.length > 0);
  assert.ok(purchasing.items.every((material) => material.approvedTaskCount > 0));

  // 被拒任务带出的新物料不进采购清单
  const posMachine = all.items.find((material) => material.name === "点单机");
  assert.ok(posMachine, "被拒任务应带出新物料");
  assert.equal(posMachine!.approvedTaskCount, 0);
  assert.equal(posMachine!.purchaseStatus, "unpurchased");

  // 两个字的名称只接受精确匹配，否则待确认（不会自动新建）
  assert.ok(!all.items.some((material) => material.name === "菜刀"));

  const unpurchased = await api.materials.list({ purchaseStatus: "unpurchased", limit: 100 });
  assert.ok(unpurchased.items.every((material) => material.purchaseStatus === "unpurchased"));

  // 采购可编辑库存与状态；已采购零库存合法
  const target = all.items.find((material) => material.name === "价签")!;
  const patched = await api.materials.patch(target.id, {
    revision: target.revision,
    purchaseStatus: "purchased",
    availableQuantity: 0,
  });
  assert.equal(patched.purchaseStatus, "purchased");
  assert.equal(patched.availableQuantity, 0);

  // 名称空间冲突
  await expectError(
    api.materials.create({ name: "马克杯" }),
    409,
    "NAME_CONFLICT",
  );

  // 合并：任务引用跟随到目标
  const source = all.items.find((material) => material.name === "金属托盘")!;
  const mergeTarget = all.items.find((material) => material.name === "木质托盘")!;
  const merged = await api.materials.merge(source.id, {
    targetId: mergeTarget.id,
    sourceRevision: source.revision,
    targetRevision: mergeTarget.revision,
  });
  assert.equal(merged.sourceId, source.id);
  assert.ok(merged.affectedTaskCount >= 1);
  assert.ok(merged.target.aliases.includes("金属托盘"));

  const afterMerge = await api.materials.list({ limit: 100 });
  assert.ok(!afterMerge.items.some((material) => material.id === source.id));
  await expectError(
    api.materials.patch(source.id, { revision: source.revision, availableQuantity: 3 }),
    409,
    "MATERIAL_MERGED",
  );
});

test("批次：只允许空闲分类发起，失败可重试", async () => {
  freshState();
  await loginAs("ops");
  const categories = await api.categories.list({ limit: 100 });
  const kitchen = categories.items.find((category) => category.name === "住宅厨房")!;
  const retail = categories.items.find((category) => category.name === "商超理货")!;
  const office = categories.items.find((category) => category.name === "办公桌面整理")!;

  await expectError(
    api.batches.create({ categoryId: retail.id, count: 10 }),
    409,
    "CATEGORY_LOCKED",
  );
  await expectError(
    api.batches.create({ categoryId: office.id, count: 10 }),
    409,
    "CATEGORY_DISABLED",
  );
  await expectError(
    api.batches.create({ categoryId: kitchen.id, count: 0 }),
    422,
    "VALIDATION_ERROR",
  );

  const batch = await api.batches.create({ categoryId: kitchen.id, count: 6 });
  assert.equal(batch.status, "generating");
  assert.equal(batch.requestedCount, 6);
  const lockedCategory = await api.categories.get(kitchen.id);
  assert.equal(lockedCategory.runState, "generating");
  assert.equal(lockedCategory.activeBatchId, batch.id);

  // 推进 mock 生成直到开放审核
  const state = getState();
  const stored = state.batches.find((item) => item.id === batch.id)!;
  stored.sim.nextAtMs = 0;
  stored.sim.stepMs = 0;
  await api.mock.advance();
  const ready = await api.batches.get(batch.id);
  assert.equal(ready.status, "reviewing");
  assert.equal(ready.progress.generatedCount + ready.progress.invalidCount, 6);
  assert.equal(
    ready.progress.filteredCount,
    ready.progress.filterPassedCount + ready.progress.machineDiscardedCount,
  );
  assert.equal(
    ready.progress.filterPassedCount,
    ready.progress.pendingReviewCount +
      ready.progress.reviewApprovedCount +
      ready.progress.humanRejectedCount,
  );

  // 失败批次可重试
  const failed = state.batches.find((item) => item.status === "generation_failed")!;
  const retried = await api.batches.retry(failed.id);
  assert.equal(retried.status, "generating");
  assert.equal(retried.error, null);
  await expectError(api.batches.retry(batch.id), 409, "BATCH_STATE_CONFLICT");
});

test("审核：队列只含已开放批次，裁决三分支与物料确认", async () => {
  freshState();
  await loginAs("ops");
  const queue = await api.review.listTasks({ limit: 100 });
  assert.equal(queue.items.length, 6);
  const categories = await api.categories.list({ limit: 100 });
  const retail = categories.items.find((category) => category.name === "商超理货")!;
  const batchId = retail.activeBatchId!;

  const pending = queue.items.find((task) => task.name === "用无线扫码枪扫描商品条码")!;
  const detail = await api.review.getTask(pending.id);
  assert.equal(detail.pendingMaterialCount, 1);
  const ref = detail.materials.find((item) => item.resolution === "pending")!;

  // 待确认物料阻挡通过
  const blocked = await expectError(
    api.review.decide(pending.id, { revision: detail.revision, action: "approve" }),
    409,
    "UNCONFIRMED_MATERIALS",
  );
  assert.ok(Array.isArray(blocked.details.materials));

  // 确认成已有物料
  const materials = await api.materials.list({ q: "扫码枪" });
  const scanner = materials.items.find((material) => material.name === "扫码枪")!;
  const confirmed = await api.review.confirmMaterial(pending.id, ref.refId, {
    revision: detail.revision,
    choice: "existing",
    materialId: scanner.id,
  });
  assert.equal(confirmed.pendingMaterialCount, 0);
  assert.equal(
    confirmed.materials.find((item) => item.refId === ref.refId)!.resolution,
    "confirmed_existing",
  );

  // 旧修订号被拒
  await expectError(
    api.review.decide(pending.id, { revision: detail.revision, action: "approve" }),
    409,
    "STALE_REVISION",
  );

  const approved = await api.review.decide(pending.id, {
    revision: confirmed.revision,
    action: "approve",
  });
  assert.equal(approved.status, "approved");

  // 拒绝必须填原因
  const rejectTarget = queue.items.find((task) => task.name === "整理货架上的纸箱")!;
  const rejectDetail = await api.review.getTask(rejectTarget.id);
  await expectError(
    api.review.decide(rejectTarget.id, {
      revision: rejectDetail.revision,
      action: "reject",
      negativeReason: "   ",
    }),
    422,
    "VALIDATION_ERROR",
  );
  const rejected = await api.review.decide(rejectTarget.id, {
    revision: rejectDetail.revision,
    action: "reject",
    negativeReason: "与已有任务重复：把纸箱放到货架",
    missedCheck: "duplicate",
  });
  assert.equal(rejected.status, "human_rejected");
  assert.equal(rejected.missedCheck, "duplicate");

  // 编辑后通过：新增物料需要确认，否则整体拒绝
  const editTarget = queue.items.find((task) => task.name === "把促销立牌摆到货架端头")!;
  const editDetail = await api.review.getTask(editTarget.id);
  const editedInput = {
    name: "把促销立牌摆到货架端头",
    materials: ["促销立牌", "商品货架", "促销价签"],
    steps: [
      { text: "手臂抓取促销立牌", materialNames: ["促销立牌"] },
      { text: "手臂将促销立牌摆到商品货架端头", materialNames: ["促销立牌", "商品货架"] },
      { text: "手臂将促销价签贴到商品货架", materialNames: ["促销价签"] },
    ],
  };
  const unconfirmed = await expectError(
    api.review.decide(editTarget.id, {
      revision: editDetail.revision,
      action: "edit_approve",
      task: editedInput,
    }),
    409,
    "UNCONFIRMED_MATERIALS",
  );
  assert.equal((unconfirmed.details.materials as unknown[]).length, 1);
  const stillPending = await api.review.getTask(editTarget.id);
  assert.equal(stillPending.materials.length, 2, "被拒绝的编辑不应产生部分修改");

  const edited = await api.review.decide(editTarget.id, {
    revision: editDetail.revision,
    action: "edit_approve",
    task: editedInput,
    materialChoices: [{ inputName: "促销价签", choice: "new", name: "货架价签" }],
  });
  assert.equal(edited.status, "approved");
  assert.equal(edited.steps.length, 3);
  assert.ok(edited.materials.some((item) => item.resolution === "confirmed_new"));

  // 整批提交：还有未审项时明确阻止
  const beforeSubmit = await api.batches.get(batchId);
  assert.ok(beforeSubmit.progress.pendingReviewCount > 0);
  const incomplete = await expectError(
    api.batches.submit(batchId),
    409,
    "REVIEW_INCOMPLETE",
  );
  assert.equal(incomplete.details.pendingCount, beforeSubmit.progress.pendingReviewCount);
});

test("审核：整批审完提交后触发规则更新并解锁分类", async () => {
  freshState();
  await loginAs("ops");
  const categories = await api.categories.list({ limit: 100 });
  const retail = categories.items.find((category) => category.name === "商超理货")!;
  const batchId = retail.activeBatchId!;

  const queue = await api.review.listTasks({ batchId, limit: 100 });
  for (const item of queue.items) {
    const detail = await api.review.getTask(item.id);
    for (const ref of detail.materials.filter((entry) => entry.resolution === "pending")) {
      await api.review.confirmMaterial(detail.id, ref.refId, {
        revision: detail.revision,
        choice: "new",
        name: `${ref.inputName}（确认）`,
      });
    }
    const latest = await api.review.getTask(item.id);
    await api.review.decide(latest.id, {
      revision: latest.revision,
      action: "approve",
    });
  }

  const submitted = await api.batches.submit(batchId);
  assert.equal(submitted.status, "updating_rules");
  const locked = await api.categories.get(retail.id);
  assert.equal(locked.runState, "updating_rules");

  // 规则更新到点后发布新版本并解锁
  const state = getState();
  const stored = state.batches.find((item) => item.id === batchId)!;
  stored.sim.rulesReadyAtMs = 0;
  await api.mock.advance();

  const completed = await api.batches.get(batchId);
  assert.equal(completed.status, "completed");
  assert.ok(completed.resultingRuleVersionId);
  const unlocked = await api.categories.get(retail.id);
  assert.equal(unlocked.runState, "idle");
  assert.equal(unlocked.activeBatchId, null);

  const versions = await api.categories.listRules(retail.id, { limit: 100 });
  const newest = versions.items[0];
  assert.equal(newest.source, "agent");
  assert.equal(newest.sourceBatchId, batchId);
  const newVersion = await api.categories.getRule(retail.id, newest.id);
  assert.ok(newVersion.content.length >= 3, "新规则应包含本批拒绝沉淀的条目");
});

test("审计：抽样无重复、标注冲突与误杀恢复", async () => {
  freshState();
  await loginAs("ops");
  const before = await api.audit.list({ label: "pending", limit: 100 });
  const pendingBefore = before.items.length;

  const sampled = await api.audit.createSamples({ count: 2, checkType: "duplicate" });
  assert.equal(sampled.requestedCount, 2);
  assert.equal(sampled.actualCount, 2);
  const after = await api.audit.list({ label: "pending", limit: 100 });
  assert.equal(after.items.length, pendingBefore + 2);
  const taskIds = new Set(after.items.map((item) => item.taskId));
  assert.equal(taskIds.size, after.items.length, "同一任务只能抽样一次");

  // 再次抽样：已抽过的任务不会重复
  const again = await api.audit.createSamples({ count: 5, checkType: "duplicate" });
  assert.ok(again.actualCount < 5, "可抽样的机器舍弃任务有限");
  const sampledTwice = new Set([...sampled.items, ...again.items].map((item) => item.taskId));
  assert.equal(
    sampledTwice.size,
    sampled.items.length + again.items.length,
    "同一任务只能抽样一次",
  );

  const sample = await api.audit.get(sampled.items[0].id);
  assert.equal(sample.decision.outcome, "matched");
  assert.ok(sample.task.discardCheck);

  const labeled = await api.audit.label(sample.id, {
    label: "correct_discard",
    note: "判定依据充分",
  });
  assert.equal(labeled.label, "correct_discard");
  await expectError(
    api.audit.label(sample.id, { label: "false_positive" }),
    409,
    "AUDIT_ALREADY_LABELED",
  );

  // 已标注为舍弃正确的样本不能恢复
  await expectError(
    api.audit.restoreTask(sample.taskId, { revision: 1, confirmFalsePositive: true }),
    409,
    "AUDIT_NOT_FALSE_POSITIVE",
  );

  // 误杀恢复：直接进入已通过库，保留原命中类型
  const other = await api.audit.get(sampled.items[1].id);
  await api.audit.label(other.id, { label: "false_positive", note: "对象不同" });
  const restored = await api.audit.restoreTask(other.taskId, {
    revision: other.task.revision,
    confirmFalsePositive: true,
    note: "确认误杀",
  });
  assert.equal(restored.status, "approved");
  assert.equal(restored.discardCheck, other.task.discardCheck);
  const inLibrary = await api.tasks.get("approved", other.taskId);
  assert.equal(inLibrary.id, other.taskId);
  const auditAfter = await api.audit.get(other.id);
  assert.ok(auditAfter.restoredAt);

  // 没有审计记录的任务也能原子恢复（前提是没有待确认物料）
  const discarded = await api.tasks.list("machine-discarded", { limit: 100 });
  const unsampled = discarded.items.find(
    (task) =>
      task.pendingMaterialCount === 0 &&
      !after.items.some((sample2) => sample2.taskId === task.id) &&
      !again.items.some((sample2) => sample2.taskId === task.id),
  );
  if (unsampled) {
    const restoredDirect = await api.audit.restoreTask(unsampled.id, {
      revision: unsampled.revision,
      confirmFalsePositive: true,
      note: "直接恢复",
    });
    assert.equal(restoredDirect.status, "approved");
    const created = await api.audit.list({ label: "false_positive", limit: 100 });
    assert.ok(created.items.some((item) => item.taskId === unsampled.id));
  }
});

test("任务库：三类归宿、筛选与越权筛选 422", async () => {
  freshState();
  await loginAs("ops");
  const approved = await api.tasks.list("approved", { limit: 100 });
  assert.ok(approved.items.every((task) => task.status === "approved"));
  const rejected = await api.tasks.list("human-rejected", { limit: 100 });
  assert.ok(rejected.items.every((task) => task.status === "human_rejected"));
  const discarded = await api.tasks.list("machine-discarded", { limit: 100 });
  assert.ok(discarded.items.every((task) => task.status === "machine_discarded"));

  await expectError(
    api.tasks.list("approved", { negativeReason: "重复" }),
    422,
    "VALIDATION_ERROR",
  );
  await expectError(
    api.tasks.list("approved", { checkType: "duplicate" }),
    422,
    "VALIDATION_ERROR",
  );

  const byReason = await api.tasks.list("human-rejected", { negativeReason: "刀具" });
  assert.ok(byReason.items.length >= 1);
  assert.ok(byReason.items.every((task) => task.negativeReason!.includes("刀具")));

  const byCheck = await api.tasks.list("machine-discarded", { checkType: "negative_reason" });
  assert.ok(byCheck.items.every((task) => task.discardCheck === "negative_reason"));

  const audited = await api.tasks.list("machine-discarded", {
    q: "把陶瓷马克杯放入抽屉收纳盒",
  });
  assert.equal(audited.items.length, 1);
  const detail = (await api.tasks.get("machine-discarded", audited.items[0].id)) as TaskDetail;
  assert.ok(detail.decisionLogs.some((log) => log.outcome === "matched"));
  assert.ok(detail.audit);

  // 归宿不符返回 404
  await expectError(api.tasks.get("approved", detail.id), 404, "NOT_FOUND");
});

test("导出：NDJSON 完整、含 schemaVersion 与舍弃依据", async () => {
  freshState();
  await loginAs("ops");
  const result = await api.tasks.export("machine-discarded", { limit: 100 });
  assert.match(result.filename, /^tasks-machine-discarded-\d{4}-\d{2}-\d{2}\.ndjson$/);
  const text = await result.blob.text();
  assert.ok(text.endsWith("\n"));
  const lines = text.slice(0, -1).split("\n");
  assert.equal(lines.length, result.rowCount);
  for (const line of lines) {
    const row = JSON.parse(line);
    assert.equal(row.schemaVersion, 1);
    assert.equal(row.status, "machine_discarded");
    assert.ok(row.discardDecision, "机器舍弃行带原始判定");
    assert.ok(Array.isArray(row.materials));
    assert.ok(Array.isArray(row.steps));
  }

  const empty = await api.tasks.export("approved", { q: "不存在的任务名" });
  assert.equal(empty.rowCount, 0);
  assert.equal((await empty.blob.text()).length, 0);

  const evaluation = await api.audit.exportEvaluation();
  assert.match(evaluation.filename, /^evaluation-\d{4}-\d{2}-\d{2}\.ndjson$/);
  const evalText = await evaluation.blob.text();
  const evalRows = evalText.slice(0, -1).split("\n").map((line) => JSON.parse(line));
  assert.ok(evalRows.length >= 3);
  assert.ok(evalRows.every((row) => row.schemaVersion === 1 && row.snapshot));
});

test("幂等键：同键同请求重放，异体 409", async () => {
  freshState();
  await loginAs("ops");
  const key = "11111111-1111-4111-8111-111111111111";
  const first = await api.categories.create({ name: "幂等测试分类" }, { idempotencyKey: key });
  const replay = await api.categories.create({ name: "幂等测试分类" }, { idempotencyKey: key });
  assert.equal(replay.id, first.id);
  await expectError(
    api.categories.create({ name: "另一个名字" }, { idempotencyKey: key }),
    409,
    "IDEMPOTENCY_KEY_REUSED",
  );
});

test("故障注入：500、429 与导出中断", async () => {
  freshState();
  await loginAs("ops");
  await api.mock.setFaults({ serverError: true });
  await expectError(api.categories.list(), 500, "INTERNAL_ERROR");
  await api.mock.setFaults({ serverError: false, rateLimited: true });
  const limited = await expectError(api.categories.list(), 429, "RATE_LIMITED");
  assert.equal(limited.retryAfterSeconds, 5);
  await api.mock.setFaults({ rateLimited: false, exportInterrupt: true });
  await expectError(api.tasks.export("approved"), 200, "EXPORT_INTERRUPTED");
  await api.mock.setFaults({ exportInterrupt: false });
  const ok = await api.tasks.export("approved");
  assert.ok(ok.rowCount > 0);
});

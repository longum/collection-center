import assert from "node:assert/strict";
import test from "node:test";
import {
  createBatchSchema,
  normalizeName,
  reviewDecisionSchema,
  taskInputSchema,
} from "../../src/lib/contracts";
import {
  contentHash,
  fixtureVector,
  vectorValue,
} from "../../src/lib/server/embedding";
import { compareRules } from "../../src/lib/server/categories";

test("拒绝原因与结构化步骤校验", () => {
  assert(
    !reviewDecisionSchema.safeParse({
      action: "reject",
      revision: 1,
      negativeReason: "  ",
    }).success,
  );
  assert(
    !createBatchSchema.safeParse({
      categoryId: "10000000-0000-4000-8000-000000000001",
      count: 4,
      createdBy: "fake",
    }).success,
  );
  const task = {
    name: "整理杯具",
    materials: ["杯具"],
    steps: [{ text: "手臂抓取杯具", materialNames: ["杯具"] }],
  };
  assert(taskInputSchema.safeParse(task).success);
  assert(
    !taskInputSchema.safeParse({
      ...task,
      steps: [{ text: "手臂抓取杯具", materialNames: ["未知"] }],
    }).success,
  );
  assert(
    !taskInputSchema.safeParse({
      ...task,
      steps: [{ text: "手臂用左臂夹爪抓取杯具", materialNames: ["杯具"] }],
    }).success,
  );
});
test("向量与内容摘要确定性", () => {
  const text = "手臂抓取工具";
  assert.deepEqual(fixtureVector(text), fixtureVector(text));
  assert.equal(JSON.parse(vectorValue(fixtureVector(text))).length, 1024);
  assert.throws(() => vectorValue(Array(1024).fill(0)));
  assert.throws(() => vectorValue([Infinity, ...Array(1023).fill(1)]));
  assert.equal(
    contentHash({ name: "  测试  任务", steps: [{ text }] }),
    contentHash({ name: "测试 任务", steps: [{ text: text + "  " }] }),
  );
  assert.equal(normalizeName("　Ａ  字"), "a 字");
});
test("规则差异按稳定 key 匹配", () => {
  const a = { key: "a", reason: "原因", prohibition: "禁令" };
  const b = { ...a, key: "b" };
  const c = { ...a, key: "c" };
  assert.deepEqual(compareRules([a, b], [{ ...a, reason: "更新" }, c]), {
    added: [c],
    removed: [b],
    changed: [{ key: "a", before: a, after: { ...a, reason: "更新" } }],
  });
});

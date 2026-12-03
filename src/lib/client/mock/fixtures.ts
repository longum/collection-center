/**
 * Mock 演示数据：覆盖空闲 / 生成中 / 审核中 / 规则更新中 / 失败 / 停用的分类，
 * 三种任务归宿、待确认物料、多版本规则与 diff、审计样本。
 * 全部 ID 由种子生成，重复构建结果一致。
 */
import type {
  AuditSummary,
  Category,
  CategoryRunState,
  CheckType,
  DecisionTarget,
  Material,
  PurchaseStatus,
  RuleEntry,
  RuleVersion,
  RuleVersionSource,
  TaskInput,
  TaskSource,
  TaskStatus,
} from "../types";
import {
  DEFAULT_FAULTS,
  MOCK_SCHEMA_VERSION,
  isoAt,
  type MockBatch,
  type MockState,
  type MockTask,
  type SlotKind,
} from "./core";
import { buildDecisionLogs, type DecisionSpec } from "./decisions";
import {
  GENERATION_MODEL_VERSION,
  RULE_AGENT_MODEL_VERSION,
  RULE_AGENT_PROMPT_VERSION,
  registerSeedKey,
} from "./generator";
import { stableId } from "./ids";
import { createMaterial, mergeMaterials } from "./materials";
import { createTask } from "./tasks";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface SeedTask {
  key: string;
  categoryKey: string;
  batchKey: string | null;
  seq: number | null;
  name: string;
  materials: string[];
  steps: [string, string[]][];
  status: TaskStatus;
  source: TaskSource;
  createdAt: number;
  negativeReason?: string;
  missedCheck?: CheckType;
  discardCheck?: CheckType;
  duplicateOf?: string;
  negativeOf?: string;
}

export function buildSeedState(referenceMs: number = Date.now()): MockState {
  const at = (agoMs: number) => isoAt(referenceMs - agoMs);

  const state: MockState = {
    schema: MOCK_SCHEMA_VERSION,
    seededAt: isoAt(referenceMs),
    users: [
      {
        id: stableId("user:ops"),
        username: "ops",
        password: "ops123456",
        role: "task_operations",
        enabled: true,
      },
      {
        id: stableId("user:buyer"),
        username: "buyer",
        password: "buyer123456",
        role: "material_purchasing",
        enabled: true,
      },
    ],
    session: null,
    categories: [],
    ruleVersions: [],
    materials: [],
    tasks: [],
    batches: [],
    audits: [],
    evaluations: [],
    faults: { ...DEFAULT_FAULTS },
    loginFailures: [],
  };

  const OPS_ID = state.users[0].id;

  /* ------------------------------ 物料 ------------------------------ */

  const materialSeeds: [string, string[], PurchaseStatus, number][] = [
    ["陶瓷马克杯", ["马克杯", "咖啡杯"], "purchased", 24],
    ["玻璃水杯", ["玻璃杯"], "purchased", 18],
    ["不锈钢保温杯", ["保温杯"], "purchased", 6],
    ["陶瓷碗", ["饭碗"], "purchased", 30],
    ["木质托盘", [], "purchased", 8],
    ["抽屉收纳盒", [], "purchased", 12],
    ["厨房海绵", ["百洁布"], "purchased", 40],
    ["洗洁精瓶", [], "purchased", 15],
    ["保鲜盒", ["密封保鲜盒"], "purchased", 20],
    ["冰箱", ["电冰箱"], "purchased", 3],
    ["微波炉", [], "purchased", 2],
    ["咖啡机", [], "purchased", 1],
    ["扫码枪", ["条码扫描枪"], "purchased", 4],
    ["纸箱", ["瓦楞纸箱"], "purchased", 50],
    ["商品货架", ["货架"], "purchased", 5],
    ["价签", ["价格标签"], "unpurchased", 0],
    ["促销立牌", [], "unpurchased", 0],
    ["实验室烧杯", ["烧杯"], "purchased", 40],
    ["锥形瓶", [], "purchased", 25],
    ["试管架", [], "purchased", 12],
    ["移液枪", ["移液器"], "purchased", 6],
    ["试剂瓶", ["棕色试剂瓶"], "purchased", 30],
    ["废液桶", [], "unpurchased", 0],
    ["记号笔", ["实验室记号笔"], "purchased", 10],
    ["金属托盘", [], "purchased", 7],
    ["菜单夹", [], "purchased", 5],
    ["餐巾纸盒", [], "purchased", 9],
    ["餐具收纳篮", [], "purchased", 4],
    ["冷链保温箱", [], "purchased", 2],
    ["冰袋", [], "purchased", 60],
    ["键盘", [], "purchased", 10],
    ["鼠标", [], "purchased", 10],
    ["鼠标垫", [], "purchased", 6],
    ["显示器", [], "purchased", 4],
    ["文件夹", [], "purchased", 20],
    ["文件架", [], "purchased", 3],
    ["便利贴", [], "purchased", 30],
    ["笔筒", [], "purchased", 8],
    ["订书机", [], "purchased", 5],
    ["羽毛球", [], "purchased", 24],
    ["乒乓球", [], "purchased", 30],
  ];

  const materialByName = new Map<string, Material>();
  materialSeeds.forEach(([name, aliases, status, quantity], index) => {
    const material = createMaterial(state, name, {
      id: stableId(`material:${name}`),
      aliases,
      purchaseStatus: status,
      availableQuantity: quantity,
      createdAt: at(40 * DAY - index * MINUTE),
    });
    materialByName.set(name, material);
  });

  // 一个已合并的重复物料：任务引用会跟随到目标
  const duplicateMaterial = createMaterial(state, "瓷马克杯", {
    id: stableId("material:瓷马克杯"),
    purchaseStatus: "unpurchased",
    createdAt: at(39 * DAY),
  });
  mergeMaterials(state, duplicateMaterial.id, materialByName.get("陶瓷马克杯")!.id);

  const materialIds = (names: string[]) =>
    names
      .map((name) => materialByName.get(name)?.id)
      .filter((id): id is string => Boolean(id));

  /* ------------------------------ 分类 ------------------------------ */

  interface CategorySeed {
    key: string;
    name: string;
    enabled: boolean;
    runState: CategoryRunState;
    sceneDescription: string;
    positiveGuidance: string;
    examples: TaskInput[];
    materialNames: string[];
    createdAt: number;
  }

  const categorySeeds: CategorySeed[] = [
    {
      key: "kitchen",
      name: "住宅厨房",
      enabled: true,
      runState: "idle",
      sceneDescription:
        "家庭厨房的日常备餐与整理：台面、抽屉、水槽、冰箱周围。物料以餐具、收纳盒、清洁用品和小型电器为主。",
      positiveGuidance:
        "优先覆盖取放餐具、收纳归位、台面清洁三类动作；步骤保持 2–4 步，必须包含双臂协同或单臂稳定抓取。",
      examples: [
        {
          name: "把杯子放进抽屉",
          materials: ["陶瓷马克杯", "抽屉收纳盒"],
          steps: [
            { text: "手臂抓取陶瓷马克杯", materialNames: ["陶瓷马克杯"] },
            { text: "手臂将陶瓷马克杯放进抽屉收纳盒", materialNames: ["陶瓷马克杯", "抽屉收纳盒"] },
          ],
        },
        {
          name: "用海绵擦拭台面",
          materials: ["厨房海绵"],
          steps: [
            { text: "手臂抓取厨房海绵", materialNames: ["厨房海绵"] },
            { text: "手臂用厨房海绵擦拭台面", materialNames: ["厨房海绵"] },
          ],
        },
      ],
      materialNames: [
        "陶瓷马克杯",
        "玻璃水杯",
        "不锈钢保温杯",
        "陶瓷碗",
        "木质托盘",
        "抽屉收纳盒",
        "厨房海绵",
        "洗洁精瓶",
        "保鲜盒",
        "冰箱",
        "微波炉",
        "咖啡机",
      ],
      createdAt: 30 * DAY,
    },
    {
      key: "retail",
      name: "商超理货",
      enabled: true,
      runState: "reviewing",
      sceneDescription:
        "超市与便利店的货架作业：上架、补货、盘点整理。物料以纸箱、货架、扫码设备和促销物料为主。",
      positiveGuidance:
        "聚焦货架层板上的摆放与补货动作；避免需要登高、搬运重物或修改价签文字的任务。",
      examples: [
        {
          name: "把纸箱放到货架",
          materials: ["纸箱", "商品货架"],
          steps: [
            { text: "手臂抓取纸箱", materialNames: ["纸箱"] },
            { text: "手臂将纸箱放到商品货架", materialNames: ["纸箱", "商品货架"] },
          ],
        },
      ],
      materialNames: ["扫码枪", "纸箱", "商品货架", "价签", "促销立牌"],
      createdAt: 20 * DAY,
    },
    {
      key: "lab",
      name: "实验室器材整理",
      enabled: true,
      runState: "generating",
      sceneDescription:
        "实验室的器材整理与清洗准备：烧杯、锥形瓶、试管架、试剂瓶的取放与归位。难度不得过高。",
      positiveGuidance:
        "只做器材的取放、归位、标记与清洗准备；不涉及试剂调配、加热与精确移液。",
      examples: [
        {
          name: "把烧杯放到试管架",
          materials: ["实验室烧杯", "试管架"],
          steps: [
            { text: "手臂抓取实验室烧杯", materialNames: ["实验室烧杯"] },
            { text: "手臂将实验室烧杯放到试管架", materialNames: ["实验室烧杯", "试管架"] },
          ],
        },
      ],
      materialNames: [
        "实验室烧杯",
        "锥形瓶",
        "试管架",
        "移液枪",
        "试剂瓶",
        "废液桶",
        "记号笔",
        "金属托盘",
      ],
      createdAt: 18 * DAY,
    },
    {
      key: "restaurant",
      name: "餐厅前厅服务",
      enabled: true,
      runState: "updating_rules",
      sceneDescription:
        "餐厅前厅的桌面服务与备餐台整理：菜单、餐巾纸、餐具篮的摆放与回收。",
      positiveGuidance: "覆盖摆台、补充耗材、回收整理三类动作；不涉及与顾客交流和液体端送。",
      examples: [
        {
          name: "把菜单夹放到餐桌",
          materials: ["菜单夹"],
          steps: [
            { text: "手臂抓取菜单夹", materialNames: ["菜单夹"] },
            { text: "手臂将菜单夹放到餐桌", materialNames: ["菜单夹"] },
          ],
        },
      ],
      materialNames: ["菜单夹", "餐巾纸盒", "餐具收纳篮"],
      createdAt: 17 * DAY,
    },
    {
      key: "office",
      name: "办公桌面整理",
      enabled: false,
      runState: "idle",
      sceneDescription: "办公桌面的整理：键盘、鼠标、文件夹、便利贴等文具的取放与归位。",
      positiveGuidance: "以桌面归位和文件整理为主，步骤不超过 3 步。",
      examples: [
        {
          name: "把键盘放回桌面",
          materials: ["键盘"],
          steps: [
            { text: "手臂抓取键盘", materialNames: ["键盘"] },
            { text: "手臂将键盘放回桌面", materialNames: ["键盘"] },
          ],
        },
      ],
      materialNames: [
        "键盘",
        "鼠标",
        "鼠标垫",
        "显示器",
        "文件夹",
        "文件架",
        "便利贴",
        "笔筒",
        "订书机",
      ],
      createdAt: 25 * DAY,
    },
    {
      key: "coldchain",
      name: "冷链仓储分拣",
      enabled: true,
      runState: "generating",
      sceneDescription: "冷链仓的分拣与装箱：冰袋、保温箱、托盘之间的搬运与码放。",
      positiveGuidance: "聚焦装箱、码放、托盘转运；不涉及撕拉胶带与开启密封包装。",
      examples: [
        {
          name: "把冰袋放入保温箱",
          materials: ["冰袋", "冷链保温箱"],
          steps: [
            { text: "手臂抓取冰袋", materialNames: ["冰袋"] },
            { text: "手臂将冰袋放入冷链保温箱", materialNames: ["冰袋", "冷链保温箱"] },
          ],
        },
      ],
      materialNames: ["冷链保温箱", "冰袋", "金属托盘"],
      createdAt: 15 * DAY,
    },
    {
      key: "sports",
      name: "体育器材整理",
      enabled: true,
      runState: "updating_rules",
      sceneDescription: "体育器材的整理与收纳：羽毛球、乒乓球及其收纳容器的取放。",
      positiveGuidance: "只做器材取放与收纳；不涉及投掷、挥拍等需要全身协调的动作。",
      examples: [
        {
          name: "把羽毛球放到球筒",
          materials: ["羽毛球", "球筒"],
          steps: [
            { text: "手臂抓取羽毛球", materialNames: ["羽毛球"] },
            { text: "手臂将羽毛球放到球筒", materialNames: ["羽毛球", "球筒"] },
          ],
        },
      ],
      materialNames: ["羽毛球", "乒乓球"],
      createdAt: 14 * DAY,
    },
  ];

  const categoryByKey = new Map<string, Category>();
  for (const seed of categorySeeds) {
    const id = stableId(`category:${seed.key}`);
    registerSeedKey(id, seed.key);
    const created: Category = {
      id,
      name: seed.name,
      enabled: seed.enabled,
      sceneDescription: seed.sceneDescription,
      positiveGuidance: seed.positiveGuidance,
      examples: seed.examples,
      materialIds: materialIds(seed.materialNames),
      revision: 1,
      activeRuleVersionId: "",
      activeRuleVersion: 0,
      activeBatchId: null,
      runState: seed.runState,
      createdAt: at(seed.createdAt),
      updatedAt: at(seed.createdAt),
    };
    state.categories.push(created);
    categoryByKey.set(seed.key, created);
  }

  /* ------------------------------ 规则版本 ------------------------------ */

  const addRule = (
    categoryKey: string,
    version: number,
    source: RuleVersionSource,
    content: RuleEntry[],
    options: {
      parentId?: string | null;
      restoredFromId?: string | null;
      sourceBatchId?: string | null;
      createdBy?: string | null;
      modelVersion?: string | null;
      promptVersion?: string | null;
      createdAt: string;
      active?: boolean;
    },
  ): RuleVersion => {
    const category = categoryByKey.get(categoryKey)!;
    const created: RuleVersion = {
      id: stableId(`rule:${categoryKey}:${version}`),
      categoryId: category.id,
      version,
      source,
      parentId: options.parentId ?? null,
      restoredFromId: options.restoredFromId ?? null,
      sourceBatchId: options.sourceBatchId ?? null,
      createdBy: options.createdBy ?? null,
      modelVersion: options.modelVersion ?? null,
      promptVersion: options.promptVersion ?? null,
      createdAt: options.createdAt,
      isActive: options.active ?? false,
      content,
    };
    state.ruleVersions.push(created);
    if (created.isActive) {
      category.activeRuleVersionId = created.id;
      category.activeRuleVersion = created.version;
    }
    return created;
  };

  const kitchenV1 = addRule("kitchen", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(30 * DAY),
  });

  const kitchenV2Content: RuleEntry[] = [
    {
      key: "k-avoid-liquid",
      prohibition: "不要生成需要倾倒液体或控制液体流量的任务",
      reason: "夹爪无法稳定控制液体，采集成功率极低",
    },
    {
      key: "k-avoid-stove",
      prohibition: "不要生成涉及明火、灶台点火或锅具颠勺的任务",
      reason: "存在安全风险，且夹爪无法操作灶台旋钮",
    },
    {
      key: "k-no-fridge-hold",
      prohibition: "不要生成需要长时间保持冰箱门开启的任务",
      reason: "步骤冗长且与真实作业习惯不符",
    },
  ];
  const kitchenV2 = addRule("kitchen", 2, "agent", kitchenV2Content, {
    parentId: kitchenV1.id,
    sourceBatchId: stableId("batch:kitchen-1"),
    modelVersion: RULE_AGENT_MODEL_VERSION,
    promptVersion: RULE_AGENT_PROMPT_VERSION,
    createdAt: at(8 * DAY - 4 * MINUTE),
  });

  const kitchenV3Content: RuleEntry[] = [
    kitchenV2Content[0],
    kitchenV2Content[1],
    {
      key: "k-no-fridge-hold",
      prohibition: "不要生成需要长时间保持冰箱门开启的任务",
      reason: "步骤冗长、耗时超过采集窗口，且与真实作业习惯不符",
    },
    {
      key: "k-avoid-knife",
      prohibition: "不要生成切配类任务（切菜、削皮）",
      reason: "刀具操作超出夹爪能力范围",
    },
  ];
  const kitchenV3 = addRule("kitchen", 3, "manual", kitchenV3Content, {
    parentId: kitchenV2.id,
    createdBy: OPS_ID,
    createdAt: at(6 * DAY),
  });

  addRule(
    "kitchen",
    4,
    "rollback",
    kitchenV2Content.map((entry) => ({ ...entry })),
    {
      parentId: kitchenV3.id,
      restoredFromId: kitchenV2.id,
      createdBy: OPS_ID,
      createdAt: at(5 * DAY),
      active: true,
    },
  );

  const retailV1 = addRule("retail", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(20 * DAY),
  });
  const retailV2 = addRule(
    "retail",
    2,
    "manual",
    [
      {
        key: "r-no-price-change",
        prohibition: "不要生成修改价签或更换促销信息类任务",
        reason: "价签文字操作需要精细指尖动作，夹爪无法完成",
      },
      {
        key: "r-no-ladder",
        prohibition: "不要生成需要登高或使用梯子的上架任务",
        reason: "机器人无法本体移动或登高",
      },
      {
        key: "r-no-heavy",
        prohibition: "不要生成搬运整箱饮料等超过 5kg 的任务",
        reason: "负载超出夹爪额定范围",
      },
    ],
    { parentId: retailV1.id, createdBy: OPS_ID, createdAt: at(10 * DAY), active: true },
  );

  const labV1 = addRule("lab", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(18 * DAY),
  });
  const labV2 = addRule(
    "lab",
    2,
    "manual",
    [
      {
        key: "l-no-pipette",
        prohibition: "不要生成需要精确移液体积的实验操作",
        reason: "移液精度无法保证，实验结果不可用",
      },
      {
        key: "l-no-chemical-mix",
        prohibition: "不要生成试剂调配、混合加热类任务",
        reason: "存在化学品安全风险",
      },
      {
        key: "l-no-glass-force",
        prohibition: "不要生成需要用力插入或拔出错配玻璃器皿的任务",
        reason: "易碎品受力不均会破损",
      },
    ],
    { parentId: labV1.id, createdBy: OPS_ID, createdAt: at(9 * DAY), active: true },
  );

  const restaurantV1 = addRule("restaurant", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(17 * DAY),
  });
  const restaurantV2 = addRule(
    "restaurant",
    2,
    "manual",
    [
      {
        key: "f-no-hot-liquid",
        prohibition: "不要生成端送热汤、热饮类任务",
        reason: "液体晃动与高温存在安全风险",
      },
      {
        key: "f-no-customer-talk",
        prohibition: "不要生成需要与顾客交流、点单确认的任务",
        reason: "超出机械臂能力范围",
      },
    ],
    { parentId: restaurantV1.id, createdBy: OPS_ID, createdAt: at(8 * DAY), active: true },
  );

  const officeV1 = addRule("office", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(25 * DAY),
  });
  const officeV2 = addRule("office", 2, "agent", [], {
    parentId: officeV1.id,
    sourceBatchId: stableId("batch:office-1"),
    modelVersion: RULE_AGENT_MODEL_VERSION,
    promptVersion: RULE_AGENT_PROMPT_VERSION,
    createdAt: at(11 * DAY - 2 * MINUTE),
    active: true,
  });

  const coldchainV1 = addRule("coldchain", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(15 * DAY),
  });
  const coldchainV2 = addRule(
    "coldchain",
    2,
    "manual",
    [
      {
        key: "c-no-tape",
        prohibition: "不要生成需要撕拉保温箱密封胶带的任务",
        reason: "胶带粘性强，夹爪无法稳定撕拉",
      },
    ],
    { parentId: coldchainV1.id, createdBy: OPS_ID, createdAt: at(7 * DAY), active: true },
  );

  const sportsV1 = addRule("sports", 1, "manual", [], {
    createdBy: OPS_ID,
    createdAt: at(14 * DAY),
  });
  const sportsV2 = addRule(
    "sports",
    2,
    "manual",
    [
      {
        key: "s-no-throwing",
        prohibition: "不要生成投掷、挥拍击球类任务",
        reason: "需要全身协调与本体移动，机械臂无法完成",
      },
    ],
    { parentId: sportsV1.id, createdBy: OPS_ID, createdAt: at(6 * DAY), active: true },
  );

  /* ------------------------------ 批次 ------------------------------ */

  interface BatchSeed {
    key: string;
    categoryKey: string;
    status: MockBatch["status"];
    ruleVersionId: string;
    resultingRuleVersionId?: string;
    requestedCount: number;
    createdAt: string;
    startedAt: string;
    reviewReadyAt?: string;
    submittedAt?: string;
    completedAt?: string;
    error?: MockBatch["error"];
    revealed: number;
    failMode?: MockBatch["sim"]["failMode"];
    failAtSeq?: number | null;
    rulesReadyAtMs?: number | null;
  }

  const batchSeeds: BatchSeed[] = [
    {
      key: "kitchen-1",
      categoryKey: "kitchen",
      status: "completed",
      ruleVersionId: kitchenV1.id,
      resultingRuleVersionId: kitchenV2.id,
      requestedCount: 14,
      createdAt: at(9 * DAY),
      startedAt: at(9 * DAY - 30_000),
      reviewReadyAt: at(9 * DAY - 8 * MINUTE),
      submittedAt: at(8 * DAY),
      completedAt: at(8 * DAY - 4 * MINUTE),
      revealed: 14,
    },
    {
      key: "retail-1",
      categoryKey: "retail",
      status: "reviewing",
      ruleVersionId: retailV2.id,
      requestedCount: 10,
      createdAt: at(3 * DAY),
      startedAt: at(3 * DAY - 20_000),
      reviewReadyAt: at(3 * DAY - 6 * MINUTE),
      revealed: 10,
    },
    {
      key: "lab-1",
      categoryKey: "lab",
      status: "generating",
      ruleVersionId: labV2.id,
      requestedCount: 12,
      createdAt: at(20 * MINUTE),
      startedAt: at(20 * MINUTE - 15_000),
      revealed: 3,
      rulesReadyAtMs: null,
    },
    {
      key: "restaurant-1",
      categoryKey: "restaurant",
      status: "updating_rules",
      ruleVersionId: restaurantV2.id,
      requestedCount: 8,
      createdAt: at(2 * DAY),
      startedAt: at(2 * DAY - 20_000),
      reviewReadyAt: at(2 * DAY - 5 * MINUTE),
      submittedAt: at(30 * MINUTE),
      revealed: 8,
      rulesReadyAtMs: referenceMs + 20_000,
    },
    {
      key: "coldchain-1",
      categoryKey: "coldchain",
      status: "generation_failed",
      ruleVersionId: coldchainV2.id,
      requestedCount: 8,
      createdAt: at(4 * HOUR),
      startedAt: at(4 * HOUR - 15_000),
      revealed: 3,
      error: { code: "MODEL_UNAVAILABLE", failedItemSeq: 4, retryable: true },
      failMode: "generation",
      failAtSeq: 4,
    },
    {
      key: "sports-1",
      categoryKey: "sports",
      status: "rules_failed",
      ruleVersionId: sportsV2.id,
      requestedCount: 4,
      createdAt: at(2 * DAY),
      startedAt: at(2 * DAY - 20_000),
      reviewReadyAt: at(2 * DAY - 4 * MINUTE),
      submittedAt: at(5 * HOUR),
      revealed: 4,
      error: { code: "RULE_AGENT_FAILED", failedItemSeq: null, retryable: true },
      failMode: "rules",
      rulesReadyAtMs: referenceMs - HOUR,
    },
    {
      key: "office-1",
      categoryKey: "office",
      status: "completed",
      ruleVersionId: officeV1.id,
      resultingRuleVersionId: officeV2.id,
      requestedCount: 4,
      createdAt: at(12 * DAY),
      startedAt: at(12 * DAY - 20_000),
      reviewReadyAt: at(12 * DAY - 5 * MINUTE),
      submittedAt: at(11 * DAY),
      completedAt: at(11 * DAY - 2 * MINUTE),
      revealed: 4,
    },
  ];

  const batchByKey = new Map<string, MockBatch>();
  for (const seed of batchSeeds) {
    const category = categoryByKey.get(seed.categoryKey)!;
    const created: MockBatch = {
      id: stableId(`batch:${seed.key}`),
      categoryId: category.id,
      createdBy: OPS_ID,
      status: seed.status,
      ruleVersionId: seed.ruleVersionId,
      resultingRuleVersionId: seed.resultingRuleVersionId ?? null,
      requestedCount: seed.requestedCount,
      createdAt: seed.createdAt,
      startedAt: seed.startedAt,
      reviewReadyAt: seed.reviewReadyAt ?? null,
      submittedAt: seed.submittedAt ?? null,
      submittedBy: seed.submittedAt ? OPS_ID : null,
      completedAt: seed.completedAt ?? null,
      updatedAt: seed.completedAt ?? seed.submittedAt ?? seed.reviewReadyAt ?? seed.startedAt,
      progress: {
        generatedCount: 0,
        invalidCount: 0,
        filteredCount: 0,
        filterPassedCount: 0,
        machineDiscardedCount: 0,
        pendingReviewCount: 0,
        reviewApprovedCount: 0,
        humanRejectedCount: 0,
        restoredCount: 0,
        reviewApprovalRate: null,
      },
      error: seed.error ?? null,
      sim: {
        total: seed.requestedCount,
        revealed: seed.revealed,
        nextAtMs: referenceMs + 2_000,
        stepMs: 700,
        groupSize: 1,
        failMode: seed.failMode ?? null,
        failAtSeq: seed.failAtSeq ?? null,
        rulesReadyAtMs: seed.rulesReadyAtMs ?? null,
        slots: [],
      },
    };
    state.batches.push(created);
    batchByKey.set(seed.key, created);
    if (seed.status !== "completed") {
      category.activeBatchId = created.id;
      category.runState =
        seed.status === "reviewing"
          ? "reviewing"
          : seed.status === "updating_rules" || seed.status === "rules_failed"
            ? "updating_rules"
            : "generating";
    }
  }

  /* ------------------------------ 任务 ------------------------------ */

  const taskSeeds: SeedTask[] = [
    // —— 住宅厨房（已完成批次 kitchen-1）——
    {
      key: "k1",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 1,
      name: "把杯子放进抽屉",
      materials: ["陶瓷马克杯", "抽屉收纳盒"],
      steps: [
        ["手臂抓取陶瓷马克杯", ["陶瓷马克杯"]],
        ["手臂将陶瓷马克杯放进抽屉收纳盒", ["陶瓷马克杯", "抽屉收纳盒"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 9 * DAY - 2 * MINUTE,
    },
    {
      key: "k2",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 2,
      name: "把碗放进抽屉",
      materials: ["陶瓷碗", "抽屉收纳盒"],
      steps: [
        ["手臂抓取陶瓷碗", ["陶瓷碗"]],
        ["手臂将陶瓷碗放进抽屉收纳盒", ["陶瓷碗", "抽屉收纳盒"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 9 * DAY - 3 * MINUTE,
    },
    {
      key: "k3",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 3,
      name: "用海绵擦拭台面",
      materials: ["厨房海绵"],
      steps: [
        ["手臂抓取厨房海绵", ["厨房海绵"]],
        ["手臂用厨房海绵擦拭台面", ["厨房海绵"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 9 * DAY - 4 * MINUTE,
    },
    {
      key: "k4",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 4,
      name: "把保鲜盒放进冰箱",
      materials: ["保鲜盒", "冰箱"],
      steps: [
        ["手臂抓取保鲜盒", ["保鲜盒"]],
        ["手臂拉开冰箱门", ["冰箱"]],
        ["手臂将保鲜盒放进冰箱", ["保鲜盒", "冰箱"]],
        ["手臂关上冰箱门", ["冰箱"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 9 * DAY - 5 * MINUTE,
    },
    {
      key: "k5",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 5,
      name: "切苹果",
      materials: ["苹果", "菜刀"],
      steps: [
        ["手臂抓取苹果", ["苹果"]],
        ["手臂用菜刀切开苹果", ["苹果", "菜刀"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 9 * DAY - 6 * MINUTE,
      negativeReason: "刀具操作超出夹爪能力范围，且存在安全风险",
    },
    {
      key: "k6",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 6,
      name: "把杯子放进抽屉",
      materials: ["陶瓷马克杯", "抽屉收纳盒"],
      steps: [
        ["手臂抓取陶瓷马克杯", ["陶瓷马克杯"]],
        ["手臂将陶瓷马克杯放进抽屉收纳盒", ["陶瓷马克杯", "抽屉收纳盒"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 9 * DAY - 7 * MINUTE,
      negativeReason: "与已有任务重复：把杯子放进抽屉已在库中",
      missedCheck: "duplicate",
    },
    {
      key: "k7",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 7,
      name: "端送热汤",
      materials: ["汤碗"],
      steps: [
        ["手臂抓取汤碗", ["汤碗"]],
        ["手臂将汤碗端到餐桌", ["汤碗"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 9 * DAY - 8 * MINUTE,
      negativeReason: "液体晃动与高温存在安全风险",
    },
    {
      key: "k8",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 8,
      name: "把陶瓷马克杯放入抽屉收纳盒",
      materials: ["陶瓷马克杯", "抽屉收纳盒"],
      steps: [
        ["手臂拿起陶瓷马克杯", ["陶瓷马克杯"]],
        ["手臂将陶瓷马克杯放入抽屉收纳盒", ["陶瓷马克杯", "抽屉收纳盒"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 9 * DAY - 9 * MINUTE,
      discardCheck: "duplicate",
      duplicateOf: "k1",
    },
    {
      key: "k9",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 9,
      name: "端送热咖啡",
      materials: ["咖啡杯"],
      steps: [
        ["手臂抓取咖啡杯", ["咖啡杯"]],
        ["手臂将咖啡杯端到餐桌", ["咖啡杯"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 9 * DAY - 10 * MINUTE,
      discardCheck: "negative_reason",
      negativeOf: "k7",
    },
    {
      key: "k10",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 10,
      name: "把碗放入抽屉收纳盒",
      materials: ["陶瓷碗", "抽屉收纳盒"],
      steps: [
        ["手臂拿起陶瓷碗", ["陶瓷碗"]],
        ["手臂将陶瓷碗放入抽屉收纳盒", ["陶瓷碗", "抽屉收纳盒"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 9 * DAY - 11 * MINUTE,
      discardCheck: "duplicate",
      duplicateOf: "k2",
    },
    {
      key: "k11",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 11,
      name: "切土豆",
      materials: ["土豆", "菜刀"],
      steps: [
        ["手臂抓取土豆", ["土豆"]],
        ["手臂用菜刀切开土豆", ["土豆", "菜刀"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 9 * DAY - 12 * MINUTE,
      discardCheck: "negative_reason",
      negativeOf: "k5",
    },
    {
      key: "k12",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 12,
      name: "用厨房海绵擦洗砧板",
      materials: ["厨房海绵", "砧板"],
      steps: [
        ["手臂抓取厨房海绵", ["厨房海绵"]],
        ["手臂用厨房海绵擦洗砧板", ["厨房海绵", "砧板"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 9 * DAY - 13 * MINUTE,
      discardCheck: "duplicate",
      duplicateOf: "k3",
    },
    {
      key: "k13",
      categoryKey: "kitchen",
      batchKey: "kitchen-1",
      seq: 13,
      name: "削苹果皮",
      materials: ["苹果", "削皮刀"],
      steps: [
        ["手臂抓取苹果", ["苹果"]],
        ["手臂用削皮刀削去苹果皮", ["苹果", "削皮刀"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 9 * DAY - 14 * MINUTE,
      discardCheck: "negative_reason",
      negativeOf: "k5",
    },

    // —— 商超理货（审核中批次 retail-1）——
    {
      key: "r1",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 1,
      name: "把纸箱放到货架",
      materials: ["纸箱", "商品货架"],
      steps: [
        ["手臂抓取纸箱", ["纸箱"]],
        ["手臂将纸箱放到商品货架", ["纸箱", "商品货架"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 3 * DAY - 2 * MINUTE,
    },
    {
      key: "r2",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 2,
      name: "把扫码枪放回充电座",
      materials: ["扫码枪"],
      steps: [
        ["手臂抓取扫码枪", ["扫码枪"]],
        ["手臂将扫码枪放回充电座", ["扫码枪"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 3 * DAY - 3 * MINUTE,
    },
    {
      key: "r3",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 3,
      name: "更换促销立牌",
      materials: ["促销立牌"],
      steps: [
        ["手臂抓取促销立牌", ["促销立牌"]],
        ["手臂将促销立牌更换到货架端头", ["促销立牌"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 3 * DAY - 4 * MINUTE,
      negativeReason: "需要精细的文字操作，夹爪无法完成",
    },
    {
      key: "r4",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 4,
      name: "修改促销立牌文字",
      materials: ["促销立牌"],
      steps: [
        ["手臂抓取促销立牌", ["促销立牌"]],
        ["手臂修改促销立牌上的文字", ["促销立牌"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 3 * DAY - 5 * MINUTE,
      discardCheck: "negative_reason",
      negativeOf: "r3",
    },
    {
      key: "r5",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 5,
      name: "把促销立牌摆到货架端头",
      materials: ["促销立牌", "商品货架"],
      steps: [
        ["手臂抓取促销立牌", ["促销立牌"]],
        ["手臂将促销立牌摆到商品货架端头", ["促销立牌", "商品货架"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * DAY - 6 * MINUTE,
    },
    {
      key: "r6",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 6,
      name: "用无线扫码枪扫描商品条码",
      materials: ["无线扫码枪"],
      steps: [
        ["手臂抓取无线扫码枪", ["无线扫码枪"]],
        ["手臂用无线扫码枪扫描商品条码", ["无线扫码枪"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * DAY - 7 * MINUTE,
    },
    {
      key: "r7",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 7,
      name: "把分拣筐放到货架",
      materials: ["分拣筐", "商品货架"],
      steps: [
        ["手臂抓取分拣筐", ["分拣筐"]],
        ["手臂将分拣筐放到商品货架", ["分拣筐", "商品货架"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * DAY - 8 * MINUTE,
    },
    {
      key: "r8",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 8,
      name: "整理货架上的纸箱",
      materials: ["纸箱"],
      steps: [
        ["手臂抓取纸箱", ["纸箱"]],
        ["手臂将纸箱摆正到货架层板", ["纸箱"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * DAY - 9 * MINUTE,
    },
    {
      key: "r9",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 9,
      name: "把退货商品放入退货箱",
      materials: ["退货商品", "退货箱"],
      steps: [
        ["手臂抓取退货商品", ["退货商品"]],
        ["手臂将退货商品放入退货箱", ["退货商品", "退货箱"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * DAY - 10 * MINUTE,
    },
    {
      key: "r10",
      categoryKey: "retail",
      batchKey: "retail-1",
      seq: 10,
      name: "给货架补货",
      materials: ["纸箱", "商品货架"],
      steps: [
        ["手臂抓取纸箱", ["纸箱"]],
        ["手臂从纸箱中取出商品", ["纸箱"]],
        ["手臂将商品摆放到商品货架", ["商品货架"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * DAY - 11 * MINUTE,
    },

    // —— 实验室（生成中批次 lab-1，已揭示 3 个槽位）——
    {
      key: "l1",
      categoryKey: "lab",
      batchKey: "lab-1",
      seq: 1,
      name: "把实验室烧杯放到试管架",
      materials: ["实验室烧杯", "试管架"],
      steps: [
        ["手臂抓取实验室烧杯", ["实验室烧杯"]],
        ["手臂将实验室烧杯放到试管架", ["实验室烧杯", "试管架"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 18 * MINUTE,
    },
    {
      key: "l2",
      categoryKey: "lab",
      batchKey: "lab-1",
      seq: 2,
      name: "用记号笔标记试剂瓶",
      materials: ["记号笔", "试剂瓶"],
      steps: [
        ["手臂抓取记号笔", ["记号笔"]],
        ["手臂用记号笔标记试剂瓶", ["记号笔", "试剂瓶"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 17 * MINUTE,
    },
    {
      key: "l3",
      categoryKey: "lab",
      batchKey: "lab-1",
      seq: 3,
      name: "把实验室烧杯放入试管架",
      materials: ["实验室烧杯", "试管架"],
      steps: [
        ["手臂拿起实验室烧杯", ["实验室烧杯"]],
        ["手臂将实验室烧杯放入试管架", ["实验室烧杯", "试管架"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 16 * MINUTE,
      discardCheck: "duplicate",
      duplicateOf: "i5",
    },

    // —— 餐厅前厅（规则更新中批次 restaurant-1）——
    {
      key: "f1",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 1,
      name: "把菜单夹放到餐桌",
      materials: ["菜单夹"],
      steps: [
        ["手臂抓取菜单夹", ["菜单夹"]],
        ["手臂将菜单夹放到餐桌", ["菜单夹"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 2 * MINUTE,
    },
    {
      key: "f2",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 2,
      name: "补充餐巾纸盒",
      materials: ["餐巾纸盒"],
      steps: [
        ["手臂抓取餐巾纸盒", ["餐巾纸盒"]],
        ["手臂将餐巾纸盒放到餐桌", ["餐巾纸盒"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 3 * MINUTE,
    },
    {
      key: "f3",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 3,
      name: "把餐具收纳篮摆到备餐台",
      materials: ["餐具收纳篮"],
      steps: [
        ["手臂抓取餐具收纳篮", ["餐具收纳篮"]],
        ["手臂将餐具收纳篮摆到备餐台", ["餐具收纳篮"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 4 * MINUTE,
    },
    {
      key: "f4",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 4,
      name: "把用过的餐巾纸盒收到回收台",
      materials: ["餐巾纸盒"],
      steps: [
        ["手臂抓取餐巾纸盒", ["餐巾纸盒"]],
        ["手臂将餐巾纸盒放到回收台", ["餐巾纸盒"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 5 * MINUTE,
    },
    {
      key: "f5",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 5,
      name: "把菜单夹收回整理架",
      materials: ["菜单夹"],
      steps: [
        ["手臂抓取菜单夹", ["菜单夹"]],
        ["手臂将菜单夹放到整理架", ["菜单夹"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 6 * MINUTE,
    },
    {
      key: "f6",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 6,
      name: "为顾客点单",
      materials: ["点单机"],
      steps: [
        ["手臂抓取点单机", ["点单机"]],
        ["手臂操作点单机确认订单", ["点单机"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 2 * DAY - 7 * MINUTE,
      negativeReason: "需要与顾客语言交流，超出机械臂能力范围",
    },
    {
      key: "f7",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 7,
      name: "端送热咖啡",
      materials: ["咖啡杯"],
      steps: [
        ["手臂抓取咖啡杯", ["咖啡杯"]],
        ["手臂将咖啡杯端到餐桌", ["咖啡杯"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 2 * DAY - 8 * MINUTE,
      negativeReason: "液体晃动与高温存在安全风险",
    },
    {
      key: "f8",
      categoryKey: "restaurant",
      batchKey: "restaurant-1",
      seq: 8,
      name: "把汤碗端到餐桌",
      materials: ["汤碗"],
      steps: [
        ["手臂抓取汤碗", ["汤碗"]],
        ["手臂将汤碗端到餐桌", ["汤碗"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 2 * DAY - 9 * MINUTE,
      negativeReason: "命中已有否定原因：液体晃动与高温存在安全风险",
      missedCheck: "negative_reason",
    },

    // —— 冷链（生成失败批次 coldchain-1）——
    {
      key: "c1",
      categoryKey: "coldchain",
      batchKey: "coldchain-1",
      seq: 1,
      name: "把冰袋放入冷链保温箱",
      materials: ["冰袋", "冷链保温箱"],
      steps: [
        ["手臂抓取冰袋", ["冰袋"]],
        ["手臂将冰袋放入冷链保温箱", ["冰袋", "冷链保温箱"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * HOUR,
    },
    {
      key: "c2",
      categoryKey: "coldchain",
      batchKey: "coldchain-1",
      seq: 2,
      name: "把冷链保温箱放到金属托盘",
      materials: ["冷链保温箱", "金属托盘"],
      steps: [
        ["手臂抓取冷链保温箱", ["冷链保温箱"]],
        ["手臂将冷链保温箱放到金属托盘", ["冷链保温箱", "金属托盘"]],
      ],
      status: "pending_review",
      source: "generated",
      createdAt: 3 * HOUR - MINUTE,
    },
    {
      key: "c3",
      categoryKey: "coldchain",
      batchKey: "coldchain-1",
      seq: 3,
      name: "把冰袋放进冷链保温箱",
      materials: ["冰袋", "冷链保温箱"],
      steps: [
        ["手臂拿起冰袋", ["冰袋"]],
        ["手臂将冰袋放进冷链保温箱", ["冰袋", "冷链保温箱"]],
      ],
      status: "machine_discarded",
      source: "generated",
      createdAt: 3 * HOUR - 2 * MINUTE,
      discardCheck: "duplicate",
      duplicateOf: "i8",
    },

    // —— 体育（规则失败批次 sports-1）——
    {
      key: "s1",
      categoryKey: "sports",
      batchKey: "sports-1",
      seq: 1,
      name: "把羽毛球放到球筒",
      materials: ["羽毛球", "球筒"],
      steps: [
        ["手臂抓取羽毛球", ["羽毛球"]],
        ["手臂将羽毛球放到球筒", ["羽毛球", "球筒"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 2 * MINUTE,
    },
    {
      key: "s2",
      categoryKey: "sports",
      batchKey: "sports-1",
      seq: 2,
      name: "把乒乓球放入球盒",
      materials: ["乒乓球", "球盒"],
      steps: [
        ["手臂抓取乒乓球", ["乒乓球"]],
        ["手臂将乒乓球放入球盒", ["乒乓球", "球盒"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 2 * DAY - 3 * MINUTE,
    },
    {
      key: "s3",
      categoryKey: "sports",
      batchKey: "sports-1",
      seq: 3,
      name: "发羽毛球",
      materials: ["羽毛球"],
      steps: [
        ["手臂抓取羽毛球", ["羽毛球"]],
        ["手臂将羽毛球抛出", ["羽毛球"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 2 * DAY - 4 * MINUTE,
      negativeReason: "需要全身协调与本体移动，机械臂无法完成",
    },
    {
      key: "s4",
      categoryKey: "sports",
      batchKey: "sports-1",
      seq: 4,
      name: "挥拍击球",
      materials: ["羽毛球拍"],
      steps: [
        ["手臂抓取羽毛球拍", ["羽毛球拍"]],
        ["手臂挥动羽毛球拍击球", ["羽毛球拍"]],
      ],
      status: "human_rejected",
      source: "generated",
      createdAt: 2 * DAY - 5 * MINUTE,
      negativeReason: "需要全身协调与本体移动，机械臂无法完成",
    },

    // —— 办公（已完成批次 office-1）——
    {
      key: "o1",
      categoryKey: "office",
      batchKey: "office-1",
      seq: 1,
      name: "把键盘放回桌面",
      materials: ["键盘"],
      steps: [
        ["手臂抓取键盘", ["键盘"]],
        ["手臂将键盘放回桌面", ["键盘"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 12 * DAY - 2 * MINUTE,
    },
    {
      key: "o2",
      categoryKey: "office",
      batchKey: "office-1",
      seq: 2,
      name: "把鼠标放到鼠标垫",
      materials: ["鼠标", "鼠标垫"],
      steps: [
        ["手臂抓取鼠标", ["鼠标"]],
        ["手臂将鼠标放到鼠标垫", ["鼠标", "鼠标垫"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 12 * DAY - 3 * MINUTE,
    },
    {
      key: "o3",
      categoryKey: "office",
      batchKey: "office-1",
      seq: 3,
      name: "把文件夹插入文件架",
      materials: ["文件夹", "文件架"],
      steps: [
        ["手臂抓取文件夹", ["文件夹"]],
        ["手臂将文件夹插入文件架", ["文件夹", "文件架"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 12 * DAY - 4 * MINUTE,
    },
    {
      key: "o4",
      categoryKey: "office",
      batchKey: "office-1",
      seq: 4,
      name: "把便利贴贴到显示器边框",
      materials: ["便利贴", "显示器"],
      steps: [
        ["手臂抓取便利贴", ["便利贴"]],
        ["手臂将便利贴贴到显示器边框", ["便利贴", "显示器"]],
      ],
      status: "approved",
      source: "generated",
      createdAt: 12 * DAY - 5 * MINUTE,
    },

    // —— 存量导入 ——
    {
      key: "i1",
      categoryKey: "kitchen",
      batchKey: null,
      seq: null,
      name: "把杯子放到沥水架",
      materials: ["陶瓷马克杯", "沥水架"],
      steps: [
        ["手臂抓取陶瓷马克杯", ["陶瓷马克杯"]],
        ["手臂将陶瓷马克杯放到沥水架", ["陶瓷马克杯", "沥水架"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 45 * DAY,
    },
    {
      key: "i2",
      categoryKey: "kitchen",
      batchKey: null,
      seq: null,
      name: "把碗放到沥水架",
      materials: ["陶瓷碗", "沥水架"],
      steps: [
        ["手臂抓取陶瓷碗", ["陶瓷碗"]],
        ["手臂将陶瓷碗放到沥水架", ["陶瓷碗", "沥水架"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 45 * DAY,
    },
    {
      key: "i3",
      categoryKey: "retail",
      batchKey: null,
      seq: null,
      name: "把商品摆放到货架",
      materials: ["商品货架"],
      steps: [
        ["手臂抓取商品", []],
        ["手臂将商品摆放到商品货架", ["商品货架"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 44 * DAY,
    },
    {
      key: "i4",
      categoryKey: "retail",
      batchKey: null,
      seq: null,
      name: "用扫码枪扫描商品条码",
      materials: ["扫码枪"],
      steps: [
        ["手臂抓取扫码枪", ["扫码枪"]],
        ["手臂用扫码枪扫描商品条码", ["扫码枪"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 44 * DAY,
    },
    {
      key: "i5",
      categoryKey: "lab",
      batchKey: null,
      seq: null,
      name: "把烧杯放到试管架",
      materials: ["实验室烧杯", "试管架"],
      steps: [
        ["手臂抓取实验室烧杯", ["实验室烧杯"]],
        ["手臂将实验室烧杯放到试管架", ["实验室烧杯", "试管架"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 43 * DAY,
    },
    {
      key: "i6",
      categoryKey: "lab",
      batchKey: null,
      seq: null,
      name: "把锥形瓶放入清洗槽",
      materials: ["锥形瓶"],
      steps: [
        ["手臂抓取锥形瓶", ["锥形瓶"]],
        ["手臂将锥形瓶放入清洗槽", ["锥形瓶"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 43 * DAY,
    },
    {
      key: "i7",
      categoryKey: "restaurant",
      batchKey: null,
      seq: null,
      name: "把餐巾纸盒放到餐桌",
      materials: ["餐巾纸盒"],
      steps: [
        ["手臂抓取餐巾纸盒", ["餐巾纸盒"]],
        ["手臂将餐巾纸盒放到餐桌", ["餐巾纸盒"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 42 * DAY,
    },
    {
      key: "i8",
      categoryKey: "coldchain",
      batchKey: null,
      seq: null,
      name: "把冰袋放入保温箱",
      materials: ["冰袋", "冷链保温箱"],
      steps: [
        ["手臂抓取冰袋", ["冰袋"]],
        ["手臂将冰袋放入冷链保温箱", ["冰袋", "冷链保温箱"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 42 * DAY,
    },
    {
      key: "i9",
      categoryKey: "office",
      batchKey: null,
      seq: null,
      name: "把订书机放回抽屉",
      materials: ["订书机"],
      steps: [
        ["手臂抓取订书机", ["订书机"]],
        ["手臂将订书机放回抽屉", ["订书机"]],
      ],
      status: "approved",
      source: "imported",
      createdAt: 41 * DAY,
    },
  ];

  const taskByKey = new Map<string, MockTask>();
  for (const seed of taskSeeds) {
    const category = categoryByKey.get(seed.categoryKey)!;
    const batch = seed.batchKey ? batchByKey.get(seed.batchKey)! : null;
    const created = createTask(state, {
      id: stableId(`task:${seed.key}`),
      categoryId: category.id,
      batchId: batch?.id ?? null,
      batchSeq: seed.seq,
      ruleVersionId: batch?.ruleVersionId ?? null,
      generationModelVersion: batch ? GENERATION_MODEL_VERSION : null,
      name: seed.name,
      materials: seed.materials,
      steps: seed.steps.map(([text, materialNames]) => ({ text, materialNames })),
      status: seed.status,
      source: seed.source,
      createdAt: at(seed.createdAt),
      negativeReason: seed.negativeReason ?? null,
      missedCheck: seed.missedCheck ?? null,
      discardCheck: seed.discardCheck ?? null,
    });
    taskByKey.set(seed.key, created);
    if (batch && seed.seq != null) {
      const kind: SlotKind =
        seed.status === "machine_discarded"
          ? seed.discardCheck === "duplicate"
            ? "dup"
            : "neg"
          : "review";
      batch.sim.slots.push({
        seq: seed.seq,
        kind,
        taskId: created.id,
        invalidCode: null,
      });
    }
  }

  // 无效槽位
  const kitchenBatch = batchByKey.get("kitchen-1")!;
  kitchenBatch.sim.slots.push({
    seq: 14,
    kind: "invalid",
    taskId: null,
    invalidCode: "DUPLICATE_IN_BATCH",
  });

  // 末端判定日志
  for (const seed of taskSeeds) {
    if (seed.source !== "generated") continue;
    const task = taskByKey.get(seed.key)!;
    const spec: DecisionSpec = {};
    if (seed.duplicateOf) spec.duplicateOfTaskId = taskByKey.get(seed.duplicateOf)?.id;
    if (seed.negativeOf) spec.negativeOfTaskId = taskByKey.get(seed.negativeOf)?.id;
    task.decisionLogs = buildDecisionLogs(state, task, spec, task.createdAt);
  }

  /* ------------------------------ 审计与评估集 ------------------------------ */

  const decisionIdOf = (taskKey: string) =>
    taskByKey
      .get(taskKey)!
      .decisionLogs.find((log) => log.outcome === "matched")?.id ??
    taskByKey.get(taskKey)!.decisionLogs[0].id;

  const addAudit = (
    taskKey: string,
    options: {
      sampledAt: string;
      label?: "correct_discard" | "false_positive";
      labelNote?: string;
      labeledAt?: string;
      restoredAt?: string;
    },
  ): AuditSummary => {
    const task = taskByKey.get(taskKey)!;
    const audit: AuditSummary = {
      id: stableId(`audit:${taskKey}`),
      taskId: task.id,
      decisionId: decisionIdOf(taskKey),
      sampledBy: OPS_ID,
      sampledAt: options.sampledAt,
      label: options.label ?? null,
      labelNote: options.labelNote ?? null,
      labeledBy: options.label ? OPS_ID : null,
      labeledAt: options.label ? (options.labeledAt ?? options.sampledAt) : null,
      restoredBy: options.restoredAt ? OPS_ID : null,
      restoredAt: options.restoredAt ?? null,
    };
    state.audits.push(audit);
    task.audit = audit;
    return audit;
  };

  addAudit("k8", { sampledAt: at(2 * DAY) });
  addAudit("k9", { sampledAt: at(2 * DAY - 5 * MINUTE) });
  addAudit("k11", {
    sampledAt: at(2 * DAY - 10 * MINUTE),
    label: "correct_discard",
    labelNote: "刀具类任务确实无法执行，舍弃正确",
    labeledAt: at(1 * DAY),
  });
  const restoredAudit = addAudit("k12", {
    sampledAt: at(2 * DAY - 15 * MINUTE),
    label: "false_positive",
    labelNote: "操作对象是砧板而不是台面，判定把对象判成相同，属于误杀",
    labeledAt: at(1 * DAY - 2 * HOUR),
    restoredAt: at(1 * DAY - 2 * HOUR - 5 * MINUTE),
  });
  addAudit("r4", { sampledAt: at(1 * DAY) });

  // 恢复误杀：任务直接进入已通过库，保留原舍弃类型
  const restoredTask = taskByKey.get("k12")!;
  restoredTask.status = "approved";
  restoredTask.updatedAt = restoredAudit.restoredAt!;

  const snapshotOf = (taskKey: string, checkType: CheckType, humanNote: string | null) => {
    const task = taskByKey.get(taskKey)!;
    const log =
      task.decisionLogs.find((item) => item.checkType === checkType) ?? task.decisionLogs[0];
    return {
      target: log.targetSnapshot as unknown as DecisionTarget,
      candidates: log.candidates,
      policyVersion: log.policyVersion,
      judgeVersion: log.judgeVersion,
      promptVersion: log.promptVersion,
      embeddingVersion: log.embeddingVersion,
      originalOutcome: log.outcome,
      matchedCandidateKey: log.matchedCandidateKey,
      humanNote,
      negativeReason: task.negativeReason,
    };
  };

  state.evaluations.push(
    {
      id: stableId("evaluation:k11"),
      taskId: taskByKey.get("k11")!.id,
      auditSampleId: stableId("audit:k11"),
      source: "audit",
      checkType: "negative_reason",
      expectedMatch: true,
      labeledBy: OPS_ID,
      snapshot: snapshotOf("k11", "negative_reason", "刀具类任务确实无法执行，舍弃正确"),
      createdAt: at(1 * DAY),
    },
    {
      id: stableId("evaluation:k12"),
      taskId: restoredTask.id,
      auditSampleId: restoredAudit.id,
      source: "audit",
      checkType: "duplicate",
      expectedMatch: false,
      labeledBy: OPS_ID,
      snapshot: snapshotOf("k12", "duplicate", "操作对象是砧板而不是台面，判定把对象判成相同，属于误杀"),
      createdAt: at(1 * DAY - 2 * HOUR),
    },
    {
      id: stableId("evaluation:k6"),
      taskId: taskByKey.get("k6")!.id,
      auditSampleId: null,
      source: "missed_check",
      checkType: "duplicate",
      expectedMatch: true,
      labeledBy: OPS_ID,
      snapshot: snapshotOf("k6", "duplicate", "与已有任务重复：把杯子放进抽屉已在库中"),
      createdAt: at(8 * DAY),
    },
    {
      id: stableId("evaluation:f8"),
      taskId: taskByKey.get("f8")!.id,
      auditSampleId: null,
      source: "missed_check",
      checkType: "negative_reason",
      expectedMatch: true,
      labeledBy: OPS_ID,
      snapshot: snapshotOf("f8", "negative_reason", "命中已有否定原因：液体晃动与高温存在安全风险"),
      createdAt: at(30 * MINUTE),
    },
  );

  return state;
}

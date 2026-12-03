# REST API 契约

## 通用约定

所有路径以 `/api` 开头，下表列相对路径。运营为 `task_operations`，采购为 `material_purchasing`。业务端点默认要求会话。JSON 请求须为 `application/json`，未知字段报错。时间使用 UTC RFC 3339；实体 ID、会话之外的引用 ID 和请求幂等键使用 UUID 字符串。可空字段显式传 `null`，PATCH 省略字段表示不修改。客户无法指定操作者、生成规则、生成模型或任务状态。

- 单项成功响应直接返回表中的 DTO。列表统一返回 `{items:T[],nextCursor:string|null}`。默认 30、最大 100；`cursor` 为服务端编码的有版本不透明游标，包含排序键、ID 与查询滤镜摘要，不同滤镜重用报 `INVALID_CURSOR`。默认按 `createdAt DESC,id DESC`；规则按 `version DESC`、物料按规范名和 ID 升序、审计默认最早样本在前、任务审核按 `createdAt ASC,id ASC`；继续页使用严格不等和稳定次键，避免 offset 漂移。状态等动态条件以请求时为准。普通查询和轮询 `Cache-Control: no-store`。
- 通用错误体 `{error:{code:string,message:string,requestId:string,details?:object}}`。校验返回 `details.fields:[{path,message}]`，业务冲突返回当前状态/修订或相关 ID。未知内部错误仅公开 `INTERNAL_ERROR` 和请求 ID。
- 除登录和登出，全部业务变更 POST/PATCH 要求 `Idempotency-Key`；服务端按用户+方法/具体路径+key 串行化，相同规范请求返回原成功状态及 DTO，异体返回 `409 IDEMPOTENCY_KEY_REUSED`。保留成功响应 7 天。未提交的失败可重试；用户修改表单后生成新 key。对已有对象的修改带预期 `revision` 或 `expectedActiveVersionId`，后端持锁后检查；业务重放须先于修订检查。
- 文本用 trim 后长度；请求体上限 256 KiB。所有有会话的路由通用错误包括 `401 AUTH_REQUIRED`、`403 FORBIDDEN`、`404 NOT_FOUND`、`422 VALIDATION_ERROR`、`500 INTERNAL_ERROR`。下表仅列额外重点错误。

| 状态 | 代码与含义 |
| --- | --- |
| 400 | `BAD_JSON`、`INVALID_CURSOR`、`IDEMPOTENCY_KEY_REQUIRED` |
| 401 | `AUTH_REQUIRED`、`INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`（含非法 Origin） |
| 404 | `NOT_FOUND`（不存在、ID 不属于路径中的父对象、或任务不在指定库） |
| 409 | `CATEGORY_LOCKED`（activeBatchId）、`CATEGORY_DISABLED`、`BATCH_STATE_CONFLICT`、`REVIEW_INCOMPLETE`（pendingCount）、`TASK_STATE_CONFLICT`、`STALE_REVISION`（currentRevision）、`RULE_VERSION_CONFLICT`（activeVersionId）、`UNCONFIRMED_MATERIALS`、`NAME_CONFLICT`、`MATERIAL_MERGED`（canonicalId）、`AUDIT_ALREADY_LABELED`、`AUDIT_NOT_FALSE_POSITIVE`、`IDEMPOTENCY_KEY_REUSED` |
| 413 / 422 | `PAYLOAD_TOO_LARGE` / `VALIDATION_ERROR`、`EXPORT_LIMIT_EXCEEDED`（maxRows） |
| 429 | `RATE_LIMITED`（响应含 Retry-After） |
| 503 | `INDEX_NOT_READY`、`QUEUE_UNAVAILABLE`、`EMBEDDING_UNAVAILABLE`、`UNAVAILABLE` |

## DTO 与复用约定

- `User` 为 `{id,username,role}`。分类 `Category` 为 `{id,name,enabled,sceneDescription,positiveGuidance,examples:TaskInput[],materialIds:UUID[],revision,activeRuleVersionId,activeRuleVersion:number,activeBatchId:UUID|null,runState,createdAt,updatedAt}`；`runState=idle|generating|reviewing|updating_rules`。
- `RuleEntry` 为 `{key:string,prohibition:string,reason:string}`；同分类内语义延续条目保留 key，新增提交时可省略 key，由服务生成 key。禁令/原因各 1–500 字，每版最多 80 条。 `RuleVersion` 为 `{id,categoryId,version,source:'manual'|'agent'|'rollback',parentId,restoredFromId,sourceBatchId,createdBy,modelVersion,promptVersion,createdAt,isActive,content:RuleEntry[]}`；各来源不适用字段为 null。列表同 DTO，省略 content。
- `Material` 为 `{id,name,aliases:string[],availableQuantity:number,purchaseStatus:'purchased'|'unpurchased',revision,mergedIntoId:UUID|null,createdAt,updatedAt}`，采购统计列表每条额外含 `approvedTaskCount`。库存范围 0–2147483647，名称与别名各 1–120 字，别名最多 100 个。名称空间冲突在服务校验，名称规范化见架构。
- `TaskInput` 为 `{name:string,materials:string[],steps:{text:string,materialNames:string[]}[]}`。名称和物料名各 1–120 字，任务物料最多 50 个，1–50 步、每步 1–300 字、每步引用最多 50 个，数组可空的仅物料列表；步骤依数组顺序从 1 编号，所有步骤物料规范名须出现于任务物料。步骤格式和生成约束见架构。
- `TaskSummary` 为 `{id,name,categoryId,batchId:UUID|null,batchSeq:number|null,status,source,revision,createdAt,updatedAt,pendingMaterialCount:number,negativeReason:string|null,missedCheck:'duplicate'|'negative_reason'|null,discardCheck:'duplicate'|'negative_reason'|null}`。状态值为 `pending_review|approved|human_rejected|machine_discarded`；来源 `imported|generated`。恢复任务的 `discardCheck` 保留原命中类型。
- `TaskDetail` 扩展 `TaskSummary` 为 `{ruleVersionId:UUID|null,generationModelVersion:string|null,materials:MaterialRef[],steps:{seq:number,text:string,materialRefIds:UUID[]}[],decisionLogs:DecisionLog[],audit:AuditSummary|null}`。 `MaterialRef` 为 `{refId,inputName,resolution,material:{id,name,purchaseStatus,availableQuantity}|null,candidates:MaterialHit[]}`；`resolution=matched|auto_created|pending|confirmed_existing|confirmed_new`，候选为解析时快照。 `MaterialHit` 为 `{materialId,name,matchedName,score,purchaseStatus,availableQuantity}`。 `DecisionLog` 为 `{id,checkType,outcome,evidence,targetSnapshot,candidates,matchedCandidateKey,embeddingVersion,judgeVersion,promptVersion,policyVersion,createdAt,latencyMs,failureCode}`，返回该任务的末端判定（包括按槽位关联的失败尝试），候选为 `{key,taskId,name,steps,materialNames,status,negativeReason,score,judgment}`，无判定时 judgment=null。初次生成文本由 targetSnapshot 保留。 `outcome=clear|matched|unavailable|skipped`；机器舍弃始终有一条命中。
- `Batch` 为 `{id,categoryId,createdBy,status,ruleVersionId,resultingRuleVersionId:UUID|null,requestedCount,createdAt,startedAt,reviewReadyAt,submittedAt,submittedBy,completedAt,updatedAt,progress,error}`；状态见架构。时间和操作者未发生时为空。 `error` 为 `{code,failedItemSeq:number|null,retryable:boolean}|null`。 `progress` 为 `{generatedCount,invalidCount,filteredCount,filterPassedCount,machineDiscardedCount,pendingReviewCount,reviewApprovedCount,humanRejectedCount,restoredCount,reviewApprovalRate:number|null}`。generated 统计结构合格槽位，invalid 统计无效槽位，filtered=filterPassed+machineDiscarded。machineDiscarded 为原始过滤归宿，恢复后不递减；filterPassed=pendingReview+reviewApproved+humanRejected，审批人数尚为 0 时通过率为空。失败的原始输出不向客户端返回。
- `AuditSummary` 为 `{id,taskId,decisionId,sampledBy,sampledAt,label:'correct_discard'|'false_positive'|null,labelNote:string|null,labeledBy,labeledAt,restoredBy,restoredAt}`。 `AuditDetail` 扩展 `AuditSummary` 加 `task:TaskSummary,decision:DecisionLog`。

共享契约由后端在 `src/lib/contracts/` 实现纯 TypeScript/Zod（`common.ts`、`categories.ts`、`materials.ts`、`tasks.ts`、`batches.ts`、`audit.ts`、`index.ts`）。DTO 由 schema 推导，客户端从 `@/lib/contracts` 用类型导入并可复用表单 schema，Route Handler 复用输入校验、Worker 复用任务候选 schema。契约目录不得依赖 DB、环境变量或 Node 专用包。前端 fixtures 以 schema 自检。

## 端点

### 会话与分类 C

| 方法与路径 | 角色 | 请求 | 成功响应 | 额外错误 |
| --- | --- | --- | --- | --- |
| GET `/health` | 公开 | 无 | 200 `{status:'ok'}` | 503 `UNAVAILABLE`。公开体只给状态 |
| POST `/auth/login` | 公开 | `{username,password}` | 200 `User`、Set-Cookie | 401 `INVALID_CREDENTIALS`、429 |
| GET `/auth/me` | 两者 | 无 | 200 `User` | 通用 |
| POST `/auth/logout` | 两者 | 无 | 204，删除会话及 Cookie | 通用 |
| GET `/categories` | 运营 | `q?,enabled?,runState?,limit?,cursor?` | 200 `Page<Category>` | 通用 |
| POST `/categories` | 运营 | `{name,sceneDescription?,positiveGuidance?,examples?,materialIds?}`，默认空配置且启用 | 201 `Category`（含空规则 v1） | 409 `NAME_CONFLICT/MATERIAL_MERGED` |
| GET `/categories/:categoryId` | 运营 | 无 | 200 `Category` | 通用 |
| PATCH `/categories/:categoryId` | 运营 | `{revision,name?,enabled?,sceneDescription?,positiveGuidance?,examples?,materialIds?}` | 200 `Category` | 409 `CATEGORY_LOCKED/STALE_REVISION/NAME_CONFLICT/MATERIAL_MERGED` |
| GET `/categories/:categoryId/rules` | 运营 | `limit?,cursor?` | 200 `Page<RuleVersionSummary>` | 通用 |
| GET `/categories/:categoryId/rules/:versionId` | 运营 | 无 | 200 `RuleVersion` | 通用 |
| GET `/categories/:categoryId/rules/diff` | 运营 | `fromVersionId,toVersionId` | 200 `{fromVersionId,toVersionId,added:RuleEntry[],removed:RuleEntry[],changed:{key,before:RuleEntry,after:RuleEntry}[]}` | 任一版本不在分类时 404 |
| POST `/categories/:categoryId/rules` | 运营 | `{expectedActiveVersionId,content:RuleEntryInput[]}` | 201 `RuleVersion` | 409 `CATEGORY_LOCKED/RULE_VERSION_CONFLICT` |
| POST `/categories/:categoryId/rules/:versionId/rollback` | 运营 | `{expectedActiveVersionId}` | 201 `RuleVersion`，活动版本号递增 | 409 `CATEGORY_LOCKED/RULE_VERSION_CONFLICT` |

分类名称 1–120 字，描述和正向指引各最多 4000 字，最多 10 个样例、500 个关联物料。POST/PATCH 拒绝已合并 ID，客户端可用返回的目标 ID 重提。

### 物料 M

| 方法与路径 | 角色 | 请求 | 成功响应 | 额外错误 |
| --- | --- | --- | --- | --- |
| GET `/materials` | 两者 | `q?,purchaseStatus?,usedByApprovedOnly?,limit?,cursor?`。采购页显式传 true | 200 `Page<Material & {approvedTaskCount:number}>`，只列活跃物料 | 通用 |
| GET `/materials/:materialId` | 两者 | 无 | 200 `Material`，含重定向 | 通用 |
| POST `/materials` | 采购 | `{name,aliases?,purchaseStatus?,availableQuantity?}` | 201 `Material`，默认未采购和 0 | 409 `NAME_CONFLICT` |
| PATCH `/materials/:materialId` | 采购 | `{revision,name?,aliases?,purchaseStatus?,availableQuantity?}` | 200 `Material` | 409 `NAME_CONFLICT/STALE_REVISION/MATERIAL_MERGED` |
| POST `/materials/:sourceId/merge` | 采购 | `{targetId,sourceRevision,targetRevision}` | 200 `{sourceId,target:Material,affectedTaskCount,affectedCategoryCount}` | 409 `MATERIAL_MERGED/STALE_REVISION` |

M-2 名称解析由生成工具、末端处理和人工编辑复用。运营可通过名称搜索挑选已有物料，确认入口见审核。

### 批次、过滤、审核、规则 Agent G / F / R / U

| 方法与路径 | 角色 | 请求 | 成功响应 | 额外错误 |
| --- | --- | --- | --- | --- |
| GET `/batches` | 运营 | `categoryId?,status?,limit?,cursor?` | 200 `Page<Batch>` | 通用 |
| POST `/batches` | 运营 | `{categoryId,count}`，整数 1–2000 | 201 `Batch` | 409 `CATEGORY_LOCKED/CATEGORY_DISABLED`；503 `INDEX_NOT_READY/QUEUE_UNAVAILABLE` |
| GET `/batches/:batchId` | 运营 | 无 | 200 `Batch` | 通用 |
| POST `/batches/:batchId/retry` | 运营 | `{}`，仅失败态 | 202 `Batch` | 409 `BATCH_STATE_CONFLICT`；503 `QUEUE_UNAVAILABLE` |
| GET `/review/tasks` | 运营 | `categoryId?,batchId?,limit?,cursor?` | 200 `Page<TaskSummary>`，仅已开放批次的待审任务 | 通用 |
| GET `/review/tasks/:taskId` | 运营 | 无 | 200 `TaskDetail`，仅已开放批次的待审任务 | 通用 |
| POST `/tasks/:taskId/materials/:refId/confirm` | 运营 | `{revision,choice:'existing',materialId}` 或 `{revision,choice:'new',name}` | 200 `TaskDetail`，适用于审核中或机器舍弃待恢复任务的 pending 引用 | 409 `TASK_STATE_CONFLICT/STALE_REVISION/NAME_CONFLICT/MATERIAL_MERGED` |
| POST `/review/tasks/:taskId/decision` | 运营 | `{revision,action:'approve'}` 或 `{revision,action:'edit_approve',task:TaskInput,materialChoices?:MaterialChoice[]}` 或 `{revision,action:'reject',negativeReason,missedCheck?}` | 200 `TaskDetail`，任务立即归库 | 409 `TASK_STATE_CONFLICT/STALE_REVISION/UNCONFIRMED_MATERIALS/NAME_CONFLICT/MATERIAL_MERGED`；503 `EMBEDDING_UNAVAILABLE` |
| POST `/batches/:batchId/submit` | 运营 | `{}`，确认无待审核项 | 202 `Batch`，状态 updating_rules | 409 `REVIEW_INCOMPLETE/BATCH_STATE_CONFLICT`；503 `QUEUE_UNAVAILABLE` |

`negativeReason` 为 1–2000 字，`missedCheck` 缺省为 null，非空时选与已有任务重复或命中已有否定原因。编辑后通过时，对名称未变的物料保留确认；对新增或改名的物料重新解析。需确认的新物料用 `MaterialChoice={inputName,choice:'existing',materialId}|{inputName,choice:'new',name}` 随此次编辑提交。无选择时 409，`details.materials:[{inputName,refId:UUID|null,candidates:MaterialHit[]}]` 提供确认所需信息，无部分修改。新建与关联在同一事务校验。规则 Agent 由提交触发，规则成功/失败按批次进度显示，版本 diff 和回滚见 C；过滤日志见审核/任务/审计详情；F-1/F-6 的索引为后台命令，G-2–6 由后台执行，均无公共执行入口。

**进度用轮询。** 页面打开或重获焦点立即请求 `GET /batches/:batchId`，生成/规则更新中每 2 秒请求一次，隐藏页暂停，网络错误按 2、4、8、16 秒退避至最多 30 秒，401/403/404 停止。审核、完成和暂停失败状态停止高频轮询；审核写入、提交或重试后主动取新状态。分类页有运行中分类时可每 10 秒刷新列表。

### 审计与任务库 A / L

| 方法与路径 | 角色 | 请求 | 成功响应 | 额外错误 |
| --- | --- | --- | --- | --- |
| POST `/audit/samples` | 运营 | `{count,categoryId?,batchId?,checkType?}`，count 1–100 | 201 `{items:AuditSummary[],requestedCount,actualCount}` | 通用 |
| GET `/audit/samples` | 运营 | `categoryId?,batchId?,checkType?,label?=pending\|correct_discard\|false_positive,limit?,cursor?`，默认 pending | 200 `Page<AuditSummary>` | 通用 |
| GET `/audit/samples/:sampleId` | 运营 | 无 | 200 `AuditDetail` | 通用 |
| POST `/audit/samples/:sampleId/label` | 运营 | `{label,note?}`，note 最多 2000 字 | 200 `AuditDetail` | 409 `AUDIT_ALREADY_LABELED` |
| POST `/tasks/machine-discarded/:taskId/restore` | 运营 | `{revision,confirmFalsePositive:true,note?}`，note 最多 2000 字 | 200 `TaskDetail`（已通过）；无标注时原子记录误杀样本并恢复 | 409 `TASK_STATE_CONFLICT/STALE_REVISION/UNCONFIRMED_MATERIALS/AUDIT_NOT_FALSE_POSITIVE`；503 `EMBEDDING_UNAVAILABLE` |
| GET `/audit/evaluation/export` | 运营 | `source?,checkType?,createdFrom?,createdTo?` | 200 评估集 NDJSON | 422 `EXPORT_LIMIT_EXCEEDED` |
| GET `/tasks/:library` | 运营 | `q?,categoryId?,batchId?,materialId?,createdFrom?,createdTo?,negativeReason?,checkType?,limit?,cursor?` | 200 `Page<TaskSummary>` | 不适用于该库的筛选返回 422 |
| GET `/tasks/:library/:taskId` | 运营 | 无 | 200 `TaskDetail`，归宿不符返回 404 | 通用 |
| GET `/tasks/:library/export` | 运营 | 同任务库筛选，省略分页 | 200 任务 NDJSON | 422 `EXPORT_LIMIT_EXCEEDED` |

库名仅 `approved|human-rejected|machine-discarded`，分别映射数据库状态。q 匹配任务名称子串，negativeReason 子串搜索仅人工拒绝库，checkType 仅机器舍弃库。其它可选筛选为 AND，时间范围左闭右开，物料筛选按当前 canonical ID。导出与同库查询筛选一致。静态路由 `export` 保留。

两种导出类型均为 `application/x-ndjson; charset=utf-8`，响应附件名 `tasks-<library>-<utc-date>.ndjson` 或 `evaluation-<utc-date>.ndjson`，每行带 `schemaVersion:1`，空集为空文件，结束行以 LF 结尾。任务行含 `id,categoryId,categoryName,name,status,source,batchId,ruleVersionId,generationModelVersion,negativeReason,missedCheck,materials,steps,createdAt,updatedAt`；每个物料为 `{materialId:UUID|null,name,purchaseStatus,availableQuantity,unresolvedRefId:UUID|null}`，按当前 ID 去重，未解析按 refId 保留且采购字段为空。步骤为 `{seq,text,materialIds:UUID[],unresolvedRefIds:UUID[]}`。机器舍弃额外带 `discardDecision:DecisionLog`。评估行含 `id,taskId,source,checkType,expectedMatch,labeledBy,createdAt,snapshot`，快照含目标、固定候选、策略版本、原判定和人工理由。上下游以实体 ID 和 schemaVersion 对齐，时间和文件名均使用 UTC。

## 需求映射

| 需求 | 实现入口 |
| --- | --- |
| C-1–4 | 分类列表/编辑/启停、规则版本/差异/回滚、运行状态 |
| M-1–4 | 物料 CRUD、共享解析与确认、合并、approved 使用数 |
| G-1–6 | 批次 POST/进度/重试，加 Worker 的 Agent、工具、去重、校验和版本记录 |
| F-1–6 | 向量构建 CLI、Worker 两次检查、机器舍弃库和任务/审计详情日志 |
| R-1–8 | 审核队列与详情、裁决三分支、漏杀、确认物料、提交批次 |
| A-1–4 | 抽样、详情和标注、机器舍弃库恢复、评估集导出 |
| U-1–5 | 提交触发、后台规则生成与发布、状态轮询、版本/差异/回滚 |
| L-1–3 | 三类任务库检索、详情和导出、机器舍弃恢复 |

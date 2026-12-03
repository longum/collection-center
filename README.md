# Collection Center

具身智能机器人遥操数据采集的**任务生成与管理系统**。按场景分类批量生成任务、步骤与物料，做查重和否定原因检查，并支持审核、导出。

## 技术栈

| 层 | 选型 | 职责 |
| --- | --- | --- |
| 前端 + API | Next.js App Router + React + TypeScript | 分类、物料、审核、审计、导出 |
| 后台执行 | Node.js + TypeScript Worker + pg-boss | 生成批次、过滤、规则更新、向量构建 |
| Agent Runtime | OpenCode 2（锁定 v2.4.3） | 生成 Agent，调用查重 / 否定原因 / 物料检索工具 |
| 数据与检索 | PostgreSQL + pgvector | 任务、批次、规则版本、审计、向量检索 |

决策记录见 [docs/adr/0001-tech-stack.md](docs/adr/0001-tech-stack.md)，任务规范见 [docs/domain/task-rules.md](docs/domain/task-rules.md)。

## 本地启动

```bash
cp .env.example .env.local
cp .env.example .env          # worker 和脚本读取这个
docker compose up -d          # pgvector/pg16，端口 5433
pnpm install
pnpm db:migrate

pnpm dev                      # http://localhost:3000
pnpm worker                   # 另开一个终端
```

健康检查：`GET /api/health`。

## 目录

```
src/app         页面与 API
src/lib         db / queue / validation
src/worker      pg-boss worker 与批次执行
db/migrations   SQL 迁移
scripts         迁移等运维脚本
docs            技术决策与任务规范
```

## 已打通的链路

- `POST /api/batches`：校验 → 建批次和 batch_items → pg-boss 入队 → 返回批次 ID
- worker 消费 `generate-batch` 队列，维护批次状态
- 首页展示任务/批次计数和最近批次

**未实现**：生成 Agent 本体（`src/worker/run-batch.ts` 目前会明确以「agent not implemented」失败），查重检索、物料匹配、审核与导出页面。

# Collection Center

具身智能机器人遥操数据采集的任务生成与管理系统。运营按场景发起批次，经自动过滤和人工审核后更新分类规则。采购维护物料及别名，按已通过任务查看使用数。

## 本地启动

需要 Node.js 22 或更新版本、pnpm 和 PostgreSQL 16 + pgvector。Compose 使用 `localhost:5433/collection_center`。如果该端口已运行本项目的 PostgreSQL，直接使用现有容器。

```bash
pnpm install --frozen-lockfile
docker compose up -d
cp .env.example .env.local
cp .env.example .env
pnpm db:migrate
pnpm db:seed --fixture smoke
pnpm user:add --role task_operations --username operator
pnpm user:add --role material_purchasing --username buyer
pnpm embed:backfill
```

`user:add` 交互读取至少 12 字符的口令，也可从 stdin 读取。Smoke 数据可重复运行，包含两个分类、规则 v1、物料和别名、已通过、人工拒绝、机器舍弃及其决策日志。餐具样例分类额外保留一版由历史样例批次发布的规则。

在不同终端运行 `pnpm dev` 和 `pnpm worker`。默认 `http://localhost:3000`，健康检查为 `GET /api/health`。更换端口时，同步设置 `APP_ORIGIN`。开发可使用 HTTP，生产通过 HTTPS 发放 Secure Cookie。所有写操作校验 Origin，业务 POST/PATCH 还要求 UUID 格式的 `Idempotency-Key`。

开发库仍是旧骨架且数据可丢弃时，停止应用及 Worker，再执行 `pnpm db:reset && pnpm db:migrate`。Reset 清空 public 与 pg-boss schema，仅接受本地 `collection_center` 和本地 `collection_center_*test` 数据库。已有业务数据的旧环境按技术设计中的影子表迁移方案处理。

## 验收

```bash
pnpm typecheck
pnpm build
pnpm test:backend

# 先迁移独立的测试库。命令会写入带随机名称的测试数据。
DATABASE_URL=postgres://postgres:postgres@localhost:5433/collection_center_backend_test \
  MODEL_MODE=fixture pnpm test:backend
```

不设置 `DATABASE_URL` 时只运行纯单元测试。设置数据库时，测试默认调用后端 Router 并在测试进程启动 pg-boss 消费者。另起 `pnpm dev` 和 `pnpm worker` 后，可给同一命令加 `TEST_BACKEND_URL=http://localhost:3000`，改为通过 HTTP 验收实际应用和 Worker。使用同一测试库及同一 fixture 配置。

通过 API 手动验收时，先用采购账号建物料，再用运营账号创建关联该物料的分类。建批请求为 `POST /api/batches`，请求体为 `{"categoryId":"<uuid>","count":4}`。批次进入 `reviewing` 后，可在 `GET /api/review/tasks?batchId=<uuid>` 查看候选。Fixture 的第三条使用短物料名「勺」，名称空间中没有完全匹配时需要确认。审核完成后提交批次，轮询到 `completed`，检查活动规则版本及 `GET /api/tasks/approved/export?batchId=<uuid>` 的 NDJSON。各端点、请求体与错误码见 [API 契约](docs/api-contract.md)。

`pnpm embed:bench` 用两个连接各建 24,000 行事务外临时表，执行生产 exact Top-K SQL 并输出初次耗时、后续 p95 和 EXPLAIN 计划。命令使用临时表，不写业务表。`pnpm eval:judge --baseline <version> --candidate <version>` 对数据库当前评估集同时运行固定候选回放和重新检索。每种检查缺少 10 个正例或 10 个负例、或待上线版本的误杀/漏杀数上升时，命令以非零状态退出。额外版本在 `JUDGE_EVAL_PROFILES` 配置。

## OpenCode 模式

默认 `MODEL_MODE=fixture` 和 `EMBEDDING_MODE=fixture`。这一组合无需外部模型服务，可运行完整审核、归库和规则更新。

真实模式使用专用账户、空工作目录和独立 OpenCode 配置。先确认 `opencode --version` 为 2.4.3。将 [OpenCode 配置模板](config/opencode/opencode.example.json) 复制为隔离工作目录的 `opencode.json`，替换其中插件路径。在同一工作目录启动下面的服务。插件和网络客户端固定为 2.4.3。

```bash
opencode serve --hostname 127.0.0.1 --port 4096
```

通过部署环境向服务及 Worker 注入同一个 `OPENCODE_TOOL_SECRET`，在两端设置相同的 `OPENCODE_TOOL_PORT`。Worker 的 `OPENCODE_WORKDIR` 指向上述隔离目录，`OPENCODE_AUTHORIZATION` 传入服务认证头。两个专用 Agent 由插件加载。生成 Agent 只获准使用查重、否定原因和物料搜索三个业务工具，规则 Agent 禁止工具。服务通过回环地址连接 Worker，工具调用范围由活跃会话确定。

在 Next 应用及 Worker 上都设置 `MODEL_MODE=opencode` 和对应的模型版本。配置 OpenAI-compatible 判定服务的 `JUDGE_BASE_URL`、模型、部署版本与凭据。使用 BGE-M3 时，两端同时设置 `EMBEDDING_MODE=openai`、`EMBEDDING_BASE_URL`、模型和部署版本。将相同 BGE-M3 修订的 `tokenizer.json`、`tokenizer_config.json` 放入 `EMBEDDING_TOKENIZER_DIR`。切换向量版本后先跑 `pnpm embed:backfill`，确认覆盖后再发起批次。旧版在途批次应在原配置下完成。

更多细节见 [技术设计](docs/architecture.md) 和 [任务规范](docs/domain/task-rules.md)。

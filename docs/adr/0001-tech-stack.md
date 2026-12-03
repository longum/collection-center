# ADR-0001 技术选型

- 状态：已采纳
- 日期：2026-12-04

## 决策

| 层 | 选型 |
| --- | --- |
| 前端 + API | Next.js（App Router）+ React + TypeScript |
| 后台执行 | Node.js + TypeScript Worker + pg-boss |
| Agent Runtime | OpenCode 2（锁定 v2.4.3） |
| 数据与检索 | PostgreSQL + pgvector |

## 理由

- 单仓单语言：页面、API、worker 共享 TypeScript 类型和 Zod 校验，减少跨服务契约漂移。
- pg-boss 基于现有 Postgres，无需再引入 Redis；支持事务入队与自动重试，批次这类长任务够用。
- pgvector 与业务表同库，查重可以在一个 SQL 里完成「过滤 + Top-K」；约 2.4 万条存量先实测精确检索，再决定 HNSW。
- OpenCode 2 提供宿主 SDK 与服务端插件，生成 Agent 的工具调用（查重、否定原因、物料检索）可以由插件承接。

## 待验证

- [ ] 2.4 万条存量下精确 Top-K 的延迟；超过 200ms 再建 HNSW，并记录召回对比。
- [ ] 嵌入模型与维度（当前 schema 为 `vector(1024)`，对应 bge-m3 一类中文模型），确定后写入 `.env`。
- [ ] OpenCode 2.4.3 的宿主 SDK 接入方式、并发模型与超时；升级需显式改版本号。
- [ ] 生成结果的否定原因检查：规则化过滤 vs 模型复核的边界。

## 后果

- 部署需要 Postgres（含 vector、pg_trgm 扩展）和至少两个进程：Next.js 与 worker。
- 不支持纯 Serverless 部署，除非把 worker 拆分出去。

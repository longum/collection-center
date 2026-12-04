# 前端 V3：Ant Design 6 重做说明

## 概述

V3 以 Ant Design 6 重建前端视觉与交互，去掉 V2 的轨道栏 + 第二层上下文栏，改为固定 `208px` 侧边导航、`56px` 顶栏和 `24px` 主内容区。页面全部由 antd 组件组合完成，业务 API、轮询、幂等键、revision 冲突、导出与错误处理逻辑保持不变。

## 技术栈

- `antd ^6`、`@ant-design/icons ^6`、`@ant-design/nextjs-registry ^1`
- 主题：`ConfigProvider` + `defaultAlgorithm` / `darkAlgorithm`
- 主色 `#1677ff`，圆角 6，控件高度 34，系统中文无衬线字体
- 未引入 ProComponents、其他 UI 库或图表库

## 布局与主题

- 固定 `208px` 侧边栏，无收起/展开按钮，无第二层上下文栏。
- 顶栏：面包屑、全局页面搜索、主题切换、用户下拉菜单（角色、主题、演示控制台、退出）。
- 菜单分组严格按需求：总览 / 任务生产 / 任务库 / 物料；采购角色只显示工作台与物料。
- 主题模式存 `localStorage`（`cc-theme`），首屏脚本先设置 `data-theme` 与背景色，`ThemeProvider` 在布局阶段读取，刷新保持 A/B 主题。
- 主内容区 `24px`，页面标题统一 `Typography.Title level={4}` + 说明文字 + 右上角主操作。

## 页面清单

| 路由 | 页面内容 |
| --- | --- |
| `/login` | `Card` + `Form` 登录，双主题，演示账号填入 |
| `/` | 工作台：指标卡、下一步提示、批次漏斗、吞吐趋势、最近批次；采购角色为采购概览 |
| `/categories` | 分类列表：统计卡、搜索/运行状态/启停筛选、分页、列表内 Drawer 新建与编辑、Popconfirm 停用 |
| `/categories/[id]` | 分类详情：返回按钮、状态与锁提示、`Descriptions`、Tabs（规则与差异 / 生成配置 / 批次）、配置 Drawer、规则版本 diff / 快照 / 回滚 |
| `/rules` | 规则版本总览：分类筛选 + 规则面板（从分类页「规则版本总览」进入） |
| `/batches` | 批次列表：筛选、分类锁状态、Drawer 发起批次、失败重试 |
| `/batches/[id]` | 批次详情：返回按钮、2 秒轮询、审核进度、漏斗、任务表、处理时间线、重试与提交整批（二次确认） |
| `/review` | 审核队列：统计、分类/批次筛选、分页 |
| `/review/[id]` | 审核详情：返回按钮、步骤、判定日志、物料核对、通过 / 编辑后通过 Drawer / 拒绝 Modal、待确认物料确认、快捷键 A/E/R、整批提交 |
| `/tasks/[library]` | 三库 Tabs、搜索/分类/批次/物料/日期/否定原因/命中类型筛选、导出二次确认、分页 |
| `/tasks/[library]/[id]` | 任务详情：返回按钮、步骤、物料、生成信息、判定日志、恢复与物料确认 |
| `/materials` | 物料目录 / 待确认物料 Tabs、Drawer 新建与编辑、合并 Modal（二次确认）、详情卡 |
| `/materials/purchasing` | 采购清单、统计、筛选、采购状态与数量 Drawer 编辑 |
| `/audit` | 审计样本：统计、筛选、抽样 Drawer、评估集导出、分页 |
| `/audit/[id]` | 审计详情：返回按钮、舍弃依据、标注 Modal、误杀恢复 Modal |

## 关键交互

- 所有新建/编辑均使用 `Drawer` + `Form` 或 `Modal`，不再跳转新建页；分类创建/编辑均留在列表页。
- 发起批次：列表页 Drawer 选择分类与槽位，提交后 `message.success`、关闭 Drawer、刷新列表并跳转批次详情。
- 所有下拉为 antd `Select` / `DatePicker`，页面内无原生 `<select>`。
- 危险操作统一二次确认：停用分类（Popconfirm）、回滚规则（Popconfirm / 回滚 Drawer）、合并物料（Modal.confirm）、恢复误杀（Modal）、提交批次（Modal.confirm）。
- 反馈统一：`App.useApp()` 的 `message` / `modal`；加载用 `Spin`，空态用 `Empty`，403/404 用 `Result`。
- 表单：antd Form + 中文校验、提交 loading、Enter 提交（表单内置隐藏 submit）、Esc 关闭 Drawer/Modal。
- 表格统一使用 antd Table：工具栏筛选/新建、分页、空态、右侧固定操作列；游标分页额外提供「加载更多」。
- 状态标签统一用 `Tag`；数字使用 `Statistic` 或等宽字体。

## 保留的工程逻辑

- 未修改 `src/app/api/**`、`src/lib/server/**`、`src/lib/contracts/**`、`src/worker/**`、`db/**`、`scripts/**`。
- 保留 `api` 封装、`useAsync` / `usePolling` / `usePagedList` / `useMutation`、2 秒进度轮询、401 跳转、403/409/422 错误文案、幂等键、revision / 规则版本冲突、NDJSON 导出。
- 仅补充了 mock 层可选文本字段的空字符串校验（`min: 0`），使「场景描述/正向指引/备注」可留空，与真实契约一致；未改变任何接口路径或请求结构。

## 验收

- `pnpm typecheck` 通过
- `pnpm build` 通过
- Playwright（1440×900，`http://localhost:3100`，mock 模式）全部通过：
  - 主题切换与刷新保持
  - 新增分类 Drawer 提交后留在列表
  - 分类详情返回按钮
  - 发起批次 Drawer → 成功 → 跳转批次详情
  - 批次详情返回按钮
  - 审核拒绝 → 自动进入下一条
  - 任务库导出 NDJSON（32 KB）
  - 审计抽样
  - 所有页面无原生 `<select>`
  - 采购角色物料编辑 Drawer、物料合并二次确认
- 真实 API 只读走查：生产构建运行在 `3101`，使用本地 PostgreSQL 的 `operator` 账号登录，工作台、分类、批次、审核、任务库、审计、物料、采购、规则页面均正常加载，无错误态。截图 `22-real-api-dashboard.png`、`23-real-api-categories.png`。
- 截图目录：`/tmp/ui-v3/`，结果文件 `/tmp/ui-v3/acceptance-results.json`。`3100` 当前保留 mock 模式的开发预览，便于直接查看。

## 未完成 / 说明

- 交互验收使用 `3100` 的 mock 模式；真实 API 只读走查使用 `3101` 的生产构建与本地 PostgreSQL，未触发写操作，也未改任何接口契约。
- 游标接口没有总数，因此表格分页基于「已加载」数据，并额外提供「加载更多」。
- 规则版本总览未直接放进侧边菜单（避免超出指定的菜单分组），从「分类与规则」页右上角进入。
- 吞吐趋势使用轻量 SVG，不引入图表库；如需完整图表可后续接 `@ant-design/charts`。

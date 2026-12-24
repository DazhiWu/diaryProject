# AI 日记分析应用

这是一个基于 Next.js、React 和 Supabase 的个人日记应用。它支持日记 CRUD、搜索与日历浏览、图片和音频、健康记录、匿名留言、CSV 导出、年度总结与管理员个人知识库。日记分析、翻译和有引用的事实问答由服务端调用 ModelScope；已退役的主题时间线、人工审核和跨月比较功能及其数据库对象已经删除。本地开发的知识库索引和查询 Embedding 调用 Qwen3-Embedding-0.6B FastAPI 服务；部署后的查询 Embedding 与候选重排使用 Cloudflare Workers AI。

## 功能

- 创建、编辑、删除和分页浏览日记，支持内容/副标题搜索与日历视图。
- 管理员在「写日记 → 自动填写」粘贴一篇或多篇日记，每篇以独占一行的【致致日记2026.12.11】开头。自动去掉篇首括号内的“前排提醒”，每个非空行缩进四个半角空格。识别日期后可为每篇单独选择、预览和排序照片。照片按日期匹配，调整日记顺序不会错配。点击「自动填写并保存」后按输入顺序生成 AI 标题并直接保存，无需逐篇确认。AI 标题生成失败时会用日记日期作标题继续保存。写入失败时显示原因并停止，已保存的日记保留，文本框留下未保存的部分供修改和重试。未保存内容仅保留在当前页面。
- 每篇日记最多选择 18 张图片；写日记时多选照片按文件选择器返回的顺序添加，可用照片下方的前移/后移箭头调整顺序，保存时保留调整后的顺序。浏览器会把图片压缩为 WebP 后上传到 Supabase Storage。
- AI 分析生成短标题和情绪标签；翻译同样通过服务端接口完成，ModelScope 密钥不进入浏览器代码。
- 管理员个人知识库使用本地 `Qwen/Qwen3-Embedding-0.6B` 将日记按原文位置分段并生成 1024 维向量。本地 `pnpm dev` 也用该服务生成归一化查询向量，并按向量相似度选择候选，不连接 Workers AI。部署后的搜索由 Cloudflare `@cf/qwen/qwen3-embedding-0.6b` 生成查询向量，再由 `@cf/baai/bge-reranker-base` 重排前 5 个结果。两种环境都复用 Supabase pgvector/原文融合 RPC；页面通过 `rerankApplied` 区分是否应用重排。
- 管理员日记回顾按需理解问题：历史问题默认查全部已索引日记；应对办法和相似经历使用多个检索方向，应对类问题最多补查两次随后七天的相关片段。可提供当前经历和日期；等待期间显示检索、证据筛选、模型生成、备用模型切换和引用校验进度。回答附原日记引用，显示实际范围及选读量，区分原文与 AI 解读，不生成长期记忆或审核任务。保留原有结构化引用校验和 ModelScope 额度限制。详见 [回顾助手](docs/PRIVATE_RECALL_ASSISTANT.md)。
- 分析、翻译和回顾回答共享每天 180 次 ModelScope 调用额度（北京时间）。每次尝试模型都单独计数，包括切换备用模型。详见[部署说明](docs/DEPLOY.md#environment-variables)。
- 日记详情在日期旁显示星期。年度总结的「重要事件」沿用所选年份，可输入或粘贴月日组合（如 `1.1 1.2 1.5-1.7` 或 `2.3，3.4，4.5-6.1`），自动识别并合并重复日期。点击「确认日期」后，有日记图片时会自动弹出多选框。配图引用日记原图，保存后访客也能看到选中的图片，删除原图后不再显示。
- 年度总结可选择 2024 年至当前年份。读后感正文和观点一次保存，写入失败时整组回滚。管理员首次保存重要事件、AI 读后感或上传年度照片时会创建对应的年度记录。年度相册支持将 JPG、PNG 等图片排序后批量上传，整批共用一个日期。日记图片可按日期浏览、跳页、看大图并跨页选择。保存勾选更改可添加或移除相册副本，手动上传的照片可在管理列表里单张或批量删除。可用 [2026 年 AI 读后感提示词](docs/2026_YEARLY_READING_PROMPT.md) 将全年日记整理为可录入的主题和观点。
- 匿名留言支持 1–2000 字内容、HTML 转义和每页 10 条分页；写入通过同源 API 按客户端 IP 限制为每 60 秒 3 条。
- 健康状况与 CSV 导出共用日历日期范围选择器（最早可选 2024-11-01）；健康图例仅显示与当前日历月重叠的记录。
- 支持按日期范围导出 CSV，以及上传、播放、编辑元数据和删除音频。
- 全站默认使用 Liquid Glass 视觉模式；顶部开关可随时切换回原始页面。两种模式复用相同的业务逻辑和布局，且玻璃模式覆盖卡片、按钮、表单、下拉和弹窗。

## 日记保存与恢复

- 日记日期按浏览器本地自然日保存。已有照片的日记会锁定日期，先移除照片并保存后才能改期。
- 编辑时可以混排新旧照片。新建日记会先保存正文，照片上传中断时请留在编辑器点击“重试保存”。已成功的照片无需再传，取消会保留已写入的正文。关闭或刷新页面后无法恢复本次编辑器中的待上传文件。
- 删除日记会清理原照片，已复制到年度相册的照片单独保留。如果提示清理失败，请记录残留路径并依照[存储说明](docs/DATABASE.md#diary_images)核对。
- CSV 导出会分批读取并核对数量。导出期间请避免增删日记。CSV 仅含日期和正文，照片和其他数据需单独备份。

## 权限模型

- `guest`：按日期排序查看最新 5 篇日记，并可访问公开显示的年度总结和匿名留言。
- `viewer`：查看全部历史日记、翻译和健康记录。
- `admin`：拥有 viewer 权限，并可创建、编辑、删除、AI 分析、CSV 导出、健康管理、年度总结、音频管理和私人知识索引/搜索等操作。

`/api/auth` 写入签名 HttpOnly Cookie，浏览器通过 `/api/auth/session` 获取角色，且不保存会话令牌或角色到 `localStorage`。这不是 Supabase Auth。应用数据均通过同源服务端 API；匿名留言读取/写入也已迁入 `/api/anonymous-messages`。数据库只保留 anon 对 `anonymous_messages.id/content/created_at` 三列的只读 Data API 权限，应用浏览器不再直接使用 Supabase client。

## 架构

- `app/page.tsx`：轻量入口；`useDiaryController` 管理日记业务状态，`DiaryAppShell` 负责视图组合和切换。
- `app/layout.tsx` 与 `app/globals.css`：初始化并定义全局 Liquid Glass 主题；`DiaryAppShell` 在液态玻璃与原始页面之间切换根节点样式，Portal 弹窗与下拉也同步切换。
- `app/api/`：认证、受 Cookie 会话保护的日记读取/CRUD、AI、翻译、知识索引/搜索/事实回答、CSV 与媒体代理路由。
- `components/`：业务组件与 `components/ui/` 基础组件；年度总结按分析、事件、图库和编辑器拆分在 `components/yearly-summary/`。
- `hooks/`：认证、健康、日记和年度总结 controller hooks。页面通过 `AuthContext` 共享会话状态，服务端逐次校验权限。
- `lib/`：Supabase 访问、AI、媒体、运行时环境变量和业务 API。
- `tests/`：Vitest 自动化测试，按 API、客户端和服务端分组。`tests/e2e/` 包含单独的权限回归工具。
- `test_extra/`：可选的在线翻译检查和手动录入辅助工具。
- `supabase/`：增量迁移、回滚、校验脚本和历史操作记录。

媒体读写通过同源 API：日记按 guest/viewer/admin 规则授权，年度图片对所有角色可读，音频限 admin 并支持单 Range 流式响应；写入、替换和删除要求 admin Cookie。删除若元数据成功而 Storage 清理失败，界面会提示残留路径。三个媒体 Bucket 已在 Batch 5 中设为私有，浏览器 anon 不能直接列出、读取或写入对象。匿名留言列级权限和两个触发器函数的 EXECUTE 收紧迁移均已在生产应用并通过独立 postflight。

生产部署通过 OpenNext 适配到 Cloudflare Workers。详细结构与长期约束见 [`AGENTS.md`](AGENTS.md)。

## 技术栈

- Next.js 16 App Router、React 19、严格 TypeScript
- Tailwind CSS 4、Radix UI、Lucide React
- Supabase PostgreSQL 和 Storage
- ModelScope OpenAI-compatible API 与服务端配置的有序对话模型列表
- 本地 Qwen3-Embedding-0.6B FastAPI 服务（`http://127.0.0.1:8000/embeddings`，用于文档索引和本地开发查询）
- OpenNext、Cloudflare Workers、Workers AI、Wrangler
- Node.js 22+、pnpm 10.20.0

## 本地开发

已有 Supabase 项目按[部署步骤](docs/DEPLOY.md#core-write-upgrade)核对增量迁移。全新项目可按[核心业务恢复说明](docs/DATABASE.md#core-recovery)初始化，私有存储桶需单独配置。按[数据库说明](docs/DATABASE.md#checked-in-sql)核对所需对象，再在未提交的 `.env.local` 中配置以下变量。不要提交真实 URL、密钥、令牌或密码。

本地 `pnpm dev` 优先直接读取 `.env.local` 注入的 `process.env`。只有本地值缺失时才回退到 Cloudflare context；生产 Worker 仍以运行时 bindings 为准。这个顺序避免普通会话校验和 Supabase API 无意义地建立远程 Workers 绑定连接。

开发启动脚本会让 Node 的 `fetch` 遵循现有的 `HTTP_PROXY`、`HTTPS_PROXY` 和 `NO_PROXY` 环境变量。在 WSL 中如果日记接口因直连 Supabase 失败而返回 500，确认代理可用后重启 `pnpm dev` 即可应用该设置；生产 Worker 的构建与运行不使用这个启动脚本。

```dotenv
SUPABASE_URL=
MODELSCOPE_TOKEN_API_KEY=
MODELSCOPE_CHAT_MODEL=
AUTH_PASSWORD_ADMIN=
AUTH_PASSWORD_VIEWER=
SESSION_SECRET=
SESSION_VERSION=
SUPABASE_SERVICE_ROLE_KEY=
APP_ORIGIN=
```

| 变量 | 用途 | 要求 |
|---|---|---|
| `SUPABASE_URL` | Supabase 项目 URL | 服务端 API 必需；不再注入浏览器构建 |
| `SUPABASE_ANON_KEY` | Supabase anon 凭据 | 应用运行不需要；仅旧的操作审计脚本/直接访问回归需要 |
| `MODELSCOPE_TOKEN_API_KEY` | AI 分析、翻译和事实回答生成 | 启用对应功能时必需；仅服务端运行时 |
| `MODELSCOPE_CHAT_MODEL` | ModelScope 对话模型优先级列表，使用英文逗号分隔 | 启用对应功能时必需；仅服务端运行时，不提供代码默认值 |
| `AUTH_PASSWORD_ADMIN` | 管理员密码 | 启用管理员模式时必需；仅服务端运行时 |
| `AUTH_PASSWORD_VIEWER` | 浏览者密码 | 启用浏览者模式时必需；仅服务端运行时 |
| `SESSION_SECRET` | Cookie 会话 HMAC 密钥 | 必需；仅服务端运行时，至少 32 字节 |
| `SESSION_VERSION` | 会话整体失效版本 | 必需；仅服务端运行时；认证密码变更后递增 |
| `SUPABASE_SERVICE_ROLE_KEY` | 受信任服务端 Supabase client | 受保护后端 API 必需；绝不进入浏览器 |
| `APP_ORIGIN` | 生产写请求 Origin 边界 | 必需；仅服务端运行时 |

安装并启动：

```bash
pnpm install
pnpm dev
```

本地搜索、回顾和索引还需要单独启动上述 FastAPI 服务。索引会写入所连接的 Supabase 项目，操作前请核对目标环境。生产环境仅支持查询和查看索引状态。

保留 `pnpm-lock.yaml`，不要添加 npm 或 Yarn lockfile。

验证命令：

```bash
pnpm build
pnpm lint
pnpm test
pnpm cf:build
```

- `pnpm build` 先通过 `prebuild` 运行 `pnpm cf-typegen` 生成忽略提交的 `cloudflare-env.d.ts`，再生成并验证 `.next/`；它不生成可部署的 OpenNext Worker。
- `pnpm cf:build` 生成 `.open-next/worker.js` 和 `.open-next/assets`。
- `next.config.mjs` 不再忽略 TypeScript build errors；构建会执行类型验证。
- `pnpm lint` 使用 ESLint 9、Next.js Core Web Vitals 和 TypeScript flat config。

如需验证 ModelScope 的完整应用调用链，先运行本地 `pnpm dev`，再执行 `pnpm test:modelscope-route`。该脚本只允许连接 `localhost`/`127.0.0.1`，通过正式认证和 `/api/translate` 路由发起固定测试文本，不读取或输出 Token。翻译请求受交互限流，每次尝试模型都消耗一次每日额度。

可选回归检查

- 安装 PostgreSQL 服务端工具后，用普通用户执行 `bash scripts/test-core-db.sh`，在临时空库验证核心表、授权与事务。
- 已有 Playwright 和 Firefox 的环境中，运行 `pnpm build` 和 `pnpm start -H 127.0.0.1 -p 3178` 后，在另一个终端执行 `node tests/e2e/diary-editor.mjs`。脚本拦截 API 并使用模拟日记。

## 数据库和存储

表结构、访问权限、媒体路径和变更检查见[数据库与存储](docs/DATABASE.md)。索引维护仅在本地开发环境开放。旧主题时间线相关数据已永久删除，回滚前须确认代码兼容现有数据库。

## Cloudflare Workers 部署

```text
Next.js source
→ pnpm cf:build
→ .open-next/worker.js + .open-next/assets
→ Cloudflare Workers
```

仅验证构建产物时执行以下命令。实际发布和回滚请遵循[部署流程](docs/DEPLOY.md#deployment-procedure)。

```bash
pnpm cf:build
pnpm exec wrangler deploy --dry-run
```

`SUPABASE_URL`、service-role、认证和 ModelScope 配置均由服务端运行时读取，不再通过 `next.config.mjs` 注入浏览器构建。本地 Next.js 从 `.env.local` 读取 `MODELSCOPE_CHAT_MODEL`，部署后的 Worker 从同名 runtime variable 读取；调整模型顺序不需要修改源代码。Worker 部署配置声明了 Workers AI `AI` binding；该 binding 只在部署后的知识查询路径使用。本地 `pnpm dev` 的查询和索引均依赖回环 FastAPI 服务，不需要 Cloudflare Access、远程开发代理或 TUN。

已确认生产 Worker 为 `diaryproject`，自定义域名为 `diary.wuzhizhii.com`，未配置单独的 zone route，并存在可回滚的历史版本。Workers Builds 当前连接 GitHub `DazhiWu/diaryProject` 的 `main` 分支，root directory 为 `/`，build command 为 `pnpm run cf:build`，deploy command 为 `node scripts/deploy-worker.mjs`。部署阶段直接调用已检入的 Wrangler wrapper，复用前一步生成的 `.open-next` 产物，避免 `pnpm run deploy` 的 `predeploy` 生命周期再次执行 OpenNext 构建；不能使用 `opennextjs-cloudflare deploy`。完整流程见 [`docs/DEPLOY.md`](docs/DEPLOY.md)。

## 文档导航

- [`docs/PRIVATE_RECALL_ASSISTANT.md`](docs/PRIVATE_RECALL_ASSISTANT.md)：当前回顾助手的目标、检索流程、成本上限及暂停功能边界。
- [`AGENTS.md`](AGENTS.md)：架构摘要、开发约束和文档维护规则。
- [`docs/DATABASE.md`](docs/DATABASE.md)：数据库、RLS、Storage 与访问模式。
- [`docs/DEPLOY.md`](docs/DEPLOY.md)：OpenNext、Wrangler、环境变量与部署流程。
- [年度总结读后感提示词](docs/2026_YEARLY_READING_PROMPT.md)：可选的手动整理流程，向外部服务提供 CSV 前请检查隐私内容。

## 许可证

MIT

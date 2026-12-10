# AGENTS.md

## Project overview

This is a personal diary application built with Next.js and Supabase. It supports diary CRUD, image/audio uploads, search/calendar views, health tracking, anonymous messages, CSV export, yearly summaries, and an admin-only private knowledge index plus cited on-demand recall answers. Server API routes call an ordered runtime-configured ModelScope chat-model list for title/emotion analysis, translation, and grounded answer generation. Local development uses the Qwen3-Embedding-0.6B FastAPI service for indexing and queries without reranking; deployed queries use Workers AI Embedding and reranking. Guest, viewer, and admin UI modes use simple password checks.

## Active knowledge-product boundary

The active product is the on-demand private diary recall assistant described in [`docs/PRIVATE_RECALL_ASSISTANT.md`](docs/PRIVATE_RECALL_ASSISTANT.md). The retired theme-timeline, observation-review, aggregation/comparison, and Ollama route has been removed from the runtime and repository. Migration `20260923064445_retire_phase3_understanding.sql` permanently removed its production tables, functions, and historical rows; do not restore an older Worker that depends on them.

`lib/knowledgeRecall.ts` owns ephemeral rule-based scope/direction planning; `lib/server/knowledgeRecall.ts` bounds multi-direction search and seven-day follow-up excerpt retrieval. Primary search runs before sequential expansion. Local `pnpm dev` uses normalized local query embeddings and vector order; production Workers AI has 20-second Embedding and eight-second reranking deadlines with classified safe errors. Optional transient retrieval failures retain existing evidence only with explicit partial-retrieval disclosure. Answers expose resolved scope/selected evidence counts and accept optional current-experience context. No additional planning model or persistent knowledge is created.

## Tech stack

- Next.js 16 App Router, React 19, strict TypeScript, Tailwind CSS 4
- pnpm 10.20.0 and Node.js 22+
- Supabase PostgreSQL and Storage
- ModelScope OpenAI-compatible API with an ordered server runtime model list; local Qwen3-Embedding-0.6B FastAPI service
- Cloudflare Workers and Workers AI through OpenNext and Wrangler

## Development environment

- Prefer WSL Ubuntu for development and OpenNext checks.
- Install with `pnpm install`; preserve `pnpm-lock.yaml` and do not add npm/Yarn lockfiles.
- Run with `pnpm dev`.
- Use `pnpm build` for Next.js validation and `pnpm cf:build` for the Cloudflare artifact.
- Keep local values in ignored `.env.local` files and never commit credentials.

## Project structure

- `app/`: App Router application, styles, and API routes.
- `components/`: business and UI components, including the administrator knowledge-base view.
- `hooks/`: authentication state and health-condition hooks.
- `lib/`: Supabase access, business APIs, media, environment lookup, AI, and utilities.
- `public/`: static assets, including the currently referenced generic placeholder.
- `test_extra/`: partial SQL helpers, experiments, and UI automation; not a complete migration/test suite.
- `docs/`: detailed database/storage and deployment documentation.
- `next.config.mjs`, `open-next.config.ts`, `wrangler.jsonc`: deployment configuration.

## Architecture summary

- `app/page.tsx` is a small entry point; `useDiaryController` owns diary behavior and `DiaryAppShell` composes list/calendar/create/edit/detail, export, yearly-summary, message, and audio views.
- `app/layout.tsx` starts the global Liquid Glass visual mode. `DiaryAppShell` defaults to Liquid Glass and toggles the `liquid-glass` class on the document root for the original-page comparison mode; `app/globals.css` applies the active mode to shared primitives and portaled dialogs/selects/toasts without changing business behavior or layout.
- `HealthDateRangePicker` is shared by health-condition editing and CSV export. It accepts a start/end pair from 2024-11-01 onward, normalizes reverse-order selection, and supports a consumer-supplied maximum date; calendar health legends include only conditions overlapping the visible month.
- Browser application data access uses same-origin APIs, including anonymous messages. The database is intended to retain direct anon SELECT only for `anonymous_messages.id/content/created_at`; the application no longer ships a shared Supabase browser client or local diary backup.
- ModelScope-backed routes keep the token and ordered `MODELSCOPE_CHAT_MODEL` list server-side, enforce 50,000-character analysis/translation input and 500-character factual questions, use a 30-second timeout for analysis/translation and a 75-second timeout for each factual-answer model attempt, and share five interactive calls per IP per 60 seconds through `AI_RATE_LIMITER`. Factual answers request at most 800 Chinese characters and use a 2,000-token completion budget for ordinary models; configured `deepseek-ai/*` reasoning models receive 8,000 tokens so private reasoning can finish before the required final JSON. The application reads only final `content` and never exposes or logs `reasoning_content`. Explicit fallback is allowlisted: network/timeout, HTTP 404/408/410/425/429/5xx, explicit model-level provider codes, unreadable or malformed response bodies at the SDK boundary, missing/blank completion content, invalid analysis output, and invalid factual-answer JSON/citations advance. OpenAI SDK transport errors are classified by runtime type so Worker minification cannot hide abort/connection failures. Authentication/configuration/quota, ambiguous request-contract HTTP failures, database failures, local `HttpError`, and unknown program errors remain terminal with safe user feedback. Per-model safe logs record outcome and elapsed milliseconds without prompts, diary evidence, provider response text, or credentials. The download route returns safely escaped CSV with byte-accurate length.
- `/api/auth` writes a signed HttpOnly Cookie and `/api/auth/session` is the browser role source. This is not Supabase Auth; sessions use `SESSION_VERSION`, not a database session table.
- Images are compressed to WebP in the browser and referenced by relative paths. New uploads use insert-only semantics; explicit replacement routes use upsert on the existing path.
- Diary detail timestamps intentionally apply the product-required `+16` hour adjustment.
- Diary and yearly media read through the fixed `Diary_Images` and `Summary_Images` bucket proxies; diary inherits latest-five/viewer/admin access, yearly is readable by all roles, and audio is admin-only with single-range streaming. All three media buckets are private; browser anon Storage access is denied.
- Yearly routes scope every nested event, section, opinion, and image mutation to the summary identified by the URL year. Yearly photos use `Summary_Images/<year>/<sequence>.webp` with a service-role-only atomic per-year sequence. The administrator picker lists and previews `Diary_Images/<year>/` in ascending diary-date order through authorized APIs. Recorded source paths restore checked selections and scope removal to gallery copies. The browser stamps the diary date or the manual batch date onto each WebP. Upload tokens and unique source paths make retries reuse the saved gallery row. Request parsers centrally enforce byte, character, date, array, file-size, MIME, and extension limits before writes.
- The admin-only knowledge base uses queued diary indexing, newline-first chunks, SHA-256 idempotency, 1024-dimensional Qwen3 embeddings, exact vector scans plus literal keyword fusion, optional date filters, and source-diary navigation. Local `pnpm dev` sends document and query inputs to `http://127.0.0.1:8000/embeddings`, normalizes query vectors, and intentionally skips reranking. The deployed Worker uses Workers AI Qwen3 query embeddings and BGE reranking. Both paths ask the existing Supabase RPC for 20 fused candidates, merge adjacent hits, and keep at most two independent results per diary. `rerankApplied` records the environment-dependent ranking path; no query vector is returned.
- Administrator factual answers reuse that search pipeline and pass at most eight bounded recall excerpts to the configured ModelScope chat models. After authorization, validation, and rate limiting, `/api/knowledge/answer` streams padded NDJSON start, progress, and heartbeat events every ten seconds before its final result or safe error event, preventing quiet multi-search/model-fallback requests from being canceled by an idle network intermediary. The browser displays the current retrieval, evidence-selection, generation, fallback, or citation-validation stage plus elapsed seconds; heartbeats repeat the latest stage. Progress contains only stage names, bounded counts, attempt position, and model ID, never the question, diary text, prompt, reasoning, provider body, error detail, or credential. The server assigns `S1`–`S8`, treats diary text as untrusted quoted data, and validates structured output plus inline citation IDs inside each model attempt. Expected JSON/citation-contract failures switch models without logging or displaying unvalidated text; unexpected parser/program errors remain terminal. Accepted IDs map back to server-owned metadata, and valid insufficient-evidence output returns the fixed non-answer. Zero-candidate requests do not contact or reserve ModelScope. Answers, citations, and conversations are not persisted.
- The retired persistent-understanding schema and derived rows were deleted from production by `20260923064445_retire_phase3_understanding.sql`. Its runtime route, UI, review/comparison logic, Ollama integration, legacy migrations, and archived designs are removed; no active code may depend on those deleted objects.
- One local-development administrator sync click runs sequential API batches of up to ten sources without a batch/source cap, stopping only when the queue is empty, three consecutive source failures occur, or a request fails. Individual tasks and batches remain at least two seconds apart. Production is status/search/factual-answer-only: it disables sync, rebuild, and retry controls, and production index-maintenance POST requests return `409`. While syncing locally, the status card bypasses caches and polls every two seconds; every exit path performs a final refresh. Indexed-source progress is the current completed-job count, not the historical non-null `last_indexed_at` count. A failed source is not automatically retried; processing continues until three consecutive failures stop the click and requeue the remaining claimed sources. Manual failed-job retry retains the existing tail-of-queue behavior. Direct knowledge search defaults to `2024-11-04` through the browser's local current date, while keeping both fields editable.
- New `knowledge_index_jobs.last_error` values are bounded structured JSON with category, safe status/code, an upstream-error excerpt, and a diary-content excerpt for diagnosis. Credential-like values are redacted, while legacy rows may still contain the generic `Knowledge indexing failed` text.
- Every ModelScope analysis, translation, and factual-answer generation HTTP attempt must first reserve one slot from the Supabase-backed Beijing-calendar-day budget. Ordered model fallback therefore consumes one slot per attempted model. The hard safety limit is 180 calls per day across all Worker instances; quota denial/unavailability stops fallback, while zero-candidate answers, local Embedding, and Workers-AI-only retrieval do not reserve ModelScope quota.
- Yearly UI state/mutations live in `useYearlySummaryController`; analysis, event, gallery, and editor views live under `components/yearly-summary/`.
- Batch 3 completed media invariants on 2026-07-13, Batch 4 completed authorized media/health/yearly APIs, and Batch 5 completed production Storage plus table least-privilege hardening on 2026-07-15. The private knowledge-index migration and first Worker batch deployed on 2026-07-20; one-source indexing, search, and source navigation passed.

## Database and storage

Supabase stores diary, AI, health, message, audio, yearly-summary, and private knowledge-index records. The three media buckets are private with no anon Storage object policy. Sensitive application tables have no anon/authenticated grants or policies. Production anon message access is column-level SELECT on `id/content/created_at` only; inserts use the same-origin API and the 1–2000 database constraint. PUBLIC, anon, and authenticated cannot execute privileged application functions directly. The knowledge-index migration is applied in production and its least-privilege postflight passed. Read `docs/DATABASE.md` before altering any database or Storage boundary.

Read [`docs/DATABASE.md`](docs/DATABASE.md) before changing queries, tables, RLS, buckets, paths, or access boundaries.

## Deployment

Production targets Cloudflare Workers through OpenNext. Worker `diaryproject` uses custom domain `diary.wuzhizhii.com`, no separate zone route, `.open-next/worker.js`, `.open-next/assets`, and `nodejs_compat`. Historical versions support rollback. Workers Builds is confirmed on GitHub `DazhiWu/diaryProject`, branch `main`, root `/`, with build command `pnpm run cf:build` and deploy command `node scripts/deploy-worker.mjs`; the direct wrapper deployment reuses the completed OpenNext artifact instead of triggering the package `predeploy` build again.

Read [`docs/DEPLOY.md`](docs/DEPLOY.md) before changing builds, variables, API runtime behavior, OpenNext, Wrangler, Workers Builds, or domains.

## Environment variables

| Variable | Purpose | Required |
|---|---|---|
| `SUPABASE_URL` | Shared Supabase client URL | Yes |
| `SUPABASE_ANON_KEY` | Operator-only direct-access regression credential | Not required by the application |
| `MODELSCOPE_TOKEN_API_KEY` | Server-side ModelScope credential | For AI analysis, translation, and factual answers |
| `MODELSCOPE_CHAT_MODEL` | Server-only English-comma-separated ModelScope chat-model priority list | For AI analysis, translation, and factual answers; no source-code default |
| `AUTH_PASSWORD_ADMIN` | Admin password | For admin mode |
| `AUTH_PASSWORD_VIEWER` | Viewer password | For viewer mode |
| `SESSION_SECRET` | Cookie-session HMAC key | Yes, server-only |
| `SESSION_VERSION` | Session revocation version | Yes, server-only |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server Supabase client | For protected backend APIs, server-only |
| `APP_ORIGIN` | Production state-changing request Origin | Yes, server-only |

Never record values or substitute a service-role key for the anon key. See `docs/DEPLOY.md` for stage/secrecy details.

## Common commands

```bash
pnpm install
pnpm dev
pnpm build
pnpm lint
pnpm test
pnpm start
pnpm cf:build
pnpm cf-typegen
pnpm preview
pnpm run deploy
pnpm test:modelscope-route
```

`pnpm test:modelscope-route` is an optional live local integration check. It accepts only `localhost`/`127.0.0.1`, authenticates through `/api/auth`, calls `/api/translate`, and never reads or prints the ModelScope token. It consumes one interactive rate-limit slot and one ModelScope daily-budget slot, so do not treat it as part of the routine offline test suite.

## Important conventions

- Use pnpm, Node.js 22+, strict TypeScript, `@/*`, and the App Router structure.
- Preserve component, hook, and `lib/` boundaries unless the user explicitly requests an architectural change.
- Preserve table/bucket names unless a coordinated migration is requested.
- Keep `pnpm lint` passing with the ESLint flat configuration in `eslint.config.mjs`; legacy experimental files under `test_extra/` are excluded.
- Do not commit `.env*`, credentials, `.open-next/`, or Wrangler state.
- Verify `pnpm build` and `pnpm cf:build` for server-route, environment, or deployment changes.

## Known issues and risks

- Anonymous-message API writes require deployment of `ANONYMOUS_MESSAGE_RATE_LIMITER`; production fails closed when the binding or trusted Cloudflare IP is unavailable.
- AI analysis, translation, knowledge search, and factual answers require the `AI_RATE_LIMITER` binding in production and fail closed if the binding or trusted Cloudflare IP is unavailable.
- Administrator bulk indexing is outside the per-IP interactive limiter and uses the separately maintained local FastAPI Embedding service plus the local Next.js development server. It is deliberately paced and circuit-broken but still runs on the request path; monitor long runs and do not add or edit diaries during the maintenance window. Failed sources remain manually retryable and do not block diary writes. If a full rebuild request is interrupted by network failure, rerun the full rebuild locally after connectivity returns.
- Migration `20260720134848_modelscope_daily_quota.sql` is applied in production as `20260720141701_modelscope_daily_quota`. Any environment using ModelScope analysis, translation, or factual answers must apply it before deploying source that imports `modelScopeQuota.ts`; otherwise those features intentionally return a quota-check-unavailable error without contacting the provider.
- `MODELSCOPE_CHAT_MODEL` must contain at least one non-empty model name. Local `.env.local` and the deployed Worker runtime variable use the same comma-separated format and order. OpenAI SDK automatic retries remain disabled; explicit fallback reserves before every attempt and defaults unknown errors to terminal. Complete allowlisted exhaustion reports `所有模型 API 调用失败`; model-service 401, ambiguous 400/403/405/409/415/422, configuration/quota failures, and unexpected local exceptions do not consume another model unless a safe provider code explicitly identifies a model-level unavailable/unsupported condition.
- The fixed `127.0.0.1` Embedding endpoint is maintained outside this repository and serves local document indexing plus local-development queries. Local query search intentionally skips the Workers AI binding and reranker. Deployed search requires the configured Workers AI `AI` binding and never attempts to reach loopback.
- Workers AI uses Cloudflare's daily free allocation unless the account is on a paid plan. Keep interactive knowledge search and factual answers behind `AI_RATE_LIMITER`, monitor Neuron usage, and do not add REST credentials or provider keys.
- `next.config.mjs` does not initialize OpenNext Cloudflare development bindings. Local query Embedding uses the loopback FastAPI service; runtime bindings remain available in the deployed OpenNext Worker.
- `lib/runtimeEnv.ts` must keep non-production `process.env` lookup ahead of `getCloudflareContext()`. Local `.env.local` values cover sessions, Supabase, and ModelScope without opening remote binding connections; missing local values may fall back to Cloudflare context, while production keeps bindings authoritative. Reversing this order adds one remote proxy attempt per environment-variable read and made ordinary local API requests wait several seconds.
- `cloudflare-env.d.ts` is generated and ignored. The `prebuild` lifecycle runs `pnpm cf-typegen` so clean clones derive `CloudflareEnv`, including the Workers AI binding, from `wrangler.jsonc` before any Next.js type check.
- Deployment uses `scripts/deploy-worker.mjs`, which sets Wrangler's `OPEN_NEXT_DEPLOY` guard and deploys the already-built OpenNext artifact directly. Do not restore `opennextjs-cloudflare deploy`: its environment-loading platform proxy connects to the remote AI binding and fails in non-interactive builds when `workers.dev` is protected by Cloudflare Access. The project has no OpenNext remote cache binding that requires its cache-population step.
- `pnpm audit` is currently clean because `package.json` pins narrowly scoped patched transitive versions for the Next.js/OpenNext/ESLint toolchain. Keep those overrides exact and revalidate them after dependency upgrades. The latest OpenNext chain still pins deprecated `glob@9.3.5` and `node-domexception@1.0.0`; do not force incompatible major-version overrides merely to silence install warnings.
- The 2026-07-20 quota rollout snapshot had 195 completed, 344 pending, 56 failed, and no processing knowledge jobs. A quota-stopped sync returned the claimed source to pending without increasing failed or processing counts. Continue any administrator backfill from the local development server in monitored batches rather than as an unobserved bulk operation.
- The retained direct anon message read relies on column grants plus RLS; UI roles are not authorization.
- Public unoptimized images can affect bandwidth/performance.
- Supabase security advisors intentionally report `rls_enabled_no_policy` information for deny-by-default application tables; the former anonymous INSERT and public SECURITY DEFINER execution warnings are resolved.
- `diaryInfo` is a preserved legacy keepsake with no browser-direct grant or policy; any future viewer/admin display must use a Cookie-authorized service-role API. `rss_articles` belongs to another project and is out of scope.
- The `diary_image_paths.diary_id` foreign key has a covering index. Its immediate post-creation `unused_index` advisor item is informational until production query statistics record use.
- Cloudflare Workers Builds API reads confirm GitHub `DazhiWu/diaryProject`, branch `main`, root `/`, build command `pnpm run cf:build`, and production deploy command `node scripts/deploy-worker.mjs`.

## Documentation map

- [`README.md`](README.md): project introduction, startup instructions, and basic usage.
- [`docs/DATABASE.md`](docs/DATABASE.md): database, RLS, Supabase Storage, and data-access rules.
- [`docs/DEPLOY.md`](docs/DEPLOY.md): Cloudflare, OpenNext, environment variables, and deployment procedures.
- [`docs/FACT_LAYER_PLAN.md`](docs/FACT_LAYER_PLAN.md): implemented administrator-only Fact Layer boundaries, verification requirements, and production acceptance state.

`docs/ARCHITECTURE.md` does not currently exist. Create it only when architecture detail becomes substantial enough to require a dedicated document.

## AI agent instructions

- Before any development task, read `README.md`, `AGENTS.md`, and the `docs/` files relevant to the task.
- Before editing, inspect the actual code, configuration, and Git status; do not rely only on historical chat or older documentation.
- Prefer the smallest necessary change.
- Do not modify files unrelated to the current task.
- Preserve the current architecture, directory structure, naming, and code style unless the user explicitly requests changes.
- Use the package manager and runtime versions currently specified by the project.
- Never write, print, or commit real keys, tokens, passwords, or environment-variable values.
- If code and documentation disagree, treat actual code and configuration as authoritative, then correct the affected documentation in the same task.
- Preserve existing user changes in a dirty worktree and inspect diffs before editing overlapping files.
- After implementation, check whether `README.md`, `AGENTS.md`, or a focused document under `docs/` must be updated.
- Run verification proportional to the change; for deployment-sensitive changes, distinguish `pnpm build` from `pnpm cf:build`.
- At completion, report changed files, reasons, verification performed, and facts still requiring confirmation.

## Documentation update rules

| Change type | Required documentation update |
|---|---|
| Database tables, fields, indexes, RLS, Storage, or media-path changes | Update `docs/DATABASE.md` |
| Cloudflare, OpenNext, Wrangler, build commands, environment variables, or deployment-flow changes | Update `docs/DEPLOY.md` |
| Project goals, startup instructions, or external usage changes | Update `README.md` |
| Directory structure, major modules, development conventions, or AI constraints change | Update `AGENTS.md` |
| Significant architecture change | First update the summary in `AGENTS.md`, then consider creating or updating `docs/ARCHITECTURE.md` |

When one change affects several categories, update every applicable document. Do not copy the same detailed explanation into each file; keep summaries and links in `AGENTS.md` and details in the focused document.

## Documentation maintenance

- `README.md` is for human developers and users.
- `AGENTS.md` is for AI coding assistants and contains the project summary, development constraints, high-value conventions, and documentation navigation.
- `docs/` contains detailed topics such as database, deployment, and architecture.
- Do not repeat long sections of the same content across documents.
- Keep only high-value summaries and entry points in `AGENTS.md`.
- When one topic grows noticeably, move its detail to the corresponding file under `docs/` and link it here.
- Do not record chat history, temporary debugging output, abandoned approaches, or one-time operations.
- Do not mechanically append notes after every conversation; edit, merge, replace, or remove obsolete content first.
- Keep headings and formatting consistent with the existing English section structure.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

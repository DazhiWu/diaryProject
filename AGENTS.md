# AGENTS.md

## Project overview

This is a personal diary application built with Next.js and Supabase. It supports diary CRUD, image/audio uploads, search/calendar views, health tracking, anonymous messages, CSV export, yearly summaries, and an admin-only private knowledge index plus cited on-demand recall answers. Server API routes call an ordered runtime-configured ModelScope chat-model list for title/emotion analysis, translation, and grounded answer generation. Local development uses the Qwen3-Embedding-0.6B FastAPI service for indexing and queries without reranking; deployed queries use Workers AI Embedding and reranking. Guest, viewer, and admin UI modes use simple password checks.

## Active knowledge-product boundary

The active product is the on-demand private diary recall assistant described in [`docs/PRIVATE_RECALL_ASSISTANT.md`](docs/PRIVATE_RECALL_ASSISTANT.md). The retired theme-timeline, observation-review, aggregation/comparison, and Ollama route has been removed from the runtime and repository. Migration `20260923064445_retire_phase3_understanding.sql` permanently removed its production tables, functions, and historical rows; do not restore an older Worker that depends on them.

`lib/knowledgeRecall.ts` plans scope and directions. `lib/server/knowledgeRecall.ts` runs bounded searches and follow-ups. Keep planning ephemeral and disclose partial retrieval.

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
- `tests/`: Vitest coverage for API, client and server behavior. `tests/e2e/` contains separate operational checks.
- `test_extra/`: optional live ModelScope check and manual diary entry helper.
- `supabase/`: [fresh core setup](docs/DATABASE.md#core-recovery), incremental SQL, verification and operator records. Never replay the directory as a bootstrap script.
- `docs/`: detailed database/storage and deployment documentation.
- `next.config.mjs`, `open-next.config.ts`, `wrangler.jsonc`: deployment configuration.

## Architecture summary

- `app/page.tsx` is a small entry point; `AuthContext` shares one session read. `useDiaryController` owns diary behavior and `DiaryAppShell` composes list/calendar/create/edit/detail, export, yearly-summary, message, and audio views.
- `app/layout.tsx` starts the global Liquid Glass visual mode. `DiaryAppShell` defaults to Liquid Glass and toggles the `liquid-glass` class on the document root for the original-page comparison mode; `app/globals.css` applies the active mode to shared primitives and portaled dialogs/selects/toasts without changing business behavior or layout.
- `HealthDateRangePicker` is shared by health-condition editing and CSV export. It accepts a start/end pair from 2024-11-01 onward, normalizes reverse-order selection, and supports a consumer-supplied maximum date; calendar health legends include only conditions overlapping the visible month.
- Browser application data access uses same-origin APIs, including anonymous messages. The database is intended to retain direct anon SELECT only for `anonymous_messages.id/content/created_at`; the application no longer ships a shared Supabase browser client or local diary backup.
- `lib/server/modelScopeClient.ts` owns explicit ordered fallback and per-attempt quota reservation. Keep SDK retries disabled and unknown failures terminal. Never log prompts, evidence, reasoning, credentials or provider bodies. See [provider rules](docs/DEPLOY.md#environment-variables).
- `/api/auth` writes a signed HttpOnly Cookie and `/api/auth/session` is the browser role source. This is not Supabase Auth; sessions use `SESSION_VERSION`, not a database session table.
- Keep the diary editor’s upload tokens stable across retries. Commit ordered paths through `save_diary_media` before Storage cleanup. Images are compressed to WebP in the browser and referenced by relative paths. New uploads use insert-only semantics; explicit replacement routes use upsert on the existing path.
- Diary detail timestamps intentionally apply the product-required `+16` hour adjustment.
- Diary and yearly media read through the fixed `Diary_Images` and `Summary_Images` bucket proxies; diary inherits latest-five/viewer/admin access, yearly is readable by all roles, and audio is admin-only with single-range streaming. Public event photos resolve only saved selections by event ID and index through the event proxy. All three media buckets are private; browser anon Storage access is denied.
- Yearly routes scope every nested event, section, opinion, and image mutation to the summary identified by the URL year. Yearly photos use `Summary_Images/<year>/<sequence>.webp` with a service-role-only atomic per-year sequence. The administrator picker lists and previews `Diary_Images/<year>/` in ascending diary-date order through authorized APIs. Recorded source paths restore checked selections and scope removal to gallery copies. The browser stamps the diary date or the manual batch date onto each WebP. Upload tokens and unique source paths make retries reuse the saved gallery row. Request parsers centrally enforce byte, character, date, array, file-size, MIME, and extension limits before writes.
- `lib/server/knowledgeSearch.ts` handles hybrid search. Local development uses normalized loopback embeddings without reranking. Production uses Workers AI. Keep the local-only index maintenance guard and the [queue and diagnostic privacy rules](docs/DATABASE.md#private-knowledge-index).
- `lib/server/knowledgeAnswer.ts` validates answers and server-owned citations within each model attempt. Keep NDJSON progress free of user content and preserve the [stream and evidence contract](docs/PRIVATE_RECALL_ASSISTANT.md#implemented-request-flow).
- Every ModelScope analysis, translation, and factual-answer generation HTTP attempt must first reserve one slot from the Supabase-backed Beijing-calendar-day budget. Ordered model fallback therefore consumes one slot per attempted model. The hard safety limit is 180 calls per day across all Worker instances; quota denial/unavailability stops fallback, while zero-candidate answers, local Embedding, and Workers-AI-only retrieval do not reserve ModelScope quota.
- Use `save_yearly_analysis` for atomic section and opinion edits. Yearly UI state/mutations live in `useYearlySummaryController`; analysis, event, gallery, and editor views live under `components/yearly-summary/`.

## Database and storage

Use same-origin APIs and server-only service-role access. Keep all three media buckets private. The sole direct anon application read is limited to three anonymous-message columns.

Read [`docs/DATABASE.md`](docs/DATABASE.md) before changing queries, tables, RLS, buckets, paths, or access boundaries.

## Deployment

Workers Builds publishes `main` via OpenNext. Keep the build and deploy steps separate. The deploy wrapper reuses the artifact without opening a remote AI proxy.

Read [`docs/DEPLOY.md`](docs/DEPLOY.md) before changing builds, variables, API runtime behavior, OpenNext, Wrangler, Workers Builds, or domains.

## Environment variables

See the [runtime variable table](docs/DEPLOY.md#environment-variables) and [local setup](README.md#本地开发). Keep operator-only anon credentials separate from the service role.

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

`pnpm test:modelscope-route` is an optional live localhost translation check. It uses interactive rate limiting and consumes daily quota per model attempted. Keep it outside offline tests.

## Important conventions

- Use pnpm, Node.js 22+, strict TypeScript, `@/*`, and the App Router structure.
- Preserve component, hook, and `lib/` boundaries unless the user explicitly requests an architectural change.
- Preserve table/bucket names unless a coordinated migration is requested.
- Keep `pnpm lint` passing with the ESLint flat configuration in `eslint.config.mjs`; legacy experimental files under `test_extra/` are excluded.
- Do not commit `.env*`, credentials, `.open-next/`, or Wrangler state.
- Verify `pnpm build` and `pnpm cf:build` for server-route, environment, or deployment changes.

## Known issues and risks

- Use local calendar dates for diaries (`lib/diaryDate.ts` and `localDateInputValue`). Keep both year selectors dynamic from 2024. Test January navigation and early-morning saves.
- Anonymous-message API writes require deployment of `ANONYMOUS_MESSAGE_RATE_LIMITER`; production fails closed when the binding or trusted Cloudflare IP is unavailable.
- AI analysis, translation, knowledge search, and factual answers require the `AI_RATE_LIMITER` binding in production and fail closed if the binding or trusted Cloudflare IP is unavailable.
- Monitor local index maintenance and avoid diary writes during a run. Check current queue status before retrying. Diagnostic rows can contain private text.
- The fixed `127.0.0.1` Embedding endpoint is maintained outside this repository and serves local document indexing plus local-development queries. Local query search intentionally skips the Workers AI binding and reranker. Deployed search requires the configured Workers AI `AI` binding and never attempts to reach loopback.
- `next.config.mjs` does not initialize OpenNext Cloudflare development bindings. Local query Embedding uses the loopback FastAPI service; runtime bindings remain available in the deployed OpenNext Worker.
- `lib/runtimeEnv.ts` must keep non-production `process.env` lookup ahead of `getCloudflareContext()`. Local `.env.local` values cover sessions, Supabase, and ModelScope without opening remote binding connections; missing local values may fall back to Cloudflare context, while production keeps bindings authoritative. Reversing this order adds one remote proxy attempt per environment-variable read and made ordinary local API requests wait several seconds.
- `cloudflare-env.d.ts` is generated and ignored. The `prebuild` lifecycle runs `pnpm cf-typegen` so clean clones derive `CloudflareEnv`, including the Workers AI binding, from `wrangler.jsonc` before any Next.js type check.
- Deployment uses `scripts/deploy-worker.mjs`, which sets Wrangler's `OPEN_NEXT_DEPLOY` guard and deploys the already-built OpenNext artifact directly. Do not restore `opennextjs-cloudflare deploy`: its environment-loading platform proxy connects to the remote AI binding and fails in non-interactive builds when `workers.dev` is protected by Cloudflare Access. The project has no OpenNext remote cache binding that requires its cache-population step.
- Keep dependency overrides narrow and revalidate with `pnpm audit` after upgrades.
- The retained direct anon message read relies on column grants plus RLS; UI roles are not authorization.
- Public unoptimized images can affect bandwidth/performance.
- `diaryInfo` is a preserved legacy keepsake with no browser-direct grant or policy; any future viewer/admin display must use a Cookie-authorized service-role API. `rss_articles` belongs to another project and is out of scope.

## Documentation map

- [`README.md`](README.md): project introduction, startup instructions, and basic usage.
- [`docs/DATABASE.md`](docs/DATABASE.md): database, RLS, Supabase Storage, and data-access rules.
- [`docs/DEPLOY.md`](docs/DEPLOY.md): Cloudflare, OpenNext, environment variables, and deployment procedures.
- [`docs/PRIVATE_RECALL_ASSISTANT.md`](docs/PRIVATE_RECALL_ASSISTANT.md): recall scope, retrieval, citations, streaming and verification.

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

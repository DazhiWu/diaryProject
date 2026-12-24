# Database and Storage

## Overview

The application uses Supabase PostgreSQL and Storage through same-origin server APIs. Production metadata, policies, grants, constraints, indexes, and buckets were inspected read-only on 2026-07-12 and rechecked during Batch 5 on 2026-07-15. The repository still lacks a complete historical migration chain, so future schema changes must be exported as authoritative migrations rather than inferred from this document.

The application does not create a Supabase Auth session. `/api/auth` authenticates the configured viewer/admin passwords and writes a signed HttpOnly Cookie; `/api/auth/session` exposes only the resolved role to the browser. Application data, including anonymous-message reads and writes, uses server routes backed by the server-only service-role client. The repository retains `SUPABASE_ANON_KEY` only for operator direct-access regression, not browser runtime access.

## Production tables

All listed production tables have RLS enabled.

### Diary

`diaryContent`:

| Field | Production type | Notes |
|---|---|---|
| `id` | `BIGINT` | Identity primary key |
| `date` | `DATE` | Unique; indexed descending as `idx_diary_date_desc` |
| `subtitle` | `TEXT` | Nullable; included in search |
| `content` | `TEXT` | Nullable in production, required by the TypeScript model |
| `modifiedAt` | `TIMESTAMP` | Nullable mixed-case field |
| `created_at` | `TIMESTAMPTZ` | Defaults to `now()` |
| `image_paths` | `JSONB` | Defaults to `[]`; TypeScript treats it as a string array |

`diary_AI_analysis` uses a `BIGINT` identity primary key plus nullable `diary_id`, `summary`, and `emotion`, with `created_at TIMESTAMPTZ DEFAULT now()`. Its foreign key to `diaryContent.id` uses `ON DELETE NO ACTION`; application code explicitly removes analysis rows before deleting a diary.

The application assumes one diary per date and handles PostgreSQL `23505`; production confirms the `diaryContent_date_key` unique constraint.

### Health and anonymous messages

`health_conditions` has `TEXT` primary key `id`, required `condition`, `start_date`, `end_date`, and `color`, plus nullable `created_at TIMESTAMPTZ DEFAULT now()`.

`anonymous_messages` has a `BIGINT` primary key, required `content`, required `created_at TIMESTAMPTZ DEFAULT now()`, nullable `user_agent`/`ip_address`, and a validated 1–2000-character trimmed-content check.

### Audio

`audio_messages` has a UUID primary key defaulting to `gen_random_uuid()`, required `title`, `author`, `date DATE`, `audio_path`, and `duration NUMERIC`, plus nullable `created_at TIMESTAMPTZ DEFAULT now()`.

### Yearly summaries

- `yearly_summaries`: integer primary key, unique required `year VARCHAR`, created/updated timestamps, and `last_image_sequence bigint` for atomic per-year upload numbering.
- `important_events`: integer primary key; required summary ID, start/end dates, description; indexed summary ID. The [event migration](../supabase/migrations/20261224114658_event_dates_photos.sql) adds sorted distinct `event_dates` (null keeps the original inclusive range) and ordered `photo_paths`. Start and end bound the selection. The admin picker and writes match paths against committed diary images on selected dates. The public event proxy resolves the event ID and zero-based index against the saved selection and checks current diary ownership before streaming. Only admins receive source paths. No gallery copies are created. Removing a source can leave a stale reference until dates are reconfirmed.
- `ai_analysis_sections`: integer primary key; required summary ID, title, content; indexed summary ID.
- `ai_analysis_opinions`: integer primary key; required section ID, content, analysis; indexed section ID.
- `yearly_images`: integer primary key, required summary ID, required unique `storage_path`, required legacy `alt`, and timestamps. Optional `photo_date`, `source_diary_path`, and `upload_token` store the stamped date, diary link, and manual retry identity. The summary ID is indexed. Partial unique indexes prevent repeated source copies or retry tokens within one year. A trigger enforces that the path directory matches the summary year.

Production foreign keys from events, sections, and images to `yearly_summaries`, and from opinions to sections, all use `ON DELETE CASCADE`.

Application mutations resolve the URL year to `yearly_summaries.id` and scope every event, section, opinion, and image lookup to that ownership chain. The first administrator creation of an event or analysis section, or the first image upload, ensures the parent year exists. Existing-item mutations return `404` for a missing year or wrong-year child ID before any database or Storage mutation.

### Other production tables

The inspected Supabase project also contains `diaryInfo` and `rss_articles`. Current application source does not query either table. `diaryInfo` is a preserved legacy keepsake: RLS is enabled with no policy and PUBLIC/anon/authenticated have no table or identity-sequence privilege, so only trusted service-role access remains. Because application login uses a custom Cookie rather than Supabase Auth, any future viewer/admin display must use a Cookie-authorized same-origin API. `rss_articles` belongs to another project and is intentionally out of scope for this repository.

## Active recall access pattern

The [private recall assistant](PRIVATE_RECALL_ASSISTANT.md) reuses `search_private_knowledge()` through the existing server search module. It makes at most five date-bounded searches per answer and does not add tables or change RPCs, RLS, grants, storage, or existing indexing eligibility. Follow-up reading is retrieval of indexed excerpts, not unrestricted diary reads. Answers, plans, context, and citations are not persisted. The deleted persistent-understanding runtime does not participate in recall requests or writes.

## Private knowledge index

`supabase/migrations/20260719155837_knowledge_base_index.sql` was applied to production on 2026-07-20 as Supabase migration `20260720125016_knowledge_base_index`. The migration and independent postflight preserved all 595 source diaries.

The migration enables `extensions.vector` and creates three locked application tables:

- `knowledge_source_settings`: one row per diary, with `private`/`excluded` usage scope, indexed source hash/model, and last-indexed timestamp.
- `knowledge_chunks`: newline-first source excerpts with diary/date/title metadata, exact character offsets, SHA-256 content hash, embedding model, and `extensions.vector(1024)` generated by `Qwen/Qwen3-Embedding-0.6B`. Single and consecutive newlines have equal highest boundary priority. Adjacent short segments are balanced toward 400–700 characters with an 800-character hard maximum; a long line falls back to complete sentence endings, overlaps only a complete sentence of at most 120 characters, and finally uses a balanced hard split for an extreme sentence without punctuation. Newline cuts never overlap across the boundary. The current small corpus intentionally uses exact vector scans rather than an approximate HNSW/IVFFlat index.
- `knowledge_index_jobs`: one retryable queue row per diary with pending/processing/completed/failed state and a stale-processing reclaim window.

All three tables enable RLS with no browser policies and explicitly revoke PUBLIC/anon/authenticated privileges. The migration grants only `service_role` table/sequence access. Its `queue_diary_knowledge_index()` trigger records work after diary date/title/content changes without making external calls. `claim_knowledge_index_jobs()`, `replace_diary_knowledge_chunks()`, and `search_private_knowledge()` are `SECURITY INVOKER`, service-role-only functions; function EXECUTE is revoked from PUBLIC/anon/authenticated. The hybrid search keeps an empty function `search_path` and schema-qualifies pgvector cosine distance as `OPERATOR(extensions.<=>)`. Chunk replacement, source index metadata, and job completion occur in one database transaction.

The initial migration queued every existing diary. Indexing remains a separate administrator action: the server reads queued sources, hashes the date/title/content, skips unchanged model/hash pairs, requests document embeddings from the local Qwen3 FastAPI service, and calls the transactional replacement function. Local indexing uses `input_type: document`; local-development search uses `input_type: query`, normalizes the returned vector, and skips reranking. Deployed query embeddings and reranking come from Workers AI. Both query paths reuse the same RPC and stored vectors, so this runtime split requires no schema change or index rebuild.

Current local processing waits at least two seconds between sources. Worker source exposes knowledge status, search, and factual answers; production blocks index-maintenance POST requests with `409`. Sync, rebuild, and retry are performed only from the local Next.js development server while the separately maintained FastAPI service is running. The current operator workflow assumes no diary insert or update occurs during an indexing window. If a non-transactional full rebuild request is interrupted by network failure, the operator reruns the complete rebuild locally. Knowledge status reports current indexed-source progress from `knowledge_index_jobs.status = 'completed'`; `knowledge_source_settings.last_indexed_at` remains historical metadata and is used only for the latest-index timestamp. The browser polls uncached status every two seconds during synchronization and refreshes once more on every exit path. A source failure is stored and processing advances without an automatic retry; three consecutive failures stop the current administrator sync and return the remaining claimed sources to `pending`. Manual retry changes failed rows back to `pending` with a new `queued_at`, so they intentionally remain behind older pending work. New `last_error` values are bounded structured JSON containing the failure category, safe HTTP status/code when available, an upstream error excerpt of at most 1,500 characters, and a diary-content excerpt of at most 3,000 characters with original-length/truncation metadata. Authorization, bearer-token, API-key, access-token, and secret-like values are redacted. The column is service-role-only but contains private diary material; do not expose it through browser APIs or logs. Legacy rows can retain earlier generic or ModelScope-specific failure categories until retried.

## Retired persistent-understanding schema

Migration `supabase/migrations/20260923064445_retire_phase3_understanding.sql` permanently removed the abandoned theme-timeline, observation-review, summary, and aggregate tables and their service-role functions from production on 2026-09-23. The deletion intentionally included historical derived rows and has no backup or rollback path. The application runtime and repository no longer contain the corresponding UI, API, Ollama integration, legacy migrations, contract tests, or archived designs. Older Workers that depend on those deleted objects must not be restored.

The active private knowledge index and ModelScope daily quota are independent and remain unchanged.

## ModelScope daily call budget

Migration `supabase/migrations/20260720134848_modelscope_daily_quota.sql` adds the locked `modelscope_daily_usage` table and service-role-only `reserve_modelscope_api_call()` function. It was applied to production on 2026-07-20 as Supabase migration `20260720141701_modelscope_daily_quota`; the postflight preserved 595 source diaries, 595 knowledge jobs, and 210 chunks.

- One row stores the shared call count for each Beijing calendar date; `usage_date` is the primary key and `call_count` is constrained to `0–180`.
- Because calls made before migration cannot be reconstructed safely, the migration initializes its deployment date to 180. ModelScope remains stopped for that Beijing calendar day and starts normal counting with a new row after midnight.
- The `SECURITY INVOKER` RPC atomically inserts or increments the current date under the primary-key row lock. The 180th reservation succeeds; later reservations return `allowed = false` without increasing the count.
- The table has RLS enabled with no browser policy. PUBLIC, anon, and authenticated table/function access is revoked; only service-role server routes can reserve or inspect usage.
- Every ModelScope analysis, translation, or factual-answer generation HTTP attempt reserves before sending. Quota database errors fail closed, and OpenAI SDK automatic retries are disabled so a single reservation cannot silently create multiple provider attempts.
- Local embeddings, Workers AI retrieval and zero-candidate answers consume no ModelScope quota. For answers with evidence, each model attempt reserves separately, including fallback after invalid JSON or citations.

Emergency removal is in `supabase/rollbacks/20260720134848_modelscope_daily_quota_rollback.sql`. Do not deploy Worker source that depends on the RPC after applying that rollback.

## Row Level Security and grants

Batch 5 completed in production on 2026-07-15. `diaryContent`, `diary_AI_analysis`, `health_conditions`, the five yearly-summary tables, and `audio_messages` have RLS enabled with no policies and no anon/authenticated table grants. Service-role CRUD remains available to the authorized APIs.

Production `anonymous_messages` is limited to:

- Column-level `SELECT` on `id`, `content`, and `created_at` for `anon` only.
- One anon SELECT policy; no anon INSERT/UPDATE/DELETE policy or grant.
- No authenticated grant and no anon access to `user_agent` or `ip_address`.

Migration `20260715122132_harden_anonymous_messages.sql` applied this boundary in production and its independent postflight passed. The same-origin POST API records a User-Agent truncated to 512 characters and uses the Cloudflare `ANONYMOUS_MESSAGE_RATE_LIMITER` at three attempts per client IP per 60 seconds. Production API regression returned only `id/content/created_at`; a temporary write fixture returned `201`, retained its User-Agent, and was then removed.

The final direct-access matrix returned `401` for anon SELECT and INSERT across all nine sensitive tables. `anonymous_messages` returned `201` for INSERT and `200` for SELECT, while UPDATE and DELETE returned `401` and did not persist. The independent ACL check found only the two intended anon privileges, no authenticated privilege, and complete service-role CRUD.

The final Supabase security-advisor review reports:

- informational `rls_enabled_no_policy` findings for locked RLS tables; these are the intended deny-by-default state;
- no anonymous INSERT or publicly executable SECURITY DEFINER warnings after the follow-up migrations;
- informational `rls_enabled_no_policy` findings only for the intentionally locked application tables.

Migration `20260715122200_revoke_trigger_function_execute.sql` revoked EXECUTE on `public.enforce_diary_image_invariants()` and `public.rls_auto_enable()` from PUBLIC, anon, and authenticated. Its rollback-only postflight fired both the diary row trigger and the RLS event trigger successfully.

Migration `20260715144158_finalize_database_cleanup.sql` confirmed that `diary_image_paths.diary_id` already references `diaryContent.id` with `ON DELETE CASCADE`, added the covering `diary_image_paths_diary_id_idx`, revoked all browser-direct `diaryInfo` table/sequence privileges, and dropped `private.diary_image_paths_backup_20260713`. Its postflight passed. Performance advisors now report only the newly created index as unused; that is expected until production query statistics record a qualifying delete or join. Advisor remediation: [Supabase Database Linter](https://supabase.com/docs/guides/database/database-linter).

## Storage

Production confirms all three buckets are private. No bucket-specific `file_size_limit` or `allowed_mime_types` is configured, so project/platform limits apply.

The `20260712_01_media_invariants.sql` migration was applied to production on 2026-07-13 after an empty Batch 0 preflight. Its postflight passed and the preflight was repeated with all violation result sets empty. It enforces diary date/path and media-path invariants, uses `public.diary_image_paths` for concurrency-safe path ownership, and maintains the internal `private.diary_image_sequences` ledger. The new upload RPC increments this ledger under the diary lock, skipping occupied object names. Keep `20260712_01_media_invariants_rollback.sql` for emergency recovery only; do not run it after later schema changes without separate approval.

The two former global `storage.objects` policies were removed in Batch 5. Platform-owned relation ACLs remain unchanged, but RLS is enabled with no anon/authenticated policy:

- direct public object URLs are denied because the buckets are private;
- browser anon listing, upload, overwrite, and delete do not expose or mutate objects;
- authorized service-role APIs retain read/write/delete access;
- diary/yearly/audio proxy behavior remains unchanged.

### `Diary_Images`

- Diary images use `<year>/<yyyymmdd>_<index>.webp`.
- Browser compression preserves aspect ratio within 1920 x 4096 pixels and writes WebP at quality `0.8`. Browsers without native WebP export load a local WebAssembly encoder on demand.
- Relative paths are stored in `diaryContent.image_paths`. The legacy bucket rename preserves all object paths and bytes, so diary metadata and the media-proxy URLs keep their existing paths.
- `reserve_diary_upload` associates one UUID with one diary and one date-based path in `private.diary_uploads`. Only a server-authorized admin can stage files. Uploads are insert-only. A retry can recognize an existing object at its reserved path.
- `save_diary_media` locks the diary, checks the expected order, verifies new paths against reservations and Storage metadata, and commits the ordered array together with the text. A stale image list fails with HTTP 409. Deleting a diary removes the AI analysis and diary rows in one transaction. The server cleans removed paths only in `Diary_Images` after commit and reports failures.
- Explicit cancellation releases this editor's uncommitted reservations. Closing the browser or a lost response can leave staged objects. During a write pause, review `private.diary_uploads.created_at` and compare objects against `diary_image_paths` and active editors. Verify ownership and backups before releasing abandoned tokens or removing unreferenced objects via the Storage API. Never delete Storage catalog rows directly. Reservations are limited to 256 per diary. The editor permits 18 committed photos.

### `Summary_Images`

- All yearly photos share this private bucket. Storage paths use `<year>/<sequence>.webp`. The 2025 migration preserves the existing filenames under `2025/`. An empty-folder marker initializes `2026/` and has no gallery record.
- New uploads reserve a number with the service-role-only `reserve_yearly_image_sequence` RPC. A new year starts at 1. The database advances the counter atomically for concurrent requests and retains gaps left by a failed upload or deleted image.
- New uploads use insert-only Storage writes. Replacements keep the same path and refresh the record timestamp. Authorized delete routes perform DB-first deletion and report any object path that still needs cleanup.
- The annual gallery converts browser-supported JPEG, PNG, WebP, GIF, BMP, and AVIF uploads to WebP before submitting them, using the same browser compression as diary uploads. The server enforces the 12 MiB WebP limit. Canvas conversion produces a still image.
- The administrator picker lists the selected year’s `Diary_Images` prefix in ascending filename order. Each filename starts with the diary date. The browser fetches the authorized source and renders the diary date into the lower-left corner of a WebP. The Origin-checked import validates the source year and the WebP upload, then stores the rendered image under its reserved yearly number. The saved source path restores checked state. Removing a checked item and saving deletes only the annual gallery record and copy. Manual batches stamp one shared date on each image and upload sequentially.
- Each gallery selects images by `yearly_images.yearly_summary_id`. Source paths, dates used by the management list, and existing import associations are returned only through the administrator photo endpoint. Legacy rows without an association can be deleted from the upload management list. The media proxy resolves cached `yearly/<sequence>.webp` URLs to migrated 2025 records.

### `audio_messages`

- The client and API accept MP3 (`audio/mpeg` with a `.mp3` filename) and impose a 50 MB limit.
- Object paths use `<timestamp>_<random>.<extension>`.
- Upload uses `upsert: false`.
- Authorized APIs compensate failed metadata writes and perform DB-first deletion with residual-path reporting.

Database-row and Storage-object changes are not transactional. Failed metadata writes can leave orphaned objects, and failed object cleanup must be handled manually.

## Access patterns

- Server APIs: diary reads/CRUD, AI analysis, translation, CSV, and media reads. Diary media has latest-five/viewer/admin authorization; yearly media is readable by every role; audio is admin-only and supports a single HTTP Range.
- Authorized APIs: media write/replace/delete and yearly-summary metadata require an admin Cookie plus Origin validation. Health reads require viewer or admin; health mutations require admin plus Origin validation. Upload metadata failures trigger storage compensation; DB-first deletes report remaining object paths when cleanup fails. Anonymous-message reads and writes use the same-origin API; POST is public, Origin-checked, and rate-limited.
- Request validation: server routes stream JSON/multipart bodies through centralized byte limits, then validate field lengths, dates, arrays, file sizes, MIME types, and extensions before Supabase writes.
- CSV export: `/api/diary-download` is admin-only and queries through the server service-role client.
- Pagination: diary/message lists use exact counts and ranges. Calendar, ordered navigation, date-range reads and CSV use the unique diary date as a cursor and check remaining counts. Separate requests do not provide snapshot isolation.
- Search: diary `content`/`subtitle` use OR `ilike`.
- Private knowledge search: administrator-only POST APIs create a normalized 1024-dimensional query embedding locally during `pnpm dev` and through Workers AI after deployment. Both request exactly 20 candidates from the existing service-role-only hybrid RPC. Local development intentionally returns vector-ordered candidates with `rerankApplied: false`; production applies the Workers AI BGE reranker and falls back to vector order on reranker failure. The server then merges adjacent chunks, removes duplicated overlap, and limits each diary to at most two independent results. Diagnostic responses never return the query vector.
- Factual knowledge answers: administrator-only `POST /api/knowledge/answer` reuses the private search function directly. Simple lookup mode passes at most five final excerpts to ModelScope; multi-direction recall modes may pass at most eight. The server assigns citation IDs, accepts only validated structured output, and resolves accepted IDs back to the retrieved server-owned source metadata. Unknown, duplicate, missing, or inconsistent model citation IDs are rejected. Insufficient evidence returns a fixed non-answer. This flow reads existing knowledge tables/RPCs but adds no answer, citation, conversation, summary, or derived-memory table and performs no persistence write.
- Cache: yearly summaries are fetched per request because source path visibility depends on the session. Offline diary writes and the compressed `localStorage` backup have been removed.

Never substitute a service-role key for `SUPABASE_ANON_KEY`. The privileged client is `lib/server/supabaseAdmin.ts`, uses the separate server-only `SUPABASE_SERVICE_ROLE_KEY`, and must be called only from authorized routes.

## Core recovery

The [core baseline](../supabase/bootstrap/core.sql) is a reconstruction from the application contracts for an empty Supabase project. It covers diaries and analysis, health, messages, audio, yearly summaries and the shared call budget. It excludes the separate private index, legacy keepsakes, unrelated tables, credentials and object bytes. It assumes the standard Supabase roles, `storage.objects` and a trusted migration owner. It does not reproduce all production metadata.

1. Keep encrypted database backups and Storage object backups separately, outside Git. For an existing installation prefer restoring a verified snapshot. Check the latest recoverable date and object inventory before replacing anything.
2. On a fresh isolated target only, run `psql -X -v ON_ERROR_STOP=1 -f supabase/bootstrap/core.sql` with a connection configured outside the repository. The script includes selected incremental SQL. If setup fails, investigate and restart on a fresh target. The quota migration closes the initial Beijing day.
3. Create the three private buckets with the settings above. Restore object bytes through the Storage API at their original relative paths. Restore matching data in foreign-key order, preserving IDs, dates, paths and original upload counters. Restore identity sequence positions. The diary trigger derives path ownership, so avoid duplicate imports into the derived path table.
4. Check row counts, earliest and latest dates, object counts, media access by role, sequence allocation, and a sample export before directing traffic to the restored instance. A CSV alone cannot rebuild the application.
5. The offline test `bash scripts/test-core-db.sh` creates disposable roles and a Storage metadata stub with local PostgreSQL. It exercises both write migrations and [transaction checks](../supabase/verification/core_regression.sql). The stub does not test Supabase HTTP, hosted policies or real object bytes.

For existing databases follow the [core write upgrade](DEPLOY.md#core-write-upgrade). The yearly editor calls `save_yearly_analysis` to update the URL year's section and replace all its opinions within one transaction. An ownership mismatch leaves both unchanged.

## Checked-in SQL

- Active database migrations, rollbacks, and postflights remain under `supabase/`; this repository is not a complete migration chain.
- `supabase/migrations/20260719155837_knowledge_base_index.sql` and its rollback/postflight define the active private knowledge index.
- `supabase/migrations/20260720134848_modelscope_daily_quota.sql` and its rollback define the active shared ModelScope call budget.
- `supabase/migrations/20260923064445_retire_phase3_understanding.sql` records the permanent removal of the retired persistent-understanding schema. The superseded migrations, rollbacks, postflights, contract tests, and never-applied design SQL were deleted.
- Yearly media migrations cover [sequence allocation](../supabase/migrations/20261209140225_yearly_image_sequence.sql), [path cutover](../supabase/migrations/20261209140233_cutover_yearly_image_paths.sql) and [photo provenance](../supabase/migrations/20261210134624_yearly_photo_provenance.sql). Follow the [deployment sequence](DEPLOY.md#yearly-gallery-storage-cutover) before changing paths.
- Review the target schema before applying individual migrations. Rollback scripts also exist in `supabase/migrations/`. Use `supabase/verification/` for applicable checks. Drafts and operator records are historical references.

## Change checklist

After database or Storage changes, verify:

- types, nullability, defaults, indexes, unique constraints, and foreign-key actions;
- Data API grants separately from RLS policies;
- anon/authenticated SELECT/INSERT/UPDATE/DELETE behavior;
- bucket visibility, MIME/size settings, listing, upload, overwrite, and delete behavior;
- client/server boundary and credential exposure;
- object-path compatibility and orphan cleanup;
- knowledge embedding model/dimension consistency, queue retry/reclaim behavior, and RPC EXECUTE grants;
- ModelScope quota 180/181 boundary behavior, Beijing-date rollover, fail-closed handling, one reservation per answer model attempt including fallback, zero-candidate non-reservation, and table/function grants;
- Supabase security/performance advisors;
- the retired persistent-understanding tables/functions remain absent while the active knowledge index and ModelScope quota objects remain present;
- this document, `AGENTS.md`, and relevant README/deployment guidance.

-- Permanently retire the abandoned Phase 3 understanding pipeline.
-- The active private recall assistant and ModelScope daily quota are independent.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP FUNCTION IF EXISTS public.create_theme_timeline_run(
  TEXT, DATE, DATE, INTEGER, TEXT, TEXT, TEXT
);
DROP FUNCTION IF EXISTS public.create_theme_timeline_run_with_config(
  TEXT, DATE, DATE, INTEGER, TEXT, TEXT, TEXT, JSONB
);
DROP FUNCTION IF EXISTS public.claim_theme_timeline_source(UUID);
DROP FUNCTION IF EXISTS public.get_theme_timeline_stale_sources(UUID);
DROP FUNCTION IF EXISTS public.complete_theme_timeline_source(
  UUID, BIGINT, TEXT, TEXT, TEXT, INTEGER[]
);
DROP FUNCTION IF EXISTS public.fail_theme_timeline_source(UUID, BIGINT, TEXT);
DROP FUNCTION IF EXISTS public.release_theme_timeline_source(UUID, BIGINT, TEXT);
DROP FUNCTION IF EXISTS public.retry_theme_timeline_sources(UUID);
DROP FUNCTION IF EXISTS public.finalize_theme_timeline_run(
  UUID, TEXT, TEXT, UUID[]
);
DROP FUNCTION IF EXISTS public.review_theme_timeline_summary(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.review_theme_timeline_observation(
  UUID, TEXT, TEXT, TEXT
);
DROP FUNCTION IF EXISTS public.regenerate_theme_timeline_summary(
  UUID, UUID, TEXT, TEXT, UUID[]
);
DROP FUNCTION IF EXISTS public.regenerate_theme_timeline_aggregate(UUID, UUID);
DROP FUNCTION IF EXISTS public.get_theme_timeline_aggregate_stale_reasons(UUID);

DROP TABLE IF EXISTS public.understanding_observation_review_summary_impacts;
DROP TABLE IF EXISTS public.understanding_observation_reviews;
DROP TABLE IF EXISTS public.understanding_summary_observations;
DROP TABLE IF EXISTS public.understanding_aggregate_observations;
DROP TABLE IF EXISTS public.understanding_aggregate_periods;
DROP TABLE IF EXISTS public.understanding_aggregates;
DROP TABLE IF EXISTS public.understanding_observation_evidence;
DROP TABLE IF EXISTS public.understanding_summaries;
DROP TABLE IF EXISTS public.understanding_observations;
DROP TABLE IF EXISTS public.understanding_run_sources;
DROP TABLE IF EXISTS public.understanding_runs;

COMMIT;

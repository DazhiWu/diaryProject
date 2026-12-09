BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.yearly_images IN SHARE ROW EXCLUSIVE MODE;

-- Copy and verify the actual objects through the Storage API before this step.
-- Reading Storage metadata here guards the atomic reference update.
DO $$
BEGIN
  IF EXISTS (
    SELECT
    FROM public.yearly_images AS image
    JOIN public.yearly_summaries AS summary ON summary.id = image.yearly_summary_id
    LEFT JOIN storage.objects AS source
      ON source.bucket_id = '2025_Summary_Images' AND source.name = image.storage_path
    LEFT JOIN storage.objects AS target
      ON target.bucket_id = 'Summary_Images' AND target.name = '2025/' || split_part(image.storage_path, '/', 2)
    WHERE image.storage_path LIKE 'yearly/%'
      AND (
        summary.year <> '2025'
        OR source.id IS NULL
        OR target.id IS NULL
        OR source.metadata->>'size' IS NULL
        OR source.metadata->>'size' IS DISTINCT FROM target.metadata->>'size'
        OR source.metadata->>'eTag' IS NULL
        OR source.metadata->>'eTag' IS DISTINCT FROM target.metadata->>'eTag'
      )
  ) THEN
    RAISE EXCEPTION 'yearly image storage copy is missing or differs from the source';
  END IF;
END;
$$;

UPDATE public.yearly_images
SET storage_path = '2025/' || split_part(storage_path, '/', 2)
WHERE storage_path LIKE 'yearly/%';

COMMIT;

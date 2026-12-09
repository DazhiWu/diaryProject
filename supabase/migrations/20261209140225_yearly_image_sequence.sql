BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.yearly_summaries
  ADD COLUMN last_image_sequence bigint NOT NULL DEFAULT 0
  CHECK (last_image_sequence BETWEEN 0 AND 9007199254740991);

UPDATE public.yearly_summaries AS summary
SET last_image_sequence = existing.last_sequence
FROM (
  SELECT yearly_summary_id, max(substring(storage_path FROM '/([1-9][0-9]*)[.]webp$')::bigint) AS last_sequence
  FROM public.yearly_images
  GROUP BY yearly_summary_id
) AS existing
WHERE summary.id = existing.yearly_summary_id;

CREATE FUNCTION public.reserve_yearly_image_sequence(p_summary_id integer) RETURNS bigint
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  UPDATE public.yearly_summaries AS summary
  SET last_image_sequence = summary.last_image_sequence + 1
  WHERE summary.id = p_summary_id
  RETURNING summary.last_image_sequence;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_yearly_image_sequence(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_yearly_image_sequence(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_yearly_image_path() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.storage_path !~ '^[0-9]{4}/[1-9][0-9]{0,15}[.]webp$' THEN
    RAISE EXCEPTION 'invalid yearly image path' USING ERRCODE = '23514';
  END IF;
  IF substring(NEW.storage_path FROM '/([0-9]+)[.]webp$')::bigint > 9007199254740991 THEN
    RAISE EXCEPTION 'invalid yearly image sequence' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT FROM public.yearly_summaries
    WHERE id = NEW.yearly_summary_id AND year = split_part(NEW.storage_path, '/', 1)
  ) THEN
    RAISE EXCEPTION 'yearly image path does not match its summary year' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_yearly_image_path() FROM PUBLIC, anon, authenticated;
DROP TRIGGER yearly_image_path_trigger ON public.yearly_images;
CREATE TRIGGER yearly_image_path_trigger
  BEFORE INSERT OR UPDATE OF yearly_summary_id, storage_path ON public.yearly_images
  FOR EACH ROW EXECUTE FUNCTION public.enforce_yearly_image_path();

COMMIT;

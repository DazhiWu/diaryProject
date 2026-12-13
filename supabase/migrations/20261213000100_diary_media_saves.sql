BEGIN;

-- An upload can be retried after an ambiguous Storage response. Keep reservations
-- outside the API schema and never recycle a date/sequence after deletion.
CREATE TABLE private.diary_uploads (
  token uuid PRIMARY KEY,
  diary_id bigint NOT NULL REFERENCES public."diaryContent"(id) ON DELETE CASCADE,
  path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX diary_uploads_owner ON private.diary_uploads(diary_id);
REVOKE ALL ON private.diary_uploads FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.reserve_diary_upload(p_id bigint, p_token uuid, p_date date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  candidate text;
  seq integer;
BEGIN
  PERFORM 1 FROM public."diaryContent" WHERE id = p_id AND (date = p_date OR coalesce(image_paths, '[]') = '[]') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Diary changed' USING ERRCODE = '40001'; END IF;
  SELECT path INTO candidate FROM private.diary_uploads WHERE token = p_token AND diary_id = p_id;
  IF FOUND THEN RETURN candidate; END IF;
  IF (SELECT count(*) FROM private.diary_uploads WHERE diary_id = p_id) >= 256 THEN
    RAISE EXCEPTION 'Too many unfinished uploads';
  END IF;
  LOOP
    INSERT INTO private.diary_image_sequences AS s(date,last_sequence) VALUES (p_date,1)
      ON CONFLICT(date) DO UPDATE SET last_sequence = s.last_sequence + 1
      RETURNING last_sequence INTO seq;
    candidate := to_char(p_date,'YYYY/YYYYMMDD') || '_' || seq || '.webp';
    EXIT WHEN NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'Diary_Images' AND name = candidate);
  END LOOP;
  INSERT INTO private.diary_uploads(token,diary_id,path) VALUES(p_token,p_id,candidate);
  RETURN candidate;
END $$;

CREATE FUNCTION public.save_diary_media(p_id bigint, p_expected jsonb, p_values jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  diary public."diaryContent"%ROWTYPE;
  previous jsonb;
  paths jsonb := p_values->'image_paths';
  removed jsonb;
BEGIN
  SELECT * INTO diary FROM public."diaryContent" WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  previous := coalesce(diary.image_paths,'[]');
  IF p_values IS NULL THEN
    SELECT previous || coalesce(jsonb_agg(path),'[]') INTO removed
      FROM private.diary_uploads WHERE diary_id = p_id;
    DELETE FROM public."diary_AI_analysis" WHERE diary_id = p_id;
    DELETE FROM public."diaryContent" WHERE id = p_id;
    RETURN jsonb_build_object('removed',removed);
  END IF;
  IF p_values ? 'discard' THEN
    WITH unused AS (
      DELETE FROM private.diary_uploads WHERE diary_id = p_id
        AND (p_values->'discard') ? token::text RETURNING path
    ) SELECT coalesce(jsonb_agg(path),'[]') INTO removed FROM unused;
    RETURN jsonb_build_object('removed',removed);
  END IF;
  IF paths IS NULL OR jsonb_array_length(paths) > 18 OR
     (previous IS DISTINCT FROM p_expected AND previous IS DISTINCT FROM paths) THEN
    RAISE EXCEPTION 'Diary images changed' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(paths) AS x(path)
    WHERE NOT (previous ? x.path) AND NOT EXISTS (
      SELECT 1 FROM private.diary_uploads u JOIN storage.objects o
        ON o.bucket_id = 'Diary_Images' AND o.name = u.path
      WHERE u.diary_id = p_id AND u.path = x.path
    )
  ) THEN RAISE EXCEPTION 'Missing upload' USING ERRCODE = '40001'; END IF;
  SELECT coalesce(jsonb_agg(path),'[]') INTO removed
    FROM jsonb_array_elements_text(previous) AS x(path) WHERE NOT (paths ? path);
  WITH unused AS (
    DELETE FROM private.diary_uploads WHERE diary_id = p_id
      AND (p_values->'staged') ? token::text AND NOT (paths ? path) RETURNING path
  ) SELECT removed || coalesce(jsonb_agg(path),'[]') INTO removed FROM unused;
  UPDATE public."diaryContent" SET date = (p_values->>'date')::date,
    subtitle = p_values->>'subtitle', content = p_values->>'content',
    image_paths = paths, "modifiedAt" = timezone('UTC',clock_timestamp())
    WHERE id = p_id RETURNING * INTO diary;
  DELETE FROM private.diary_uploads WHERE diary_id = p_id AND paths ? path;
  RETURN jsonb_build_object('entry',to_jsonb(diary),'removed',removed);
END $$;

REVOKE ALL ON FUNCTION public.reserve_diary_upload(bigint,uuid,date), public.save_diary_media(bigint,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_diary_upload(bigint,uuid,date), public.save_diary_media(bigint,jsonb,jsonb) TO service_role;
COMMIT;

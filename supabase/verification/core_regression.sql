-- Isolated fresh bootstrap fixture only. Never run against a live Storage schema.
BEGIN;
DO $$ BEGIN ASSERT to_regclass('storage.buckets') IS NULL, 'Use the isolated fixture only'; END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  d bigint;
  token uuid := gen_random_uuid();
  uploaded text;
  saved jsonb;
  section_id integer;
BEGIN
  ASSERT NOT has_function_privilege('anon','public.save_diary_media(bigint,jsonb,jsonb)','EXECUTE');
  ASSERT NOT has_function_privilege('authenticated','public.reserve_diary_upload(bigint,uuid,date)','EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.save_yearly_analysis(text,integer,text,text,jsonb)','EXECUTE');
  INSERT INTO public."diaryContent"(date,content) VALUES ('2026-12-13','fixture') RETURNING id INTO d;
  INSERT INTO public."diary_AI_analysis"(diary_id) VALUES(d);
  uploaded := public.reserve_diary_upload(d,token,'2026-12-13');
  ASSERT uploaded = public.reserve_diary_upload(d,token,'2026-12-13');
  ASSERT uploaded = '2026/20261213_1.webp';
  BEGIN
    PERFORM public.save_diary_media(d,'[]',jsonb_build_object('date','2026-12-13','image_paths',jsonb_build_array(uploaded)));
    RAISE EXCEPTION 'missing image accepted';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  saved := public.save_yearly_analysis('2026',null,'first','text','[{"content":"note","analysis":"ok"}]');
  section_id := (saved->>'id')::integer;
  ASSERT public.save_yearly_analysis('2025',section_id,'wrong','year','[]') IS NULL;
  BEGIN
    PERFORM public.save_yearly_analysis('2026',section_id,'changed','text','[{}]');
    RAISE EXCEPTION 'invalid opinion accepted';
  EXCEPTION WHEN not_null_violation THEN NULL;
  END;
  ASSERT (SELECT title = 'first' FROM public.ai_analysis_sections WHERE id = section_id);
  ASSERT (SELECT count(*) = 1 FROM public.ai_analysis_opinions WHERE ai_analysis_section_id = section_id);
END $$;
RESET ROLE;
INSERT INTO storage.objects VALUES ('Diary_Images','2026/20261213_1.webp');
SET LOCAL ROLE service_role;
DO $$
DECLARE
  d bigint := (SELECT id FROM public."diaryContent" WHERE date = '2026-12-13');
  result jsonb;
BEGIN
  result := public.save_diary_media(d,'[]','{"date":"2026-12-13","content":"saved","image_paths":["2026/20261213_1.webp"]}');
  ASSERT result->'entry'->>'content' = 'saved';
  ASSERT (SELECT count(*) = 1 FROM public.diary_image_paths WHERE diary_id = d);
  BEGIN
    PERFORM public.save_diary_media(d,'[]','{"date":"2026-12-13","image_paths":[]}');
    RAISE EXCEPTION 'stale image edit accepted';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  result := public.save_diary_media(d,NULL,NULL);
  ASSERT result->'removed' = '["2026/20261213_1.webp"]'::jsonb;
  ASSERT NOT EXISTS(SELECT FROM public."diary_AI_analysis" WHERE diary_id = d);
  INSERT INTO public."diaryContent"(date) VALUES ('2026-12-13') RETURNING id INTO d;
  ASSERT public.reserve_diary_upload(d,'00000000-0000-4000-8000-000000000001','2026-12-13') = '2026/20261213_2.webp';
  result := public.save_diary_media(d,NULL,'{"discard":["00000000-0000-4000-8000-000000000001"]}');
  ASSERT result->'removed' = '["2026/20261213_2.webp"]'::jsonb;
  ASSERT public.save_diary_media(d,NULL,NULL)->'removed' = '[]'::jsonb;
END $$;
ROLLBACK;

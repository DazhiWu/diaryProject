BEGIN;
CREATE FUNCTION public.save_yearly_analysis(p_year text, p_section integer, p_title text, p_content text, p_opinions jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  summary_id integer;
  saved public.ai_analysis_sections%ROWTYPE;
  opinions jsonb;
BEGIN
  IF p_section IS NULL THEN
    INSERT INTO public.yearly_summaries(year) VALUES(p_year) ON CONFLICT(year) DO NOTHING;
  END IF;
  SELECT id INTO summary_id FROM public.yearly_summaries WHERE year = p_year;
  IF p_section IS NULL THEN
    INSERT INTO public.ai_analysis_sections(yearly_summary_id,title,content)
      VALUES(summary_id,p_title,p_content) RETURNING * INTO saved;
  ELSE
    UPDATE public.ai_analysis_sections SET title = p_title, content = p_content
      WHERE id = p_section AND yearly_summary_id = summary_id RETURNING * INTO saved;
    IF NOT FOUND THEN RETURN NULL; END IF;
    DELETE FROM public.ai_analysis_opinions WHERE ai_analysis_section_id = saved.id;
  END IF;
  WITH inserted AS (
    INSERT INTO public.ai_analysis_opinions(ai_analysis_section_id,content,analysis)
      SELECT saved.id, item->>'content', item->>'analysis'
      FROM jsonb_array_elements(p_opinions) WITH ORDINALITY AS items(item,position)
      ORDER BY position RETURNING *
  ) SELECT coalesce(jsonb_agg(inserted ORDER BY id),'[]') INTO opinions FROM inserted;
  RETURN to_jsonb(saved) || jsonb_build_object('ai_analysis_opinions',opinions);
END $$;
REVOKE ALL ON FUNCTION public.save_yearly_analysis(text,integer,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_yearly_analysis(text,integer,text,text,jsonb) TO service_role;
COMMIT;

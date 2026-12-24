ALTER TABLE public.important_events
  ADD COLUMN event_dates date[],
  ADD COLUMN photo_paths text[] NOT NULL DEFAULT '{}';

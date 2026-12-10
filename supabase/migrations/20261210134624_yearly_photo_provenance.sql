BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.yearly_images
  ADD COLUMN source_diary_path text,
  ADD COLUMN photo_date date,
  ADD COLUMN upload_token uuid,
  ADD CONSTRAINT yearly_images_source_path_check
    CHECK (
      source_diary_path IS NULL OR (
        source_diary_path ~ '^[0-9]{4}/[0-9]{8}_[0-9]+[.]webp$'
        AND split_part(source_diary_path, '/', 1) = split_part(storage_path, '/', 1)
        AND photo_date IS NOT NULL
        AND upload_token IS NULL
      )
    );

CREATE UNIQUE INDEX yearly_images_summary_source_uidx
  ON public.yearly_images (yearly_summary_id, source_diary_path)
  WHERE source_diary_path IS NOT NULL;

CREATE UNIQUE INDEX yearly_images_summary_upload_uidx
  ON public.yearly_images (yearly_summary_id, upload_token)
  WHERE upload_token IS NOT NULL;

COMMIT;

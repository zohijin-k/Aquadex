BEGIN;

-- Existing viewer links keep their original scope until the owner replaces them.
ALTER TABLE public.aquarium_settings
  ADD COLUMN viewer_photos boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT viewer_photos_require_link CHECK (NOT viewer_photos OR viewer_token IS NOT NULL);

REVOKE ALL ON public.specimens, public.aquarium_settings, public.aquadex_sessions FROM PUBLIC;

UPDATE storage.buckets SET public = false WHERE id = 'specimen-photos';

-- Broad policies on storage.objects must never grant browser access to this bucket.
CREATE POLICY aquadex_photos_server_only ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'specimen-photos')
  WITH CHECK (bucket_id <> 'specimen-photos');

COMMIT;

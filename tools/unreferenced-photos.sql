-- Read-only report for an operator. Run with visibility of both tables.
-- Wait a day for late writes, and recheck candidates before taking any action.
WITH live AS (
  SELECT original_key, detail_key, metadata::jsonb AS meta, gallery_keys::jsonb AS gallery
  FROM public.specimens WHERE deleted = 0
), referenced(path) AS (
  SELECT original_key FROM live UNION SELECT detail_key FROM live
  UNION SELECT meta->>'cutoutKey' FROM live
  UNION SELECT jsonb_array_elements_text(gallery) FROM live
)
SELECT name, created_at FROM storage.objects o
WHERE bucket_id = 'specimen-photos' AND created_at < now() - interval '24 hours'
  AND NOT EXISTS (SELECT 1 FROM referenced WHERE path = 'specimen-photos/' || o.name)
ORDER BY created_at;

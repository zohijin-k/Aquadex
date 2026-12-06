BEGIN;

ALTER TABLE public.aquarium_settings
  ADD COLUMN researcher_website text NOT NULL DEFAULT '',
  ADD COLUMN researcher_email text NOT NULL DEFAULT '',
  ADD COLUMN researcher_instagram text NOT NULL DEFAULT '',
  ADD CONSTRAINT researcher_website_length CHECK (char_length(researcher_website) <= 2048),
  ADD CONSTRAINT researcher_email_length CHECK (char_length(researcher_email) <= 254),
  ADD CONSTRAINT researcher_instagram_length CHECK (char_length(researcher_instagram) <= 2048);

COMMIT;

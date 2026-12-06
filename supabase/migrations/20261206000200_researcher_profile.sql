BEGIN;

ALTER TABLE public.aquarium_settings
  ADD COLUMN researcher_name text NOT NULL DEFAULT '',
  ADD COLUMN researcher_affiliation text NOT NULL DEFAULT '',
  ADD CONSTRAINT researcher_name_length CHECK (char_length(researcher_name) <= 60),
  ADD CONSTRAINT researcher_affiliation_length CHECK (char_length(researcher_affiliation) <= 120);

COMMIT;

BEGIN;

ALTER TABLE public.aquarium_settings
  ADD COLUMN IF NOT EXISTS researcher_avatar text NOT NULL DEFAULT ''
    CHECK (octet_length(researcher_avatar) <= 131104);

COMMIT;

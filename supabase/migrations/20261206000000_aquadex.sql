BEGIN;

CREATE TABLE public.specimens (
  owner text NOT NULL,
  id text NOT NULL,
  tank text NOT NULL CHECK (tank IN ('freshwater', 'brackish', 'marine')),
  sprite text NOT NULL,
  metadata text NOT NULL,
  original_key text,
  detail_key text,
  gallery_keys text,
  revision text NOT NULL,
  created_at bigint NOT NULL,
  deleted integer NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, id)
);

CREATE TABLE public.aquarium_settings (
  owner text PRIMARY KEY NOT NULL,
  title text NOT NULL DEFAULT '',
  viewer_token text UNIQUE
);

CREATE TABLE public.aquadex_sessions (
  token_hash text PRIMARY KEY,
  owner uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX aquadex_sessions_expiry ON public.aquadex_sessions (expires_at);

ALTER TABLE public.specimens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aquarium_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aquadex_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.specimens, public.aquarium_settings, public.aquadex_sessions FROM anon, authenticated, service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('specimen-photos', 'specimen-photos', false, 4194304, ARRAY['image/png', 'image/jpeg', 'image/webp']);

COMMIT;

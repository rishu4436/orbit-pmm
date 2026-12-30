CREATE TABLE IF NOT EXISTS public.orbit_social_v5 (
  seq bigserial PRIMARY KEY,
  id text UNIQUE NOT NULL,
  author text NOT NULL,
  created bigint NOT NULL,
  action jsonb NOT NULL,
  handle text UNIQUE
);
CREATE INDEX IF NOT EXISTS orbit_social_author_time ON public.orbit_social_v5(author, created);

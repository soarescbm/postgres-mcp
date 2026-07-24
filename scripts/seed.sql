-- seed.sql — exercita as 6 read tools de F01 com dados realistas
-- Uso:
--   docker compose exec -T postgres psql -U postgres_mcp -d postgres_mcp_dev < scripts/seed.sql
-- Idempotente: pode rodar varias vezes sem erro (TRUNCATE + reset de seq + DROP IF EXISTS).

-- ============================================================
-- Reset (idempotencia)
-- ============================================================
DROP TABLE IF EXISTS public.comments CASCADE;
DROP TABLE IF EXISTS public.posts CASCADE;
DROP TABLE IF EXISTS public.users CASCADE;
DROP SCHEMA IF EXISTS analytics CASCADE;

-- ============================================================
-- Schema custom (prova list_schemas filtrando system schemas)
-- ============================================================
CREATE SCHEMA analytics;

-- ============================================================
-- public.users
-- Exercita: CHECK constraint, UNIQUE, expression index (lower(email)),
-- timestamptz com default
-- ============================================================
CREATE TABLE public.users (
  id         serial      PRIMARY KEY,
  email      text        NOT NULL UNIQUE,
  name       text        NOT NULL,
  role       text        NOT NULL DEFAULT 'member'
                         CHECK (role IN ('admin', 'member', 'guest')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Expression index — `describe_table` deve mostrar `lower(email)` (apos fix F01-E02)
CREATE INDEX idx_users_lower_email ON public.users (lower(email));

COMMENT ON TABLE public.users IS 'Usuarios da aplicacao (seed.sql)';

-- ============================================================
-- public.posts
-- Exercita: FK CASCADE, UNIQUE composto, partial index,
-- tipos variados (jsonb, text[], numeric)
-- ============================================================
CREATE TABLE public.posts (
  id         serial      PRIMARY KEY,
  user_id    int         NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title      text        NOT NULL,
  body       text,
  published  boolean     NOT NULL DEFAULT false,
  tags       text[]      NOT NULL DEFAULT ARRAY[]::text[],
  metadata   jsonb       NOT NULL DEFAULT '{}'::jsonb,
  views      bigint      NOT NULL DEFAULT 0,
  rating     numeric(3,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT posts_user_title_unique UNIQUE (user_id, title),
  CONSTRAINT posts_rating_range CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5))
);

CREATE INDEX idx_posts_user ON public.posts (user_id);
CREATE INDEX idx_posts_created_at ON public.posts (created_at DESC);
-- Partial index — `list_indexes` deve mostrar normalmente
CREATE INDEX idx_posts_published ON public.posts (created_at) WHERE published = true;
-- GIN para jsonb (metodo nao-btree — prova `method` no output)
CREATE INDEX idx_posts_metadata ON public.posts USING gin (metadata);

-- ============================================================
-- public.comments
-- Exercita: FK CASCADE + FK SET NULL (multiplos onDelete na mesma tabela)
-- ============================================================
CREATE TABLE public.comments (
  id         serial      PRIMARY KEY,
  post_id    int         NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id    int         REFERENCES public.users(id) ON DELETE SET NULL,
  body       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_comments_post ON public.comments (post_id);

-- ============================================================
-- analytics.daily_metrics (schema custom)
-- Exercita: list_schemas (analytics aparece), list_tables com schema filtrado
-- ============================================================
CREATE TABLE analytics.daily_metrics (
  day             date    PRIMARY KEY,
  active_users    int     NOT NULL DEFAULT 0,
  new_posts       int     NOT NULL DEFAULT 0,
  total_views     bigint  NOT NULL DEFAULT 0
);

-- ============================================================
-- Dados — usuarios
-- ============================================================
INSERT INTO public.users (email, name, role) VALUES
  ('alice@example.com',  'Alice Liddell',  'admin'),
  ('bob@example.com',    'Bob Marley',     'member'),
  ('carol@example.com',  'Carol Danvers',  'member'),
  ('dave@example.com',   'Dave Chappelle', 'member'),
  ('eve@example.com',    'Eve Polastri',   'guest');

-- ============================================================
-- Dados — posts
-- ============================================================
INSERT INTO public.posts (user_id, title, body, published, tags, metadata, views, rating) VALUES
  (1, 'Welcome to postgres-mcp',     'First post by admin',                true,  ARRAY['intro','admin'],    '{"featured":true}'::jsonb,  1250, 4.80),
  (1, 'Roadmap 2026',                 'What is coming next',                true,  ARRAY['meta','roadmap'],   '{"pinned":true}'::jsonb,     820, 4.50),
  (2, 'Reggae and SQL',               'A weird combination',                true,  ARRAY['music','sql'],      '{}'::jsonb,                  340, 4.10),
  (2, 'Draft about something',        'Not ready yet',                      false, ARRAY['draft'],            '{}'::jsonb,                    0, NULL),
  (3, 'Avengers vs PG13',             'Marvel cast on rating systems',      true,  ARRAY['movies'],           '{"spoilers":false}'::jsonb,  512, 3.90),
  (3, 'On airline pilots',            'Carol was an Air Force pilot',       true,  ARRAY['bio'],              '{}'::jsonb,                  198, 4.20),
  (4, 'Stand-up timing',              'Comedy is timing',                   true,  ARRAY['comedy'],           '{"length_min":42}'::jsonb,  1500, 4.90),
  (4, 'Killing Eve theory',           'Some thoughts',                      false, ARRAY['draft','tv'],       '{}'::jsonb,                    0, NULL),
  (5, 'Watching Carol on Killing Eve','Plot meta-commentary',               true,  ARRAY['tv','meta'],        '{"meta":true}'::jsonb,        77, 3.50),
  (5, 'Guest post placeholder',       'Lorem ipsum dolor sit amet',         false, ARRAY['draft'],            '{}'::jsonb,                    0, NULL);

-- ============================================================
-- Dados — comments
-- ============================================================
INSERT INTO public.comments (post_id, user_id, body) VALUES
  (1, 2, 'Great intro!'),
  (1, 3, 'Looking forward to more.'),
  (1, NULL, 'Anon visitor here, nice work.'),
  (2, 4, 'Will F03 include partitioning?'),
  (3, 1, 'Niche taste, I like it.'),
  (3, 5, 'No reggae please.'),
  (5, 2, 'Marvel ratings deserve their own post.'),
  (5, 4, 'Agreed on PG13 inflation.'),
  (7, 3, 'Funniest take ive seen this year.'),
  (7, 5, 'Comedy plus regex is dangerous.'),
  (9, 1, 'Meta-meta-meta.');

-- ============================================================
-- Dados — analytics
-- ============================================================
INSERT INTO analytics.daily_metrics (day, active_users, new_posts, total_views) VALUES
  ('2026-05-20', 12,  3,  4200),
  ('2026-05-21', 18,  5,  6850),
  ('2026-05-22', 22,  4,  7910),
  ('2026-05-23', 15,  2,  5320),
  ('2026-05-24', 27,  6, 10450);

-- ============================================================
-- ANALYZE para que `EXPLAIN (FORMAT JSON)` retorne estatisticas reais
-- (run_select / previewPlan ficam mais interessantes)
-- ============================================================
ANALYZE public.users;
ANALYZE public.posts;
ANALYZE public.comments;
ANALYZE analytics.daily_metrics;

-- Sanity check
SELECT 'users'    AS table_name, count(*) AS rows FROM public.users
UNION ALL SELECT 'posts',    count(*) FROM public.posts
UNION ALL SELECT 'comments', count(*) FROM public.comments
UNION ALL SELECT 'analytics.daily_metrics', count(*) FROM analytics.daily_metrics;

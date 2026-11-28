create table if not exists public.media_assessment_runs (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  media_index integer not null check (media_index >= 0),
  media_key text null,
  content_hash text null check (content_hash is null or content_hash ~ '^[a-f0-9]{64}$'),
  provider text not null check (provider in ('sightengine', 'serpapi')),
  operation text not null check (operation in ('deepfake_assessment', 'image_reuse_search')),
  cache_key text not null unique,
  result jsonb not null,
  request_id text null,
  usage_units integer null check (usage_units is null or usage_units >= 0),
  usage_unit text not null check (usage_unit in ('operations', 'searches')),
  http_status integer null,
  error_code text null,
  fetched_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists media_assessment_runs_report_idx
  on public.media_assessment_runs (report_id, media_index, fetched_at desc);
create index if not exists media_assessment_runs_hash_idx
  on public.media_assessment_runs (report_id, content_hash)
  where content_hash is not null;
create index if not exists media_assessment_runs_expiry_idx
  on public.media_assessment_runs (expires_at);

alter table public.media_assessment_runs enable row level security;
-- Server-only service-role access; no anonymous policies.

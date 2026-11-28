-- Phase 6 immutable normalized search snapshots. Provider keys and raw headers are not stored.
create table if not exists public.narrative_evolution_snapshots (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  seed_post_id text not null,
  cache_key text not null unique,
  source_provider text not null check (source_provider in ('scrapebadger', 'fixture')),
  query_text text not null,
  query_type text not null check (query_type in ('Latest', 'Top', 'Media')),
  cursor_value text null,
  requested_count integer not null check (requested_count > 0 and requested_count <= 98),
  source_cache_keys jsonb not null default '[]'::jsonb,
  normalized_tweets jsonb not null default '[]'::jsonb,
  returned_count integer not null default 0 check (returned_count >= 0),
  credits_used integer null check (credits_used is null or credits_used >= 0),
  http_status integer not null,
  rate_limit jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists narrative_evolution_snapshots_report_idx
  on public.narrative_evolution_snapshots (report_id, seed_post_id, fetched_at asc);
create index if not exists narrative_evolution_snapshots_expiry_idx
  on public.narrative_evolution_snapshots (expires_at);

alter table public.narrative_evolution_snapshots enable row level security;
-- No anonymous policies: server-only service-role access is required.

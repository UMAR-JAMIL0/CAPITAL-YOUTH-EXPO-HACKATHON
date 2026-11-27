-- Phase 3 normalized public-source cache.
-- Raw provider payloads and credentials are intentionally not stored here.

create table if not exists public.source_cache (
  id uuid primary key default gen_random_uuid(),
  cache_key text not null unique,
  source_provider text not null default 'scrapebadger',
  contract_version integer not null default 1 check (contract_version > 0),
  input_type text not null check (input_type in ('post', 'profile', 'account', 'search')),
  canonical_request text not null,
  normalized_result jsonb not null,
  source_meta jsonb not null,
  coverage jsonb not null,
  limitations jsonb not null default '[]'::jsonb,
  credits_used integer not null default 0 check (credits_used >= 0),
  fetched_at timestamptz not null,
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists source_cache_expires_idx
  on public.source_cache (expires_at);
create index if not exists source_cache_request_provider_idx
  on public.source_cache (canonical_request, source_provider);

alter table public.source_cache enable row level security;
-- No anonymous policies: only the server service-role client may access this cache.

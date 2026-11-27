-- Phase 4 provider cost audit and account-analysis history.
-- Stores normalized public data and request metadata only; never API keys or raw authorization headers.

create table if not exists public.provider_request_audit (
  id uuid primary key default gen_random_uuid(),
  account_cache_key text null,
  report_id uuid null references public.analysis_reports(id) on delete set null,
  source_provider text not null default 'scrapebadger',
  operation text not null,
  endpoint text not null,
  request_params jsonb not null default '{}'::jsonb,
  cache_key text null,
  cache_hit boolean not null default false,
  http_status integer null,
  credits_used integer not null default 0 check (credits_used >= 0),
  item_count integer null check (item_count is null or item_count >= 0),
  response_bytes integer null check (response_bytes is null or response_bytes >= 0),
  fetched_at timestamptz not null default now(),
  error_code text null,
  created_at timestamptz not null default now()
);

create index if not exists provider_request_audit_account_idx
  on public.provider_request_audit (account_cache_key, fetched_at desc);
create index if not exists provider_request_audit_report_idx
  on public.provider_request_audit (report_id, fetched_at desc);
create index if not exists provider_request_audit_operation_idx
  on public.provider_request_audit (operation, fetched_at desc);

alter table public.provider_request_audit enable row level security;

create table if not exists public.account_analysis_cache (
  id uuid primary key default gen_random_uuid(),
  cache_key text not null unique,
  provider_account_id text null,
  username text not null,
  source_provider text not null default 'scrapebadger',
  normalized_profile jsonb not null default '{}'::jsonb,
  normalized_tweets jsonb not null default '[]'::jsonb,
  assessment_result jsonb not null default '{}'::jsonb,
  source_meta jsonb not null default '{}'::jsonb,
  total_credits_used integer not null default 0 check (total_credits_used >= 0),
  request_count integer not null default 0 check (request_count >= 0),
  fetched_at timestamptz not null,
  expires_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists account_analysis_cache_username_idx
  on public.account_analysis_cache (lower(username), fetched_at desc);
create index if not exists account_analysis_cache_expires_idx
  on public.account_analysis_cache (expires_at);

alter table public.account_analysis_cache enable row level security;
-- No anonymous policies: only the server service-role client may access these caches.


create table if not exists public.dashboard_trend_cache (
  scope text primary key check (scope = 'worldwide'),
  source text not null check (source = 'scrapebadger'),
  topics jsonb not null default '[]'::jsonb,
  credits_used integer null check (credits_used is null or credits_used >= 0),
  fetched_at timestamptz not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.dashboard_trend_cache enable row level security;

create table if not exists public.account_analysis_session_history (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  cache_key text not null references public.account_analysis_cache(cache_key) on delete cascade,
  checked_at timestamptz not null default now(),
  unique (session_id, cache_key)
);

create index if not exists account_analysis_session_history_session_idx
  on public.account_analysis_session_history (session_id, checked_at desc);

alter table public.account_analysis_session_history enable row level security;

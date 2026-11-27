-- Phase 2 foundation schema.
-- The service-role server client is the only database access path in the prototype.
-- RLS is enabled without anonymous policies so browser clients cannot read or write reports.

create extension if not exists pgcrypto;

create table if not exists public.analysis_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  input_url text not null,
  canonical_url text not null,
  input_type text not null check (input_type in ('post', 'profile')),
  status text not null default 'pending'
    check (status in ('pending', 'running', 'completed', 'partial', 'failed')),
  overall_status text null
    check (overall_status is null or overall_status in (
      'low_signals',
      'mixed_signals',
      'elevated_automation_signals',
      'elevated_coordination_signals',
      'insufficient_data'
    )),
  source_provider text not null default 'scrapebadger',
  contract_version integer not null default 1 check (contract_version > 0),
  source_meta jsonb not null default '{}'::jsonb,
  coverage jsonb not null default '{}'::jsonb,
  config_snapshot jsonb not null default '{}'::jsonb,
  credits_used integer not null default 0 check (credits_used >= 0),
  rate_limit jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz null
);

create index if not exists analysis_reports_session_created_idx
  on public.analysis_reports (session_id, created_at desc);
create index if not exists analysis_reports_canonical_created_idx
  on public.analysis_reports (canonical_url, created_at desc);
create index if not exists analysis_reports_status_created_idx
  on public.analysis_reports (status, created_at desc);

create table if not exists public.analysis_results (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  feature_name text not null
    check (feature_name in (
      'claim_verification',
      'narrative_evolution',
      'account_behavior',
      'coordination',
      'deepfake',
      'image_reuse'
    )),
  status text not null default 'pending'
    check (status in ('pending', 'running', 'completed', 'unavailable', 'failed')),
  score numeric null check (score is null or (score >= 0 and score <= 100)),
  confidence numeric null check (confidence is null or (confidence >= 0 and confidence <= 1)),
  label text null,
  summary text null,
  signals jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  visual_payload jsonb not null default '{}'::jsonb,
  limitations jsonb not null default '[]'::jsonb,
  error_code text null,
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (report_id, feature_name)
);

create index if not exists analysis_results_report_idx
  on public.analysis_results (report_id, created_at asc);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  provider_account_id text not null,
  username text not null,
  display_name text not null,
  profile_image_url text null,
  account_metadata jsonb not null default '{}'::jsonb,
  source_role text not null check (source_role in ('author', 'retweeter', 'related')),
  automation_score numeric null check (
    automation_score is null or (automation_score >= 0 and automation_score <= 100)
  ),
  automation_label text null,
  signals jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (report_id, provider_account_id)
);

create index if not exists accounts_report_idx on public.accounts (report_id);
create index if not exists accounts_automation_idx
  on public.accounts (report_id, automation_score desc nulls last);

create table if not exists public.evidence_items (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  feature_name text not null
    check (feature_name in (
      'claim_verification',
      'narrative_evolution',
      'account_behavior',
      'coordination',
      'deepfake',
      'image_reuse'
    )),
  title text not null,
  source_url text not null,
  source_domain text not null,
  source_date timestamptz null,
  relationship text not null check (relationship in ('supports', 'contradicts', 'context')),
  snippet text null,
  reliability_notes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists evidence_report_feature_idx
  on public.evidence_items (report_id, feature_name, created_at desc);

create table if not exists public.report_events (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists report_events_report_created_idx
  on public.report_events (report_id, created_at asc);

alter table public.analysis_reports enable row level security;
alter table public.analysis_results enable row level security;
alter table public.accounts enable row level security;
alter table public.evidence_items enable row level security;
alter table public.report_events enable row level security;

-- No anonymous policies are intentionally created. The server service-role client
-- performs all access with explicit session_id/report_id filters.


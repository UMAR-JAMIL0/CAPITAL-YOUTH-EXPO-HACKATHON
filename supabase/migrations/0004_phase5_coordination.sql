-- Phase 5 immutable evidence snapshots and post-boost result support.
-- Raw authorization headers and provider keys are never stored.

alter table public.analysis_results
  drop constraint if exists analysis_results_feature_name_check;

alter table public.analysis_results
  add constraint analysis_results_feature_name_check check (feature_name in (
    'claim_verification',
    'narrative_evolution',
    'account_behavior',
    'coordination',
    'post_boost',
    'deepfake',
    'image_reuse'
  ));

alter table public.evidence_items
  drop constraint if exists evidence_items_feature_name_check;

alter table public.evidence_items
  add constraint evidence_items_feature_name_check check (feature_name in (
    'claim_verification',
    'narrative_evolution',
    'account_behavior',
    'coordination',
    'post_boost',
    'deepfake',
    'image_reuse'
  ));

create table if not exists public.phase5_snapshots (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  focal_post_id text not null,
  cache_key text not null unique,
  source_provider text not null default 'scrapebadger',
  evidence_depth text not null default 'cached',
  query_text text null,
  query_type text null,
  trend_scope text null,
  trend_woeid text null,
  source_cache_keys jsonb not null default '[]'::jsonb,
  endpoint_coverage jsonb not null default '{}'::jsonb,
  normalized_snapshot jsonb not null default '{}'::jsonb,
  request_audit_ids jsonb not null default '[]'::jsonb,
  credits_used integer not null default 0 check (credits_used >= 0),
  captured_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists phase5_snapshots_report_idx
  on public.phase5_snapshots (report_id, captured_at desc);
create index if not exists phase5_snapshots_post_idx
  on public.phase5_snapshots (focal_post_id, captured_at desc);
create index if not exists phase5_snapshots_expiry_idx
  on public.phase5_snapshots (expires_at);

alter table public.phase5_snapshots enable row level security;
-- No anonymous policies: only the server service-role client may access snapshots.

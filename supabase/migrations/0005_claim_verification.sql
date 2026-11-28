-- Phase 7 claim verification metadata. Evidence remains in analysis_results.visual_payload
-- and evidence_items; this table stores immutable extraction/evaluation provenance.
create table if not exists public.claim_verification_runs (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  extraction_version text not null,
  provider text not null default 'none',
  request_count integer not null default 0 check (request_count >= 0),
  credits_used integer null check (credits_used is null or credits_used >= 0),
  max_credits_per_request integer not null default 99 check (max_credits_per_request > 0 and max_credits_per_request <= 100),
  requests_over_limit integer not null default 0 check (requests_over_limit >= 0),
  limitations jsonb not null default '[]'::jsonb,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists claim_verification_runs_report_idx
  on public.claim_verification_runs (report_id, created_at desc);

alter table public.claim_verification_runs enable row level security;
-- No anonymous policies: server-side service role only.

create table if not exists public.uploaded_media_analysis_results (
  id uuid primary key default gen_random_uuid(),
  content_hash text not null unique check (content_hash ~ '^[a-f0-9]{64}$'),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_length integer not null check (byte_length > 0),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  result jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists uploaded_media_analysis_results_created_idx
  on public.uploaded_media_analysis_results (created_at desc);

alter table public.uploaded_media_analysis_results enable row level security;

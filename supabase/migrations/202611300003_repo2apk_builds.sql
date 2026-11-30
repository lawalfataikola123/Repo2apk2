-- Build records used by the Repo2APK API Edge Function.
create table if not exists public.repo2apk_builds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  repo_url text not null,
  build_type text not null default 'auto' check (build_type in ('auto', 'gradle')),
  status text not null default 'queued' check (status in ('queued', 'building', 'success', 'failed')),
  github_run_id bigint,
  artifact_name text,
  download_url text,
  logs jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists repo2apk_builds_user_created_idx
  on public.repo2apk_builds (user_id, created_at desc);

alter table public.repo2apk_builds enable row level security;
revoke all on public.repo2apk_builds from anon, authenticated;

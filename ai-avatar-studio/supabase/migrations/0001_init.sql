-- AI AVATAR STUDIO — initial schema
-- Users live in auth.users (Supabase Auth). Every table below is owned by a user
-- and protected by Row Level Security so a user can only see their own rows.


-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  consent_accepted_at timestamptz,          -- likeness + voice ownership consent
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Avatar
-- ---------------------------------------------------------------------------
create table public.avatar_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'My Avatar',
  photo_path text,                          -- uploads bucket
  training_video_path text,                 -- uploads bucket (original, never modified)
  base_video_path text,                     -- generated bucket (normalised by worker)
  provider text not null default 'latentsync'
    check (provider in ('latentsync','musetalk')),
  provider_avatar_id text,                  -- id/path the provider uses after preparation
  status text not null default 'draft'
    check (status in ('draft','uploaded','analyzed','preparing','ready','failed')),
  validation jsonb not null default '{}'::jsonb,
  error text,
  consent_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.avatar_profiles (user_id, created_at desc);

create table public.avatar_training_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  avatar_id uuid not null references public.avatar_profiles(id) on delete cascade,
  video_path text not null,
  source text not null check (source in ('upload','camera')),
  duration_sec numeric,
  width int,
  height int,
  validation jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.avatar_training_sessions (avatar_id);

create table public.facial_analysis (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  avatar_id uuid not null references public.avatar_profiles(id) on delete cascade,
  session_id uuid references public.avatar_training_sessions(id) on delete set null,
  summary jsonb not null,                   -- aggregate metrics
  timeline jsonb not null,                  -- downsampled per-frame series with timestamps
  events jsonb not null default '[]'::jsonb,-- blinks, gestures, smiles with timestamps
  created_at timestamptz not null default now()
);
create index on public.facial_analysis (avatar_id, created_at desc);

create table public.motion_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  avatar_id uuid not null unique references public.avatar_profiles(id) on delete cascade,
  analysis_id uuid references public.facial_analysis(id) on delete set null,
  blink_rate_per_min numeric,
  head_yaw_range numeric,
  head_pitch_range numeric,
  smile_mean numeric,
  gesture_rate_per_min numeric,
  best_segments jsonb not null default '[]'::jsonb, -- [{start,end}] frontal, face-visible ranges
  profile jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Voice
-- ---------------------------------------------------------------------------
create table public.voice_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  provider text not null default 'chatterbox'
    check (provider in ('chatterbox','indicf5','elevenlabs')),
  provider_voice_id text,                   -- e.g. path to prepared reference wav, or ElevenLabs voice_id
  sample_path text not null,                -- uploads bucket (original)
  sample_transcript text,                   -- required by IndicF5
  language text not null default 'en' check (language in ('en','hi','hinglish')),
  status text not null default 'pending'
    check (status in ('pending','verifying','ready','failed')),
  quality jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{"speed":1.0,"exaggeration":0.5,"cfg_weight":0.5}'::jsonb,
  preview_path text,                        -- generated bucket
  consent_confirmed boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint voice_consent check (consent_confirmed)
);
create index on public.voice_profiles (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------
create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled script',
  body text not null default '',
  language text not null default 'en' check (language in ('en','hi','hinglish')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.scripts (user_id, updated_at desc);

create table public.backgrounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('image','video','color')),
  source text not null check (source in ('upload','pexels','preset')),
  storage_path text,                        -- backgrounds bucket (uploads)
  remote_url text,                          -- pexels file url
  preview_url text,
  color text,                               -- for kind = color, e.g. '#101014' or 'gradient:#0f0f13,#2a1f4a'
  category text,
  attribution text,
  created_at timestamptz not null default now()
);
create index on public.backgrounds (user_id, created_at desc);

create table public.video_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled project',
  script_id uuid references public.scripts(id) on delete set null,
  avatar_id uuid references public.avatar_profiles(id) on delete set null,
  voice_id uuid references public.voice_profiles(id) on delete set null,
  background_id uuid references public.backgrounds(id) on delete set null,
  settings jsonb not null default '{}'::jsonb,
  status text not null default 'draft'
    check (status in ('draft','queued','processing','completed','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.video_projects (user_id, updated_at desc);

create table public.broll_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.video_projects(id) on delete cascade,
  source text not null check (source in ('upload','pexels')),
  storage_path text,
  remote_url text,
  preview_url text,
  keyword text,
  start_sec numeric,                        -- placement on the timeline (null = in library only)
  duration_sec numeric,
  attribution text,
  created_at timestamptz not null default now()
);
create index on public.broll_assets (project_id);
create index on public.broll_assets (user_id);

-- ---------------------------------------------------------------------------
-- Jobs & generations
-- ---------------------------------------------------------------------------
create table public.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('avatar_prepare','voice_verify','video')),
  project_id uuid references public.video_projects(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','running','succeeded','failed','canceled')),
  stage text,
  stages jsonb not null default '[]'::jsonb,  -- [{key,label,status,started_at,finished_at,error}]
  progress int not null default 0 check (progress between 0 and 100),
  payload jsonb not null default '{}'::jsonb,
  artifacts jsonb not null default '{}'::jsonb, -- stage outputs kept for resume-on-retry
  result jsonb not null default '{}'::jsonb,
  error text,
  attempts int not null default 0,
  max_attempts int not null default 3,
  locked_by text,
  locked_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.generation_jobs (status, created_at);
create index on public.generation_jobs (user_id, created_at desc);
create index on public.generation_jobs (project_id);

create table public.video_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.video_projects(id) on delete cascade,
  job_id uuid references public.generation_jobs(id) on delete set null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  output_path text,                         -- generated bucket
  thumbnail_path text,
  duration_sec numeric,
  width int,
  height int,
  settings_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.video_generations (user_id, created_at desc);
create index on public.video_generations (project_id, created_at desc);

create table public.api_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid references public.generation_jobs(id) on delete set null,
  provider text not null,                   -- chatterbox, latentsync, whisper, ffmpeg, elevenlabs, pexels
  operation text not null,
  units numeric not null default 0,
  unit_type text not null,                  -- gpu_seconds, characters, requests
  estimated_cost_usd numeric not null default 0,
  created_at timestamptz not null default now()
);
create index on public.api_usage (user_id, created_at desc);

-- Worker heartbeats (written by the GPU worker with the service role key)
create table public.worker_heartbeats (
  worker_id text primary key,
  last_seen timestamptz not null default now(),
  info jsonb not null default '{}'::jsonb   -- gpu, engines available, versions
);

-- updated_at triggers
create trigger t_user_profiles_updated before update on public.user_profiles for each row execute function public.set_updated_at();
create trigger t_avatar_profiles_updated before update on public.avatar_profiles for each row execute function public.set_updated_at();
create trigger t_voice_profiles_updated before update on public.voice_profiles for each row execute function public.set_updated_at();
create trigger t_scripts_updated before update on public.scripts for each row execute function public.set_updated_at();
create trigger t_video_projects_updated before update on public.video_projects for each row execute function public.set_updated_at();
create trigger t_generation_jobs_updated before update on public.generation_jobs for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.user_profiles enable row level security;
alter table public.avatar_profiles enable row level security;
alter table public.avatar_training_sessions enable row level security;
alter table public.facial_analysis enable row level security;
alter table public.motion_profiles enable row level security;
alter table public.voice_profiles enable row level security;
alter table public.scripts enable row level security;
alter table public.backgrounds enable row level security;
alter table public.video_projects enable row level security;
alter table public.broll_assets enable row level security;
alter table public.generation_jobs enable row level security;
alter table public.video_generations enable row level security;
alter table public.api_usage enable row level security;
alter table public.worker_heartbeats enable row level security;

create policy "own profile" on public.user_profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

-- Generic owner policies
do $$
declare t text;
begin
  foreach t in array array[
    'avatar_profiles','avatar_training_sessions','facial_analysis','motion_profiles',
    'voice_profiles','scripts','backgrounds','video_projects','broll_assets'
  ] loop
    execute format('create policy "owner all" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Jobs: users can read their own jobs and cancel them; inserts go through the
-- enqueue_job() function (rate limited). Workers use the service role (bypasses RLS).
create policy "owner read" on public.generation_jobs for select using (user_id = auth.uid());

create policy "owner read" on public.api_usage for select using (user_id = auth.uid());

-- Generations are written only by the worker; users can view and delete theirs.
create policy "owner read" on public.video_generations for select using (user_id = auth.uid());
create policy "owner delete" on public.video_generations for delete using (user_id = auth.uid());

-- Any signed-in user can see whether a worker is online (no secrets stored there).
create policy "signed in read" on public.worker_heartbeats for select using (auth.uid() is not null);

-- Voice profile status/provider fields are only changed by the worker.
create or replace function public.guard_voice_profile() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and tg_op = 'INSERT' then
    new.status := 'pending'; new.provider_voice_id := null; new.preview_path := null;
    return new;
  end if;
  if auth.uid() is not null and (
      new.status is distinct from old.status and new.status <> 'pending'
      or new.provider_voice_id is distinct from old.provider_voice_id
      or new.preview_path is distinct from old.preview_path) then
    raise exception 'voice verification fields can only be set by the processing worker';
  end if;
  return new;
end $$;
create trigger t_guard_voice before insert or update on public.voice_profiles
  for each row execute function public.guard_voice_profile();

create or replace function public.guard_avatar_profile() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and tg_op = 'INSERT' then
    if new.status in ('preparing','ready') then new.status := 'draft'; end if;
    new.provider_avatar_id := null; new.base_video_path := null;
    return new;
  end if;
  if auth.uid() is not null and (
      new.status in ('preparing','ready') and new.status is distinct from old.status
      or new.provider_avatar_id is distinct from old.provider_avatar_id
      or new.base_video_path is distinct from old.base_video_path) then
    raise exception 'avatar preparation fields can only be set by the processing worker';
  end if;
  return new;
end $$;
create trigger t_guard_avatar before insert or update on public.avatar_profiles
  for each row execute function public.guard_avatar_profile();

-- ---------------------------------------------------------------------------
-- Job queue functions
-- ---------------------------------------------------------------------------

-- Called by signed-in users (via the Next.js API). Enforces rate limits.
create or replace function public.enqueue_job(
  p_type text, p_payload jsonb, p_project_id uuid default null, p_stages jsonb default '[]'::jsonb
) returns public.generation_jobs
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  active_count int;
  day_count int;
  job public.generation_jobs;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_type not in ('avatar_prepare','voice_verify','video') then raise exception 'invalid job type'; end if;
  if p_project_id is not null and not exists (
    select 1 from video_projects where id = p_project_id and user_id = uid) then
    raise exception 'project not found';
  end if;

  select count(*) into active_count from generation_jobs
   where user_id = uid and status in ('queued','running');
  if active_count >= 3 then
    raise exception 'rate limit: you already have % active jobs. Wait for them to finish.', active_count;
  end if;

  select count(*) into day_count from generation_jobs
   where user_id = uid and created_at > now() - interval '24 hours';
  if day_count >= 40 then
    raise exception 'rate limit: 40 jobs per 24 hours reached';
  end if;

  insert into generation_jobs (user_id, type, project_id, payload, stages, stage)
  values (uid, p_type, p_project_id, coalesce(p_payload,'{}'::jsonb), coalesce(p_stages,'[]'::jsonb),
          p_stages->0->>'key')
  returning * into job;
  return job;
end $$;
revoke all on function public.enqueue_job(text, jsonb, uuid, jsonb) from public, anon;
grant execute on function public.enqueue_job(text, jsonb, uuid, jsonb) to authenticated;

-- Retry a failed job from the stage that failed (artifacts of completed stages are kept).
create or replace function public.retry_job(p_job_id uuid) returns public.generation_jobs
language plpgsql security definer set search_path = public as $$
declare job public.generation_jobs;
begin
  update generation_jobs
     set status = 'queued', error = null, locked_by = null, locked_at = null,
         finished_at = null, attempts = 0,
         stages = (select coalesce(jsonb_agg(
                     case when s->>'status' in ('failed','running')
                          then s || '{"status":"pending","error":null}'::jsonb else s end), '[]'::jsonb)
                   from jsonb_array_elements(stages) s)
   where id = p_job_id and user_id = auth.uid() and status in ('failed','canceled')
  returning * into job;
  if job.id is null then raise exception 'job not found or not retryable'; end if;
  if job.project_id is not null then
    update video_projects set status = 'queued' where id = job.project_id;
  end if;
  return job;
end $$;
revoke all on function public.retry_job(uuid) from public, anon;
grant execute on function public.retry_job(uuid) to authenticated;

create or replace function public.cancel_job(p_job_id uuid) returns public.generation_jobs
language plpgsql security definer set search_path = public as $$
declare job public.generation_jobs;
begin
  update generation_jobs set status = 'canceled', finished_at = now(), locked_by = null
   where id = p_job_id and user_id = auth.uid() and status in ('queued','running')
  returning * into job;
  if job.id is null then raise exception 'job not found or already finished'; end if;
  if job.project_id is not null then
    update video_projects set status = 'failed' where id = job.project_id;
  end if;
  return job;
end $$;
revoke all on function public.cancel_job(uuid) from public, anon;
grant execute on function public.cancel_job(uuid) to authenticated;

-- Called by the worker (service role). Atomically claims the oldest queued job,
-- and reclaims jobs whose worker went silent for 20 minutes.
create or replace function public.claim_next_job(p_worker_id text, p_types text[] default null)
returns public.generation_jobs
language plpgsql security definer set search_path = public as $$
declare job public.generation_jobs;
begin
  update generation_jobs set status = 'queued', locked_by = null, locked_at = null
   where status = 'running' and locked_at < now() - interval '20 minutes';

  select * into job from generation_jobs
   where status = 'queued' and attempts < max_attempts
     and (p_types is null or type = any(p_types))
   order by created_at
   for update skip locked
   limit 1;

  if job.id is null then return null; end if;

  update generation_jobs
     set status = 'running', locked_by = p_worker_id, locked_at = now(),
         attempts = attempts + 1, started_at = coalesce(started_at, now())
   where id = job.id
  returning * into job;
  return job;
end $$;
revoke all on function public.claim_next_job(text, text[]) from public, anon, authenticated;
grant execute on function public.claim_next_job(text, text[]) to service_role;

-- ---------------------------------------------------------------------------
-- Realtime: let the UI subscribe to job progress
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.generation_jobs;

-- ---------------------------------------------------------------------------
-- Storage buckets (all private). Files live under "<user_id>/..."
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('uploads', 'uploads', false, 52428800,   -- 50 MB = Supabase Free per-file cap
    array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime',
          'audio/wav','audio/x-wav','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/x-m4a']),
  ('backgrounds', 'backgrounds', false, 52428800,
    array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime','audio/mpeg','audio/wav']),
  ('generated', 'generated', false, 52428800, null)
on conflict (id) do nothing;

create policy "users read own files" on storage.objects for select
  using (bucket_id in ('uploads','backgrounds','generated') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "users upload own files" on storage.objects for insert
  with check (bucket_id in ('uploads','backgrounds') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "users update own files" on storage.objects for update
  using (bucket_id in ('uploads','backgrounds') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "users delete own files" on storage.objects for delete
  using (bucket_id in ('uploads','backgrounds','generated') and (storage.foldername(name))[1] = auth.uid()::text);

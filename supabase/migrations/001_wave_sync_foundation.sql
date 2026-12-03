-- ============================================================================
-- Wave Player — Cloud Sync Foundation (PC + Mobile)
-- Migration: 001_wave_sync_foundation.sql
-- Idempotent migration (Postgres 17) preserving existing profiles, integrations,
-- friendships, cloud_bookmarks, shared_playlists, and user_taste_summary.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Shared trigger helper: updated_at (pinned search_path)
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. PROFILES — extend with subscription plan + strict protection
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null
    constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,24}$'),
  avatar_url text not null default '',
  jam_privacy text not null default 'ask'
    constraint profiles_jam_privacy_check check (jam_privacy in ('ask', 'open', 'closed')),
  tg_subscribed boolean not null default false,
  tg_user_id bigint,
  tg_verified_at timestamptz,
  plan text not null default 'free'
    constraint profiles_plan_length check (char_length(trim(plan)) between 1 and 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists tg_subscribed boolean not null default false;
alter table public.profiles add column if not exists tg_user_id bigint;
alter table public.profiles add column if not exists tg_verified_at timestamptz;
alter table public.profiles add column if not exists plan text not null default 'free';
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_plan_length'
  ) then
    alter table public.profiles
      add constraint profiles_plan_length check (char_length(trim(plan)) between 1 and 32);
  end if;
end $$;

create index if not exists idx_profiles_updated_at on public.profiles (updated_at desc);

alter table public.profiles enable row level security;

-- Ensure profiles RLS policies protect both Telegram verification fields and plan
do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_select_authenticated'
  ) then
    create policy "profiles_select_authenticated"
      on public.profiles for select
      to authenticated
      using (true);
  end if;

  if exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_insert_own'
  ) then
    alter policy "profiles_insert_own"
      on public.profiles
      to authenticated
      with check (
        (select auth.uid()) = id
        and tg_subscribed = false
        and tg_user_id is null
        and tg_verified_at is null
        and plan = 'free'
      );
  else
    create policy "profiles_insert_own"
      on public.profiles for insert
      to authenticated
      with check (
        (select auth.uid()) = id
        and tg_subscribed = false
        and tg_user_id is null
        and tg_verified_at is null
        and plan = 'free'
      );
  end if;

  if exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_update_own'
  ) then
    alter policy "profiles_update_own"
      on public.profiles
      to authenticated
      using ((select auth.uid()) = id)
      with check (
        (select auth.uid()) = id
        and tg_subscribed is not distinct from (select p.tg_subscribed from public.profiles p where p.id = (select auth.uid()))
        and tg_user_id is not distinct from (select p.tg_user_id from public.profiles p where p.id = (select auth.uid()))
        and tg_verified_at is not distinct from (select p.tg_verified_at from public.profiles p where p.id = (select auth.uid()))
        and plan is not distinct from (select p.plan from public.profiles p where p.id = (select auth.uid()))
      );
  else
    create policy "profiles_update_own"
      on public.profiles for update
      to authenticated
      using ((select auth.uid()) = id)
      with check (
        (select auth.uid()) = id
        and tg_subscribed is not distinct from (select p.tg_subscribed from public.profiles p where p.id = (select auth.uid()))
        and tg_user_id is not distinct from (select p.tg_user_id from public.profiles p where p.id = (select auth.uid()))
        and tg_verified_at is not distinct from (select p.tg_verified_at from public.profiles p where p.id = (select auth.uid()))
        and plan is not distinct from (select p.plan from public.profiles p where p.id = (select auth.uid()))
      );
  end if;
end $$;

-- DB-level defense-in-depth trigger protecting Telegram verification fields AND plan
create or replace function public.protect_profile_tg_fields()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if jwt_role <> 'service_role'
     and (jwt_role in ('anon', 'authenticated') or current_user in ('anon', 'authenticated')) then
    if tg_op = 'INSERT' then
      if coalesce(new.tg_subscribed, false) is true
         or new.tg_user_id is not null
         or new.tg_verified_at is not null then
        raise exception 'Modification of tg_subscribed is restricted to service_role';
      end if;
      if coalesce(new.plan, 'free') <> 'free' then
        raise exception 'Modification of plan is restricted to service_role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.tg_subscribed is distinct from old.tg_subscribed
         or new.tg_user_id is distinct from old.tg_user_id
         or new.tg_verified_at is distinct from old.tg_verified_at then
        raise exception 'Modification of tg_subscribed is restricted to service_role';
      end if;
      if new.plan is distinct from old.plan then
        raise exception 'Modification of plan is restricted to service_role';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create or replace trigger trg_profiles_protect_tg
  before insert or update on public.profiles
  for each row execute function public.protect_profile_tg_fields();

create or replace trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. USER_LIKES — synced liked tracks across PC & mobile
-- ----------------------------------------------------------------------------
create table if not exists public.user_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  track_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

create index if not exists idx_user_likes_user_updated on public.user_likes (user_id, updated_at desc);
create index if not exists idx_user_likes_user_created on public.user_likes (user_id, created_at desc);

alter table public.user_likes enable row level security;
revoke all on public.user_likes from anon;
grant select, insert, update, delete on public.user_likes to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_likes' and policyname = 'user_likes_select_own') then
    create policy "user_likes_select_own" on public.user_likes for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_likes' and policyname = 'user_likes_insert_own') then
    create policy "user_likes_insert_own" on public.user_likes for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_likes' and policyname = 'user_likes_update_own') then
    create policy "user_likes_update_own" on public.user_likes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_likes' and policyname = 'user_likes_delete_own') then
    create policy "user_likes_delete_own" on public.user_likes for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create or replace trigger trg_user_likes_updated_at
  before update on public.user_likes
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. USER_PLAYLISTS — personal playlists & ordered tracks
-- ----------------------------------------------------------------------------
create table if not exists public.user_playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_key text not null,
  title text not null,
  description text not null default '',
  cover_url text not null default '',
  source_url text not null default '',
  tracks jsonb not null default '[]'::jsonb,
  track_count integer not null default 0 check (track_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_key)
);

create index if not exists idx_user_playlists_user_updated on public.user_playlists (user_id, updated_at desc);

alter table public.user_playlists enable row level security;
revoke all on public.user_playlists from anon;
grant select, insert, update, delete on public.user_playlists to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_playlists' and policyname = 'user_playlists_select_own') then
    create policy "user_playlists_select_own" on public.user_playlists for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_playlists' and policyname = 'user_playlists_insert_own') then
    create policy "user_playlists_insert_own" on public.user_playlists for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_playlists' and policyname = 'user_playlists_update_own') then
    create policy "user_playlists_update_own" on public.user_playlists for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_playlists' and policyname = 'user_playlists_delete_own') then
    create policy "user_playlists_delete_own" on public.user_playlists for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create or replace trigger trg_user_playlists_updated_at
  before update on public.user_playlists
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. USER_TRACK_MOMENTS — saved track moments / segments
-- ----------------------------------------------------------------------------
create table if not exists public.user_track_moments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  start_sec double precision not null check (start_sec >= 0),
  end_sec double precision not null check (end_sec > start_sec),
  label text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, track_id, start_sec, end_sec)
);

create index if not exists idx_user_track_moments_user_track on public.user_track_moments (user_id, track_id, start_sec asc);
create index if not exists idx_user_track_moments_user_updated on public.user_track_moments (user_id, updated_at desc);

alter table public.user_track_moments enable row level security;
revoke all on public.user_track_moments from anon;
grant select, insert, update, delete on public.user_track_moments to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_track_moments' and policyname = 'user_track_moments_select_own') then
    create policy "user_track_moments_select_own" on public.user_track_moments for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_track_moments' and policyname = 'user_track_moments_insert_own') then
    create policy "user_track_moments_insert_own" on public.user_track_moments for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_track_moments' and policyname = 'user_track_moments_update_own') then
    create policy "user_track_moments_update_own" on public.user_track_moments for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_track_moments' and policyname = 'user_track_moments_delete_own') then
    create policy "user_track_moments_delete_own" on public.user_track_moments for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create or replace trigger trg_user_track_moments_updated_at
  before update on public.user_track_moments
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. USER_TASTE_PROFILE — behavioral recommendation profile for "My Wave"
-- ----------------------------------------------------------------------------
create table if not exists public.user_taste_profile (
  user_id uuid primary key references auth.users(id) on delete cascade,
  artists jsonb not null default '[]'::jsonb,
  genres jsonb not null default '[]'::jsonb,
  tags jsonb not null default '[]'::jsonb,
  blacklist jsonb not null default '[]'::jsonb,
  listening_tod jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_taste_profile_updated on public.user_taste_profile (updated_at desc);

alter table public.user_taste_profile enable row level security;
revoke all on public.user_taste_profile from anon;
grant select, insert, update, delete on public.user_taste_profile to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_taste_profile' and policyname = 'user_taste_profile_select_own') then
    create policy "user_taste_profile_select_own" on public.user_taste_profile for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_taste_profile' and policyname = 'user_taste_profile_insert_own') then
    create policy "user_taste_profile_insert_own" on public.user_taste_profile for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_taste_profile' and policyname = 'user_taste_profile_update_own') then
    create policy "user_taste_profile_update_own" on public.user_taste_profile for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_taste_profile' and policyname = 'user_taste_profile_delete_own') then
    create policy "user_taste_profile_delete_own" on public.user_taste_profile for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create or replace trigger trg_user_taste_profile_updated_at
  before update on public.user_taste_profile
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. USER_PREFERENCES — cross-device player preferences (no local PC paths)
-- ----------------------------------------------------------------------------
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_preferences_updated on public.user_preferences (updated_at desc);

alter table public.user_preferences enable row level security;
revoke all on public.user_preferences from anon;
grant select, insert, update, delete on public.user_preferences to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_preferences' and policyname = 'user_preferences_select_own') then
    create policy "user_preferences_select_own" on public.user_preferences for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_preferences' and policyname = 'user_preferences_insert_own') then
    create policy "user_preferences_insert_own" on public.user_preferences for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_preferences' and policyname = 'user_preferences_update_own') then
    create policy "user_preferences_update_own" on public.user_preferences for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_preferences' and policyname = 'user_preferences_delete_own') then
    create policy "user_preferences_delete_own" on public.user_preferences for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

create or replace trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

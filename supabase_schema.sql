-- ============================================================================
-- Wave Player — Supabase Database Schema & Row Level Security (RLS)
-- ============================================================================
-- Скопируйте и выполните этот скрипт в Supabase Dashboard → SQL Editor.
-- Все таблицы защищены строгими политиками RLS: чужие OAuth-токены и закладки
-- недоступны никому, кроме самого владельца (auth.uid() = user_id).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PROFILES — профили пользователей Wave Player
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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Идемпотентное добавление Telegram-полей при обновлении существующей таблицы profiles
alter table public.profiles add column if not exists tg_subscribed boolean not null default false;
alter table public.profiles add column if not exists tg_user_id bigint;
alter table public.profiles add column if not exists tg_verified_at timestamptz;
alter table public.profiles replica identity full;

create index if not exists idx_profiles_username on public.profiles (lower(username));
create index if not exists idx_profiles_tg_user_id on public.profiles (tg_user_id);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (true);

-- Клиент НЕ может при вставке сам выставить tg_subscribed = true (только сервер с service_role)
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (
    auth.uid() = id
    and tg_subscribed = false
    and tg_user_id is null
    and tg_verified_at is null
  );

-- Клиент НЕ может менять tg_subscribed / tg_user_id / tg_verified_at через UPDATE (только service_role)
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and tg_subscribed is not distinct from (select p.tg_subscribed from public.profiles p where p.id = auth.uid())
    and tg_user_id is not distinct from (select p.tg_user_id from public.profiles p where p.id = auth.uid())
    and tg_verified_at is not distinct from (select p.tg_verified_at from public.profiles p where p.id = auth.uid())
  );

-- Дополнительный триггер защиты Telegram-полей на уровне БД для не-service_role запросов (INSERT и UPDATE)
create or replace function public.protect_profile_tg_fields()
returns trigger language plpgsql as $$
declare
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if jwt_role <> 'service_role' and (jwt_role in ('anon', 'authenticated') or current_user in ('anon', 'authenticated')) then
    if tg_op = 'INSERT' then
      if coalesce(new.tg_subscribed, false) is true
         or new.tg_user_id is not null
         or new.tg_verified_at is not null then
        raise exception 'Modification of tg_subscribed is restricted to service_role';
      end if;
    elsif tg_op = 'UPDATE' then
      if new.tg_subscribed is distinct from old.tg_subscribed
         or new.tg_user_id is distinct from old.tg_user_id
         or new.tg_verified_at is distinct from old.tg_verified_at then
        raise exception 'Modification of tg_subscribed is restricted to service_role';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_protect_tg on public.profiles;
create trigger trg_profiles_protect_tg
  before insert or update on public.profiles
  for each row execute function public.protect_profile_tg_fields();

-- Автоматическое обновление updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Авто-создание профиля при регистрации через auth.users (если передан username в metadata)
create or replace function public.handle_new_wave_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  raw_u text;
  clean_u text;
  final_u text;
begin
  raw_u := coalesce(new.raw_user_meta_data ->> 'username', '');
  clean_u := lower(regexp_replace(raw_u, '[^a-zA-Z0-9_]', '', 'g'));
  if length(clean_u) < 3 then
    clean_u := 'wave_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  final_u := left(clean_u, 24);
  if exists (select 1 from public.profiles where lower(username) = final_u) then
    final_u := left(clean_u, 19) || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;
  insert into public.profiles (id, username, avatar_url, jam_privacy)
  values (new.id, final_u, coalesce(new.raw_user_meta_data ->> 'avatar_url', ''), 'ask')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Безопасная проверка доступности @username до входа (не раскрывает данные профилей)
create or replace function public.check_username_available(u text)
returns boolean language sql security definer set search_path = public as $$
  select not exists (
    select 1 from public.profiles where lower(username) = lower(trim(u))
  );
$$;

grant execute on function public.check_username_available(text) to anon, authenticated;

drop trigger if exists on_auth_user_created_wave on auth.users;
create trigger on_auth_user_created_wave
  after insert on auth.users
  for each row execute function public.handle_new_wave_user();

-- ----------------------------------------------------------------------------
-- 2. USER_INTEGRATIONS — облачная привязка Spotify, Яндекс Музыки и SoundCloud
--    СТРОГИЙ RLS: доступ к токенам ТОЛЬКО у самого пользователя!
-- ----------------------------------------------------------------------------
create table if not exists public.user_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null
    constraint user_integrations_provider_check check (provider in ('spotify', 'yandex', 'soundcloud')),
  access_token text not null,
  refresh_token text,
  provider_user_id text,
  provider_username text,
  expires_at bigint,
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_user_integrations_user on public.user_integrations (user_id);

-- Серверная проверка подтверждённой подписки на @aidiotq (используется в RLS user_integrations)
create or replace function public.is_user_tg_subscribed(p_user_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.profiles where id = p_user_id and tg_subscribed = true
  );
$$;

alter table public.user_integrations enable row level security;

drop policy if exists "integrations_select_own" on public.user_integrations;
create policy "integrations_select_own"
  on public.user_integrations for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "integrations_insert_own" on public.user_integrations;
create policy "integrations_insert_own"
  on public.user_integrations for insert
  to authenticated
  with check (auth.uid() = user_id and public.is_user_tg_subscribed(auth.uid()));

drop policy if exists "integrations_update_own" on public.user_integrations;
create policy "integrations_update_own"
  on public.user_integrations for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and public.is_user_tg_subscribed(auth.uid()));

drop policy if exists "integrations_delete_own" on public.user_integrations;
create policy "integrations_delete_own"
  on public.user_integrations for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists trg_user_integrations_updated_at on public.user_integrations;
create trigger trg_user_integrations_updated_at
  before update on public.user_integrations
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. FRIENDSHIPS — система друзей и заявок
-- ----------------------------------------------------------------------------
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    constraint friendships_status_check check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_no_self check (requester_id <> addressee_id),
  unique (requester_id, addressee_id)
);

create index if not exists idx_friendships_requester on public.friendships (requester_id);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id);

alter table public.friendships enable row level security;

drop policy if exists "friendships_select_participants" on public.friendships;
create policy "friendships_select_participants"
  on public.friendships for select
  to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester"
  on public.friendships for insert
  to authenticated
  with check (auth.uid() = requester_id and status = 'pending');

drop policy if exists "friendships_update_addressee" on public.friendships;
create policy "friendships_update_addressee"
  on public.friendships for update
  to authenticated
  using (auth.uid() = addressee_id)
  with check (auth.uid() = addressee_id and status = 'accepted');

drop policy if exists "friendships_delete_participants" on public.friendships;
create policy "friendships_delete_participants"
  on public.friendships for delete
  to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

drop trigger if exists trg_friendships_updated_at on public.friendships;
create trigger trg_friendships_updated_at
  before update on public.friendships
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. CLOUD_BOOKMARKS — облачная синхронизация закладок-таймкодов
--    СТРОГИЙ RLS: доступ ТОЛЬКО у владельца (auth.uid() = user_id)
-- ----------------------------------------------------------------------------
create table if not exists public.cloud_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_key text not null,
  timestamp_sec double precision not null,
  label text not null default '',
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  unique (user_id, track_key, timestamp_sec, label)
);

create index if not exists idx_cloud_bookmarks_user_track on public.cloud_bookmarks (user_id, track_key);

alter table public.cloud_bookmarks enable row level security;

drop policy if exists "cloud_bookmarks_select_own" on public.cloud_bookmarks;
create policy "cloud_bookmarks_select_own"
  on public.cloud_bookmarks for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "cloud_bookmarks_insert_own" on public.cloud_bookmarks;
create policy "cloud_bookmarks_insert_own"
  on public.cloud_bookmarks for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "cloud_bookmarks_update_own" on public.cloud_bookmarks;
create policy "cloud_bookmarks_update_own"
  on public.cloud_bookmarks for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "cloud_bookmarks_delete_own" on public.cloud_bookmarks;
create policy "cloud_bookmarks_delete_own"
  on public.cloud_bookmarks for delete
  to authenticated
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5. SHARED_PLAYLISTS — кросс-платформенные совместные плейлисты
-- ----------------------------------------------------------------------------
create table if not exists public.shared_playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  cover_url text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.shared_playlist_members (
  playlist_id uuid not null references public.shared_playlists(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'editor'
    constraint shared_playlist_members_role_check check (role in ('owner', 'editor')),
  joined_at timestamptz not null default now(),
  primary key (playlist_id, user_id)
);

create index if not exists idx_shared_playlist_members_user on public.shared_playlist_members (user_id);

create table if not exists public.shared_playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.shared_playlists(id) on delete cascade,
  added_by uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  artist text not null default '',
  duration integer not null default 0,
  cover_url text not null default '',
  source_ids jsonb not null default '{}'::jsonb,
  added_at timestamptz not null default now()
);

create index if not exists idx_shared_playlist_tracks_playlist on public.shared_playlist_tracks (playlist_id, added_at);

-- Безопасные SECURITY DEFINER проверки членства (без рекурсии RLS)
create or replace function public.is_shared_playlist_member(p_playlist_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.shared_playlists where id = p_playlist_id and owner_id = auth.uid()
  ) or exists (
    select 1 from public.shared_playlist_members where playlist_id = p_playlist_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_shared_playlist_owner(p_playlist_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.shared_playlists where id = p_playlist_id and owner_id = auth.uid()
  );
$$;

create or replace function public.get_shared_playlist_owner(p_playlist_id uuid)
returns uuid language sql security definer stable set search_path = public as $$
  select owner_id from public.shared_playlists where id = p_playlist_id;
$$;

alter table public.shared_playlists enable row level security;
alter table public.shared_playlist_members enable row level security;
alter table public.shared_playlist_tracks enable row level security;

drop policy if exists "shared_playlists_select_members" on public.shared_playlists;
create policy "shared_playlists_select_members"
  on public.shared_playlists for select
  to authenticated
  using (public.is_shared_playlist_member(id));

drop policy if exists "shared_playlists_insert_owner" on public.shared_playlists;
create policy "shared_playlists_insert_owner"
  on public.shared_playlists for insert
  to authenticated
  with check (auth.uid() = owner_id);

-- Участники могут менять название/обложку, но НЕ могут перезаписать owner_id
drop policy if exists "shared_playlists_update_members" on public.shared_playlists;
create policy "shared_playlists_update_members"
  on public.shared_playlists for update
  to authenticated
  using (public.is_shared_playlist_member(id))
  with check (
    public.is_shared_playlist_member(id)
    and owner_id = public.get_shared_playlist_owner(id)
  );

drop policy if exists "shared_playlists_delete_owner" on public.shared_playlists;
create policy "shared_playlists_delete_owner"
  on public.shared_playlists for delete
  to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "shared_playlist_members_select" on public.shared_playlist_members;
create policy "shared_playlist_members_select"
  on public.shared_playlist_members for select
  to authenticated
  using (public.is_shared_playlist_member(playlist_id));

drop policy if exists "shared_playlist_members_insert" on public.shared_playlist_members;
create policy "shared_playlist_members_insert"
  on public.shared_playlist_members for insert
  to authenticated
  with check (public.is_shared_playlist_owner(playlist_id));

drop policy if exists "shared_playlist_members_delete" on public.shared_playlist_members;
create policy "shared_playlist_members_delete"
  on public.shared_playlist_members for delete
  to authenticated
  using (public.is_shared_playlist_owner(playlist_id) or auth.uid() = user_id);

drop policy if exists "shared_playlist_tracks_select" on public.shared_playlist_tracks;
create policy "shared_playlist_tracks_select"
  on public.shared_playlist_tracks for select
  to authenticated
  using (public.is_shared_playlist_member(playlist_id));

drop policy if exists "shared_playlist_tracks_insert" on public.shared_playlist_tracks;
create policy "shared_playlist_tracks_insert"
  on public.shared_playlist_tracks for insert
  to authenticated
  with check (public.is_shared_playlist_member(playlist_id) and auth.uid() = added_by);

drop policy if exists "shared_playlist_tracks_delete" on public.shared_playlist_tracks;
create policy "shared_playlist_tracks_delete"
  on public.shared_playlist_tracks for delete
  to authenticated
  using (
    public.is_shared_playlist_member(playlist_id)
    and (auth.uid() = added_by or public.is_shared_playlist_owner(playlist_id))
  );

-- ----------------------------------------------------------------------------
-- 6. USER_TASTE_SUMMARY — агрегированный профиль вкусов для Blend и % совпадения
--    Хранит только топ-30 артистов и топ-10 жанров (без передачи локальной БД)
-- ----------------------------------------------------------------------------
create table if not exists public.user_taste_summary (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  top_artists jsonb not null default '[]'::jsonb,
  top_genres jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_taste_summary enable row level security;

drop policy if exists "taste_summary_select_self_or_friends" on public.user_taste_summary;
create policy "taste_summary_select_self_or_friends"
  on public.user_taste_summary for select
  to authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = auth.uid() and f.addressee_id = user_id)
          or (f.addressee_id = auth.uid() and f.requester_id = user_id)
        )
    )
  );

drop policy if exists "taste_summary_insert_own" on public.user_taste_summary;
create policy "taste_summary_insert_own"
  on public.user_taste_summary for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "taste_summary_update_own" on public.user_taste_summary;
create policy "taste_summary_update_own"
  on public.user_taste_summary for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_taste_summary_updated_at on public.user_taste_summary;
create trigger trg_taste_summary_updated_at
  before update on public.user_taste_summary
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. REALTIME — мгновенное обновление profiles (tg_subscribed), друзей и общих плейлистов
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array['profiles', 'friendships', 'shared_playlists', 'shared_playlist_members', 'shared_playlist_tracks'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

-- Wave Player: Built-in AI DJ daily per-device rate limit table
-- Run this SQL in Supabase SQL Editor (Project -> SQL Editor -> New query).
-- Table is locked down with RLS enabled and NO public policies (accessible ONLY via service_role in Edge Functions).

create table if not exists public.dj_daily_usage (
  device_id text not null,
  usage_date date not null default (now() at time zone 'utc')::date,
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (device_id, usage_date)
);

create index if not exists idx_dj_daily_usage_date
  on public.dj_daily_usage (usage_date);

alter table public.dj_daily_usage enable row level security;

-- Explicitly revoke all public access so only service_role (Edge Functions) can read/write
revoke all on table public.dj_daily_usage from public, anon, authenticated;

-- Atomic check-and-increment helper to prevent concurrent race conditions on the daily limit
create or replace function public.increment_dj_daily_usage(
  p_device_id text,
  p_limit integer default 20
)
returns table (
  allowed boolean,
  new_count integer,
  remaining integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_count integer;
begin
  insert into public.dj_daily_usage (device_id, usage_date, count, updated_at)
  values (p_device_id, v_today, 0, now())
  on conflict (device_id, usage_date) do nothing;

  select d.count into v_count
  from public.dj_daily_usage d
  where d.device_id = p_device_id and d.usage_date = v_today
  for update;

  if v_count >= p_limit then
    return query select false, v_count, 0;
    return;
  end if;

  v_count := v_count + 1;
  update public.dj_daily_usage
  set count = v_count, updated_at = now()
  where device_id = p_device_id and usage_date = v_today;

  return query select true, v_count, greatest(0, p_limit - v_count);
end;
$$;

revoke all on function public.increment_dj_daily_usage(text, integer) from public, anon, authenticated;
grant execute on function public.increment_dj_daily_usage(text, integer) to service_role;

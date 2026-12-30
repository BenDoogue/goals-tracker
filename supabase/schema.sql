-- Goals tracker schema (Supabase project rhnqgvzpyxtpkxbmslzr).
-- Secrets are NOT in this file. Create them in Supabase Vault:
--   select vault.create_secret('<vapid private key>', 'goals_vapid_private_key');
--   select vault.create_secret('<vapid public key>',  'goals_vapid_public_key');
--   select vault.create_secret('<random cron secret>', 'goals_cron_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  notes text check (char_length(notes) <= 2000),
  level text not null check (level in ('overall','year','month','habit')),
  area text not null default 'Projects' check (area in ('Work','Education','Lifestyle','Health','Money','Projects')),
  status text not null default 'not_started' check (status in ('not_started','in_progress','done')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index goals_user_id_idx on public.goals(user_id);

create table public.weekly_targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id uuid references public.goals(id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  target_count int not null default 1 check (target_count between 1 and 50),
  kind text not null default 'count' check (kind in ('count','daily')),
  area text not null default 'Projects' check (area in ('Work','Education','Lifestyle','Health','Money','Projects')),
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index weekly_targets_user_id_idx on public.weekly_targets(user_id);
create index weekly_targets_goal_id_idx on public.weekly_targets(goal_id);

-- One row per ticked day for daily targets (day 0 = Monday), or one row per week
-- (day null) holding the count for counter targets.
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_id uuid not null references public.weekly_targets(id) on delete cascade,
  week_start date not null,
  day smallint check (day between 0 and 6),
  amount int not null default 1 check (amount between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checkins_week_monday check (extract(isodow from week_start) = 1)
);
create index checkins_user_id_idx on public.checkins(user_id);
create index checkins_target_id_idx on public.checkins(target_id);
create unique index checkins_daily_uniq on public.checkins(target_id, week_start, day) where day is not null;
create unique index checkins_count_uniq on public.checkins(target_id, week_start) where day is null;
create index checkins_user_week_idx on public.checkins(user_id, week_start);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_id_idx on public.push_subscriptions(user_id);

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  timezone text not null default 'Pacific/Auckland',
  reminders_enabled boolean not null default true,
  -- array of {dow: 0-6 (0 = Sunday), hour: 0-23, minute: 0-59}; reminders fire within the chosen hour
  reminders jsonb not null default '[{"dow":4,"hour":19,"minute":0},{"dow":0,"hour":19,"minute":0}]'::jsonb,
  seeded_at timestamptz,
  last_reminder_slot text,
  updated_at timestamptz not null default now()
);

create or replace function public.goals_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger goals_touch before update on public.goals for each row execute function public.goals_touch_updated_at();
create trigger weekly_targets_touch before update on public.weekly_targets for each row execute function public.goals_touch_updated_at();
create trigger checkins_touch before update on public.checkins for each row execute function public.goals_touch_updated_at();
create trigger user_settings_touch before update on public.user_settings for each row execute function public.goals_touch_updated_at();

alter table public.goals enable row level security;
alter table public.weekly_targets enable row level security;
alter table public.checkins enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.user_settings enable row level security;

revoke all on public.goals, public.weekly_targets, public.checkins, public.push_subscriptions, public.user_settings from anon, public;
grant select, insert, update, delete on public.goals, public.weekly_targets, public.checkins, public.push_subscriptions, public.user_settings to authenticated;

do $$
declare t text;
begin
  foreach t in array array['goals','weekly_targets','checkins','push_subscriptions','user_settings'] loop
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete_own', t);
  end loop;
end $$;

create or replace function public.goals_check_target_owner() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.weekly_targets t where t.id = new.target_id and t.user_id = new.user_id) then
    raise exception 'target does not belong to user';
  end if;
  return new;
end; $$;
create trigger checkins_owner before insert or update on public.checkins for each row execute function public.goals_check_target_owner();

-- Only the owner can create an account.
create or replace function public.goals_restrict_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if lower(coalesce(new.email, '')) <> 'b.d.doogue@gmail.com' then
    raise exception 'Sign-ups are restricted to the owner of this app';
  end if;
  return new;
end; $$;
create trigger goals_restrict_signup before insert on auth.users for each row execute function public.goals_restrict_signup();

revoke all on function public.goals_check_target_owner() from public, anon, authenticated;
revoke all on function public.goals_touch_updated_at() from public, anon, authenticated;
revoke all on function public.goals_restrict_signup() from public, anon, authenticated;

create or replace function public.goals_get_server_secret(secret_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'not allowed';
  end if;
  if secret_name not in ('goals_vapid_private_key','goals_vapid_public_key','goals_cron_secret') then
    raise exception 'unknown secret';
  end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = secret_name);
end;
$$;
revoke all on function public.goals_get_server_secret(text) from public, anon, authenticated;
grant execute on function public.goals_get_server_secret(text) to service_role;

select cron.schedule(
  'goals-reminder-hourly',
  '5 * * * *',
  $$
  select net.http_post(
    url := 'https://rhnqgvzpyxtpkxbmslzr.supabase.co/functions/v1/goals-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'goals_cron_secret')
    ),
    body := '{"mode":"scheduled"}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

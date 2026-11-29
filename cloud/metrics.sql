-- Plate 450 Diary account metrics and inactive-account housekeeping: run once in Supabase (SQL Editor -> New query -> Run),
-- after schema.sql. Aggregate numbers only; none of this is reachable from the site's public key.

-- Last game logged per account, read from the saved diary (each game has a "created" time in milliseconds).
create or replace view public.account_last_game as
select d.user_id, u.created_at as signed_up, d.updated_at,
  (select to_timestamp(max((g->>'created')::bigint) / 1000.0)
     from jsonb_array_elements(coalesce(d.data->'players', '[]'::jsonb)) p,
          jsonb_array_elements(coalesce(p->'games', '[]'::jsonb)) g
    where (g->>'created') ~ '^[0-9]{10,14}$') as last_game
from public.diaries d join auth.users u on u.id = d.user_id;

-- Headline numbers: accounts, new accounts, and accounts that logged a game recently.
create or replace view public.account_metrics as
select
  count(*) as accounts,
  count(*) filter (where signed_up >= now() - interval '30 days') as new_30,
  count(*) filter (where last_game >= now() - interval '30 days') as active_30,
  count(*) filter (where last_game >= now() - interval '90 days') as active_90,
  count(*) filter (where last_game is null) as no_games_yet
from public.account_last_game;

-- 30-day retention by signup month: of accounts at least 30 days old, how many logged a game 30 or more days after signing up.
create or replace view public.account_retention as
select date_trunc('month', signed_up)::date as signup_month,
  count(*) as accounts,
  count(*) filter (where last_game >= signed_up + interval '30 days') as still_logging,
  round(100.0 * count(*) filter (where last_game >= signed_up + interval '30 days') / nullif(count(*), 0), 1) as pct
from public.account_last_game
where signed_up <= now() - interval '30 days'
group by 1 order by 1;

revoke all on public.account_last_game, public.account_metrics, public.account_retention from anon, authenticated;

-- ---------- Inactive accounts: email notice, then deletion 30 days later (Terms: 24 months without use) ----------
create table if not exists public.inactive_notice (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.inactive_notice enable row level security;
revoke all on public.inactive_notice from anon, authenticated;

-- Accounts that have not signed in or synced for 24 months minus 30 days and have not been warned yet.
create or replace function public.inactive_due() returns table (user_id uuid, email text)
language sql security definer set search_path = public, auth as $$
  select u.id, u.email from auth.users u
  left join public.diaries d on d.user_id = u.id
  left join public.inactive_notice n on n.user_id = u.id
  where n.user_id is null
    and greatest(coalesce(u.last_sign_in_at, u.created_at), coalesce(d.updated_at, u.created_at)) < now() - interval '24 months' + interval '30 days'
    and u.email is not null;
$$;

-- Deletes accounts warned 30 or more days ago that did not come back (no sign-in or sync since the notice). Returns how many.
create or replace function public.inactive_delete() returns integer
language plpgsql security definer set search_path = public, auth as $$
declare c integer;
begin
  -- Someone who returned after the notice is cleared.
  delete from public.inactive_notice n using auth.users u
    left join public.diaries d on d.user_id = u.id
    where u.id = n.user_id
      and greatest(coalesce(u.last_sign_in_at, u.created_at), coalesce(d.updated_at, u.created_at)) > n.sent_at;
  with gone as (
    delete from auth.users u using public.inactive_notice n
    where n.user_id = u.id and n.sent_at <= now() - interval '30 days' returning u.id)
  select count(*) into c from gone;
  return c;
end $$;

create or replace function public.inactive_mark(ids uuid[]) returns void
language sql security definer set search_path = public as $$
  insert into public.inactive_notice (user_id) select unnest(ids) on conflict do nothing;
$$;
revoke all on function public.inactive_due(), public.inactive_delete(), public.inactive_mark(uuid[]) from public, anon, authenticated;
grant execute on function public.inactive_due(), public.inactive_delete(), public.inactive_mark(uuid[]) to service_role;

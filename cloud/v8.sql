-- Plate 450 Diary, version 8 additions: run once in Supabase (SQL Editor -> New query -> Run), after schema.sql, usage.sql,
-- metrics.sql and terms.sql. Safe to run again. Nothing here is reachable from the site's public key except the two
-- sign-in-only functions (note_account_source, founder_overview), and founder_overview refuses anyone not on the founders list.

-- ---------- 0. Prerequisites: stop early with a clear message if an earlier script has not been run ----------
do $$
declare missing text := '';
begin
  if to_regclass('public.diaries') is null then missing := missing || ' schema.sql'; end if;
  if to_regclass('public.usage_counts') is null then missing := missing || ' usage.sql'; end if;
  if to_regclass('public.account_last_game') is null then missing := missing || ' metrics.sql'; end if;
  if to_regclass('public.terms_acceptances') is null then missing := missing || ' terms.sql'; end if;
  if missing <> '' then raise exception 'Run these first, in this order (schema.sql, usage.sql, metrics.sql, terms.sql). Missing:%', missing; end if;
end $$;

-- ---------- 1. Health check target (used by the "health" function; no data at all) ----------
create or replace function public.health_ping() returns boolean language sql stable as $$ select true $$;
revoke all on function public.health_ping() from public, anon, authenticated;
grant execute on function public.health_ping() to service_role;
grant execute on function public.usage_purge() to service_role;

-- ---------- 2. Which league brought an account (the label from the link or QR code, noted at sign-up only) ----------
create table if not exists public.account_source (
  user_id uuid primary key references auth.users (id) on delete cascade,   -- deleted with the account
  source text not null check (source ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  noted_at timestamptz not null default now()
);
alter table public.account_source enable row level security;
revoke all on public.account_source from anon, authenticated;

-- The app calls this once, right after a brand-new parent signs in. It only writes when the account is under 15 minutes old
-- and has no label yet, so it can never relabel an older account.
create or replace function public.note_account_source(s text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare made timestamptz;
begin
  if auth.uid() is null then return; end if;
  s := lower(btrim(coalesce(s, '')));
  if s !~ '^[a-z0-9][a-z0-9-]{0,39}$' then return; end if;
  select created_at into made from auth.users where id = auth.uid();
  if made is null or made < now() - interval '15 minutes' then return; end if;
  insert into public.account_source (user_id, source) values (auth.uid(), s) on conflict do nothing;
end $$;
revoke all on function public.note_account_source(text) from public, anon;
grant execute on function public.note_account_source(text) to authenticated;

-- Founders only (shows labels per account, so never expose it): accounts with the label that brought them.
create or replace view public.account_last_game_src as
select g.*, coalesce(s.source, '') as source from public.account_last_game g left join public.account_source s on s.user_id = g.user_id;
revoke all on public.account_last_game_src from anon, authenticated;

-- ---------- 3. Founders list and the dashboard's totals ----------
create table if not exists public.founders (
  email text primary key,
  added_at timestamptz not null default now()
);
alter table public.founders enable row level security;
revoke all on public.founders from anon, authenticated;
-- Add the two founders (use the exact email each one signs in with):
--   insert into public.founders (email) values ('first@example.com'), ('second@example.com') on conflict do nothing;

create or replace function public.is_founder() returns boolean
language sql security definer stable set search_path = public, auth as $$
  select exists (select 1 from auth.users u join public.founders f on lower(f.email) = lower(u.email) where u.id = auth.uid());
$$;
revoke all on function public.is_founder() from public, anon;
grant execute on function public.is_founder() to authenticated;

-- Totals only: no names, emails, Player IDs, per-account rows or raw ZIP codes. A source label (or a state) with fewer
-- than 5 counts or accounts behind it is folded into "(under 5)" so one family cannot be picked out of a small league.
create or replace function public.founder_overview(days integer default 90) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare d integer := least(greatest(coalesce(days, 90), 7), 365); fl constant integer := 5; out jsonb;
begin
  if not public.is_founder() then raise exception 'not allowed' using errcode = '42501'; end if;
  out := jsonb_build_object(
    'schema', 1, 'generated', now(), 'days', d, 'floor', fl,
    'usage_daily', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'event', event, 'n', n) order by day, event), '[]'::jsonb)
      from (select day, event, count(*)::int n from public.usage_counts where day >= current_date - d group by 1, 2) x),
    'usage_by_source_week', (select coalesce(jsonb_agg(jsonb_build_object('week', wk, 'source', src, 'event', event, 'n', n) order by wk, src, event), '[]'::jsonb)
      from (select date_trunc('week', day)::date wk, case when t.total >= fl then c.source else '(under 5)' end src, c.event, count(*)::int n
            from public.usage_counts c join (select source, count(*) total from public.usage_counts where day >= current_date - d group by 1) t on t.source = c.source
            where c.day >= current_date - d group by 1, 2, 3) y),
    'usage_by_state', (select coalesce(jsonb_agg(jsonb_build_object('state', st, 'event', event, 'n', n) order by n desc), '[]'::jsonb)
      from (select case when state = '' then 'unknown' else state end st, event, count(*)::int n from public.usage_counts where day >= current_date - d group by 1, 2) z),
    'accounts', (select jsonb_build_object('total', accounts, 'new_30', new_30, 'active_30', active_30, 'active_90', active_90, 'no_games_yet', no_games_yet) from public.account_metrics),
    'accounts_new_daily', (select coalesce(jsonb_agg(jsonb_build_object('day', dy, 'n', n) order by dy), '[]'::jsonb)
      from (select signed_up::date dy, count(*)::int n from public.account_last_game where signed_up >= now() - (d || ' days')::interval group by 1) a),
    'retention_month', (select coalesce(jsonb_agg(jsonb_build_object('month', signup_month, 'accounts', accounts, 'still_logging', still_logging, 'pct', pct, 'small', accounts < fl) order by signup_month), '[]'::jsonb) from public.account_retention),
    'accounts_by_source', (select coalesce(jsonb_agg(jsonb_build_object('source', src, 'accounts', n, 'active_30', a30, 'retained_30', r30, 'small', n < fl) order by n desc), '[]'::jsonb)
      from (select case when t.n >= fl then g.source else '(under 5)' end src, count(*)::int n,
              count(*) filter (where g.last_game >= now() - interval '30 days')::int a30,
              count(*) filter (where g.last_game >= g.signed_up + interval '30 days' and g.signed_up <= now() - interval '30 days')::int r30
            from public.account_last_game_src g join (select source, count(*) n from public.account_last_game_src group by 1) t on t.source = g.source
            where g.source <> '' group by 1) s),
    'terms_versions', (select coalesce(jsonb_agg(jsonb_build_object('version', v, 'accounts', n) order by v nulls first), '[]'::jsonb)
      from (select latest_version v, count(*)::int n from public.account_terms_status group by 1) t),
    'inactive', jsonb_build_object('warned_waiting', (select count(*) from public.inactive_notice), 'due_now', (select count(*) from public.inactive_due())),
    'last_usage_day', (select max(day) from public.usage_counts)
  );
  return out;
end $$;
revoke all on function public.founder_overview(integer) from public, anon;
grant execute on function public.founder_overview(integer) to authenticated;

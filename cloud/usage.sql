-- Plate 450 Diary anonymous usage counts: run this once in Supabase (SQL Editor -> New query -> Run).
-- The usage-count function writes one row per count. A row holds ONLY: day, source label, event (visit or game) and the
-- city / state / ZIP if the person typed them on a player card. No name, Player ID, device ID, email, exact time or IP address.
-- Row-level security is on with no policies: the site's public key cannot read or write these tables. Only the function (service key)
-- and the founders (SQL Editor) can. Never grant these tables to anon or authenticated.

create table if not exists public.usage_counts (
  id bigint generated always as identity primary key,
  day date not null default current_date,
  event text not null check (event in ('visit', 'game')),
  source text not null default '',
  city text not null default '',
  state text not null default '',
  zip text not null default ''
);
create index if not exists usage_counts_day on public.usage_counts (day);
alter table public.usage_counts enable row level security;
revoke all on public.usage_counts from anon, authenticated;
-- The usage-count and usage-purge functions run as service_role. Newer Supabase projects do not give that role access to new tables automatically.
grant select, insert, delete on public.usage_counts to service_role;

-- Totals kept after the 12-month raw rows are deleted: state level only, no city or ZIP.
create table if not exists public.usage_rollup (
  day date not null,
  event text not null,
  source text not null default '',
  state text not null default '',
  n integer not null,
  primary key (day, event, source, state)
);
alter table public.usage_rollup enable row level security;
revoke all on public.usage_rollup from anon, authenticated;
grant select, insert, update on public.usage_rollup to service_role;

-- 1) Headline totals: lifetime and last 30 / 60 / 90 days, per event. (Lifetime includes rolled-up totals.)
create or replace view public.usage_totals as
with all_rows as (
  select day, event, 1 as n from public.usage_counts
  union all
  select day, event, n from public.usage_rollup
)
select event,
  sum(n) as lifetime,
  sum(n) filter (where day >= current_date - 30) as last_30,
  sum(n) filter (where day >= current_date - 60) as last_60,
  sum(n) filter (where day >= current_date - 90) as last_90
from all_rows group by event order by event;

-- 2) By source label (which league, coach, flyer or post sent the usage).
create or replace view public.usage_by_source as
with all_rows as (
  select day, event, source, 1 as n from public.usage_counts
  union all
  select day, event, source, n from public.usage_rollup
)
select coalesce(nullif(source, ''), '(none)') as source, event,
  sum(n) as lifetime,
  sum(n) filter (where day >= current_date - 30) as last_30,
  sum(n) filter (where day >= current_date - 60) as last_60,
  sum(n) filter (where day >= current_date - 90) as last_90
from all_rows group by 1, 2 order by 1, 2;

-- 3) By state (state is the coarsest place; ZIP counts roll up into it only when the state was typed).
create or replace view public.usage_by_state as
with all_rows as (
  select day, event, state, 1 as n from public.usage_counts
  union all
  select day, event, state, n from public.usage_rollup
)
select coalesce(nullif(state, ''), '(unknown)') as state, event,
  sum(n) as lifetime,
  sum(n) filter (where day >= current_date - 30) as last_30,
  sum(n) filter (where day >= current_date - 60) as last_60,
  sum(n) filter (where day >= current_date - 90) as last_90
from all_rows group by 1, 2 order by 1, 2;

-- 4) FOUNDERS ONLY: raw place counts with simple cleaning (case and spacing), for planning outreach. Reads raw rows.
create or replace view public.usage_places_raw as
select state, initcap(lower(trim(city))) as city, zip, event, count(*) as n,
  count(*) filter (where day >= current_date - 30) as last_30,
  count(*) filter (where day >= current_date - 90) as last_90
from public.usage_counts
where city <> '' or zip <> '' or state <> ''
group by 1, 2, 3, 4 order by n desc;

-- 5) SHARED REPORTS (partners, funders, a prospective buyer): use this, never the raw view.
-- A city or ZIP appears only when at least 5 counts (visits plus games, in the period) are behind it; smaller places are combined into
-- their state, or "(unknown)" when no state was given. Note: with no device identifier this is a floor on COUNTS, not on unique devices.
-- Watch for differencing: do not share two overlapping periods of the same report that would let a small place be worked out.
create or replace function public.usage_report(days integer default 90, floor_n integer default 5)
returns table (state text, city text, zip text, visits bigint, games bigint)
language sql stable as $$
  with base as (
    select state, initcap(lower(trim(city))) as city, zip, event
    from public.usage_counts where day >= current_date - days
  ), g as (
    select state, city, zip, count(*) as total,
      count(*) filter (where event = 'visit') as visits, count(*) filter (where event = 'game') as games
    from base group by 1, 2, 3
  )
  select coalesce(nullif(g.state, ''), '(unknown)'),
    case when g.total >= floor_n then nullif(g.city, '') end,
    case when g.total >= floor_n then nullif(g.zip, '') end,
    sum(g.visits)::bigint, sum(g.games)::bigint
  from g group by 1, 2, 3 order by 4 desc;
$$;
revoke all on function public.usage_report(integer, integer) from public, anon, authenticated;

-- 6) Retention: roll rows older than 12 months into usage_rollup (state level), then delete the raw rows.
create or replace function public.usage_purge() returns void language plpgsql as $$
begin
  insert into public.usage_rollup (day, event, source, state, n)
    select day, event, source, state, count(*) from public.usage_counts
    where day < current_date - 365 group by 1, 2, 3, 4
    on conflict (day, event, source, state) do update set n = public.usage_rollup.n + excluded.n;
  delete from public.usage_counts where day < current_date - 365;
end $$;
revoke all on function public.usage_purge() from public, anon, authenticated;

-- Views run with the creator's rights and must not be reachable from the site.
revoke all on public.usage_totals, public.usage_by_source, public.usage_by_state, public.usage_places_raw from anon, authenticated;

-- Optional: run the purge on the 1st of every month (Database -> Extensions -> enable pg_cron first), or just run
--   select public.usage_purge();
-- by hand each month.
-- select cron.schedule('plate450-usage-purge', '0 4 1 * *', $$select public.usage_purge()$$);

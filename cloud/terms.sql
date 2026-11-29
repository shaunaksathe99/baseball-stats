-- Plate 450 Diary: record of which version of the Terms each account holder accepted, and who still needs to be told or asked.
-- Run once in Supabase (SQL Editor -> New query -> Run), after schema.sql.
--
-- How it works: when a parent or guardian agrees (at sign-in, or on the "Terms updated" screen), the app saves the version and date
-- inside their diary (data -> cons). This trigger copies each NEW version into the table below the moment the diary syncs, stamping
-- the SERVER time. So you get a permanent history (v1, then v3, then v7...), not just the latest, and the server time cannot be set
-- by a phone with a wrong clock. Rows are deleted with the account (the Terms promise this).
-- Guests (no account) are not here by design: their agreement lives only on their own device.

create table if not exists public.terms_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null check (version between 1 and 99),
  claimed_on date,                                   -- the date the app said the person agreed
  recorded_at timestamptz not null default now(),    -- when our server first saw it (the reliable time)
  unique (user_id, version)
);
create index if not exists terms_acceptances_version on public.terms_acceptances (version);
alter table public.terms_acceptances enable row level security;
revoke all on public.terms_acceptances from anon, authenticated;
drop policy if exists "own acceptances" on public.terms_acceptances;
create policy "own acceptances" on public.terms_acceptances for select to authenticated using (auth.uid() = user_id);
grant select on public.terms_acceptances to authenticated;   -- a signed-in parent can read their own history, nothing else

create or replace function public.log_terms_acceptance() returns trigger
language plpgsql security definer set search_path = public as $$
declare v integer; d date;
begin
  if (new.data->'cons'->>'v') ~ '^[0-9]{1,2}$' then
    v := (new.data->'cons'->>'v')::integer;
    if (new.data->'cons'->>'at') ~ '^\d{4}-\d{2}-\d{2}$' then d := (new.data->'cons'->>'at')::date; end if;
    if v between 1 and 99 then
      insert into public.terms_acceptances (user_id, version, claimed_on) values (new.user_id, v, d) on conflict (user_id, version) do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists diaries_log_terms on public.diaries;
create trigger diaries_log_terms after insert or update of data on public.diaries for each row execute function public.log_terms_acceptance();

-- One-time backfill for accounts that already exist: copy each diary's current agreement into the table.
insert into public.terms_acceptances (user_id, version, claimed_on)
select d.user_id, (d.data->'cons'->>'v')::integer,
       case when (d.data->'cons'->>'at') ~ '^\d{4}-\d{2}-\d{2}$' then (d.data->'cons'->>'at')::date end
from public.diaries d
where (d.data->'cons'->>'v') ~ '^[0-9]{1,2}$' and (d.data->'cons'->>'v')::integer between 1 and 99
on conflict (user_id, version) do nothing;

-- FOUNDERS: where does each account stand? (latest version accepted and when)
create or replace view public.account_terms_status as
select u.id as user_id, u.email, u.created_at as signed_up,
  max(a.version) as latest_version, max(a.recorded_at) as last_accepted_at
from auth.users u left join public.terms_acceptances a on a.user_id = u.id
group by u.id, u.email, u.created_at;

-- FOUNDERS: how many accounts are on each version (counts only, safe to share).
create or replace view public.terms_version_counts as
select coalesce(latest_version::text, '(never recorded)') as latest_version, count(*) as accounts
from public.account_terms_status group by 1 order by 1;

-- ---------- change notices: email every account holder once per new version ----------
create table if not exists public.terms_notices (
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.terms_notices enable row level security;
revoke all on public.terms_notices from anon, authenticated;

-- Accounts that have not been emailed about version v and have not already accepted it. limit_n keeps each run under the email plan's daily cap.
create or replace function public.terms_notice_due(v integer, limit_n integer default 90) returns table (user_id uuid, email text)
language sql security definer set search_path = public, auth as $$
  select u.id, u.email from auth.users u
  where u.email is not null
    and not exists (select 1 from public.terms_notices n where n.user_id = u.id and n.version = v)
    and not exists (select 1 from public.terms_acceptances a where a.user_id = u.id and a.version >= v)
  order by u.created_at limit greatest(1, least(limit_n, 500));
$$;
create or replace function public.terms_notice_mark(v integer, ids uuid[]) returns void
language sql security definer set search_path = public as $$
  insert into public.terms_notices (user_id, version) select unnest(ids), v on conflict do nothing;
$$;
revoke all on function public.terms_notice_due(integer, integer), public.terms_notice_mark(integer, uuid[]) from public, anon, authenticated;
grant execute on function public.terms_notice_due(integer, integer), public.terms_notice_mark(integer, uuid[]) to service_role;
revoke all on public.account_terms_status, public.terms_version_counts from anon, authenticated;

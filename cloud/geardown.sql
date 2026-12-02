-- Plate 450 Diary, GearDown and the feature switch: run once in Supabase (SQL Editor -> New query -> Run), after v8.sql.
-- Safe to run again. GearDown ships turned OFF; nothing is visible or playable until you switch it on (see the bottom).
-- The site's public key can read ONE thing here: the feature switch names and states. Every game table is closed to it;
-- only the geardown function (which runs as service_role) can touch them.

do $$
begin
  if to_regclass('public.founders') is null then raise exception 'Run v8.sql first (it creates the founders list).'; end if;
end $$;

-- ---------- 1. The feature switch (a circuit breaker) ----------
create table if not exists public.feature_flags (
  name text primary key check (name ~ '^[a-z0-9_]{1,40}$'),
  state text not null default 'off' check (state in ('off', 'finish_only', 'on')),
  updated_at timestamptz not null default now()
);
alter table public.feature_flags enable row level security;
drop policy if exists "flags readable" on public.feature_flags;
create policy "flags readable" on public.feature_flags for select to anon, authenticated using (true);
revoke all on public.feature_flags from anon, authenticated;
grant select on public.feature_flags to anon, authenticated, service_role;
insert into public.feature_flags (name, state) values ('geardown', 'off') on conflict (name) do nothing;

-- Founders only: change a switch from the Studio dashboard or the SQL editor.
create or replace function public.founder_set_flag(flag text, new_state text) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_founder() then raise exception 'not allowed' using errcode = '42501'; end if;
  if new_state not in ('off', 'finish_only', 'on') then raise exception 'state must be off, finish_only or on'; end if;
  update public.feature_flags set state = new_state, updated_at = now() where name = flag;
  if not found then raise exception 'unknown switch'; end if;
end $$;
revoke all on function public.founder_set_flag(text, text) from public, anon;
grant execute on function public.founder_set_flag(text, text) to authenticated;

-- ---------- 2. GearDown games (closed to the public key) ----------
-- The server keeps each hidden board so it can answer every pitch and so nobody can peek. No names, emails, IP addresses or text.
create table if not exists public.gd_games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJKMNP-TV-Z2-9]{6}$'),
  size smallint not null default 6 check (size in (4, 6)),       -- 6x6 (2 to 4 players) or 4x4 (2 players only)
  seats smallint not null check (seats between 2 and 4),
  status text not null default 'open' check (status in ('open', 'placing', 'playing', 'done')),
  turn smallint,
  winner smallint,
  ver integer not null default 1,                                -- bumped on every change; stops two writes colliding
  moves integer not null default 0,
  turn_since timestamptz,                                        -- when the current turn began (for rain delays)
  clock_on boolean not null default true,                        -- the 20-second turn clock (the host can switch it off)
  clock_start timestamptz,                                       -- when the player whose turn it is opened the game; null until then
  created_at timestamptz not null default now(),
  last_move_at timestamptz not null default now()
);
create table if not exists public.gd_players (
  game_id uuid not null references public.gd_games (id) on delete cascade,
  seat smallint not null check (seat between 0 and 3),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'), -- a one-way hash of a random token that stays on the player's device
  pos text not null,                                             -- a baseball or softball position: the only identity
  board jsonb,                                                   -- the hidden gear
  ready boolean not null default false,
  out boolean not null default false,
  skips smallint not null default 0,
  color text check (color in ('gold','red','blue','green','purple','teal','silver')),   -- a team color; tells the pitcher whose turn it is, not an identity
  softball boolean not null default false,                       -- the once-a-game softball bonus has been used
  primary key (game_id, seat),
  unique (game_id, pos),
  unique (game_id, token_hash)
);
create table if not exists public.gd_pitches (
  game_id uuid not null references public.gd_games (id) on delete cascade,
  n integer not null,
  shooter smallint not null,
  target smallint not null,
  cell smallint not null check (cell between 0 and 35),
  hit boolean not null,
  sunk text,
  sb boolean not null default false,                             -- thrown as part of a softball bonus
  primary key (game_id, n)
);
-- ---------- 2b. Upgrade for a project that already ran an earlier copy of this file (safe to run again) ----------
alter table public.gd_games drop constraint if exists gd_games_size_check;
alter table public.gd_games add constraint gd_games_size_check check (size in (4, 6));
alter table public.gd_games add column if not exists clock_on boolean not null default true;
alter table public.gd_games add column if not exists clock_start timestamptz;
alter table public.gd_players add column if not exists color text;
alter table public.gd_players drop constraint if exists gd_players_color_check;
alter table public.gd_players add constraint gd_players_color_check check (color in ('gold','red','blue','green','purple','teal','silver'));
alter table public.gd_players add column if not exists softball boolean not null default false;
alter table public.gd_pitches add column if not exists sb boolean not null default false;
-- No two players in a game share a color.
create unique index if not exists gd_players_color_unique on public.gd_players (game_id, color) where color is not null;

-- A hashed rate limit, like the one for listing requests. Only a one-way hash of the visitor's IP; rows older than two days are deleted.
create table if not exists public.gd_rate (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  kind text not null,
  at timestamptz not null default now()
);
create index if not exists gd_rate_ip_at on public.gd_rate (ip_hash, kind, at);
create index if not exists gd_games_last on public.gd_games (last_move_at);

alter table public.gd_games enable row level security;
alter table public.gd_players enable row level security;
alter table public.gd_pitches enable row level security;
alter table public.gd_rate enable row level security;
revoke all on public.gd_games, public.gd_players, public.gd_pitches, public.gd_rate from anon, authenticated;
-- Newer Supabase projects do not grant service_role access to new tables automatically.
grant select, insert, update, delete on public.gd_games, public.gd_players, public.gd_pitches, public.gd_rate to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Deletes games 7 days after their last move, rooms never started after 24 hours, and old rate rows. Called by the daily job.
create or replace function public.gd_purge() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.gd_games where last_move_at < now() - interval '7 days' or (status = 'open' and created_at < now() - interval '24 hours');
  get diagnostics n = row_count;
  delete from public.gd_rate where at < now() - interval '2 days';
  return n;
end $$;
revoke all on function public.gd_purge() from public, anon, authenticated;
grant execute on function public.gd_purge() to service_role;

-- ---------- 3. Turning it on ----------
-- Only after counsel has reviewed the Terms and Privacy update and it is live:
--   select public.founder_set_flag('geardown', 'on');            -- signed in as a founder, or:
--   update public.feature_flags set state = 'on', updated_at = now() where name = 'geardown';   -- SQL editor
-- States: off (hidden, paused), finish_only (no new games; games in progress continue), on.

// Plate 450 Diary: GearDown, a friendly hidden-gear game for 2 to 4 invited friends. This function is the referee.
// It keeps each player's hidden board, checks every move and answers every pitch, so nobody can peek or cheat.
// Deploy with:  supabase functions deploy geardown --no-verify-jwt
// (--no-verify-jwt because the site's publishable key is not a JWT; the function checks the origin, a bot check on create, and a rate limit itself.)
//
// Secrets (the same ones the listing function uses; nothing new is needed):
//   TURNSTILE_SECRET   Cloudflare Turnstile secret key (the bot check when someone starts a game)
//   ALLOWED_ORIGINS    optional, comma separated, default "https://diary.plate450.com,https://plate450.com"
//   RATE_SALT          optional random text used when hashing visitor IPs for the rate limit
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided to every function automatically.
//
// One request = one action, sent as JSON: create, join, start, place, pitch, softball, color, clock, state, rematch.
// The feature switch (table feature_flags, name "geardown") is checked on every request, so an old copy of the app cannot start a game while it is off.
// Stored: a random device token (as a one-way hash), a baseball or softball position, the hidden gear and the pitches. No names, emails, IP addresses or text.

import { PIECES, POSITIONS, OPEN_MS, COLORS, CLOCK_EARLY, CLOCK_GRACE, boardSpec, isCell, validatePlacement, nextSeat, judgePitch, judgeSoftball, sweepRain, clockDue, applyClock, viewFor, pickPosition, pickColor, makeCode } from './core.mjs';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const ORIGINS = env('ALLOWED_ORIGINS', 'https://diary.plate450.com,https://plate450.com').split(',').map((s) => s.trim()).filter(Boolean);
const MUTATE_PER_IP_HOUR = 400;   // moves one visitor can make per hour (several phones can share one Wi-Fi)
const CREATE_PER_IP_HOUR = 20;    // games one visitor can start per hour
const CREATE_ALL_PER_DAY = 300;   // games everyone can start per day

function cors(origin: string | null) {
  const ok = origin && ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin! : ORIGINS[0] ?? '',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
function reply(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) } });
}
const fail = (status: number, error: string, origin: string | null) => reply(status, { ok: false, error }, origin);

async function sha(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function rand() { return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; }

async function db(path: string, init: RequestInit = {}) {
  const url = env('SUPABASE_URL') + '/rest/v1/' + path, key = env('SUPABASE_SERVICE_ROLE_KEY');
  return fetch(url, { ...init, headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
}
async function rows(path: string) {
  const r = await db(path);
  if (!r.ok) throw new Error('read ' + path.split('?')[0] + ' ' + r.status);
  return await r.json();
}
// Writes that must change exactly one row return the changed rows, so an empty list means "someone else got there first".
async function patch(path: string, body: Record<string, unknown>): Promise<unknown[]> {
  const r = await db(path, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('patch ' + path.split('?')[0] + ' ' + r.status);
  return await r.json();
}
async function insert(table: string, body: Record<string, unknown>): Promise<{ ok: boolean; status: number; row?: Record<string, unknown> }> {
  const r = await db(table, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  if (!r.ok) return { ok: false, status: r.status };
  const j = await r.json();
  return { ok: true, status: r.status, row: Array.isArray(j) ? j[0] : j };
}

// ---- shapes between the database and the rules ----
type Game = { id: string; code: string; size: number; clockOn: boolean; clockStart: string | null; seats: number; status: string; turn: number | null; winner: number | null; ver: number; moves: number; turnSince: string | null; createdAt: string; lastMoveAt: string };
type Player = { seat: number; pos: string; color: string | null; softball: boolean; ready: boolean; out: boolean; skips: number; board: { k: string; cells: number[] }[] | null; hash: string };
type Pitch = { n: number; shooter: number; target: number; cell: number; hit: boolean; sunk: string | null; sb: boolean };
type Ctx = { game: Game; players: Player[]; pitches: Pitch[] };

const toGame = (g: any): Game => ({ id: g.id, code: g.code, size: g.size === 4 ? 4 : 6, clockOn: g.clock_on !== false, clockStart: g.clock_start ?? null, seats: g.seats, status: g.status, turn: g.turn, winner: g.winner, ver: g.ver, moves: g.moves, turnSince: g.turn_since, createdAt: g.created_at, lastMoveAt: g.last_move_at });
const toPlayer = (p: any): Player => ({ seat: p.seat, pos: p.pos, color: p.color ?? null, softball: !!p.softball, ready: !!p.ready, out: !!p.out, skips: p.skips || 0, board: p.board || null, hash: p.token_hash });

async function load(code: string): Promise<Ctx | null> {
  const g = await rows('gd_games?code=eq.' + code + '&select=*');
  if (!g.length) return null;
  const game = toGame(g[0]);
  const ps = await rows('gd_players?game_id=eq.' + game.id + '&select=*&order=seat.asc');
  const pts = game.status === 'playing' || game.status === 'done' ? await rows('gd_pitches?game_id=eq.' + game.id + '&select=*&order=n.asc') : [];
  return { game, players: ps.map(toPlayer), pitches: pts };
}
const nowIso = () => new Date().toISOString();

// Rain delays and the 20-second clock are applied whenever somebody asks about the game. Returns the fresh game if anything changed.
async function sweep(code: string, c: Ctx): Promise<Ctx> {
  const plan = sweepRain({ status: c.game.status, turn: c.game.turn, turnSince: c.game.turnSince }, c.players, Date.now());
  if (plan) {
    const won = await patch('gd_games?id=eq.' + c.game.id + '&ver=eq.' + c.game.ver, { ver: c.game.ver + 1, status: plan.status, turn: plan.turn, turn_since: plan.turnSince, winner: plan.winner, clock_start: null });
    if (won.length) {
      for (const p of plan.players) {
        const before = c.players.find((x) => x.seat === p.seat)!;
        if (p.skips !== before.skips || p.out !== before.out) await patch('gd_players?game_id=eq.' + c.game.id + '&seat=eq.' + p.seat, { skips: p.skips, out: p.out });
      }
    }
    c = (await load(code)) ?? c;
  }
  if (clockDue(c.game, Date.now(), -CLOCK_GRACE)) c = await commitClock(code, c);
  return c;
}
// Skips the player whose clock ran out (the turn passes on, and it counts as one of their three skips).
async function commitClock(code: string, c: Ctx): Promise<Ctx> {
  const plan = applyClock({ status: c.game.status, turn: c.game.turn }, c.players, Date.now());
  if (!plan) return c;
  const won = await patch('gd_games?id=eq.' + c.game.id + '&ver=eq.' + c.game.ver, { ver: c.game.ver + 1, status: plan.status, turn: plan.turn, turn_since: plan.turnSince, winner: plan.winner, clock_start: null, last_move_at: nowIso() });
  if (won.length) {
    for (const p of plan.players) {
      const before = c.players.find((x) => x.seat === p.seat)!;
      if (p.skips !== before.skips || p.out !== before.out) await patch('gd_players?game_id=eq.' + c.game.id + '&seat=eq.' + p.seat, { skips: p.skips, out: p.out });
    }
  }
  return (await load(code)) ?? c;
}

const seatOf = (c: Ctx, hash: string) => c.players.find((p) => p.hash === hash)?.seat ?? -1;
const publicView = (c: Ctx, seat: number) => viewFor(c.game, c.players, c.pitches, seat);

async function countRate(kind: string, ipHash: string | null, sinceIso: string): Promise<number> {
  const filter = (ipHash ? 'ip_hash=eq.' + ipHash + '&' : '') + 'kind=eq.' + kind + '&at=gte.' + encodeURIComponent(sinceIso);
  const r = await db('gd_rate?select=at&' + filter, { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0' } });
  const m = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '');
  return m ? Number(m[1]) : 0;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return fail(405, 'method', origin);
  if (!origin || !ORIGINS.includes(origin)) return fail(403, 'origin', origin);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail(400, 'json', origin); }
  const action = typeof b.a === 'string' ? b.a : '';
  const token = typeof b.token === 'string' && /^[0-9a-f]{32,64}$/.test(b.token) ? b.token : '';
  const code = typeof b.code === 'string' && /^[A-HJKMNP-TV-Z2-9]{6}$/.test(b.code) ? b.code : '';
  if (!['create', 'join', 'start', 'place', 'pitch', 'softball', 'color', 'clock', 'state', 'rematch'].includes(action) || !token) return fail(400, 'request', origin);
  if (action !== 'create' && !code) return fail(400, 'code', origin);
  const hash = await sha(token);

  try {
    // The feature switch. Anything other than a readable on / finish_only is treated as off.
    const fl = await rows('feature_flags?name=eq.geardown&select=state');
    const flag: string = fl.length ? fl[0].state : 'off';
    if (flag !== 'on' && flag !== 'finish_only') return fail(503, 'off', origin);
    const newGameOk = flag === 'on';

    // Rate limit on everything that changes a game (reading a game is not counted).
    const ipRaw = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
    const ipHash = await sha(env('RATE_SALT') + '|gd|' + ipRaw);
    if (action !== 'state') {
      const hourAgo = new Date(Date.now() - 3600_000).toISOString();
      if (await countRate('m', ipHash, hourAgo) >= MUTATE_PER_IP_HOUR) return fail(429, 'rate', origin);
      await insert('gd_rate', { ip_hash: ipHash, kind: 'm' });
    }

    // ---------- create ----------
    if (action === 'create') {
      if (!newGameOk) return fail(503, 'off', origin);
      const players = Number(b.players);
      const size = b.size === undefined ? 6 : Number(b.size), spec = boardSpec(size);
      if (!spec) return fail(400, 'request', origin);
      if (!Number.isInteger(players) || players < 2 || players > spec.seatsMax) return fail(400, 'players', origin);
      const clockOn = b.clock !== false;
      const secret = env('TURNSTILE_SECRET');
      if (secret) {
        const ts = typeof b.ts === 'string' ? b.ts.slice(0, 2100) : '';
        if (!ts) return fail(403, 'check', origin);
        const form = new URLSearchParams({ secret, response: ts }); if (ipRaw && ipRaw !== 'unknown') form.set('remoteip', ipRaw);
        try {
          const v = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })).json();
          if (!v.success) return fail(403, 'check', origin);
        } catch (e) { console.error('could not reach turnstile', String(e)); return fail(502, 'check', origin); }
      }
      if (await countRate('c', ipHash, new Date(Date.now() - 3600_000).toISOString()) >= CREATE_PER_IP_HOUR) return fail(429, 'rate', origin);
      if (await countRate('c', null, new Date(Date.now() - 86400_000).toISOString()) >= CREATE_ALL_PER_DAY) return fail(429, 'busy', origin);
      await insert('gd_rate', { ip_hash: ipHash, kind: 'c' });
      db('rpc/gd_purge', { method: 'POST', body: '{}' }).catch(() => {});   // housekeeping; the daily job also does this
      for (let i = 0; i < 6; i++) {
        const c = makeCode(rand);
        const g = await insert('gd_games', { code: c, seats: players, status: 'open', size, clock_on: clockOn });
        if (!g.ok) { if (g.status === 409) continue; throw new Error('create game ' + g.status); }
        const game = toGame(g.row);
        const pos = pickPosition([], rand)!;
        const p = await insert('gd_players', { game_id: game.id, seat: 0, token_hash: hash, pos, color: pickColor([], b.color) });
        if (!p.ok) throw new Error('create player ' + p.status);
        const ctx = await load(c);
        return reply(200, { ok: true, game: publicView(ctx!, 0) }, origin);
      }
      return fail(503, 'busy', origin);
    }

    // ---------- everything else works on an existing game ----------
    let ctx = await load(code);
    if (!ctx) return fail(404, 'nogame', origin);
    if (ctx.game.status === 'open' && Date.now() - new Date(ctx.game.createdAt).getTime() > OPEN_MS) return fail(410, 'expired', origin);
    let seat = seatOf(ctx, hash);

    if (action === 'join') {
      if (seat >= 0) return reply(200, { ok: true, game: publicView(ctx, seat) }, origin);   // already in: just show it
      if (!newGameOk) return fail(503, 'off', origin);
      if (ctx.game.status !== 'open') return fail(409, 'started', origin);
      if (ctx.players.length >= ctx.game.seats) return fail(409, 'full', origin);
      const free = [0, 1, 2, 3].filter((s) => !ctx!.players.some((p) => p.seat === s))[0];
      const pos = pickPosition(ctx.players.map((p) => p.pos), rand);
      if (free === undefined || !pos) return fail(409, 'full', origin);
      const ins = await insert('gd_players', { game_id: ctx.game.id, seat: free, token_hash: hash, pos, color: pickColor(ctx.players.map((p) => p.color ?? ''), b.color) });
      if (!ins.ok) return fail(409, 'busy', origin);
      const full = ctx.players.length + 1 >= ctx.game.seats;
      await patch('gd_games?id=eq.' + ctx.game.id, { ver: ctx.game.ver + 1, status: full ? 'placing' : 'open', last_move_at: nowIso() });
      ctx = (await load(code))!;
      return reply(200, { ok: true, game: publicView(ctx, seatOf(ctx, hash)) }, origin);
    }

    if (seat < 0) return fail(404, 'nogame', origin);       // not a player in this game: same answer as no game, so codes cannot be probed

    if (action === 'state') {
      const since = Number(b.since);
      // The 20-second clock starts when the player whose turn it is has the game open (live), not before.
      if (b.live === true && ctx.game.status === 'playing' && ctx.game.turn === seat && ctx.game.clockOn && !ctx.game.clockStart) {
        const st = await patch('gd_games?id=eq.' + ctx.game.id + '&clock_start=is.null', { clock_start: nowIso() });
        if (st.length) ctx = (await load(code))!;
      }
      const rainDue = ctx.game.status === 'playing' && ctx.game.turnSince && Date.now() - new Date(ctx.game.turnSince).getTime() >= 48 * 3600_000;
      const clockLate = clockDue(ctx.game, Date.now(), -CLOCK_GRACE);
      const clockNew = ctx.game.clockStart && b.live === true && ctx.game.turn === seat && b.clk !== true;   // hand a player the clock the first time they ask
      if (Number.isInteger(since) && since === ctx.game.ver && !rainDue && !clockLate && !clockNew) return reply(200, { ok: true, changed: false, ver: ctx.game.ver }, origin);
      ctx = await sweep(code, ctx);
      return reply(200, { ok: true, changed: true, game: publicView(ctx, seatOf(ctx, hash)) }, origin);
    }

    if (action === 'clock') {
      // Any player in the game may report that the clock has run out; the referee checks the time itself.
      if (ctx.game.status !== 'playing') return reply(409, { ok: false, error: 'notplaying', game: publicView(ctx, seat) }, origin);
      if (!clockDue(ctx.game, Date.now(), CLOCK_EARLY)) return reply(409, { ok: false, error: 'early', game: publicView(ctx, seat) }, origin);
      ctx = await commitClock(code, ctx);
      return reply(200, { ok: true, game: publicView(ctx, seatOf(ctx, hash)) }, origin);
    }

    if (action === 'color') {
      if (ctx.game.status === 'done') return fail(409, 'state', origin);
      const want = typeof b.color === 'string' ? b.color : '';
      if (!COLORS.includes(want)) return fail(400, 'request', origin);
      if (ctx.players.some((p) => p.seat !== seat && p.color === want)) return reply(409, { ok: false, error: 'colortaken', game: publicView(ctx, seat) }, origin);
      try { await patch('gd_players?game_id=eq.' + ctx.game.id + '&seat=eq.' + seat, { color: want }); }
      catch { return reply(409, { ok: false, error: 'colortaken', game: publicView((await load(code))!, seat) }, origin); }
      await patch('gd_games?id=eq.' + ctx.game.id, { ver: ctx.game.ver + 1 });
      ctx = (await load(code))!;
      return reply(200, { ok: true, game: publicView(ctx, seat) }, origin);
    }

    if (action === 'start') {
      if (seat !== 0) return fail(403, 'host', origin);
      if (ctx.game.status !== 'open' || ctx.players.length < 2) return fail(409, 'state', origin);
      const won = await patch('gd_games?id=eq.' + ctx.game.id + '&ver=eq.' + ctx.game.ver, { ver: ctx.game.ver + 1, seats: ctx.players.length, status: 'placing', last_move_at: nowIso() });
      if (!won.length) return fail(409, 'busy', origin);
      ctx = (await load(code))!;
      return reply(200, { ok: true, game: publicView(ctx, seat) }, origin);
    }

    if (action === 'place') {
      if (ctx.game.status !== 'placing') return fail(409, 'state', origin);
      const me = ctx.players.find((p) => p.seat === seat)!;
      if (me.ready) return fail(409, 'ready', origin);
      const v = validatePlacement(b.pieces, ctx.game.size);
      if (!v.ok) return fail(400, 'placement', origin);
      const did = await patch('gd_players?game_id=eq.' + ctx.game.id + '&seat=eq.' + seat + '&ready=eq.false', { board: v.board, ready: true });
      if (!did.length) return fail(409, 'ready', origin);
      ctx = (await load(code))!;
      if (ctx.game.status === 'placing' && ctx.players.length === ctx.game.seats && ctx.players.every((p) => p.ready)) {
        const first = ctx.players[Math.floor(rand() * ctx.players.length)].seat;
        await patch('gd_games?id=eq.' + ctx.game.id + '&ver=eq.' + ctx.game.ver, { ver: ctx.game.ver + 1, status: 'playing', turn: first, turn_since: nowIso(), clock_start: null, last_move_at: nowIso() });
      } else {
        await patch('gd_games?id=eq.' + ctx.game.id + '&ver=eq.' + ctx.game.ver, { ver: ctx.game.ver + 1, last_move_at: nowIso() });
      }
      ctx = (await load(code))!;
      return reply(200, { ok: true, game: publicView(ctx, seat) }, origin);
    }

    if (action === 'pitch') {
      ctx = await sweep(code, ctx);
      const target = Number(b.target), cell = Number(b.cell);
      if (!Number.isInteger(target) || !Number.isInteger(cell) || !isCell(cell, ctx.game.size)) return fail(400, 'request', origin);
      const j = judgePitch({ status: ctx.game.status, turn: ctx.game.turn, size: ctx.game.size }, ctx.players, ctx.pitches, seat, target, cell);
      if ('error' in j && j.error) {
        // The board may simply have moved on (a rain delay, or the other phone): hand back the fresh state with the refusal.
        return reply(409, { ok: false, error: j.error, game: publicView(ctx, seat) }, origin);
      }
      const n = ctx.game.moves + 1;
      const won = await patch('gd_games?id=eq.' + ctx.game.id + '&ver=eq.' + ctx.game.ver, {
        ver: ctx.game.ver + 1, moves: n, status: j.done ? 'done' : 'playing', turn: j.done ? null : j.nextTurn,
        turn_since: j.done ? null : nowIso(), clock_start: null, winner: j.winner, last_move_at: nowIso(),
      });
      if (!won.length) return fail(409, 'busy', origin);
      const ins = await insert('gd_pitches', { game_id: ctx.game.id, n, shooter: seat, target, cell, hit: j.hit, sunk: j.sunk });
      if (!ins.ok) throw new Error('save pitch ' + ins.status);
      if (j.targetOut) await patch('gd_players?game_id=eq.' + ctx.game.id + '&seat=eq.' + target, { out: true });
      ctx = (await load(code))!;
      return reply(200, { ok: true, result: { hit: j.hit, sunk: j.sunk, out: j.targetOut, done: j.done }, game: publicView(ctx, seat) }, origin);
    }

    if (action === 'softball') {
      ctx = await sweep(code, ctx);
      const target = Number(b.target), cells = Array.isArray(b.cells) ? b.cells.map(Number) : [];
      if (!Number.isInteger(target) || cells.length > 8) return fail(400, 'request', origin);
      const j = judgeSoftball({ status: ctx.game.status, turn: ctx.game.turn, size: ctx.game.size }, ctx.players, ctx.pitches, seat, target, cells);
      if ('error' in j && j.error) return reply(409, { ok: false, error: j.error, game: publicView(ctx, seat) }, origin);
      const first = ctx.game.moves + 1, last = ctx.game.moves + j.results!.length;
      const won = await patch('gd_games?id=eq.' + ctx.game.id + '&ver=eq.' + ctx.game.ver, {
        ver: ctx.game.ver + 1, moves: last, status: j.done ? 'done' : 'playing', turn: j.done ? null : j.nextTurn,
        turn_since: j.done ? null : nowIso(), clock_start: null, winner: j.winner, last_move_at: nowIso(),
      });
      if (!won.length) return fail(409, 'busy', origin);
      let n = first;
      for (const r of j.results!) {
        const ins = await insert('gd_pitches', { game_id: ctx.game.id, n: n++, shooter: seat, target, cell: r.cell, hit: r.hit, sunk: r.sunk, sb: true });
        if (!ins.ok) throw new Error('save pitch ' + ins.status);
      }
      await patch('gd_players?game_id=eq.' + ctx.game.id + '&seat=eq.' + seat, { softball: true });
      if (j.targetOut) await patch('gd_players?game_id=eq.' + ctx.game.id + '&seat=eq.' + target, { out: true });
      ctx = (await load(code))!;
      return reply(200, { ok: true, result: { softball: true, hits: j.results!.filter((r) => r.hit).length, thrown: j.results!.length, sunk: j.results!.filter((r) => r.sunk).map((r) => r.sunk), out: j.targetOut, done: j.done }, game: publicView(ctx, seat) }, origin);
    }

    if (action === 'rematch') {
      if (!newGameOk) return fail(503, 'off', origin);
      if (ctx.game.status !== 'done') return fail(409, 'state', origin);
      const won = await patch('gd_games?id=eq.' + ctx.game.id + '&ver=eq.' + ctx.game.ver, { ver: ctx.game.ver + 1, status: 'placing', turn: null, winner: null, moves: 0, turn_since: null, clock_start: null, last_move_at: nowIso() });
      if (!won.length) return fail(409, 'busy', origin);
      await db('gd_pitches?game_id=eq.' + ctx.game.id, { method: 'DELETE' });
      await patch('gd_players?game_id=eq.' + ctx.game.id, { board: null, ready: false, out: false, skips: 0, softball: false });
      ctx = (await load(code))!;
      return reply(200, { ok: true, game: publicView(ctx, seat) }, origin);
    }
    return fail(400, 'request', origin);
  } catch (e) {
    console.error('geardown error', String(e));     // the reason goes to the function log only
    return fail(502, 'server', origin);
  }
});

// Keeps these referenced so a bad edit to the rules shows up at load time.
void PIECES; void POSITIONS; void nextSeat;

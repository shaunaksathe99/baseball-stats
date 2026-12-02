// GearDown rules: pure functions with no network and no database, so the same code is tested in Node and runs in the Edge Function.
// A "cell" is a number 0..size*size-1 (row * size + column). Two boards: 6x6 (2 to 4 players) and 4x4 (2 players only).

export const SIZE = 6;
export const CELLS = SIZE * SIZE;
const BAT = { k: 'bat', n: 'Bat', len: 3 }, GLOVE = { k: 'glove', n: 'Glove', len: 2 }, HELMET = { k: 'helmet', n: 'Helmet', len: 2 };
export const BOARDS = {
  6: { size: 6, seatsMax: 4, softball: 4, pieces: [BAT, GLOVE, HELMET] },
  4: { size: 4, seatsMax: 2, softball: 2, pieces: [GLOVE, HELMET] },
};
export function boardSpec(size) { return BOARDS[size] || null; }
export const PIECES = BOARDS[6].pieces;
export const GEAR_CELLS = PIECES.reduce((a, p) => a + p.len, 0); // 7
// The same seven team colors as the Diary. A color is not an identity: it only tells the pitcher whose turn it is.
export const COLORS = ['gold', 'red', 'blue', 'green', 'purple', 'teal', 'silver'];
export const CLOCK_MS = 20000;                // a live turn lasts 20 seconds
export const CLOCK_EARLY = 1000;              // the player's own phone may report the end this early (clock drift)
export const CLOCK_GRACE = 1500;              // a move this late is still accepted when nobody has reported the end
// Baseball and softball positions are the only identity a player ever has in a game.
export const POSITIONS = ['Pitcher', 'Catcher', 'First Base', 'Second Base', 'Third Base', 'Shortstop', 'Left Field', 'Center Field', 'Right Field', 'Designated Player'];
export const RAIN_MS = 48 * 3600 * 1000;      // a turn left this long is skipped
export const MAX_SKIPS = 3;                   // three skips forfeit
export const OPEN_MS = 24 * 3600 * 1000;      // a room not started in this time closes
export const KEEP_MS = 7 * 24 * 3600 * 1000;  // a game is deleted this long after its last move
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export function isCell(c, size = SIZE) { return Number.isInteger(c) && c >= 0 && c < size * size; }

// Checks a board sent by a player: each piece exactly once, the right length, in one straight line, no overlaps.
// Returns { ok: true, board: [{k, cells:[sorted]}] } or { ok: false, why }.
export function validatePlacement(pieces, size = SIZE) {
  const spec0 = boardSpec(size); if (!spec0) return { ok: false, why: 'size' };
  const PIECES = spec0.pieces, SIZE = spec0.size;
  if (!Array.isArray(pieces) || pieces.length !== PIECES.length) return { ok: false, why: 'pieces' };
  const used = new Set(), board = [];
  for (const spec of PIECES) {
    const got = pieces.filter((p) => p && p.k === spec.k);
    if (got.length !== 1) return { ok: false, why: 'pieces' };
    const cells = got[0].cells;
    if (!Array.isArray(cells) || cells.length !== spec.len || !cells.every((c) => isCell(c, SIZE))) return { ok: false, why: 'cells' };
    const s = cells.slice().sort((a, b) => a - b);
    if (new Set(s).size !== s.length) return { ok: false, why: 'cells' };
    const rows = new Set(s.map((c) => Math.floor(c / SIZE))), cols = new Set(s.map((c) => c % SIZE));
    let line = false;
    if (rows.size === 1) line = s.every((c, i) => i === 0 || c === s[i - 1] + 1);                 // across
    else if (cols.size === 1) line = s.every((c, i) => i === 0 || c === s[i - 1] + SIZE);          // down
    if (!line) return { ok: false, why: 'line' };
    for (const c of s) { if (used.has(c)) return { ok: false, why: 'overlap' }; used.add(c); }
    board.push({ k: spec.k, cells: s });
  }
  return { ok: true, board };
}

export function pieceName(k) { const p = PIECES.find((x) => x.k === k); return p ? p.n : ''; }

// The next seat after `from` that is still in the game, or -1 when nobody is left.
export function nextSeat(players, from) {
  const n = players.length;
  for (let i = 1; i <= n; i++) {
    const s = (from + i) % n;
    const p = players.find((x) => x.seat === s);
    if (p && !p.out) return s;
  }
  return -1;
}

// One pitch. `players` have {seat, out, board}; `pitches` are the earlier pitches [{target, cell}].
// Returns { error } or { hit, sunk (piece key or null), targetOut, done, winner, nextTurn }.
export function judgePitch(game, players, pitches, shooter, target, cell) {
  if (game.status !== 'playing') return { error: 'notplaying' };
  if (game.turn !== shooter) return { error: 'notyourturn' };
  const me = players.find((p) => p.seat === shooter), foe = players.find((p) => p.seat === target);
  if (!me || me.out) return { error: 'notyourturn' };
  if (!foe || foe.out || target === shooter) return { error: 'target' };
  if (!isCell(cell, game.size || SIZE)) return { error: 'cell' };
  const hitSet = new Set(pitches.filter((p) => p.target === target).map((p) => p.cell));
  if (hitSet.has(cell)) return { error: 'repeat' };
  const board = foe.board || [];
  const piece = board.find((pc) => pc.cells.includes(cell));
  const hit = !!piece;
  hitSet.add(cell);
  const sunk = piece && piece.cells.every((c) => hitSet.has(c)) ? piece.k : null;
  const targetOut = board.length > 0 && board.every((pc) => pc.cells.every((c) => hitSet.has(c)));
  const after = players.map((p) => (p.seat === target && targetOut ? { ...p, out: true } : p));
  const alive = after.filter((p) => !p.out);
  const done = alive.length <= 1;
  const winner = done ? (alive.length ? alive[0].seat : shooter) : null;
  const nextTurn = done ? null : nextSeat(after, shooter);
  return { hit, sunk, targetOut, done, winner, nextTurn };
}


// The softball bonus: once per player per game, in place of the normal pitch, a run of squares in a straight line (4 on 6x6, 2 on 4x4).
// Squares already pitched at that board are skipped. Returns { error } or { results:[{cell, hit, sunk}], targetOut, done, winner, nextTurn }.
export function judgeSoftball(game, players, pitches, shooter, target, cells) {
  if (game.status !== 'playing') return { error: 'notplaying' };
  if (game.turn !== shooter) return { error: 'notyourturn' };
  const size = game.size || SIZE, spec = boardSpec(size);
  if (!spec) return { error: 'cell' };
  const me = players.find((p) => p.seat === shooter), foe = players.find((p) => p.seat === target);
  if (!me || me.out) return { error: 'notyourturn' };
  if (!foe || foe.out || target === shooter) return { error: 'target' };
  if (me.softball) return { error: 'softballused' };
  if (!Array.isArray(cells) || cells.length !== spec.softball || !cells.every((c) => isCell(c, size)) || new Set(cells).size !== cells.length) return { error: 'cell' };
  const s = cells.slice().sort((a, b) => a - b);
  const across = new Set(s.map((c) => Math.floor(c / size))).size === 1 && s.every((c, i) => i === 0 || c === s[i - 1] + 1);
  const down = new Set(s.map((c) => c % size)).size === 1 && s.every((c, i) => i === 0 || c === s[i - 1] + size);
  if (!across && !down) return { error: 'line' };
  const hitSet = new Set(pitches.filter((p) => p.target === target).map((p) => p.cell));
  const fresh = s.filter((c) => !hitSet.has(c));
  if (!fresh.length) return { error: 'repeat' };
  const board = foe.board || [], results = [];
  for (const cell of fresh) {
    const piece = board.find((pc) => pc.cells.includes(cell));
    hitSet.add(cell);
    results.push({ cell, hit: !!piece, sunk: piece && piece.cells.every((c) => hitSet.has(c)) ? piece.k : null });
  }
  const targetOut = board.length > 0 && board.every((pc) => pc.cells.every((c) => hitSet.has(c)));
  const after = players.map((p) => (p.seat === target && targetOut ? { ...p, out: true } : p));
  const alive = after.filter((p) => !p.out);
  const done = alive.length <= 1;
  const winner = done ? (alive.length ? alive[0].seat : shooter) : null;
  return { results, targetOut, done, winner, nextTurn: done ? null : nextSeat(after, shooter) };
}

// The turn clock (20 seconds). It starts when the player whose turn it is has the game open; a player who is away keeps the 48-hour rain delay.
// `tol` is how early the end may be reported (the player's own phone) or, negative, how much grace to give before skipping for them.
export function clockDue(game, now, tol = 0) {
  if (!game.clockOn || game.status !== 'playing' || game.turn == null || !game.clockStart) return false;
  return now - new Date(game.clockStart).getTime() >= CLOCK_MS - tol;
}
// Skips the player whose clock ran out. Counts as a skip (three and they forfeit). Returns the changes to save, or null.
export function applyClock(game, players, now) {
  if (game.status !== 'playing' || game.turn == null) return null;
  const ps = players.map((p) => ({ ...p })), cur = ps.find((p) => p.seat === game.turn);
  if (!cur || cur.out) return null;
  cur.skips += 1; if (cur.skips >= MAX_SKIPS) cur.out = true;
  const alive = ps.filter((p) => !p.out);
  if (alive.length <= 1) return { players: ps, skipped: cur.seat, status: 'done', turn: null, turnSince: null, winner: alive.length ? alive[0].seat : cur.seat };
  return { players: ps, skipped: cur.seat, status: 'playing', turn: nextSeat(ps, game.turn), turnSince: new Date(now).toISOString(), winner: null };
}

// Rain delays: when the current turn has waited 48 hours, that player is skipped; three skips and they forfeit.
// Returns the changes to save, or null if nothing is due. Handles several missed turns at once.
export function sweepRain(game, players, now) {
  if (game.status !== 'playing' || game.turn == null || !game.turnSince) return null;
  let since = new Date(game.turnSince).getTime(), turn = game.turn, changed = false;
  const ps = players.map((p) => ({ ...p })), skipped = [];
  for (let guard = 0; guard < 40 && now - since >= RAIN_MS; guard++) {
    const cur = ps.find((p) => p.seat === turn);
    if (!cur || cur.out) break;
    cur.skips += 1; skipped.push(cur.seat); changed = true;
    if (cur.skips >= MAX_SKIPS) cur.out = true;
    const alive = ps.filter((p) => !p.out);
    if (alive.length <= 1) {
      return { players: ps, skipped, status: 'done', turn: null, turnSince: null, winner: alive.length ? alive[0].seat : cur.seat };
    }
    turn = nextSeat(ps, turn); since += RAIN_MS;
  }
  if (!changed) return null;
  return { players: ps, skipped, status: 'playing', turn, turnSince: new Date(since).toISOString(), winner: null };
}

// What one player is allowed to see. Other players' boards stay hidden until that player is out or the game is over.
export function viewFor(game, players, pitches, mySeat, now = Date.now()) {
  const reveal = game.status === 'done';
  const live = game.clockOn && game.status === 'playing' && game.clockStart;
  return {
    code: game.code, size: game.size || SIZE, status: game.status, ver: game.ver, seats: game.seats, turn: game.turn, winner: game.winner,
    turnSince: game.turnSince || null, createdAt: game.createdAt || null, you: mySeat,
    clockOn: !!game.clockOn, clockLeft: live ? Math.max(0, Math.ceil((CLOCK_MS - (now - new Date(game.clockStart).getTime())) / 1000)) : null,
    players: players.slice().sort((a, b) => a.seat - b.seat).map((p) => ({
      seat: p.seat, pos: p.pos, ready: !!p.ready, out: !!p.out, skips: p.skips || 0, color: p.color || null, softball: !!p.softball,
      board: p.seat === mySeat || reveal || p.out ? (p.board || null) : null,
    })),
    pitches: pitches.slice().sort((a, b) => a.n - b.n).map((p) => ({ n: p.n, from: p.shooter, to: p.target, cell: p.cell, hit: !!p.hit, sunk: p.sunk || null, sb: !!p.sb })),
  };
}

// Random helpers use a supplied random function so tests can be repeatable.
export function pickPosition(taken, rand) {
  const free = POSITIONS.filter((p) => !taken.includes(p));
  return free.length ? free[Math.floor(rand() * free.length)] : null;
}
export function makeCode(rand) { let s = ''; for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)]; return s; }

// A color for a new player: the one they asked for if it is a team color and still free, otherwise the first free one.
export function pickColor(taken, want) {
  if (COLORS.includes(want) && !taken.includes(want)) return want;
  return COLORS.find((c) => !taken.includes(c)) || null;
}

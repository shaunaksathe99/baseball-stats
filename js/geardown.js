/* Plate 450 Diary - GearDown: a friendly hidden-gear game for 2 to 4 invited friends.
   Players are shown only as baseball or softball positions. No names, chat, photos or handles, and the game never reads or writes a player's stats.
   A server referee (the "geardown" function) keeps each hidden board and answers every pitch. This device keeps only, for each game it is in,
   the game code and a random token that proves "this is my seat". The feature is behind a switch (table feature_flags) and ships OFF.
   Plain description: Terms & Privacy, sections 2 and 4. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else { var api = factory(root); root.GearDown = api; if (root.DDApp) api.boot(root.DDApp); }
})(typeof self !== 'undefined' ? self : this, function (win) {
  'use strict';

  /* ---------- pure helpers (tested in Node) ---------- */
  var SIZE = 6, CELLS = 36, COLS = 'ABCDEF';
  var PIECES = [{ k: 'bat', n: 'Bat', len: 3, ch: 'B' }, { k: 'glove', n: 'Glove', len: 2, ch: 'G' }, { k: 'helmet', n: 'Helmet', len: 2, ch: 'H' }];
  // Two boards: 6x6 for 2 to 4 players, and a smaller 4x4 for 2 players only (Glove and Helmet). Same rules as the referee (core.mjs).
  var BOARDS = {
    6: { size: 6, seatsMax: 4, softball: 4, pieces: PIECES },
    4: { size: 4, seatsMax: 2, softball: 2, pieces: [PIECES[1], PIECES[2]] }
  };
  function spec(size) { return BOARDS[size] || BOARDS[6]; }
  function gearTotal(size) { return spec(size).pieces.reduce(function (a, p) { return a + p.len; }, 0); }
  var TEAM_COLORS = ['gold', 'red', 'blue', 'green', 'purple', 'teal', 'silver'];
  var CLOCK_SECS = 20, FLASH_AT = 5;
  var POSITIONS = ['Pitcher', 'Catcher', 'First Base', 'Second Base', 'Third Base', 'Shortstop', 'Left Field', 'Center Field', 'Right Field', 'Designated Player'];
  var RAIN_MS = 48 * 3600 * 1000, MAX_ACTIVE = 5, STORE_MAX = 8;
  var CODE_RE = /^[A-HJKMNP-TV-Z2-9]{6}$/;
  var STATUSES = ['open', 'placing', 'playing', 'done'];

  function cellName(c, size) { size = size || SIZE; return COLS.charAt(c % size) + (Math.floor(c / size) + 1); }
  function pieceByKey(k) { for (var i = 0; i < PIECES.length; i++) if (PIECES[i].k === k) return PIECES[i]; return null; }
  function isInt(v, lo, hi) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi; }
  function cleanCode(s) { s = String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); return CODE_RE.test(s) ? s : ''; }

  // The cells a piece would cover if its first cell were `anchor`, across or down. Null if it runs off the board.
  function spanCells(k, anchor, down, size) {
    size = size || SIZE; var p = pieceByKey(k); if (!p || !isInt(anchor, 0, size * size - 1)) return null;
    var r = Math.floor(anchor / size), c = anchor % size, out = [];
    for (var i = 0; i < p.len; i++) {
      var rr = down ? r + i : r, cc = down ? c : c + i;
      if (rr >= size || cc >= size) return null;
      out.push(rr * size + cc);
    }
    return out;
  }
  // The softball covers a straight run of squares. Tapping a square anchors the run there; near an edge it slides back so it fits.
  function softballCells(anchor, down, size) {
    size = size || SIZE; var n = spec(size).softball; if (!isInt(anchor, 0, size * size - 1)) return [];
    var r = Math.floor(anchor / size), c = anchor % size, out = [];
    if (down) r = Math.min(r, size - n); else c = Math.min(c, size - n);
    for (var i = 0; i < n; i++) out.push((down ? r + i : r) * size + (down ? c : c + i));
    return out;
  }
  // Puts (or moves) one piece. `pieces` is [{k, cells}]. Returns the new list, or null if it does not fit.
  function placePiece(pieces, k, anchor, down, size) {
    var cells = spanCells(k, anchor, down, size); if (!cells) return null;
    var taken = {}; pieces.forEach(function (p) { if (p.k !== k) p.cells.forEach(function (c) { taken[c] = 1; }); });
    for (var i = 0; i < cells.length; i++) if (taken[cells[i]]) return null;
    return pieces.filter(function (p) { return p.k !== k; }).concat([{ k: k, cells: cells }]);
  }
  function boardComplete(pieces, size) { return spec(size).pieces.every(function (p) { return pieces.some(function (x) { return x.k === p.k && x.cells.length === p.len; }); }); }
  // A random legal board. `rand` returns a number from 0 up to (not including) 1.
  function randomBoard(rand, size) {
    size = size || SIZE; var list = spec(size).pieces;
    for (var tries = 0; tries < 200; tries++) {
      var pcs = [], ok = true;
      for (var i = 0; i < list.length && ok; i++) {
        var done = false;
        for (var j = 0; j < 60 && !done; j++) {
          var next = placePiece(pcs, list[i].k, Math.floor(rand() * size * size), rand() < 0.5, size);
          if (next) { pcs = next; done = true; }
        }
        ok = done;
      }
      if (ok) return pcs;
    }
    return null;
  }

  // Turns what the server sent into something safe to draw. Returns null for anything that does not look right.
  function cleanBoard(b, size) {
    size = size || SIZE; if (b == null) return null;
    if (!Array.isArray(b)) return null;
    var out = [];
    for (var i = 0; i < b.length; i++) {
      var p = b[i]; if (!p || !pieceByKey(p.k) || !Array.isArray(p.cells)) return null;
      var cells = []; for (var j = 0; j < p.cells.length; j++) { if (!isInt(p.cells[j], 0, size * size - 1)) return null; cells.push(p.cells[j]); }
      out.push({ k: p.k, cells: cells });
    }
    return out;
  }
  function cleanGame(j) {
    if (!j || typeof j !== 'object' || !CODE_RE.test(j.code) || STATUSES.indexOf(j.status) < 0) return null;
    var size = j.size === undefined ? 6 : j.size; if (size !== 4 && size !== 6) return null;
    if (!isInt(j.seats, 2, spec(size).seatsMax) || !isInt(j.you, 0, 3) || !isInt(j.ver, 0, 1e9)) return null;
    var turn = j.turn == null ? null : (isInt(j.turn, 0, 3) ? j.turn : undefined), winner = j.winner == null ? null : (isInt(j.winner, 0, 3) ? j.winner : undefined);
    if (turn === undefined || winner === undefined || !Array.isArray(j.players) || !Array.isArray(j.pitches)) return null;
    var players = [];
    for (var i = 0; i < j.players.length; i++) {
      var p = j.players[i];
      if (!p || !isInt(p.seat, 0, 3) || POSITIONS.indexOf(p.pos) < 0) return null;
      var board = cleanBoard(p.board, size); if (p.board != null && board === null) return null;
      players.push({ seat: p.seat, pos: p.pos, ready: !!p.ready, out: !!p.out, skips: isInt(p.skips, 0, 9) ? p.skips : 0, color: TEAM_COLORS.indexOf(p.color) >= 0 ? p.color : null, softball: !!p.softball, board: board });
    }
    var pitches = [];
    for (var k = 0; k < j.pitches.length; k++) {
      var q = j.pitches[k];
      if (!q || !isInt(q.n, 1, 1e6) || !isInt(q.from, 0, 3) || !isInt(q.to, 0, 3) || !isInt(q.cell, 0, size * size - 1)) return null;
      pitches.push({ n: q.n, from: q.from, to: q.to, cell: q.cell, hit: !!q.hit, sunk: q.sunk && pieceByKey(q.sunk) ? q.sunk : null, sb: !!q.sb });
    }
    var ts = typeof j.turnSince === 'string' && !isNaN(Date.parse(j.turnSince)) ? j.turnSince : null;
    var clockOn = j.clockOn !== false, clockLeft = isInt(j.clockLeft, 0, CLOCK_SECS) ? j.clockLeft : null;
    return { code: j.code, size: size, status: j.status, seats: j.seats, you: j.you, ver: j.ver, turn: turn, winner: winner, turnSince: ts, clockOn: clockOn, clockLeft: clockOn ? clockLeft : null, players: players, pitches: pitches };
  }
  function playerAt(g, seat) { for (var i = 0; i < g.players.length; i++) if (g.players[i].seat === seat) return g.players[i]; return null; }
  function posAt(g, seat) { var p = playerAt(g, seat); return p ? p.pos : 'a player'; }
  function opponents(g) { return g.players.filter(function (p) { return p.seat !== g.you; }); }
  function marksFor(g, seat) {   // pitches that landed on `seat`'s board: cell -> {hit, sunk}
    var m = {}; g.pitches.forEach(function (p) { if (p.to === seat) m[p.cell] = { hit: p.hit, sunk: p.sunk }; }); return m;
  }
  function colorOf(g, seat) { var p = playerAt(g, seat); if (p && p.color) return p.color; var used = g.players.map(function (x) { return x.color; }); var i = g.players.indexOf(p); var free = TEAM_COLORS.filter(function (c) { return used.indexOf(c) < 0; }); return free[Math.max(0, i) % (free.length || 1)] || TEAM_COLORS[Math.max(0, i) % TEAM_COLORS.length]; }
  function foundCells(g, seat) { var n = 0; g.pitches.forEach(function (p) { if (p.to === seat && p.hit) n++; }); return n; }
  function rainText(turnSince, now) {
    if (!turnSince) return '';
    var left = RAIN_MS - (now - Date.parse(turnSince));
    if (left <= 0) return 'The turn is about to be skipped.';
    var h = Math.floor(left / 3600000);
    if (h >= 2) return 'About ' + h + ' hours left before the turn is skipped.';
    return 'Less than 2 hours left before the turn is skipped.';
  }
  // One short line saying where a game stands for this player, used on Home and in My games.
  function headline(g) {
    if (g.status === 'open') return g.players.length < 2 ? 'Waiting for friends to join' : g.players.length + ' of ' + g.seats + ' joined';
    if (g.status === 'placing') { var me = playerAt(g, g.you); return me && me.ready ? 'Waiting for friends to hide their gear' : 'Hide your gear'; }
    if (g.status === 'done') return g.winner === g.you ? 'You won' : posAt(g, g.winner) + ' won';
    var mine = playerAt(g, g.you);
    if (mine && mine.out) return 'You are out. Watching';
    if (g.turn === g.you) return g.seats === 2 ? 'Your turn vs ' + posAt(g, opponents(g)[0].seat) : 'Your turn';
    return 'Waiting on ' + posAt(g, g.turn);
  }
  function isMyTurn(g) { return g.status === 'playing' && g.turn === g.you; }
  function summarize(g, now) {
    return { st: g.status, you: g.you, pos: posAt(g, g.you), h: headline(g), mine: isMyTurn(g), t: now || 0, n: g.players.length, seats: g.seats };
  }
  var ERRORS = {
    off: 'GearDown is turned off right now.', nogame: 'We could not find that game. Check the code.', full: 'That game is full.', started: 'That game has already started.',
    expired: 'That game was never started and has closed.', rate: 'That is a lot of tries. Wait a little and try again.', busy: 'Busy right now. Try again in a moment.',
    check: 'The robot check did not pass. Try again.', net: 'No connection. Try again.', server: 'Something went wrong on our side. Try again soon.',
    notyourturn: 'It is not your turn.', repeat: 'That spot was already pitched. Pick another.', target: 'Pick another player to pitch at.', placement: 'That setup does not work. Try again.',
    host: 'Only the host can start the game.', state: 'That is not possible right now.', ready: 'Your gear is already set.', notplaying: 'The game is not being played right now.',
    colortaken: 'Someone already picked that color. Pick another.', softballused: 'You already used your softball in this game.', line: 'The softball needs squares in a straight line.', cell: 'That does not fit on the board.', early: 'Not quite time yet.'
  };
  function friendlyError(code) { return ERRORS[code] || ERRORS.server; }
  // Whether the game may show, given the switch state and whether this device has games.
  function visibility(mode, hasGames) {
    if (mode === 'on') return { entry: true, newGames: true };
    if (mode === 'finish_only') return { entry: !!hasGames, newGames: false };
    return { entry: false, newGames: false };
  }
  function cleanFlag(v) { return v === 'on' || v === 'finish_only' ? v : 'off'; }
  function cleanStore(a) {
    if (!Array.isArray(a)) return [];
    var out = [];
    a.forEach(function (g) {
      if (g && CODE_RE.test(g.c) && /^[0-9a-f]{32,64}$/.test(g.t) && out.length < STORE_MAX && !out.some(function (x) { return x.c === g.c; })) {
        var s = g.s && typeof g.s === 'object' ? g.s : null;
        out.push({ c: g.c, t: g.t, cf: !!g.cf, s: s && STATUSES.indexOf(s.st) >= 0 ? { st: s.st, you: isInt(s.you, 0, 3) ? s.you : 0, pos: POSITIONS.indexOf(s.pos) >= 0 ? s.pos : '', h: String(s.h || '').slice(0, 60), mine: !!s.mine, t: Number(s.t) || 0, n: isInt(s.n, 0, 4) ? s.n : 0, seats: isInt(s.seats, 2, 4) ? s.seats : 2 } : null });
      }
    });
    return out;
  }
  function activeGames(list) { return list.filter(function (g) { return !g.s || g.s.st !== 'done'; }); }

  /* ---------- the rest needs a browser ---------- */
  var GKEY = 'plate450.gd.games', FKEY = 'plate450.gd.flag';
  function boot(A) {
    var cfg = (win && win.DD_CLOUD) || {};
    var url = String(cfg.url || '').replace(/\/+$/, ''), key = String(cfg.anonKey || '');
    var cloudOn = /^https:\/\/[a-z0-9.-]+$/i.test(url) && key.length > 20;
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test((win.location && win.location.hostname) || '');
    var tsKey = /^[0-9A-Za-z_-]{10,60}$/.test(String(cfg.turnstileKey || '')) ? String(cfg.turnstileKey) : '';
    var esc = A.esc, X = A.ext.actions, F = A.ext.forms, QR = win.QR;
    // The game never runs on localhost, in the tour examples or in the Studio preview, unless a test switches it on.
    function allowed() {
      if (!cloudOn || (local && !win.DD_GD_TEST)) return false;
      try { if ((A.demo && A.demo.active()) || (A.preview && A.preview())) return false; } catch (e) { return false; }
      return true;
    }
    function ls(get, k, v) { try { if (get) return win.localStorage.getItem(k); if (v === null) win.localStorage.removeItem(k); else win.localStorage.setItem(k, v); } catch (e) { /* private mode */ } return null; }

    /* ----- the feature switch: read at most once an hour; if it cannot be read, the game stays hidden ----- */
    var flag = { v: 'off', t: 0, busy: false, failedAt: 0 };
    try { var rf = JSON.parse(ls(true, FKEY) || 'null'); if (rf && Date.now() - Number(rf.t) < 3600000) flag = { v: cleanFlag(rf.v), t: Number(rf.t), busy: false, failedAt: 0 }; } catch (e) { /* ignore */ }
    function mode() { return allowed() && Date.now() - flag.t < 3600000 ? flag.v : 'off'; }
    // True while this device is still finding out whether GearDown is on (a brand-new phone opening an invite): show "opening", not "not available".
    function flagLoading() { return allowed() && flag.t === 0 && !flag.failedAt; }
    function refreshFlag() {
      if (!allowed() || flag.busy || Date.now() - flag.t < 3500000 || Date.now() - flag.failedAt < 120000) return;
      flag.busy = true;
      win.fetch(url + '/rest/v1/feature_flags?select=name,state&name=eq.geardown', { credentials: 'omit', referrerPolicy: 'no-referrer', headers: { apikey: key } })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('flag ' + r.status)); })
        .then(function (rows) {
          var row = Array.isArray(rows) ? rows.filter(function (x) { return x && x.name === 'geardown'; })[0] : null;
          if (!row) throw new Error('no row');
          var before = mode(), wasLoading = flagLoading(); flag = { v: cleanFlag(row.state), t: Date.now(), busy: false, failedAt: 0 };
          ls(false, FKEY, JSON.stringify({ v: flag.v, t: flag.t }));
          if (mode() !== before || wasLoading) A.render();
        })
        .catch(function () { var before = mode(), wasLoading = flagLoading(); flag = { v: 'off', t: 0, busy: false, failedAt: Date.now() }; ls(false, FKEY, null); if (before !== 'off' || wasLoading) A.render(); });
    }

    /* ----- this device's games ----- */
    function readStore() { try { return cleanStore(JSON.parse(ls(true, GKEY) || '[]')); } catch (e) { return []; } }
    function writeStore(list) { ls(false, GKEY, JSON.stringify(list.slice(0, STORE_MAX))); }
    function findStore(code) { var l = readStore(); for (var i = 0; i < l.length; i++) if (l[i].c === code) return l[i]; return null; }
    function putStore(code, token, g) {
      var l = readStore().filter(function (x) { return x.c !== code; });
      var prev = findStore(code);
      l.unshift({ c: code, t: token || (prev && prev.t) || '', cf: g ? (g.status === 'done' && !!(prev && prev.cf)) : !!(prev && prev.cf), s: g ? summarize(g, Date.now()) : (prev && prev.s) || null });
      // Keep the list short: drop the oldest finished games first.
      while (l.length > STORE_MAX) { var di = -1; for (var i = l.length - 1; i >= 0; i--) if (l[i].s && l[i].s.st === 'done') { di = i; break; } l.splice(di >= 0 ? di : l.length - 1, 1); }
      writeStore(cleanStore(l));
    }
    function removeStore(code) { writeStore(readStore().filter(function (x) { return x.c !== code; })); }
    function newToken() { var a = new Uint8Array(24); (win.crypto || {}).getRandomValues ? win.crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.floor(Math.random() * 256); }); return Array.prototype.map.call(a, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); }
    function hasGames() { return readStore().length > 0; }
    function visible() { return visibility(mode(), hasGames()); }

    /* ----- talking to the referee ----- */
    function call(body) {
      return win.fetch(url + '/functions/v1/geardown', { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json', apikey: key }, body: JSON.stringify(body) })
        .then(function (r) { return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) { j = null; } return { s: r.status, j: j || {} }; }); },
          function () { return { s: 0, j: { ok: false, error: 'net' } }; });
    }

    /* ----- screen state ----- */
    var ui = { gone: false, code: '', game: null, token: '', loading: false, busy: false, err: '', note: '', target: null, cell: null, place: { pieces: [], active: 'bat', down: false }, players: 2, size: 6, clock: true, hubTab: 'start', sb: false, sbDown: false, clockEnd: 0, clockSent: false, tick: null, joining: '', wasDone: false, lastPoll: 0, quiet: 0, timer: null, homeAt: 0, joinPreview: '' };
    function resetGameUi(code) { ui = Object.assign(ui, { gone: false, code: code, game: null, token: '', loading: false, busy: false, err: '', note: '', target: null, cell: null, place: { pieces: [], active: 'bat', down: false }, sb: false, sbDown: false, clockEnd: 0, clockSent: false, quiet: 0, lastPoll: 0 }); }
    function inGameRoute() { var h = (win.location.hash || '').slice(1).split('/'); return h[0] === 'geardown' && h[1] === 'g' ? cleanCode(h[2]) : ''; }
    function rerender() { try { A.render(); } catch (e) { /* ignore */ } }

    function applyGame(raw, token) {
      var g = cleanGame(raw); if (!g) return false;
      var prev = ui.game && ui.game.code === g.code ? ui.game : null;
      ui.game = g; putStore(g.code, token || ui.token, g);
      // The 20-second clock: the referee says how many seconds are left; this phone counts them down.
      var hadClock = !!ui.clockEnd;
      if (g.status === 'playing' && isMyTurn(g) && g.clockLeft != null) ui.clockEnd = Date.now() + g.clockLeft * 1000; else { ui.clockEnd = 0; ui.clockSent = false; }
      var clockStarted = !hadClock && !!ui.clockEnd;
      if (prev && prev.ver === g.ver) return clockStarted;
      ui.quiet = 0;
      // A pitch landed or the turn moved: the old selection no longer means anything.
      if (!prev || prev.turn !== g.turn || prev.status !== g.status) { ui.cell = null; ui.sb = false; }
      if (prev && prev.status === 'done' && g.status !== 'done') { ui.place = { pieces: [], active: 'bat', down: false }; ui.note = 'A rematch started. Hide your gear again.'; }
      return true;
    }
    function loadGame(code) {
      var entry = findStore(code); if (!entry) return Promise.resolve(false);
      ui.token = entry.t; ui.loading = true;
      var have = ui.game && ui.game.code === code ? ui.game : null;
      return call({ a: 'state', code: code, token: entry.t, since: have ? have.ver : undefined, live: true, clk: !!(have && have.clockLeft != null) }).then(function (r) {
        ui.loading = false; ui.lastPoll = Date.now();
        if (r.j && r.j.ok && r.j.changed === false) { ui.quiet++; return false; }
        if (r.j && r.j.ok && r.j.game) { var ch = applyGame(r.j.game, entry.t); return ch || !ui.game; }
        if (r.s === 404 || r.s === 410) { ui.err = r.j.error === 'expired' ? friendlyError('expired') : 'That game is over or no longer exists. You can remove it from your list.'; ui.game = null; ui.gone = true; return true; }
        ui.err = r.s === 503 ? friendlyError('off') : friendlyError(r.j.error || (r.s === 0 ? 'net' : 'server')); return true;
      });
    }
    /* ----- the 20-second clock on the Pitch button ----- */
    function clockSecs() { return ui.clockEnd ? Math.max(0, Math.ceil((ui.clockEnd - Date.now()) / 1000)) : null; }
    function stopTick() { if (ui.tick) { clearInterval(ui.tick); ui.tick = null; } }
    function tickClock() {
      var code = inGameRoute(), g = ui.game;
      if (!code || !g || g.code !== code || !isMyTurn(g) || !ui.clockEnd) { stopTick(); return; }
      var left = clockSecs(), btn = win.document.querySelector('[data-gd="pitchbtn"]');
      if (btn) { var n = btn.querySelector('.gd-clk'); if (n) n.textContent = left; btn.classList.toggle('flash', left <= FLASH_AT); }
      if (left <= 0 && !ui.clockSent) {
        ui.clockSent = true;
        call({ a: 'clock', code: code, token: ui.token }).then(function (r) {
          ui.clockSent = false;
          if (r.j && r.j.game) applyGame(r.j.game, ui.token);
          if (r.j && r.j.error === 'early') ui.clockEnd = Date.now() + 1200;
          else if (r.j && r.j.ok) ui.note = 'Time is up, so your turn was skipped.';
          if (inGameRoute() === code) rerender();
        });
      }
    }
    function startTick() { if (!ui.tick && ui.clockEnd && ui.game && isMyTurn(ui.game)) ui.tick = setInterval(tickClock, 250); }
    function stopPoll() { if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; } }
    function pollDelay() {
      var g = ui.game; if (!g) return 0;
      if (g.status === 'done') return ui.quiet > 90 ? 15000 : 3000;       // a finished game still listens, so a friend's Rematch reaches this screen
      if (g.status === 'playing' && isMyTurn(g)) return 10000;     // the clock and a rain delay are the only things that can change it
      return ui.quiet > 120 ? 30000 : ui.quiet > 60 ? 10000 : ui.quiet > 30 ? 4000 : 2000;     // every 2 seconds while a game is open and active, slower when nothing happens
    }
    function schedulePoll() {
      stopPoll(); var code = inGameRoute(); if (!code || !allowed()) return;
      var d = pollDelay(); if (!d) return;
      ui.timer = setTimeout(function () {
        ui.timer = null;
        if (inGameRoute() !== code || (win.document && win.document.hidden)) { schedulePoll(); return; }
        loadGame(code).then(function (changed) { if (changed && inGameRoute() === code && !ui.busy) rerender(); else schedulePoll(); });
      }, d);
    }
    if (win.document) win.document.addEventListener('visibilitychange', function () { if (!win.document.hidden && inGameRoute()) { var code = inGameRoute(); loadGame(code).then(function (ch) { if (ch && inGameRoute() === code && !ui.busy) rerender(); else schedulePoll(); }); } });

    /* ----- the bot check, only when starting a game ----- */
    var ts = { id: null, token: '', loading: null };
    function loadTs() {
      if (win.turnstile) return Promise.resolve(true);
      if (ts.loading) return ts.loading;
      ts.loading = new Promise(function (res) {
        var sc = win.document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true;
        sc.onload = function () { res(!!win.turnstile); }; sc.onerror = function () { ts.loading = null; res(false); };
        win.document.head.appendChild(sc);
      });
      return ts.loading;
    }
    function mountTs() {
      ts.token = ''; ts.id = null; var box = win.document.getElementById('gd-ts'); if (!tsKey || !box) return;
      loadTs().then(function (ok) {
        box = win.document.getElementById('gd-ts'); if (!ok || !box || ts.id !== null) return;
        try { ts.id = win.turnstile.render(box, { sitekey: tsKey, appearance: 'interaction-only', callback: function (t) { ts.token = t; }, 'expired-callback': function () { ts.token = ''; }, 'error-callback': function () { ts.token = ''; } }); } catch (e) { ts.id = null; }
      });
    }
    function tsToken() {
      if (!tsKey) return Promise.resolve('');
      return new Promise(function (res) { var n = 0, t = setInterval(function () { n++; if (ts.token || n > 60) { clearInterval(t); res(ts.token); } }, 150); });
    }
    function resetTs() { ts.token = ''; try { if (ts.id !== null && win.turnstile) win.turnstile.reset(ts.id); } catch (e) { /* ignore */ } }

    /* ----- drawing ----- */
    var NOTE_INVITE = 'Play only with friends you know. A parent or guardian should send the invite.';
    function back(to, label) { return '<a class="link back" href="#' + to + '">&larr; ' + esc(label) + '</a>'; }
    function inviteUrl(code) { return win.location.origin + win.location.pathname + '#geardown/join/' + code; }
    function errBox() { var h = ui.err ? '<p class="notice" role="alert">' + esc(ui.err) + '</p>' : ''; ui.err = ''; return h; }
    function noteBox() { var h = ui.note ? '<p class="notice" role="status">' + esc(ui.note) + '</p>' : ''; ui.note = ''; return h; }

    // One 6x6 board. cell(c) returns { cls, sym, label }; when `act` is set the cells are buttons.
    function at(r, c) { return ' style="grid-row:' + r + ';grid-column:' + c + '"'; }
    // Each hidden piece is one picture on a plain tile laid across its squares (across or down), under the squares so strike marks stay on top.
    function pieceArt(pieces, size) {
      size = size || SIZE;
      return (pieces || []).map(function (p) {
        var pc = pieceByKey(p.k); if (!pc || !p.cells || !p.cells.length) return '';
        var a = p.cells[0], z = p.cells[p.cells.length - 1], down = p.cells.length > 1 && p.cells[1] - a === size;
        var r1 = Math.floor(a / size) + 2, c1 = (a % size) + 2, r2 = Math.floor(z / size) + 2, c2 = (z % size) + 2;
        return '<span class="gd-pc ' + (down ? 'v' : 'h') + '" aria-hidden="true" style="grid-row:' + r1 + '/' + (r2 + 1) + ';grid-column:' + c1 + '/' + (c2 + 1) + '"><img src="img/gd-' + pc.k + '-' + (down ? 'v' : 'h') + '.webp" alt="" draggable="false"></span>';
      }).join('');
    }
    function board(cell, act, title, pieces, size) {
      size = size || SIZE;
      var h = '<div class="gd-board n' + size + '" style="--n:' + size + '" role="group" aria-label="' + esc(title || 'Board') + '"><span class="gd-h"' + at(1, 1) + '></span>';
      for (var c = 0; c < size; c++) h += '<span class="gd-h" aria-hidden="true"' + at(1, c + 2) + '>' + COLS.charAt(c) + '</span>';
      h += pieceArt(pieces, size);
      for (var r = 0; r < size; r++) {
        h += '<span class="gd-h" aria-hidden="true"' + at(r + 2, 1) + '>' + (r + 1) + '</span>';
        for (var q = 0; q < size; q++) {
          var i = r * size + q, o = cell(i), lab = cellName(i, size) + (o.label ? ', ' + o.label : '');
          h += act ? '<button type="button" class="gd-cell ' + esc(o.cls) + '"' + at(r + 2, q + 2) + ' data-action="' + act + '" data-cell="' + i + '" aria-label="' + esc(lab) + '"' + (o.pressed ? ' aria-pressed="true"' : '') + '>' + o.sym + '</button>'
            : '<span class="gd-cell ' + esc(o.cls) + '"' + at(r + 2, q + 2) + ' role="img" aria-label="' + esc(lab) + '">' + o.sym + '</span>';
        }
      }
      return h + '</div>';
    }
    var BALL = '<img class="gd-ball" src="img/gd-ball.webp" alt="" draggable="false">';
    function gearAt(pieces) { var m = {}; (pieces || []).forEach(function (p) { var pc = pieceByKey(p.k); p.cells.forEach(function (c) { m[c] = pc; }); }); return m; }
    // Shows where pitches landed: ✕ for a strike, a dot for a ball.
    function pitchCell(mark, sel) {
      if (mark) return mark.hit ? { cls: 'hit', sym: '&#10005;', label: 'strike' } : { cls: 'ball', sym: BALL, label: 'ball' };
      return { cls: sel ? 'sel' : '', sym: '', label: sel ? 'selected' : '', pressed: !!sel };
    }
    function ownCell(gear, mark, c) {
      var pc = gear[c];
      if (mark && mark.hit) return { cls: 'gear hit', sym: '&#10005;', label: (pc ? pc.n : 'gear') + ', found' };
      if (mark) return { cls: 'ball', sym: BALL, label: 'ball' };
      if (pc) return { cls: 'gear', sym: '', label: pc.n };
      return { cls: '', sym: '', label: '' };
    }
    function legend() { return '<p class="hint gd-legend"><span class="gd-key hit">&#10005;</span> Strike &nbsp; <span class="gd-key ball">' + BALL + '</span> Ball</p>'; }

    /* ----- colors: each player has one, never shared; it only tells the pitcher whose turn it is ----- */
    function hexOf(name) { var c = A.colors && A.colors[name]; return c ? c.acc : '#EF9F27'; }
    function colorName(k) { var c = A.colors && A.colors[k]; return c ? c.name : k; }
    function dot(g, seat) { var n = colorOf(g, seat); return '<span class="gd-dot" style="background:' + hexOf(n) + '" title="' + esc(colorName(n)) + '" aria-hidden="true"></span>'; }
    function dotEnd(g, seat) { var n = colorOf(g, seat); return '<span class="gd-dot r0" style="background:' + hexOf(n) + '" title="' + esc(colorName(n)) + '" aria-hidden="true"></span>'; }
    function prefColor() { var p = null; try { p = A.player && A.player(); } catch (e) { p = null; } return p && TEAM_COLORS.indexOf(p.color) >= 0 ? p.color : ''; }
    function colorCard(g) {
      if (g.status === 'done') return '';
      var mine = colorOf(g, g.you), taken = {};
      g.players.forEach(function (p) { if (p.seat !== g.you && p.color) taken[p.color] = 1; });
      return '<section class="card gd-colors" data-gd="colors"><details class="gd-how"><summary><span>Your color <span class="gd-dot" style="background:' + hexOf(mine) + '" aria-hidden="true"></span><span class="muted small">' + esc(colorName(mine)) + '</span></span></summary>' +
        '<p class="muted small">Your Pitch button turns this color when it is your turn. Pick any color a friend has not taken.</p><div class="gd-sw" role="group" aria-label="Pick your color">' +
        TEAM_COLORS.map(function (k) {
          var on = k === mine, tk = !!taken[k];
          return '<button type="button" class="gd-swb' + (on ? ' on' : '') + (tk ? ' taken' : '') + '" style="--pc:' + hexOf(k) + '" data-action="gd-color" data-color="' + k + '" aria-pressed="' + on + '" aria-label="' + esc(colorName(k) + (tk ? ', taken' : on ? ', yours' : '')) + '"' + (tk || ui.busy ? ' disabled' : '') + '>' + (on ? '&#10003;' : tk ? '&times;' : '') + '</button>';
        }).join('') + '</div></details></section>';
    }

    function statusCard(g) {
      var tone = g.status === 'playing' ? (isMyTurn(g) ? 'mine' : '') : g.status === 'done' ? (g.winner === g.you ? 'mine' : '') : '';
      var me = playerAt(g, g.you), done = g.status === 'done', iWon = done && g.winner === g.you;
      var title = done ? (iWon ? 'You won!' : esc(posAt(g, g.winner)) + ' won') : esc(headline(g));
      var h = '<section class="card gd-status ' + tone + '" data-gd="status"><p class="eyebrow">GearDown &middot; game ' + esc(g.code) + (g.size === 4 ? ' &middot; 4x4' : '') + (done ? ' &middot; game over' : '') + '</p><h2>' + (done ? '<span aria-hidden="true">&#127942; </span>' : '') + title + '</h2>';
      if (done) h += '<p class="gd-winner"><b>Winner:</b> ' + dot(g, g.winner) + esc(posAt(g, g.winner)) + (iWon ? ' (you)' : ' (not you)') + '</p>';
      h += '<p class="muted small">You are the <b>' + esc(me ? me.pos : '') + '</b> ' + dotEnd(g, g.you) + '. ' + (g.seats > 2 ? 'Everyone is shown only as a position.' : 'Your friend is shown only as a position.') + '</p>';
      if (g.status === 'playing' && !isMyTurn(g) && g.turnSince) h += '<p class="hint">' + esc(rainText(g.turnSince, Date.now())) + '</p>';
      if (g.status === 'playing' && isMyTurn(g) && g.turnSince && !ui.clockEnd) h += '<p class="hint">' + esc(rainText(g.turnSince, Date.now())) + '</p>';
      return h + '</section>';
    }
    function openView(g) {
      var link = inviteUrl(g.code), host = g.you === 0;
      var h = '<section class="card"><h3>Invite friends</h3><p class="muted small">Share this once. Friends open the link, or type the code in GearDown. ' + esc(NOTE_INVITE) + '</p>' +
        '<p class="gd-code" aria-label="Game code ' + esc(g.code.split('').join(' ')) + '">' + esc(g.code) + '</p>' +
        '<div class="row gd-share"><button class="btn small" data-action="gd-share">Share link</button><button class="btn ghost small" data-action="gd-copy">Copy link</button><button class="btn ghost small" data-action="gd-qr">Show QR</button></div>' +
        '<input type="text" id="gd-link" class="gd-linkfield" readonly value="' + esc(link) + '" aria-label="Invite link"></section>';
      h += '<section class="card"><h3>Who is here</h3><ul class="gd-list">' + g.players.map(function (p) { return '<li>' + dot(g, p.seat) + '<b>' + esc(p.pos) + '</b>' + (p.seat === g.you ? ' <span class="muted small">(you)</span>' : '') + '</li>'; }).join('') + '</ul>' +
        '<p class="muted small">' + g.players.length + ' of ' + g.seats + ' joined. A game that is not started within 24 hours closes.' + (g.size === 4 ? ' This is a 4x4 game for 2 players.' : '') + '</p>' +
        (host && g.players.length >= 2 ? '<button class="btn block" data-action="gd-start"' + (ui.busy ? ' disabled' : '') + '>' + (ui.busy ? spin('Starting&hellip;') : 'Start with ' + g.players.length + ' players') + '</button>' : '') +
        (!host ? '<p class="muted small">The host starts the game when everyone is here.</p>' : (g.players.length < 2 ? '<p class="muted small">Waiting for at least one friend.</p>' : '')) + '</section>';
      return h;
    }
    function placingView(g) {
      var me = playerAt(g, g.you), sp = spec(g.size).pieces;
      if (me && me.ready) {
        var gear = gearAt(me.board);
        return '<section class="card"><h3>Your gear is hidden</h3><p class="muted small">Waiting for ' + g.players.filter(function (p) { return !p.ready; }).length + ' more to hide theirs. The game starts when everyone is ready.</p>' +
          board(function (c) { return ownCell(gear, null, c); }, '', 'Your hidden gear', me.board, g.size) + '</section>';
      }
      var pl = ui.place; if (!sp.some(function (p) { return p.k === pl.active; }) && pl.active !== '') pl.active = sp[0].k;
      var gearNow = gearAt(pl.pieces), done = boardComplete(pl.pieces, g.size);
      var pal = sp.map(function (p) {
        var placed = pl.pieces.some(function (x) { return x.k === p.k; });
        return '<button type="button" class="gd-piece' + (pl.active === p.k ? ' on' : '') + (placed ? ' placed' : '') + '" data-action="gd-piece" data-k="' + p.k + '" aria-pressed="' + (pl.active === p.k) + '"><img class="gd-picon" src="img/gd-' + p.k + '-h.webp" alt="" draggable="false"> ' + esc(p.n) + ' (' + p.len + ')' + (placed ? ' &#10003;' : '') + '</button>';
      }).join('');
      return '<section class="card"><h3>Hide your gear</h3><p class="muted small">Pick a piece, then tap the board where its first square goes. Nobody sees your board, not even us, until the game ends.' + (g.you !== 0 ? ' ' + esc(NOTE_INVITE) : '') + '</p>' +
        '<div class="gd-pal">' + pal + '</div><div class="row gd-tools"><button type="button" class="btn ghost small" data-action="gd-orient" aria-pressed="' + pl.down + '">' + (pl.down ? 'Going down &#8595;' : 'Going across &#8594;') + '</button>' +
        '<button type="button" class="btn ghost small" data-action="gd-shuffle">Shuffle</button><button type="button" class="btn ghost small" data-action="gd-clear">Start over</button></div>' +
        board(function (c) { return ownCell(gearNow, null, c); }, 'gd-place', 'Your board', pl.pieces, g.size) +
        '<button class="btn block" data-action="gd-ready"' + (done && !ui.busy ? '' : ' disabled') + ' style="margin-top:12px">' + (ui.busy ? spin('Saving&hellip;') : done ? 'Ready' : 'Place all ' + sp.length + ' pieces') + '</button></section>';
    }
    function playView(g) {
      var me = playerAt(g, g.you), foes = opponents(g).filter(function (p) { return !p.out; }), h = '';
      var mine = isMyTurn(g), size = g.size, total = gearTotal(size);
      if (ui.target == null || !foes.some(function (p) { return p.seat === ui.target; })) ui.target = foes.length ? foes[0].seat : null;
      if (ui.target != null) {
        var tp = playerAt(g, ui.target), marks = marksFor(g, ui.target), sbOn = mine && ui.sb && me && !me.softball;
        var run = sbOn && ui.cell != null ? softballCells(ui.cell, ui.sbDown, size) : [];
        var fresh = run.filter(function (c) { return !marks[c]; });
        h += '<section class="card" data-gd="pitch"><h3>' + (mine ? (sbOn ? 'Your softball' : 'Your pitch') : 'Their board') + '</h3>';
        if (foes.length > 1) h += '<div class="gd-tabs" role="tablist">' + foes.map(function (p) { return '<button type="button" class="gd-tab' + (p.seat === ui.target ? ' on' : '') + '" role="tab" aria-selected="' + (p.seat === ui.target) + '" data-action="gd-target" data-seat="' + p.seat + '">' + dot(g, p.seat) + esc(p.pos) + '</button>'; }).join('') + '</div>';
        h += '<p class="muted small">' + esc(tp.pos) + '&rsquo;s board: ' + foundCells(g, tp.seat) + ' of ' + total + ' gear squares found.</p>' +
          board(function (c) { return pitchCell(marks[c], mine && !marks[c] && (sbOn ? run.indexOf(c) >= 0 : ui.cell === c)); }, mine ? 'gd-cell' : '', tp.pos + "'s board", null, size) + legend();
        if (mine && me && !me.softball) {
          h += '<div class="row gd-sbrow"><button type="button" class="btn ghost small' + (sbOn ? ' on' : '') + '" data-action="gd-sb" aria-pressed="' + !!sbOn + '">' + (sbOn ? 'Softball is on' : 'Use my softball') + '</button>' +
            (sbOn ? '<button type="button" class="btn ghost small" data-action="gd-sbdir">' + (ui.sbDown ? 'Going down &#8595;' : 'Going across &#8594;') + '</button>' : '') + '</div>' +
            '<p class="hint">' + (sbOn ? 'Tap a square to start the run. The softball pitches ' + spec(size).softball + ' squares in a row at once, in place of your normal pitch. Once per game.' : 'You have one softball this game: ' + spec(size).softball + ' squares in a row in one turn.') + '</p>';
        } else if (mine && me && me.softball) h += '<p class="hint">Your softball is used.</p>';
        var canGo = mine && !ui.busy && (sbOn ? fresh.length > 0 : ui.cell != null), left = mine && ui.clockEnd ? clockSecs() : null;
        var seatCol = mine ? g.you : g.turn;
        var label = mine ? (sbOn ? (fresh.length ? 'Throw softball at ' + esc(cellName(run[0], size)) + '&ndash;' + esc(cellName(run[run.length - 1], size)) : 'Tap a square for the softball') : (ui.cell != null ? 'Pitch at ' + esc(cellName(ui.cell, size)) : 'Tap a square to pitch')) : 'Waiting on ' + esc(posAt(g, g.turn));
        h += '<button class="btn block gd-go ' + (mine ? 'mine' : 'wait') + (left != null && left <= FLASH_AT ? ' flash' : '') + '" style="--pc:' + hexOf(colorOf(g, seatCol)) + '" data-gd="pitchbtn" data-action="gd-pitch"' + (mine ? (canGo ? '' : ' aria-disabled="true"') : ' disabled') + '><span class="gd-gol">' + (ui.busy && mine ? spin('Pitching&hellip;') : label) + '</span>' + (left != null ? '<span class="gd-clk" aria-hidden="true">' + left + '</span>' : '') + '</button>';
        if (mine && ui.clockEnd) h += '<p class="hint" role="status">You have 20 seconds. If the clock runs out, your turn is skipped.</p>';
        h += '</section>';
      } else if (me && me.out) h += '<section class="card"><p class="muted">You are out. You can keep watching until the game ends.</p></section>';
      var gear = gearAt(me && me.board), mm = marksFor(g, g.you);
      h += '<section class="card" data-gd="gear"><h3>Your gear</h3><p class="muted small">' + foundCells(g, g.you) + ' of ' + total + ' squares found by others.</p>' +
        board(function (c) { return ownCell(gear, mm[c], c); }, '', 'Your gear with pitches', me && me.board, size) + '</section>';
      var recent = g.pitches.slice(-6).reverse();
      if (recent.length) h += '<section class="card"><h3>Latest pitches</h3><ul class="gd-list">' + recent.map(function (p) {
        return '<li>' + dot(g, p.from) + esc(posAt(g, p.from)) + (p.from === g.you ? ' (you)' : '') + ' &rarr; ' + esc(posAt(g, p.to)) + (p.to === g.you ? ' (you)' : '') + ' &middot; ' + esc(cellName(p.cell, size)) + ' &middot; <b>' + (p.hit ? 'Strike' : 'Ball') + '</b>' + (p.sb ? ' &middot; softball' : '') + (p.sunk ? ' &middot; ' + esc(pieceByKey(p.sunk).n) + ' found' : '') + '</li>';
      }).join('') + '</ul></section>';
      return h;
    }
    function doneView(g) {
      var win_ = g.winner === g.you, counts = {};
      g.pitches.forEach(function (p) { counts[p.from] = (counts[p.from] || 0) + 1; });
      var h = '<section class="card gd-won' + (win_ ? ' mine' : '') + '"><h3>' + (win_ ? '&#127942; You won!' : dot(g, g.winner) + esc(posAt(g, g.winner)) + ' won. You lost this one.') + '</h3><p class="muted small">All the hidden gear is shown below. Pitches thrown: ' + g.players.map(function (p) { return esc(p.pos) + ' ' + (counts[p.seat] || 0); }).join(', ') + '.</p>' +
        '<div class="row"><button class="btn" data-action="gd-rematch"' + (ui.busy || mode() !== 'on' ? ' disabled' : '') + '>Rematch</button><button class="btn ghost" data-action="gd-remove" data-code="' + esc(g.code) + '">Remove from my games</button></div>' +
        (mode() !== 'on' ? '<p class="hint">New games are paused right now, so a rematch is not available.</p>' : '<p class="hint">A rematch keeps the same positions. Everyone hides their gear again.</p>') + '</section>';
      g.players.forEach(function (p) {
        var gear = gearAt(p.board), mm = marksFor(g, p.seat);
        h += '<section class="card' + (p.seat === g.winner ? ' gd-wincard' : '') + '"><h3>' + dot(g, p.seat) + esc(p.pos) + (p.seat === g.you ? ' (you)' : '') + (p.seat === g.winner ? ' <span class="gd-tag">&#127942; Winner</span>' : '') + '</h3>' + board(function (c) { return ownCell(gear, mm[c], c); }, '', p.pos + "'s gear", p.board, g.size) + '</section>';
      });
      return h;
    }
    /* ----- confetti when a game is won: falls from the top of the screen on every player's phone, once per game, never with reduced motion ----- */
    function confetti() {
      var d = win.document; if (!d || !d.body) return;
      try { if (win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) { /* ignore */ }
      var old = d.getElementById('gd-confetti'); if (old && old.parentNode) old.parentNode.removeChild(old);
      var box = d.createElement('div'); box.id = 'gd-confetti'; box.className = 'gd-confetti'; box.setAttribute('aria-hidden', 'true');
      var cols = TEAM_COLORS.map(hexOf), html = '';
      for (var i = 0; i < 64; i++) {
        var sz = 7 + Math.random() * 8;
        html += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;width:' + sz.toFixed(1) + 'px;height:' + (sz * 0.6).toFixed(1) + 'px;background:' + cols[i % cols.length] + ';animation-delay:' + (Math.random() * 1.2).toFixed(2) + 's;animation-duration:' + (2.6 + Math.random() * 1.8).toFixed(2) + 's;--dx:' + Math.floor(Math.random() * 90 - 45) + 'px;--r:' + Math.floor(Math.random() * 360) + 'deg"></i>';
      }
      box.innerHTML = html; d.body.appendChild(box);
      setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 5800);
    }
    function maybeConfetti(code) {
      var e = findStore(code); if (!e || e.cf) return;
      writeStore(cleanStore(readStore().map(function (x) { return x.c === code ? { c: x.c, t: x.t, cf: true, s: x.s } : x; })));
      setTimeout(confetti, 60);
    }
    function gameView(code) {
      var h = back('geardown', 'GearDown');
      if (!findStore(code)) {
        return h + '<section class="card"><h3>This game is not on this device</h3><p class="muted">A game belongs to the browser it was started in. If you were invited, open the invite link again and tap Join.</p><a class="btn ghost" href="#geardown">Back to GearDown</a></section>';
      }
      if (ui.code !== code) resetGameUi(code);
      if (!ui.game && ui.gone) return h + errBox() + '<section class="card"><button class="btn ghost" data-action="gd-remove" data-code="' + esc(code) + '">Remove from my games</button></section>';
      if (!ui.game) {
        if (!ui.loading && !ui.err) loadGame(code).then(function () { if (inGameRoute() === code) rerender(); });
        return h + errBox() + '<section class="card"><p class="muted">Loading your game&hellip;</p></section>';
      }
      var g = ui.game;
      h += errBox() + noteBox() + statusCard(g) + colorCard(g);
      if (g.status === 'open') h += openView(g);
      else if (g.status === 'placing') h += placingView(g);
      else if (g.status === 'playing') h += playView(g);
      else { h += doneView(g); maybeConfetti(code); }
      if (g.status !== 'done') h += '<p class="hint gd-foot">Games stay for 7 days after the last move. <button class="link" data-action="gd-remove" data-code="' + esc(g.code) + '">Remove this game from my list</button></p>';
      return h + A.footer();
    }
    function gameRows() {
      var list = readStore(); if (!list.length) return '<p class="muted small">No games on this device yet.</p>';
      return '<ul class="gd-games">' + list.map(function (g) {
        var s = g.s;
        return '<li><a class="gd-gl" href="#geardown/g/' + esc(g.c) + '"><span><b>' + esc(s ? s.h : 'Open game') + '</b><span class="muted small"> ' + esc(s && s.pos ? 'You: ' + s.pos : '') + ' &middot; ' + esc(g.c) + '</span></span><span class="door-go" aria-hidden="true">&rsaquo;</span></a>' +
          '<button type="button" class="gd-rm" data-action="gd-remove" data-code="' + esc(g.c) + '" aria-label="Remove game ' + esc(g.c) + ' from my games">Remove</button></li>';
      }).join('') + '</ul><div class="row"><button type="button" class="btn ghost small" data-action="gd-remove-all">Remove all games</button></div>';
    }
    /* ----- the GearDown tour: an example game, never saved or sent ----- */
    var TKEY = 'plate450.gd.tour';
    function tourState() { try { var v = localStorage.getItem(TKEY); return v === 'done' || v === 'skipped' || v === 'started' ? v : ''; } catch (e) { return ''; } }
    function demoGame(kind) {
      var mine = [{ k: 'bat', cells: [6, 7, 8] }, { k: 'glove', cells: [3, 9] }, { k: 'helmet', cells: [28, 29] }];
      var g = { code: 'EXAMPLE', size: SIZE, clockOn: false, clockLeft: null, status: 'playing', ver: 1, seats: 2, turn: 0, winner: null, turnSince: new Date(Date.now() - 3600000).toISOString(), createdAt: null, you: 0,
        players: [{ seat: 0, pos: 'Catcher', ready: true, out: false, skips: 0, color: 'gold', softball: false, board: mine }, { seat: 1, pos: 'Shortstop', ready: true, out: false, skips: 0, color: 'blue', softball: false, board: null }],
        pitches: [{ n: 1, from: 0, to: 1, cell: 14, hit: false, sunk: null }, { n: 2, from: 1, to: 0, cell: 20, hit: false, sunk: null }, { n: 3, from: 0, to: 1, cell: 15, hit: true, sunk: null }, { n: 4, from: 1, to: 0, cell: 7, hit: true, sunk: null }, { n: 5, from: 0, to: 1, cell: 16, hit: true, sunk: 'glove' }] };
      if (kind === 'done') { g.status = 'done'; g.turn = null; g.winner = 0; g.turnSince = null; g.players[1].out = true; }
      return g;
    }
    function demoView(kind) {
      var h = '<p class="notice" role="status">This is an example game. Nothing is started or sent.</p>', g = demoGame(kind);
      if (kind === 'hide') {
        var gear = gearAt(g.players[0].board);
        var pal = spec(SIZE).pieces.map(function (p) { return '<span class="gd-piece placed"><img class="gd-picon" src="img/gd-' + p.k + '-h.webp" alt="" draggable="false"> ' + esc(p.n) + ' (' + p.len + ') &#10003;</span>'; }).join('');
        return h + '<section class="card" data-gd="hide"><h3>Hide your gear</h3><p class="muted small">Pick a piece, then tap the board where its first square goes. Nobody sees your board until the game ends.</p><div class="gd-pal">' + pal + '</div>' +
          board(function (c) { return ownCell(gear, null, c); }, '', 'Your board', g.players[0].board) + '</section>' + A.footer();
      }
      var save = { t: ui.target, c: ui.cell, b: ui.busy };
      ui.target = 1; ui.cell = kind === 'pitch' ? 21 : null; ui.busy = false;
      try { h += statusCard(g) + (kind === 'done' ? '' : playView(g)); } finally { ui.target = save.t; ui.cell = save.c; ui.busy = save.b; }
      return h + A.footer();
    }
    /* Artwork (AI-generated by the founders; see counsel notes). Set ART to false to drop it everywhere. */
    var ART = true;
    function artHero() { return ART ? '<img class="gd-art" src="img/geardown-board.webp" width="720" height="720" alt="A 6 by 6 game board with a bat, glove and helmet hidden among strike and ball marks" decoding="async">' : ''; }
    function howToPlay() {
      return '<section class="card"><details class="gd-how"><summary>How to play</summary><ol class="steps"><li>The host starts a game and shares the code, link or QR once.</li>' +
        '<li>Everyone hides their gear: a Bat (3 squares), a Glove (2) and a Helmet (2) on the 6x6 board, or just a Glove and a Helmet on the 4x4 board for two players.</li>' +
        '<li>On your turn, pick a friend and a square, then pitch. You see Strike or Ball at once.</li><li>One pitch per turn, even after a strike.</li>' +
        '<li>Your Pitch button turns your color on your turn and shows a 20-second clock. If it runs out, your turn is skipped.</li>' +
        '<li>Once per game, throw your softball: 4 squares in a row on 6x6 (2 on 4x4) in place of a normal pitch.</li>' +
        '<li>When all of someone&rsquo;s gear is found, they are out. The last player left wins.</li><li>If a turn waits 2 days, it is skipped. Three skips and that player forfeits.</li></ol>' +
        '<button type="button" class="btn ghost small" data-action="tour-gd">Watch the tour</button></details></section>';
    }
    function spin(text) { return '<span class="gd-spin" aria-hidden="true"></span><span role="status">' + text + '</span>'; }
    function hubView() {
      var v = visible(), h = back('matchup', 'Match Up');
      if (!v.entry) {
        if (flagLoading()) return h + '<section class="card"><p class="muted">Checking GearDown&hellip;</p></section>' + A.footer();
        return h + '<section class="card empty"><div class="big" aria-hidden="true">&#9918;</div><h3>GearDown is not available right now</h3><p class="muted">Match Up still works. Check back soon.</p><a class="btn" href="#matchup">Back to Match Up</a></section>' + A.footer();
      }
      h += '<section class="card hero">' + artHero() + '<p class="eyebrow">GearDown</p><h2>Find gear. Throw strikes.</h2>' +
        '<p class="muted">A hidden-gear game for 2 to 4 friends. Hide a Bat, a Glove and a Helmet on a 6x6 board (or a quick 4x4 for two), then take turns pitching at your friends&rsquo; boards. Find all their gear to win.</p>' +
        '<p class="muted small">Everyone is shown only as a baseball or softball position, like Catcher or Shortstop. No chat, no names, no photos. It never touches your stats.</p></section>';
      h += errBox() + noteBox();
      if (!tourState()) h += '<section class="card gd-tourask"><h3>New to GearDown?</h3><p class="muted small">Take a one-minute tour of how a game works. It uses an example, so nothing is started or sent.</p><div class="row"><button class="btn" data-action="tour-gd">Take the tour</button><button class="btn ghost" data-action="gd-tour-no">Not now</button></div></section>';
      h += howToPlay();
      var active = activeGames(readStore()).length, full = active >= MAX_ACTIVE;
      if (v.newGames) {
        var join = ui.hubTab === 'join', sz = ui.size === 4 ? 4 : 6;
        h += '<section class="card" data-gd="startjoin"><div class="gd-seg" role="tablist" aria-label="Start or join a game">' +
          '<button type="button" role="tab" class="gd-segb' + (!join ? ' on' : '') + '" aria-selected="' + !join + '" data-action="gd-tab" data-tab="start">Start a game</button>' +
          '<button type="button" role="tab" class="gd-segb' + (join ? ' on' : '') + '" aria-selected="' + join + '" data-action="gd-tab" data-tab="join">Join a game</button></div>';
        if (!join) {
          h += '<p class="muted small">' + esc(NOTE_INVITE) + '</p><form data-form="gd-new" novalidate><fieldset class="gd-count"><legend class="muted small">Board</legend>' +
            [6, 4].map(function (n) { return '<button type="button" class="gd-pill' + (sz === n ? ' on' : '') + '" data-action="gd-size" data-size="' + n + '" aria-pressed="' + (sz === n) + '">' + n + 'x' + n + (n === 4 ? ' &middot; 2 players' : '') + '</button>'; }).join('') + '</fieldset>' +
            (sz === 6 ? '<fieldset class="gd-count"><legend class="muted small">How many players, including you?</legend>' +
              [2, 3, 4].map(function (n) { return '<label class="gd-radio"><input type="radio" name="players" value="' + n + '"' + (ui.players === n ? ' checked' : '') + '> <span>' + n + '</span></label>'; }).join('') + '</fieldset>'
              : '<input type="hidden" name="players" value="2"><p class="muted small">The 4x4 board is for 2 players. Hide a Glove and a Helmet. Games are quick.</p>') +
            '<label class="check gd-clockopt"><input type="checkbox" name="clock"' + (ui.clock ? ' checked' : '') + '> <span>20-second turn clock</span></label>' +
            '<p class="hint">With the clock on, a player who has the game open has 20 seconds to pitch before the turn is skipped. Turn it off for younger players.</p>' +
            '<div id="gd-ts"></div><button class="btn block" type="submit"' + (ui.busy || full ? ' disabled' : '') + (ui.busy ? ' aria-busy="true"' : '') + '>' + (ui.busy ? spin('Starting your game&hellip;') : 'Start a game') + '</button>' +
            (full ? '<p class="hint">You already have ' + MAX_ACTIVE + ' games going, the most one device can have. Finish or remove one first.</p>' : '') + '</form>';
        } else {
          h += '<form data-form="gd-code" novalidate><div class="field"><label for="gd-join">Game code</label><input type="text" id="gd-join" name="code" maxlength="12" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABC234" class="gd-codein"></div><button class="btn block" type="submit"' + (ui.busy ? ' disabled' : '') + (ui.busy ? ' aria-busy="true"' : '') + '>' + (ui.busy ? spin('Joining&hellip;') : 'Join') + '</button></form>';
        }
        h += '</section>';
      }
      h += '<section class="card"><h3>My games</h3>' + gameRows() + '<p class="hint">A game belongs to the browser it was started in, up to ' + MAX_ACTIVE + ' at a time. Clearing your browser data or switching phones leaves a game behind. A game with no move for 7 days is deleted.</p></section>';
      return h + A.footer();
    }
    function joinView(code) {
      var h = back('geardown', 'GearDown');
      if (!findStore(code) && flagLoading()) return h + '<section class="card"><p class="muted">Opening your invite&hellip;</p></section>' + A.footer();
      if (!visible().newGames && !findStore(code)) return h + '<section class="card empty"><h3>GearDown is not available right now</h3><p class="muted">New games are paused. Check back soon.</p><a class="btn" href="#matchup">Back to Match Up</a></section>';
      if (findStore(code)) {
        setTimeout(function () { if ((win.location.hash || '').indexOf('#geardown/join/') === 0 && findStore(code)) win.location.hash = 'geardown/g/' + code; }, 0);
        return h + '<section class="card"><h3>You are already in this game</h3><a class="btn" href="#geardown/g/' + esc(code) + '">Open the game</a></section>';
      }
      // An invite link or QR code takes the friend straight into the game: they join as soon as it opens.
      if (ui.joining !== code && !ui.busy && activeGames(readStore()).length < MAX_ACTIVE) {
        ui.joining = code;
        setTimeout(function () { if (!findStore(code) && (win.location.hash || '').indexOf('#geardown/join/') === 0) joinCode(code); }, 0);
      }
      return h + errBox() + '<section class="card hero"><p class="eyebrow">GearDown</p><h2>You have been invited to a game</h2><p class="muted">Game <b>' + esc(code) + '</b>. You will be given a baseball or softball position, like Catcher. Nobody sees a name.</p><p class="muted small">' + esc(NOTE_INVITE) + '</p>' +
        (ui.busy ? '<p class="muted" role="status">' + spin('Joining&hellip;') + '</p>' : '<button class="btn block" data-action="gd-join" data-code="' + esc(code) + '">Join the game</button>') + '</section>' + A.footer();
    }
    A.ext.views.geardown = function (p, sub) {
      sub = sub || []; var s = sub[0] || '';
      if (s === 'tour') return A.ext.gdTour && A.ext.gdTour.on ? demoView(A.ext.gdTour.demo) : hubView();
      if (s === 'g') { var c = cleanCode(sub[1]); return c ? gameView(c) : hubView(); }
      if (s === 'join') { var j = cleanCode(sub[1]); return j ? joinView(j) : hubView(); }
      return hubView();
    };

    /* ----- entry points on other screens ----- */
    function gearRow() {
      var v = visible(); if (!v.entry) return '';
      return '<a class="card door" href="#geardown">' + (ART ? '<img class="door-img" src="img/geardown-board-sm.webp" width="144" height="144" alt="" aria-hidden="true">' : '<span class="door-ico" aria-hidden="true">&#9918;</span>') + '<span class="door-txt"><b>GearDown</b><span class="muted small">Find gear. Throw strikes.</span></span><span class="door-go" aria-hidden="true">&rsaquo;</span></a>';
    }
    A.ext.gearRow = gearRow;
    A.ext.gearOn = function () { return mode() === 'on'; };
    A.ext.gearHome = function () {
      if (mode() === 'off') return '';
      var act = activeGames(readStore()).filter(function (g) { return g.s; }); if (!act.length) return '';
      act.sort(function (a, b) { return (b.s.mine ? 1 : 0) - (a.s.mine ? 1 : 0) || b.s.t - a.s.t; });
      var top = act[0], more = act.length - 1;
      return '<section class="card gd-home' + (top.s.mine ? ' mine' : '') + '"><div class="row between"><div><p class="eyebrow">GearDown</p><b>' + esc(top.s.h) + '</b><br><span class="muted small">' + esc(top.s.pos ? 'You are the ' + top.s.pos : 'Your game') + (more > 0 ? ' &middot; ' + more + ' more game' + (more > 1 ? 's' : '') : '') + '</span></div>' +
        '<a class="btn small" href="' + (more > 0 ? '#geardown' : '#geardown/g/' + esc(top.c)) + '">' + (top.s.mine ? 'Play' : 'Open') + '</a></div></section>';
    };

    /* ----- actions ----- */
    function guard(fn) { return function (el, e) { if (!allowed()) return; fn(el, e); }; }
    function busy(on) { ui.busy = on; }
    function failWith(r) {
      var code = r.j && r.j.error ? r.j.error : (r.s === 0 ? 'net' : r.s === 503 ? 'off' : 'server');
      ui.err = friendlyError(code);
      if (r.j && r.j.game) applyGame(r.j.game, ui.token);       // the referee sends fresh state with a refusal
    }
    function openCreated(r, token) {
      var g = cleanGame(r.j.game); if (!g) { ui.err = friendlyError('server'); return false; }
      resetGameUi(g.code); ui.token = token; ui.game = g; putStore(g.code, token, g); return true;
    }
    F['gd-new'] = guard(function (form) {
      if (ui.busy) return;
      var pin = form.querySelector('input[name=players]:checked') || form.querySelector('input[name=players]');
      var cb = form.querySelector('input[name=clock]'); ui.clock = cb ? !!cb.checked : true;
      var size = ui.size === 4 ? 4 : 6, n = size === 4 ? 2 : (Number(pin && pin.value) || 2); ui.players = n;
      if (!visible().newGames) { ui.err = friendlyError('off'); rerender(); return; }
      if (activeGames(readStore()).length >= MAX_ACTIVE) { ui.err = 'You already have ' + MAX_ACTIVE + ' games going. Finish or remove one first.'; rerender(); return; }
      busy(true); rerender();
      tsToken().then(function (tok) {
        if (tsKey && !tok) { busy(false); ui.err = friendlyError('check'); resetTs(); rerender(); return; }
        var token = newToken();
        return call({ a: 'create', token: token, players: n, size: size, clock: ui.clock, color: prefColor() || undefined, ts: tok }).then(function (r) {
          busy(false); resetTs();
          if (r.j && r.j.ok && openCreated(r, token)) { win.location.hash = 'geardown/g/' + ui.game.code; return; }
          failWith(r); rerender();
        });
      });
    });
    function joinCode(code) {
      if (ui.busy) return; if (findStore(code)) { win.location.hash = 'geardown/g/' + code; return; }
      if (!visible().newGames) { ui.err = friendlyError('off'); rerender(); return; }
      if (activeGames(readStore()).length >= MAX_ACTIVE) { ui.err = 'You already have ' + MAX_ACTIVE + ' games going. Finish or remove one first.'; rerender(); return; }
      var token = newToken(); busy(true); rerender();
      call({ a: 'join', code: code, token: token, color: prefColor() || undefined }).then(function (r) {
        busy(false);
        if (r.j && r.j.ok && openCreated(r, token)) { win.location.hash = 'geardown/g/' + ui.game.code; return; }
        failWith(r); rerender();
      });
    }
    if (win.document) win.document.addEventListener('input', function (e) {
      var t = e.target; if (!t || t.id !== 'gd-join') return;
      var v = String(t.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (v !== t.value) { var p = t.selectionStart; t.value = v; try { t.setSelectionRange(Math.min(p, v.length), Math.min(p, v.length)); } catch (x) { /* ignore */ } }
    });
    F['gd-code'] = guard(function (form) {
      var c = cleanCode((form.querySelector('input[name=code]') || {}).value);
      if (!c) { ui.err = 'That code does not look right. It has 6 letters and numbers.'; rerender(); return; }
      joinCode(c);
    });
    X['gd-join'] = guard(function (el) { var c = cleanCode(el.dataset.code); if (c) joinCode(c); });
    function act(body, after) {
      if (ui.busy || !ui.game) return; busy(true); rerender();
      call(Object.assign({ code: ui.game.code, token: ui.token }, body)).then(function (r) {
        busy(false);
        if (r.j && r.j.ok && r.j.game) { applyGame(r.j.game, ui.token); if (after) after(r.j); }
        else failWith(r);
        rerender();
      });
    }
    X['gd-start'] = guard(function () { act({ a: 'start' }); });
    X['gd-tour-no'] = guard(function () { try { if (!tourState()) localStorage.setItem(TKEY, 'skipped'); } catch (e) { /* ignore */ } rerender(); });
    X['gd-piece'] = guard(function (el) { if (pieceByKey(el.dataset.k)) { ui.place.active = el.dataset.k; rerender(); } });
    X['gd-orient'] = guard(function () { ui.place.down = !ui.place.down; rerender(); });
    X['gd-clear'] = guard(function () { ui.place.pieces = []; ui.place.active = 'bat'; rerender(); });
    X['gd-shuffle'] = guard(function () {
      var b = randomBoard(function () { var a = new Uint32Array(1); (win.crypto || {}).getRandomValues ? win.crypto.getRandomValues(a) : (a[0] = Math.floor(Math.random() * 4294967296)); return a[0] / 4294967296; }, ui.game ? ui.game.size : 6);
      if (b) { ui.place.pieces = b; ui.place.active = ''; } rerender();
    });
    X['gd-place'] = guard(function (el) {
      var c = Number(el.dataset.cell), pl = ui.place;
      // Tapping a placed piece picks it up, ready to be moved.
      var k = pl.active;
      if (!k) { var hit = pl.pieces.filter(function (p) { return p.cells.indexOf(c) >= 0; })[0]; if (hit) { pl.active = hit.k; rerender(); } return; }
      var next = placePiece(pl.pieces, k, c, pl.down, ui.game ? ui.game.size : 6);
      if (!next) { ui.note = 'That piece does not fit there. Try another square or turn it.'; rerender(); return; }
      pl.pieces = next;
      var left = spec(ui.game ? ui.game.size : 6).pieces.filter(function (p) { return !next.some(function (x) { return x.k === p.k; }); })[0];
      pl.active = left ? left.k : ''; rerender();
    });
    X['gd-ready'] = guard(function () {
      if (!ui.game || !boardComplete(ui.place.pieces, ui.game.size)) return;
      act({ a: 'place', pieces: ui.place.pieces.map(function (p) { return { k: p.k, cells: p.cells }; }) }, function () { ui.place = { pieces: [], active: 'bat', down: false }; });
    });
    X['gd-target'] = guard(function (el) { var s = Number(el.dataset.seat); if (isInt(s, 0, 3)) { ui.target = s; ui.cell = null; rerender(); } });
    X['gd-cell'] = guard(function (el) {
      var g = ui.game; if (!g || !isMyTurn(g) || ui.busy) return;
      var c = Number(el.dataset.cell); if (!isInt(c, 0, g.size * g.size - 1)) return;
      if (ui.sb) { ui.cell = c; rerender(); return; }                      // the softball: tapping a square places the run
      if (marksFor(g, ui.target)[c]) return;
      ui.cell = ui.cell === c ? null : c; rerender();
    });
    X['gd-sb'] = guard(function () { var g = ui.game; if (!g || !isMyTurn(g)) return; ui.sb = !ui.sb; ui.cell = null; rerender(); });
    X['gd-sbdir'] = guard(function () { ui.sbDown = !ui.sbDown; rerender(); });
    X['gd-pitch'] = guard(function () {
      var g = ui.game; if (!g || !isMyTurn(g) || ui.target == null || ui.busy) return;
      var me = playerAt(g, g.you), target = ui.target, foe = posAt(g, target);
      if (ui.sb && me && !me.softball) {
        if (ui.cell == null) { ui.note = 'Tap a square to place the softball.'; rerender(); return; }
        var cells = softballCells(ui.cell, ui.sbDown, g.size), marks = marksFor(g, target);
        if (!cells.some(function (c) { return !marks[c]; })) { ui.note = 'Those squares were all pitched already. Pick another run.'; rerender(); return; }
        act({ a: 'softball', target: target, cells: cells }, function (j) {
          var r = j.result || {}; ui.cell = null; ui.sb = false;
          if (r.done) ui.note = 'Softball! ' + r.hits + ' strike' + (r.hits === 1 ? '' : 's') + ' and that was the last of the ' + foe + '’s gear. ' + (ui.game.winner === ui.game.you ? 'You win!' : '');
          else if (r.out) ui.note = 'Softball! ' + r.hits + ' strike' + (r.hits === 1 ? '' : 's') + ', and the ' + foe + '’s gear is all found, so the ' + foe + ' is out.';
          else if (r.hits) ui.note = 'Softball! ' + r.hits + ' strike' + (r.hits === 1 ? '' : 's') + ' out of ' + r.thrown + ' squares.' + (r.sunk && r.sunk.length ? ' You found the ' + foe + '’s ' + r.sunk.map(function (k) { return (pieceByKey(k) || { n: 'gear' }).n.toLowerCase(); }).join(' and ') + '.' : '');
          else ui.note = 'Softball: no hits in ' + r.thrown + ' squares. All balls.';
        });
        return;
      }
      if (ui.cell == null) { ui.note = 'Tap a square on their board first.'; rerender(); return; }
      var cell = ui.cell;
      act({ a: 'pitch', target: target, cell: cell }, function (j) {
        var r = j.result || {}, nm = cellName(cell, g.size);
        ui.cell = null;
        if (r.done) ui.note = 'Strike! That was the last of the ' + foe + '’s gear. ' + (ui.game.winner === ui.game.you ? 'You win!' : '');
        else if (r.out) ui.note = 'Strike at ' + nm + '! The ' + foe + '’s gear is all found, so the ' + foe + ' is out.';
        else if (r.hit && r.sunk) ui.note = 'Strike at ' + nm + '! You found the ' + foe + '’s ' + (pieceByKey(r.sunk) || { n: 'gear' }).n.toLowerCase() + '.';
        else if (r.hit) ui.note = 'Strike at ' + nm + '! Something is hiding there.';
        else ui.note = 'Ball at ' + nm + '. Nothing there.';
      });
    });
    X['gd-color'] = guard(function (el) {
      var g = ui.game, c = el.dataset.color; if (!g || TEAM_COLORS.indexOf(c) < 0 || ui.busy) return;
      if (colorOf(g, g.you) === c) return;
      act({ a: 'color', color: c });
    });
    X['gd-tab'] = guard(function (el) { ui.hubTab = el.dataset.tab === 'join' ? 'join' : 'start'; rerender(); });
    X['gd-size'] = guard(function (el) {
      var f = win.document.querySelector('form[data-form=gd-new]');
      if (f) { var cb = f.querySelector('input[name=clock]'); if (cb) ui.clock = !!cb.checked; var pr = f.querySelector('input[name=players]:checked'); if (pr) ui.players = Number(pr.value) || ui.players; }
      ui.size = Number(el.dataset.size) === 4 ? 4 : 6; if (ui.size === 4) ui.players = 2; rerender();
    });
    X['gd-remove-all'] = guard(function () {
      var n = readStore().length; if (!n) return;
      A.openModal('<h3>Remove ' + (n === 1 ? 'your game' : 'all ' + n + ' games') + '?</h3><p>' + (n === 1 ? 'It disappears' : 'They disappear') + ' from this device and you cannot get back in. Friends keep playing, and your turns are skipped after a while.</p><div class="actions"><button class="btn ghost" data-action="modal-close">Cancel</button><button class="btn" data-action="gd-remove-all-yes">Remove ' + (n === 1 ? 'game' : 'all') + '</button></div>');
    });
    X['gd-remove-all-yes'] = guard(function () {
      writeStore([]); stopPoll(); stopTick(); resetGameUi(''); A.closeShare(); ui.note = 'All games removed from this device.'; rerender();
    });
    X['gd-rematch'] = guard(function () { act({ a: 'rematch' }, function () { ui.place = { pieces: [], active: 'bat', down: false }; ui.note = 'Rematch! Hide your gear again.'; }); });
    X['gd-remove'] = guard(function (el) {
      var c = cleanCode(el.dataset.code); if (!c) return;
      removeStore(c); if (ui.code === c) resetGameUi(''); ui.gone = false; stopPoll(); stopTick(); win.location.hash = 'geardown';
      if ((win.location.hash || '') === '#geardown') rerender();
    });
    function flash(el, text) { var old = el.textContent; el.textContent = text; setTimeout(function () { if (el.isConnected) el.textContent = old; }, 1800); }
    X['gd-copy'] = guard(function (el) {
      var inp = win.document.getElementById('gd-link'); if (!inp) return;
      var done = function () { flash(el, 'Copied ✓'); };
      var fb = function () { inp.focus(); inp.select(); try { win.document.execCommand('copy'); done(); } catch (e) { flash(el, 'Press Ctrl/Cmd+C'); } };
      if (win.navigator.clipboard && win.navigator.clipboard.writeText) win.navigator.clipboard.writeText(inp.value).then(done, fb); else fb();
    });
    X['gd-share'] = guard(function (el) {
      var g = ui.game; if (!g) return;
      var data = { title: 'GearDown', text: 'Play GearDown with me. Find gear. Throw strikes. Code ' + g.code, url: inviteUrl(g.code) };
      if (win.navigator.share) win.navigator.share(data).catch(function () { /* cancelled */ }); else X['gd-copy'](el);
    });
    X['gd-qr'] = guard(function () {
      var g = ui.game; if (!g || !QR) return; var svg = QR.svg(inviteUrl(g.code), 280); if (!svg) return;
      A.openModal('<button type="button" class="modal-x" data-action="modal-close" aria-label="Close">×</button><h3 class="share-h">Scan to join</h3><div class="qr-box">' + svg + '</div><p class="hint">Have your friend point their phone camera here. ' + esc(NOTE_INVITE) + '</p>');
    });
    win.addEventListener('plate450:erase', function () { ls(false, GKEY, null); ls(false, FKEY, null); stopPoll(); resetGameUi(''); });

    /* ----- after every render: start or stop polling, mount the bot check, refresh Home ----- */
    var prevRender = A.ext.onRender;
    function refreshHome() {
      var act = activeGames(readStore()); if (!act.length || Date.now() - ui.homeAt < 90000 || mode() === 'off') return;
      ui.homeAt = Date.now(); var changed = false;
      Promise.all(act.map(function (g) {
        return call({ a: 'state', code: g.c, token: g.t }).then(function (r) {
          if (r.j && r.j.ok && r.j.game) { var cg = cleanGame(r.j.game); if (cg) { var old = g.s && g.s.h; putStore(cg.code, g.t, cg); if (old !== headline(cg)) changed = true; } }
          else if (r.s === 404 || r.s === 410) { removeStore(g.c); changed = true; }
        });
      })).then(function () { if (changed && (win.location.hash || '#home') === '#home') rerender(); });
    }
    A.ext.onRender = function (tab) {
      if (prevRender) prevRender(tab);
      refreshFlag();
      if (tab === 'geardown') {
        var code = inGameRoute();
        if (code) { if (ui.game && ui.game.code === code) { schedulePoll(); startTick(); } else stopTick(); } else { stopPoll(); stopTick(); }
        if (win.document.getElementById('gd-ts')) mountTs();
      } else { stopPoll(); stopTick(); }
      if (tab === 'home') refreshHome();
    };
    refreshFlag();
  }
  return {
    boot: boot, SIZE: SIZE, PIECES: PIECES, BOARDS: BOARDS, TEAM_COLORS: TEAM_COLORS, CLOCK_SECS: CLOCK_SECS, MAX_ACTIVE: MAX_ACTIVE, softballCells: softballCells, gearTotal: gearTotal, colorOf: colorOf, POSITIONS: POSITIONS, cellName: cellName, cleanCode: cleanCode, spanCells: spanCells, placePiece: placePiece, boardComplete: boardComplete,
    randomBoard: randomBoard, cleanGame: cleanGame, cleanBoard: cleanBoard, headline: headline, summarize: summarize, rainText: rainText, friendlyError: friendlyError, visibility: visibility,
    cleanFlag: cleanFlag, cleanStore: cleanStore, activeGames: activeGames, marksFor: marksFor, foundCells: foundCells, opponents: opponents, isMyTurn: isMyTurn
  };
});

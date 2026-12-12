/* Plate 450 Diary - single-page app. All data lives in this browser's localStorage. */
(function () {
  'use strict';

  const S = window.Stats;
  const Sim = window.Sim;
  const Rv = window.Review;
  const Content = window.Content;
  // Site content (scenarios, trivia, quizzes, articles, glossary, directory) comes from content/content.js.
  const PREVIEW = false;
  const CONTENT = Content.normalize(window.DD_CONTENT).content;
  Sim.setScenarios(CONTENT.scenarios);
  // Light / dark / auto. The choice is stored on this device only; "auto" follows the phone's setting.
  const THEME_KEY = 'dugoutDiary.theme';
  function themePref() { try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } }
  function themeIsLight() { const v = themePref(); return v === 'light' || (v === 'auto' && !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)); }
  function applyTheme() {
    const v = themePref(), root = document.documentElement;
    if (v === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', v);
    const light = themeIsLight(), meta = document.querySelector('meta[name=theme-color]'), b = document.getElementById('theme-btn');
    if (meta) meta.setAttribute('content', light ? '#FBF8F1' : '#1A1A18');
    if (b) {
      const cur = themePref(), nxt = cur === 'auto' ? 'Light' : cur === 'light' ? 'Dark' : 'Auto';
      b.textContent = cur === 'auto' ? '\u25D0' : cur === 'light' ? '\u2600' : '\u263E';
      b.title = 'Theme: ' + cur.charAt(0).toUpperCase() + cur.slice(1) + '. Tap for ' + nxt;
      b.setAttribute('aria-label', 'Theme: ' + cur + '. Tap to switch to ' + nxt.toLowerCase());
    }
  }
  function setTheme(v) { try { if (v === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, v); } catch (e) { /* private mode: applies until reload */ } applyTheme(); }
  try { window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme); } catch (e) { /* older browsers */ }
  applyTheme();
  const ext = { views: {}, actions: {}, forms: {}, banner: null, homeCard: null, gearRow: null, gearOn: null, gearHome: null, onSave: null, aboutCard: null, onRender: null, onGameSaved: null, signedIn: () => false, cloudReady: () => false };
  const KEY = 'dugoutDiary.v1';
  const VERSION = '0.1.0';
  const LEVELS = ['Tee Ball', 'Coach Pitch', 'Minors', 'Majors', 'Intermediate (50/70)', 'Juniors', 'Seniors', 'Travel / Club', 'Middle School', 'High School', 'College', 'Other'];
  const POSITIONS = ['', 'P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
  /* Team colors for the player card: accent, then the two background shades used on the share image. */
  const COLORS = {
    gold: { name: 'Gold', acc: '#EF9F27', b1: '#2C2C2A', b2: '#1A1A18' },
    red: { name: 'Red', acc: '#EF6A5E', b1: '#3A1D1B', b2: '#1F0E0D' },
    blue: { name: 'Blue', acc: '#62AEF5', b1: '#172B47', b2: '#0C1829' },
    green: { name: 'Green', acc: '#6CC574', b1: '#17341F', b2: '#0D1D12' },
    purple: { name: 'Purple', acc: '#B994F5', b1: '#2B1E47', b2: '#190F29' },
    teal: { name: 'Teal', acc: '#46C9BD', b1: '#12393A', b2: '#0A2425' },
    silver: { name: 'Silver', acc: '#D8D8D4', b1: '#2E2E33', b2: '#18181B' }
  };
  const FAV_POS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH', 'IF', 'OF'];
  const IDOL_LEAGUES = ['MLB', 'AUSL'];
  function cleanJersey(v) { v = String(v == null ? '' : v).trim(); return /^\d{1,2}$/.test(v) ? String(Number(v)) : ''; }
  function cleanIdol(o) {
    if (!o || typeof o !== 'object') return null;
    const n = String(o.n == null ? '' : o.n).replace(/[^A-Za-z0-9 .'\-\u00C0-\u024F]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (n.length < 2) return null;
    return { n: n, lg: IDOL_LEAGUES.indexOf(o.lg) >= 0 ? o.lg : 'MLB', src: o.src === 'list' ? 'list' : 'typed' };
  }
  const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
  const TABS = ['home', 'log', 'career', 'goals', 'iq', 'about'];  // the Learn tab and Studio are extension views (see ext)

  const BAT_FIELDS = [['ab', 'At bats'], ['h', 'Hits'], ['d', 'Doubles'], ['t', 'Triples'], ['hr', 'Home runs'], ['rbi', 'RBI'], ['r', 'Runs'], ['bb', 'Walks'], ['k', 'Strikeouts'], ['hbp', 'Hit by pitch'], ['sf', 'Sac flies'], ['sb', 'Stolen bases']];
  const PIT_FIELDS = [['h', 'Hits allowed'], ['r', 'Runs allowed'], ['er', 'Earned runs'], ['bb', 'Walks'], ['k', 'Strikeouts']];
  const FLD_FIELDS = [['po', 'Putouts'], ['a', 'Assists'], ['e', 'Errors']];
  const CATCHER_FIELDS = [['cs', 'Caught stealing'], ['ci', 'Catcher\u2019s interference']];

  const $ = (sel) => document.querySelector(sel);
  const main = $('#main');

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function str(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max); }
  function cleanId(v) { v = String(v || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32); return v || uid('x'); }
  const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const TERMS_V = 8;
  /* What changed in each version, shown on the "Terms updated" screen. Bump TERMS_V only for a meaningful change: every bump
     makes every existing user (and every account holder) read and agree again. Typo fixes and wording clean-ups do not need a bump. */
  const TERMS_CHANGES = {
    7: ['New: a plain-English definition of what we mean by tracking (and what we do measure).',
        'New: for optional parent accounts, we say we count totals such as how many accounts logged a game recently.',
        'Clearer: anonymous totals may be shared only in aggregate, never in a way that identifies anyone.',
        'New: we record the version and date of the Terms each parent or guardian agrees to, and we ask you to agree again when they change.'],
    8: ['New: a short statement about artificial intelligence. There is none in the diary today, and we would ask you to agree again before adding any.',
        'New: if you come through a league’s link or QR code and then create a parent account, we note that league’s name on the account, only to count which leagues the diary reaches.',
        'New: you can save a spreadsheet (CSV) of a player’s games from About, as well as the full backup file.',
        'New: an optional game called GearDown for 2 to 4 invited friends, when it is turned on. Players are shown only as baseball or softball positions, such as Catcher. There is no chat, no account and no stats involved. We describe the game data we hold and when it is deleted.',
        'New: the app checks with us, at most once an hour, whether optional features are turned on, so we can switch one off quickly.',
        'Clearer: the privacy summary now names what can leave your device: anonymous counts, and game moves if you play GearDown.',
        'Clearer: the About page now explains what we mean by tracking.'],
  };
  const CONTACT_EMAIL = 'contact@plate450.com';   // shown as "Contact Us" in the footer and on the Terms & Privacy page
  const hasCrypto = !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues);
  function randBytes(n) { const a = new Uint8Array(n); if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a); else for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256); return a; }
  function randChars(n) { let o = ''; randBytes(n).forEach((b) => { o += B32[b % 32]; }); return o; }
  function normCode(v) { return String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V'); }
  function cleanPid(v) { v = normCode(v); return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(v) ? v : ''; }
  function fmtPid(pid) { return pid ? pid.slice(0, 4) + '-' + pid.slice(4) : ''; }
  function hexOnly(v, n) { v = String(v || '').toLowerCase(); return v.length === n && /^[0-9a-f]+$/.test(v) ? v : ''; }
  function toHex(buf) { return Array.from(new Uint8Array(buf)).map((b) => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
  function fromHex(h) { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function derive(secret, saltHex, it) {
    return window.crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits'])
      .then((k) => window.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: it }, k, 256)).then(toHex);
  }
  function cleanLock(l) {
    if (!l || typeof l !== 'object') return null;
    const s = hexOnly(l.s, 32), h = hexOnly(l.h, 64), rs = hexOnly(l.rs, 32), rh = hexOnly(l.rh, 64);
    if (!s || !h || !rs || !rh) return null;
    return { s: s, h: h, rs: rs, rh: rh, it: Math.max(10000, Math.min(500000, Math.floor(Number(l.it)) || 120000)), fails: Math.max(0, Math.min(99, Math.floor(Number(l.fails)) || 0)), until: Math.max(0, Math.min(Date.now() + 900000, Number(l.until) || 0)) };
  }
  function makeLock(pin) {
    const it = 120000, salt = toHex(randBytes(16)), rsalt = toHex(randBytes(16)), rec = randChars(12);
    return Promise.all([derive(pin, salt, it), derive(rec, rsalt, it)]).then((r) => ({ lock: { s: salt, h: r[0], rs: rsalt, rh: r[1], it: it, fails: 0, until: 0 }, recovery: rec }));
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function defaultSeason() {
    const d = new Date(), m = d.getMonth();
    const name = m <= 1 || m === 11 ? 'Winter' : m <= 5 ? 'Spring' : m <= 7 ? 'Summer' : 'Fall';
    return name + ' ' + d.getFullYear();
  }
  function blank(keys) { const o = {}; keys.forEach((k) => { o[k] = 0; }); return o; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  /* ---------- storage ---------- */
  let memoryOnly = false;

  function emptyDb() { return { v: 1, active: null, players: [], terms: null, cons: null, bk: '', bkN: 0, snooze: '', nz: { n: 0, at: '', g: 0 } }; }

  // CS and CI only exist for a catcher; clear them for any other position.
  function catcherOnly(f, pos) { if (pos !== 'C') { f.cs = 0; f.ci = 0; } return f; }
  function cleanFi(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, 12).map((r) => {
      if (!r || typeof r !== 'object') return null;
      const pos = POSITIONS.indexOf(r.pos) > 0 ? r.pos : '';
      if (!pos) return null;
      return { i: Math.max(1, S.int(r.i, 12)), pos: pos, po: S.int(r.po, 99), a: S.int(r.a, 99), e: S.int(r.e, 99), cs: pos === 'C' ? S.int(r.cs, 99) : 0, ci: pos === 'C' ? S.int(r.ci, 99) : 0 };
    }).filter(Boolean);
  }
  function cleanGame(g) {
    if (!g || typeof g !== 'object') return null;
    const date = String(g.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const fi = cleanFi(g.fi);
    const fld = fi.length
      ? S.cleanGameSection({ po: fi.reduce((n, r) => n + r.po, 0), a: fi.reduce((n, r) => n + r.a, 0), e: fi.reduce((n, r) => n + r.e, 0), cs: fi.reduce((n, r) => n + r.cs, 0), ci: fi.reduce((n, r) => n + r.ci, 0) }, S.FLD_KEYS)
      : catcherOnly(S.cleanGameSection(g.fld, S.FLD_KEYS), g.pos);
    const us = Rv.cleanScore(g.us), them = Rv.cleanScore(g.them), scored = us !== null && them !== null;
    return {
      id: cleanId(g.id),
      created: Number(g.created) || 0,
      date: date,
      season: str(g.season, 30) || 'Season',
      team: str(g.team, 40),
      level: LEVELS.indexOf(g.level) >= 0 ? g.level : '',
      jersey: cleanJersey(g.jersey),
      opp: str(g.opp, 40),
      result: scored ? Rv.resultOf(us, them) : (['W', 'L', 'T'].indexOf(g.result) >= 0 ? g.result : ''),
      us: scored ? us : null, them: scored ? them : null,
      rv: Rv.clean(g.rv),
      pos: fi.length ? '' : (POSITIONS.indexOf(g.pos) >= 0 ? g.pos : ''),
      fi: fi,
      bat: S.cleanGameSection(g.bat, S.BAT_KEYS),
      pit: S.cleanGameSection(g.pit, S.PIT_KEYS),
      fld: fld
    };
  }
  function cleanGoal(x) {
    if (!x || typeof x !== 'object') return null;
    const m = S.metricById(x.metric), t = Number(x.target);
    if (!m || !isFinite(t) || t <= 0) return null;
    return { id: cleanId(x.id), metric: m.id, target: Math.min(t, 9999), scope: str(x.scope, 30) || 'career', created: Number(x.created) || Date.now() };
  }
  function emptyIq() { return { r: {}, qz: {}, xp: 0, best: 0, ms: 0, dy: { l: '', s: 0, b: 0 } }; }
  function cleanIq(o) {
    const out = emptyIq();
    if (!o || typeof o !== 'object') return out;
    const r = o.r && typeof o.r === 'object' ? o.r : {};
    Object.keys(r).slice(0, 1000).forEach((id) => {
      if (!/^[a-z]{2,4}\d{1,3}$/.test(id) || !Array.isArray(r[id])) return;
      const a = S.int(r[id][0], 9999), c = Math.min(a, S.int(r[id][1], 9999));
      if (a < 1) return;
      out.r[id] = [a, c, r[id][2] && c >= 1 ? 1 : 0];
    });
    const qz = o.qz && typeof o.qz === 'object' ? o.qz : {};
    Object.keys(qz).slice(0, 200).forEach((id) => {
      if (!/^[a-z0-9_-]{1,40}$/i.test(id) || !Array.isArray(qz[id])) return;
      const tot = S.int(qz[id][1], 99), best = Math.min(tot, S.int(qz[id][0], 99));
      if (tot >= 1) out.qz[id] = [best, tot];
    });
    out.xp = S.int(o.xp, 999999); out.best = S.int(o.best, 99);
    const dy = o.dy && typeof o.dy === 'object' ? o.dy : {};
    out.ms = o.ms ? 1 : 0;
    out.dy = { l: /^\d{4}-\d{2}-\d{2}$/.test(String(dy.l || '')) ? String(dy.l) : '', s: S.int(dy.s, 9999), b: S.int(dy.b, 9999) };
    out.dy.b = Math.max(out.dy.b, out.dy.s);
    return out;
  }
  function cleanPlayer(p) {
    if (!p || typeof p !== 'object') return null;
    const name = str(p.name, 40);
    if (!name) return null;
    let zip = String(p.zip || '').replace(/\D/g, '').slice(0, 5);
    if (zip.length !== 5) zip = '';
    const seen = {};
    const games = (Array.isArray(p.games) ? p.games : []).slice(0, 3000).map(cleanGame).filter(Boolean).map((g) => {
      if (seen[g.id]) g.id = uid('g');
      seen[g.id] = 1;
      return g;
    });
    const goals = (Array.isArray(p.goals) ? p.goals : []).slice(0, 60).map(cleanGoal).filter(Boolean);
    const last = p.last && typeof p.last === 'object' ? p.last : {};
    return {
      id: cleanId(p.id), pid: cleanPid(p.pid) || randChars(8), lock: cleanLock(p.lock), name: name, city: str(p.city, 40),
      state: STATES.indexOf(p.state) >= 0 ? p.state : '', zip: zip,
      innings: Number(p.innings) === 7 ? 7 : 6, iq: cleanIq(p.iq),
      created: Number(p.created) || Date.now(),
      last: { season: str(last.season, 30), team: str(last.team, 40), level: LEVELS.indexOf(last.level) >= 0 ? last.level : '', jersey: cleanJersey(last.jersey) },
      games: games, goals: goals, plan: Rv.note(p.plan),
      jersey: cleanJersey(p.jersey), fav: FAV_POS.indexOf(p.fav) >= 0 ? p.fav : '', color: Object.prototype.hasOwnProperty.call(COLORS, p.color) ? p.color : '', idol: cleanIdol(p.idol)
    };
  }
  function sanitizeDb(o) {
    const out = emptyDb();
    if (!o || typeof o !== 'object') return out;
    const ids = {}, pids = {};
    (Array.isArray(o.players) ? o.players : []).slice(0, 12).forEach((p) => {
      const c = cleanPlayer(p);
      if (!c) return;
      if (ids[c.id]) c.id = uid('p');
      ids[c.id] = 1;
      while (pids[c.pid]) c.pid = randChars(8);
      pids[c.pid] = 1;
      out.players.push(c);
    });
    const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
    out.bk = isDay(o.bk) ? String(o.bk) : ''; out.bkN = S.int(o.bkN, 100000); out.snooze = isDay(o.snooze) ? String(o.snooze) : '';
    { const z = o.nz || {}; out.nz = { n: S.int(z.n, 3), at: isDay(z.at) ? String(z.at) : '', g: S.int(z.g, 100000) }; }
    const t = o.terms && typeof o.terms === 'object' ? o.terms : null;
    if (t && Number(t.v) >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(String(t.at))) out.terms = { v: Math.min(99, Number(t.v)), at: String(t.at) };
    const cn = o.cons && typeof o.cons === 'object' ? o.cons : null;
    if (cn && Number(cn.v) >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(String(cn.at))) out.cons = { v: Math.min(99, Number(cn.v)), at: String(cn.at) };
    out.active = ids[o.active] ? o.active : (out.players[0] ? out.players[0].id : null);
    return out;
  }
  function load() {
    try {
      localStorage.setItem(KEY + '.t', '1');
      localStorage.removeItem(KEY + '.t');
    } catch (e) { memoryOnly = true; return emptyDb(); }
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { memoryOnly = true; }
    if (!raw) return emptyDb();
    try {
      const o = JSON.parse(raw), d = sanitizeDb(o);
      if ((Array.isArray(o.players) ? o.players : []).some((x) => x && typeof x === 'object' && !cleanPid(x.pid))) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e3) { /* ignore */ } }
      return d;
    } catch (e) {
      try { localStorage.setItem(KEY + '.corrupt', raw); } catch (e2) { /* ignore */ }
      return emptyDb();
    }
  }
  function save(quiet) {
    if (demo) return; // tour examples never touch saved data
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { memoryOnly = true; renderBanner(); }
    if (!quiet && ext.onSave) { try { ext.onSave(); } catch (e2) { /* sync problems never block saving */ } }
  }
  // Replaces the whole diary (used by online sync). quiet = do not treat it as a local edit.
  function setDb(next, quiet) {
    if (demo) { demo.pending = { next: next, quiet: quiet }; return; } // online sync that lands during the tour waits until it ends
    const d = sanitizeDb(next);
    // An acceptance is never lost or rolled back: keep whichever record is for the newer version.
    if (db.terms && (!d.terms || db.terms.v > d.terms.v)) d.terms = db.terms;
    if (db.cons && (!d.cons || db.cons.v > d.cons.v)) d.cons = db.cons;
    if (!d.players.some((x) => x.id === db.active)) d.active = d.players[0] ? d.players[0].id : null; else d.active = db.active;
    db = d; save(quiet); if (!quiet) render();
  }

  let db = load();
  // Agreeing to the Terms in one tab should count in the others, and a stale tab must never write an older agreement over a newer one.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue || demo) return;
    try {
      const o = sanitizeDb(JSON.parse(e.newValue));
      if (o.terms && (!db.terms || o.terms.v > db.terms.v)) { db.terms = o.terms; if (o.cons && (!db.cons || o.cons.v > db.cons.v)) db.cons = o.cons; render(); }
    } catch (err) { /* ignore */ }
  });
  /* ---------- tour examples ----------
     The guided tour can show a real screen filled with sample data when the visitor has none yet. While that is on, nothing is saved
     (save() returns early), online sync cannot read the sample (getDb returns the real diary) and the few extra storage keys the screens
     use are held in memory. Turning it off puts the visitor's own data back exactly as it was. */
  let demo = null, demoMem = null;
  const DEMO_KEYS = { 'plate450.friends': 1, 'plate450.matchid': 1, 'plate450.savedlistings': 1, 'plate450.dirage': 1, 'plate450.folds': 1 };
  DEMO_KEYS[KEY] = 1;
  const SP = (typeof Storage !== 'undefined' && Storage.prototype) || null, SORIG = SP ? { g: SP.getItem, s: SP.setItem, r: SP.removeItem } : null;
  function sandboxOn(seed) {
    demoMem = {}; Object.keys(seed || {}).forEach((k) => { if (DEMO_KEYS[k]) demoMem[k] = String(seed[k]); });
    if (!SP || SP.getItem.__demo) return;
    const mine = function (self, k) { let ls = null; try { ls = window.localStorage; } catch (e) { /* blocked */ } return !!(demoMem && ls && self === ls && DEMO_KEYS[k]); };
    SP.getItem = function (k) { if (mine(this, k)) return Object.prototype.hasOwnProperty.call(demoMem, k) ? demoMem[k] : null; return SORIG.g.apply(this, arguments); };
    SP.setItem = function (k, v) { if (mine(this, k)) { demoMem[k] = String(v); return; } return SORIG.s.apply(this, arguments); };
    SP.removeItem = function (k) { if (mine(this, k)) { delete demoMem[k]; return; } return SORIG.r.apply(this, arguments); };
    SP.getItem.__demo = true;
  }
  function sandboxOff() { demoMem = null; if (SP && SORIG && SP.getItem.__demo) { SP.getItem = SORIG.g; SP.setItem = SORIG.s; SP.removeItem = SORIG.r; } }
  // sample = a diary object to show instead of the real one, or null to keep the real diary and only hold the extra keys in memory.
  function demoOn(sample, seed) {
    if (!demo) demo = { real: db, pending: null }; else db = demo.real;
    sandboxOn(seed);
    if (sample) {
      const d = sanitizeDb(sample);
      d.terms = demo.real.terms; d.cons = demo.real.cons; d.bk = demo.real.bk; d.bkN = demo.real.bkN; d.snooze = demo.real.snooze; d.nz = demo.real.nz;
      db = d;
    }
    document.documentElement.classList.add('demo');
  }
  function demoOff() {
    if (!demo) { sandboxOff(); return; }
    const d = demo; demo = null; db = d.real; sandboxOff();
    document.documentElement.classList.remove('demo');
    if (d.pending) setDb(d.pending.next, d.pending.quiet);
  }
  const ui = { sim: { round: null, pid: '', lvl: 0 }, simGuest: null, unlocked: loadUnlocked(), careerTab: 'bat', careerSeason: '', chart: { bat: 'avg', pit: 'era', fld: 'fpct' }, logTab: 'bat', draft: null, flash: '', lastTab: null, restore: null, ackKey: '', print: { fmt: 'game', copies: 2, prefill: true } };

  function loadUnlocked() {
    const o = {};
    try { (JSON.parse(sessionStorage.getItem(KEY + '.u') || '[]') || []).forEach((id) => { o[String(id)] = 1; }); } catch (e) { /* ignore */ }
    return o;
  }
  function setUnlocked(id, on) {
    if (on) ui.unlocked[id] = 1; else delete ui.unlocked[id];
    try { sessionStorage.setItem(KEY + '.u', JSON.stringify(Object.keys(ui.unlocked))); } catch (e) { /* ignore */ }
  }
  function isUnlocked(p) { return !p.lock || !!ui.unlocked[p.id]; }
  function termsOk() { return !!(db.terms && db.terms.v >= TERMS_V); }
  // 'ok' = agreed to the current version; 'stale' = has a diary (or an older agreement) but has not agreed to this version; 'none' = brand new.
  function termsState() { return termsOk() ? 'ok' : (db.terms || db.players.length ? 'stale' : 'none'); }
  // Anyone who already has a diary must agree to the current Terms before going on. New visitors agree when they make their first card.
  function termsGateNeeded() { return !demo && db.players.length > 0 && !termsOk(); }
  function tryPin(p, pin) {
    const l = p.lock, now = Date.now();
    if (l.until > now) return Promise.resolve({ ok: false, wait: Math.ceil((l.until - now) / 1000), left: 0 });
    return derive(pin, l.s, l.it).then((h) => {
      if (h === l.h) { l.fails = 0; l.until = 0; save(); return { ok: true }; }
      l.fails++;
      if (l.fails >= 5) l.until = Date.now() + Math.min(900, 30 * Math.pow(2, l.fails - 5)) * 1000;
      save();
      return { ok: false, wait: l.until > Date.now() ? Math.ceil((l.until - Date.now()) / 1000) : 0, left: Math.max(0, 5 - l.fails) };
    });
  }
  function totalGames() { return db.players.reduce((n, p) => n + p.games.length, 0); }
  function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function backupDue() {
    const n = totalGames();
    if (!n) return false;
    if (!db.bk) return n >= 3;
    return (Date.now() - new Date(db.bk + 'T12:00:00').getTime()) / 86400000 >= 30 || n - db.bkN >= 10;
  }
  function backupAgo() {
    if (!db.bk) return 'never';
    const d = Math.max(0, Math.round((Date.now() - new Date(db.bk + 'T12:00:00').getTime()) / 86400000));
    return d === 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago';
  }
  function isInstalled() { try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (e) { return false; } }
  function isMobile() { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ''); }
  function askPersist() {
    try {
      if (!(navigator.storage && navigator.storage.persist) || !db.players.length || ui.persistAsked) return;
      ui.persistAsked = true;
      navigator.storage.persisted().then((was) => (was ? true : navigator.storage.persist())).then((ok) => { ui.persist = !!ok; }, () => {});
    } catch (e) { /* ignore */ }
  }
  /* The "keep your stats safe" card. It offers an online parent account first and a backup file second, shows after the 3rd saved
     game, comes back after about two weeks or 10 more games, appears at most 3 times, and never appears once an account exists. */
  function nudgeNext() { const z = db.nz || {}; return { n: Math.min(3, (z.n || 0) + 1), at: today(), g: totalGames() }; }
  function nudgeDue() {
    const n = totalGames(); if (n < 3) return false;
    const z = db.nz || { n: 0, at: '', g: 0 };
    if (z.n >= 3) return false;
    if (!z.n) return true;
    const days = z.at ? (Date.now() - new Date(z.at + 'T12:00:00').getTime()) / 86400000 : 99;
    return days >= 14 || n - z.g >= 10;
  }
  function safeCard() {
    if (!db.players.length || !totalGames() || (ext.signedIn && ext.signedIn()) || !nudgeDue()) return '';
    const n = totalGames(), online = !!(ext.cloudReady && ext.cloudReady());
    return '<section class="card safe"><h3>Keep your stats safe</h3><p class="muted">You have logged ' + plural(n, 'game') + '. Your diary lives only in this browser, so clearing browser data or switching phones would erase it. ' +
      (online ? 'A parent or guardian can save it online for free (email code, no password), or you can save a file.' : 'Save a copy now. It takes two taps.') + '</p>' +
      '<div class="row wrap">' + (online ? '<button class="btn grow" data-action="nudge-online">Save online (parent account)</button><button class="btn ghost grow" data-action="export">Save a file instead</button>' : '<button class="btn grow" data-action="export">Export backup</button>') + '</div>' +
      '<div class="row" style="margin-top:6px"><button class="link small" data-action="snooze-safe">Not now</button></div></section>';
  }
  /* Add to Home Screen: a prominent card near the top on phones, until installed or dismissed. */
  const INSTALL_KEY = 'plate450.noinstall';
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (currentTab() === 'home') render(); });
  function installCard() {
    let hidden = false; try { hidden = localStorage.getItem(INSTALL_KEY) === '1'; } catch (e) { /* ignore */ }
    if (hidden || isInstalled() || !(isMobile() || installEvt)) return '';
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    return '<section class="card install"><div class="row between"><b>📲 Add Plate 450 Diary to your Home Screen</b><button class="link small" data-action="install-hide" aria-label="Hide this">Hide</button></div>' +
      '<p class="muted">Open it like an app, even offline. Your browser is also far less likely to clear your diary.</p>' +
      (installEvt ? '<button class="btn block" data-action="install-now">Add to Home Screen</button>' :
        '<ol class="steps small"><li><div>' + (ios ? 'Tap the <b>Share</b> button in Safari.' : 'Open the browser menu (&#8942;).') + '</div></li><li><div>' + (ios ? 'Choose <b>Add to Home Screen</b>, then Add.' : 'Choose <b>Install app</b> or <b>Add to Home screen</b>.') + '</div></li></ol>') + '</section>';
  }
  function addPlayerCard() {
    const n = db.players.length;
    return '<section class="card"><div class="row between"><div><b>👥 ' + (n > 1 ? n + ' players on this device' : 'Another ballplayer in the family?') + '</b><br><span class="muted small">Each player gets their own diary, stats and badges.</span></div><button class="btn small" data-action="new-player">+ Add player</button></div></section>';
  }
  function player() { return db.players.find((p) => p.id === db.active) || null; }

  /* ---------- drafts (the log form) ---------- */
  function blankRv(i) { return { i: i, well: [], work: [], wn: '', kn: '' }; }
  function newDraft(p) {
    const last = (p && p.last) || {};
    return {
      id: null, created: 0, date: today(), season: last.season || defaultSeason(), team: last.team || '', level: last.level || '', jersey: last.jersey || (p && p.jersey) || '',
      opp: '', result: '', us: '', them: '', rv: [blankRv(0)], pos: '',
      bat: blank(S.BAT_KEYS),
      pit: { ip: '', h: 0, r: 0, er: 0, bb: 0, k: 0, pitches: 0 },
      fld: blank(S.FLD_KEYS), fldMode: 'game', fi: []
    };
  }
  function draftFromGame(g) {
    return {
      id: g.id, created: g.created, date: g.date, season: g.season, team: g.team, level: g.level, jersey: g.jersey || '', opp: g.opp, result: g.result, pos: g.pos,
      us: g.us === null || g.us === undefined ? '' : String(g.us), them: g.them === null || g.them === undefined ? '' : String(g.them),
      rv: (g.rv && g.rv.some((e) => e.i === 0) ? [] : [blankRv(0)]).concat((g.rv || []).map((e) => ({ i: e.i, well: e.well.slice(), work: e.work.slice(), wn: e.wn, kn: e.kn }))),
      bat: Object.assign({}, g.bat),
      pit: { ip: g.pit.outs ? S.fmtInnings(g.pit.outs) : '', h: g.pit.h, r: g.pit.r, er: g.pit.er, bb: g.pit.bb, k: g.pit.k, pitches: g.pit.pitches },
      fld: Object.assign({}, g.fld), fldMode: g.fi && g.fi.length ? 'inning' : 'game', fi: (g.fi || []).map((r) => Object.assign({}, r))
    };
  }
  function draftToSections(d) {
    const outs = S.parseInnings(d.pit.ip);
    const inning = d.fldMode === 'inning';
    const fi = inning ? d.fi.filter((r) => r.pos).map((r) => ({ i: S.int(r.i, 12) || 1, pos: r.pos, po: S.int(r.po, 99), a: S.int(r.a, 99), e: S.int(r.e, 99), cs: r.pos === 'C' ? S.int(r.cs, 99) : 0, ci: r.pos === 'C' ? S.int(r.ci, 99) : 0 })) : [];
    return {
      bat: S.cleanGameSection(d.bat, S.BAT_KEYS),
      pit: S.cleanGameSection({ outs: outs || 0, h: d.pit.h, r: d.pit.r, er: d.pit.er, bb: d.pit.bb, k: d.pit.k, pitches: d.pit.pitches }, S.PIT_KEYS),
      fld: inning
        ? S.cleanGameSection({ po: fi.reduce((n, r) => n + r.po, 0), a: fi.reduce((n, r) => n + r.a, 0), e: fi.reduce((n, r) => n + r.e, 0), cs: fi.reduce((n, r) => n + r.cs, 0), ci: fi.reduce((n, r) => n + r.ci, 0) }, S.FLD_KEYS)
        : catcherOnly(S.cleanGameSection(d.fld, S.FLD_KEYS), d.pos),
      fi: fi,
      ipBad: outs === null
    };
  }

  /* ---------- text builders ---------- */
  function batText(b) {
    const parts = [b.h + '-for-' + b.ab];
    if (b.d) parts.push(b.d + ' 2B');
    if (b.t) parts.push(b.t + ' 3B');
    if (b.hr) parts.push(b.hr + ' HR');
    if (b.rbi) parts.push(b.rbi + ' RBI');
    if (b.r) parts.push(b.r + ' R');
    if (b.bb) parts.push(b.bb + ' BB');
    if (b.k) parts.push(b.k + ' K');
    if (b.sb) parts.push(b.sb + ' SB');
    return parts.join(', ');
  }
  function pitText(p) {
    let t = S.fmtInnings(p.outs) + ' IP, ' + p.h + ' H, ' + p.er + ' ER, ' + p.bb + ' BB, ' + p.k + ' K';
    if (p.pitches) t += ', ' + p.pitches + ' pitches';
    return t;
  }
  function rangeText(nums) {
    const u = Array.from(new Set(nums)).sort((a, b) => a - b), out = [];
    let st = u[0], prev = u[0];
    for (let k = 1; k <= u.length; k++) {
      const n = u[k];
      if (n === prev + 1) { prev = n; continue; }
      out.push(st === prev ? String(st) : st + '–' + prev);
      st = n; prev = n;
    }
    return out.join(', ');
  }
  function fiText(g) {
    const order = [], by = {};
    g.fi.forEach((r) => { if (!by[r.pos]) { by[r.pos] = { inn: [], po: 0, a: 0, e: 0, cs: 0, ci: 0 }; order.push(r.pos); } const x = by[r.pos]; x.inn.push(r.i); x.po += r.po; x.a += r.a; x.e += r.e; x.cs += r.cs || 0; x.ci += r.ci || 0; });
    return order.map((pos) => pos + ' inn ' + rangeText(by[pos].inn) + ': ' + by[pos].po + ' PO, ' + by[pos].a + ' A, ' + by[pos].e + ' E' + (by[pos].cs ? ', ' + by[pos].cs + ' CS' : '') + (by[pos].ci ? ', ' + by[pos].ci + ' CI' : '')).join(' \u00B7 ');
  }
  function fldLine(g) { return g.fi && g.fi.length ? fiText(g) : fldText(g.fld, g.pos); }
  function fldText(f, pos) { return (pos ? pos + ': ' : '') + f.po + ' PO, ' + f.a + ' A, ' + f.e + ' E' + (f.cs ? ', ' + f.cs + ' CS' : '') + (f.ci ? ', ' + f.ci + ' CI' : ''); }
  function placeText(p) {
    if (p.city && p.state) return p.city + ', ' + p.state;
    if (p.zip) return 'ZIP ' + p.zip;
    return p.city || p.state || '';
  }

  /* ---------- share cards (image + link; nothing is uploaded) ---------- */
  function b64e(o) {
    const bytes = new TextEncoder().encode(JSON.stringify(o));
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64d(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  }
  function buildCard(p, scope, withCity) {
    let pool, label, one = false;
    if (scope.indexOf('game:') === 0) {
      const g = p.games.find((x) => x.id === scope.slice(5));
      pool = g ? [g] : []; label = g ? fmtDate(g.date) : ''; one = !!g;
    } else if (scope === 'all') { pool = p.games; label = 'Career'; }
    else { pool = p.games.filter((g) => g.season === scope); label = scope; }
    const same = (vals) => { const u = vals.filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i); return u.length === 1 ? u[0] : ''; };
    const b = S.batting(pool), pi = S.pitching(pool, p.innings), f = S.fielding(pool);
    const pick = (o, keys) => { const r = {}; keys.forEach((k) => { r[k] = o[k]; }); return r; };
    return {
      v: 1, id: '', n: p.name, j: same(pool.map((g) => g.jersey || p.jersey || '')), ps: p.fav || '', cl: p.color || '', l: withCity ? placeText(p) : '', k: label, t: same(pool.map((g) => g.team)), lv: same(pool.map((g) => g.level)), g: pool.length, one: one ? 1 : 0, i: p.innings,
      bat: pick(b, S.BAT_KEYS), pit: pick(pi, S.PIT_KEYS), fld: pick(f, S.FLD_KEYS),
      b: S.badges(p.games).filter((x) => x.earned).map((x) => x.id)
    };
  }
  // Cards arrive from links anyone can craft, so every field is re-validated.
  function sanitizeCard(o) {
    if (!o || typeof o !== 'object' || o.v !== 1) return null;
    const name = str(o.n, 40);
    if (!name) return null;
    const ids = S.badgeIds();
    return {
      v: 1, id: '', n: name, j: cleanJersey(o.j), ps: FAV_POS.indexOf(o.ps) >= 0 ? o.ps : '', cl: Object.prototype.hasOwnProperty.call(COLORS, o.cl) ? o.cl : '', l: str(o.l, 60), k: str(o.k, 30), t: str(o.t, 40), lv: LEVELS.indexOf(o.lv) >= 0 ? o.lv : '',
      g: S.int(o.g, 3000), one: o.one ? 1 : 0, i: Number(o.i) === 7 ? 7 : 6,
      bat: S.cleanSection(o.bat, S.BAT_KEYS), pit: S.cleanSection(o.pit, S.PIT_KEYS), fld: S.cleanSection(o.fld, S.FLD_KEYS),
      b: (Array.isArray(o.b) ? o.b : []).filter((x, i, a) => ids.indexOf(x) >= 0 && a.indexOf(x) === i).slice(0, 20)
    };
  }
  function cardFacts(c) {
    const pg = [{ date: '2000-01-01', bat: c.bat, pit: c.pit, fld: c.fld }];
    const b = S.batting(pg), pi = S.pitching(pg, c.i), f = S.fielding(pg);
    const hitter = b.ab > 0, pitcher = pi.outs > 0;
    let heads, rows;
    if (pitcher && !hitter) {
      heads = [['ERA', S.fmtEra(pi.era)], ['K', pi.k], ['IP', pi.ipText]];
      rows = [['WHIP', S.fmtEra(pi.whip)], ['BB', pi.bb], ['H', pi.h], ['ER', pi.er]];
    } else if (hitter) {
      heads = c.one ? [['H-AB', b.h + '-' + b.ab], ['HR', b.hr], ['RBI', b.rbi]] : [['AVG', S.fmtRate(b.avg)], ['HR', b.hr], ['RBI', b.rbi]];
      rows = c.one ? [['R', b.r], ['BB', b.bb], ['K', b.k], ['SB', b.sb]] : [['OBP', S.fmtRate(b.obp)], ['SLG', S.fmtRate(b.slg)], ['H', b.h], ['SB', b.sb]];
      if (pitcher) rows = c.one ? [['R', b.r], ['BB', b.bb], ['IP', pi.ipText], ['K (P)', pi.k]] : [['OBP', S.fmtRate(b.obp)], ['H', b.h], ['ERA', S.fmtEra(pi.era)], ['K (P)', pi.k]];
    } else {
      heads = [['GAMES', c.g], ['PO', f.po], ['E', f.e]];
      rows = [['A', f.a], ['FPCT', S.fmtRate(f.fpct)], ['BB', b.bb], ['SB', b.sb]];
    }
    return { heads: heads, rows: rows };
  }
  function rrect(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function drawCard(cv, c) {
    const col = COLORS[c.cl] || COLORS.gold, ACC = col.acc, W = 1080, H = 1350, slab = 'Rockwell, "Roboto Slab", Georgia, "Times New Roman", serif', sans = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    const paint = () => {
      cv.width = W; cv.height = H;
      const x = cv.getContext('2d');
      const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, col.b1); bg.addColorStop(1, col.b2);
      x.fillStyle = bg; x.fillRect(0, 0, W, H);
      x.globalAlpha = 0.07; x.fillStyle = '#F5EFE0'; x.beginPath(); x.arc(W - 120, 260, 340, 0, Math.PI * 2); x.fill(); x.globalAlpha = 1;
      if (c.j) { x.save(); x.globalAlpha = 0.08; x.fillStyle = ACC; x.textAlign = 'right'; x.font = '800 420px ' + slab; x.fillText(c.j, W - 70, 1010); x.restore(); }
      x.lineWidth = 14; x.strokeStyle = ACC; rrect(x, 36, 36, W - 72, H - 72, 52); x.stroke();
      x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      const fit = (txt, mk, maxW, size, min) => { do { x.font = mk(size); size -= 2; } while (x.measureText(txt).width > maxW && size > min); };
      const top = [c.k, c.lv].filter(Boolean).join('  ·  ').toUpperCase();
      x.fillStyle = ACC; fit(top, (n) => '700 ' + n + 'px ' + sans, W - 200, 46, 26);
      x.fillText(top, W / 2, 132);
      let size = 120; x.fillStyle = '#F5EFE0';
      do { x.font = size + 'px ' + slab; size -= 4; } while (x.measureText(c.n).width > W - 160 && size > 40);
      x.fillText(c.n, W / 2, 280);
      const sub = [c.j ? '#' + c.j : '', c.ps, c.t, c.l].filter(Boolean).join('  ·  ') || (c.g + (c.g === 1 ? ' game' : ' games'));
      x.fillStyle = '#ADA99E'; fit(sub, (n) => '600 ' + n + 'px ' + sans, W - 160, 44, 24);
      x.fillText(sub, W / 2, 352);
      if (c.id) { x.fillStyle = ACC; x.font = '700 30px ui-monospace, Menlo, Consolas, monospace'; x.fillText('PLAYER ID  ' + fmtPid(c.id), W / 2, 400); }
      const f = cardFacts(c);
      const bw = 290, gap = 30, left = (W - (bw * 3 + gap * 2)) / 2;
      f.heads.forEach((h, i) => {
        const bx = left + i * (bw + gap);
        x.fillStyle = 'rgba(0,0,0,0.3)'; rrect(x, bx, 425, bw, 330, 28); x.fill();
        x.strokeStyle = 'rgba(245,239,224,0.16)'; x.lineWidth = 3; x.stroke();
        x.fillStyle = ACC; x.font = '136px ' + slab; x.fillText(String(h[1]), bx + bw / 2, 600);
        x.fillStyle = '#C9C5B8'; x.font = '700 46px ' + sans; x.fillText(h[0], bx + bw / 2, 700);
      });
      const sw = 215, sg = 20, sl = (W - (sw * 4 + sg * 3)) / 2;
      f.rows.forEach((r, i) => {
        const bx = sl + i * (sw + sg);
        x.fillStyle = 'rgba(0,0,0,0.22)'; rrect(x, bx, 790, sw, 190, 22); x.fill();
        x.fillStyle = '#F5EFE0'; x.font = '70px ' + slab; x.fillText(String(r[1]), bx + sw / 2, 889);
        x.fillStyle = '#C9C5B8'; x.font = '700 36px ' + sans; x.fillText(r[0], bx + sw / 2, 948);
      });
      const icons = {}; S.badges([]).forEach((b) => { icons[b.id] = b.icon; });
      x.fillStyle = '#C9C5B8'; x.font = '700 34px ' + sans;
      x.fillText(c.b.length ? c.b.length + (c.b.length === 1 ? ' BADGE EARNED' : ' BADGES EARNED') : 'BADGES: JUST GETTING STARTED', W / 2, 1042);
      x.font = '78px ' + sans; x.fillStyle = '#F5EFE0';
      x.fillText(c.b.slice(0, 8).map((id) => icons[id]).join(' '), W / 2, 1135);
      /* Footer: logo, name, address and tagline, centered inside the border. */
      const cyy = 1235, t1 = 'Plate 450 Diary', t2 = 'diary.plate450.com  ·  Free player cards';
      x.textAlign = 'left';
      x.font = '700 46px ' + sans; const w1 = x.measureText(t1).width;
      x.font = '600 28px ' + sans; const w2 = x.measureText(t2).width;
      const msz = window.Brand ? 88 : 0, tw = Math.max(w1, w2), total = msz + (msz ? 22 : 0) + tw, fx = (W - total) / 2;
      if (window.Brand) window.Brand.mark(x, fx + msz / 2, cyy, msz);
      const tx = fx + (msz ? msz + 22 : 0);
      x.fillStyle = '#F5EFE0'; x.font = '700 46px ' + sans; x.fillText(t1, tx, cyy - 4);
      x.fillStyle = '#C9C5B8'; x.font = '600 28px ' + sans; x.fillText(t2, tx, cyy + 34);
      x.textAlign = 'center';
    };
    paint();
  }

  /* ---------- modal ---------- */
  function openModal(html) {
    const root = $('#modal-root');
    if (!root.firstChild) ui.restore = document.activeElement;
    root.innerHTML = '<div class="modal-bg" data-action="modal-bg"><div class="modal" role="dialog" aria-modal="true" tabindex="-1">' + html + '</div></div>';
    const m = root.querySelector('.modal');
    m.focus();
    return m;
  }
  function closeModal() {
    $('#modal-root').innerHTML = '';
    if (ui.restore && ui.restore.focus && document.contains(ui.restore)) { try { ui.restore.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    ui.restore = null;
  }
  function confirmModal(title, text, label, action, id) {
    openModal('<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p><div class="actions"><button class="btn ghost" data-action="modal-close">Cancel</button><button class="btn" data-action="' + action + '" data-id="' + esc(id || '') + '">' + esc(label) + '</button></div>');
  }

  /* ---------- chrome (header, tabs, banner) ---------- */
  function renderBanner() {
    $('#banner').innerHTML = (ext.banner ? ext.banner() : '') + (memoryOnly
      ? '<div class="notice" role="alert"><b>Heads up:</b> your browser is not letting this page save data (private mode?). Stats will disappear when you close the tab, so use <b>About &rarr; Export backup</b> before leaving.</div>'
      : '');
  }
  function renderChrome(tab, p) {
    const who = $('#who');
    who.hidden = !p;
    if (p) { who.textContent = '';
      const nm = document.createElement('span'); nm.className = 'who-name'; nm.textContent = (p.lock ? '🔒 ' : '') + p.name; who.appendChild(nm);
      if (db.players.length > 1) { const cv = document.createElement('span'); cv.className = 'who-caret'; cv.setAttribute('aria-hidden', 'true'); who.appendChild(cv); }
      who.setAttribute('aria-label', 'Player: ' + p.name + '. Switch or add player'); }
    const prog = $('#progress');
    prog.hidden = !p || !isUnlocked(p);
    if (p && isUnlocked(p)) {
      const bs = S.badges(p.games), n = bs.filter((b) => b.earned).length, pct = Math.round((n / bs.length) * 100);
      $('#bar-fill').style.width = pct + '%';
      $('#bar-b').setAttribute('aria-valuenow', pct);
      $('#bar-text').textContent = n + ' of ' + bs.length + ' badges';
      const met = p.goals.filter((g) => S.goalStatus(g, p.games, p.innings).met).length, gp = p.goals.length ? Math.round((met / p.goals.length) * 100) : 0;
      $('#goal-fill').style.width = gp + '%';
      $('#bar-g').setAttribute('aria-valuenow', gp);
      $('#bar-g').setAttribute('aria-valuetext', p.goals.length ? met + ' of ' + p.goals.length + ' goals reached' : 'No goals set yet');
      $('#goal-text').innerHTML = p.goals.length ? met + ' of ' + p.goals.length + ' goals' : '<a href="#goals">Set a goal</a>';
    }
    document.querySelectorAll('.tabs a').forEach((a) => {
      if (a.dataset.tab === (tab === 'print' ? 'log' : tab === 'terms' || tab === 'studio' ? 'about' : tab === 'iq' ? 'learn' : tab === 'plan' || tab === 'matchup' || tab === 'geardown' ? 'career' : tab)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    cardGate(tab, p);
    renderBanner();
  }
  /* First-run help: until a player card exists, Log, Career and Goals show a lock, and a tappable strip above the tabs says what to do. */
  const GATED = { log: 'Log', career: 'Career', goals: 'Goals' };
  const LOCK_ICO = '<svg class="tablock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  function focusNameSoon() { setTimeout(() => { const f = document.getElementById('pf-name'); if (f) { try { f.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } f.focus(); } }, 200); }
  function cardGate(tab, p) {
    const nav = document.querySelector('.tabs'); if (!nav) return;
    const need = !p;
    document.documentElement.classList.toggle('needs-card', need);
    nav.querySelectorAll('a[data-tab]').forEach((a) => {
      const name = GATED[a.dataset.tab]; if (!name) return;
      a.classList.toggle('needs-card', need);
      if (need) { if (!a.querySelector('.tablock')) a.insertAdjacentHTML('beforeend', LOCK_ICO); a.setAttribute('aria-label', name + '. Create a player card to unlock.'); }
      else a.removeAttribute('aria-label');
    });
    let h = nav.querySelector('.card-hint');
    if (!h) {
      h = document.createElement('a'); h.className = 'card-hint'; h.href = '#home'; h.hidden = true;
      h.innerHTML = '<span>Create a card to unlock Log, Career, Goals</span><span aria-hidden="true">&rarr;</span>';
      h.addEventListener('click', () => { if ((location.hash || '#home') === '#home') focusNameSoon(); else setTimeout(focusNameSoon, 0); });
      nav.insertBefore(h, nav.firstChild);
    }
    const show = need && !GATED[tab] && tab !== 'card' && tab !== 'terms' && tab !== 'studio';
    h.hidden = !show;
    document.documentElement.classList.toggle('has-hint', show);
  }

  /* ---------- views: shared pieces ---------- */
  function stateOptions(sel) {
    return '<option value="">State</option>' + STATES.map((s) => '<option' + (s === sel ? ' selected' : '') + '>' + s + '</option>').join('');
  }
  function playerForm(p) {
    const v = p || { name: '', city: '', state: '', zip: '', jersey: '', fav: '', color: '' };
    return '<form data-form="player" data-id="' + esc(p ? p.id : '') + '" novalidate>' +
      '<div class="error" data-errbox hidden role="alert"></div>' +
      '<div class="field"><label for="pf-name">Player name</label><input id="pf-name" name="name" type="text" maxlength="40" autocomplete="off" placeholder="First name or nickname" value="' + esc(v.name) + '"><p class="hint">A first name or nickname is perfectly fine.</p></div>' +
      '<div class="grid2"><div class="field"><label for="pf-city">City</label><input id="pf-city" name="city" type="text" maxlength="40" autocomplete="off" value="' + esc(v.city) + '"></div>' +
      '<div class="field"><label for="pf-state">State</label><select id="pf-state" name="state">' + stateOptions(v.state) + '</select></div></div>' +
      '<div class="field"><label for="pf-zip">&hellip;or just a ZIP code</label><input id="pf-zip" name="zip" type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="5-digit ZIP" value="' + esc(v.zip) + '"></div>' +
      '<details class="pin-opt" data-tour="mine"' + (p ? ' open' : '') + '><summary><span>Make it yours: jersey, position, team color</span><span class="tog" aria-hidden="true"></span></summary><div class="grid2"><div class="field"><label for="pf-jersey">Jersey number</label><input id="pf-jersey" name="jersey" type="text" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="0 to 99" value="' + esc(v.jersey || '') + '"></div>' +
      '<div class="field"><label for="pf-fav">Favorite position</label><select id="pf-fav" name="fav"><option value="">Any</option>' + FAV_POS.map((x) => '<option' + (x === v.fav ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></div></div>' +
      '<fieldset class="swatches"><legend>Team color</legend>' + Object.keys(COLORS).map((k) => '<label class="sw" title="' + COLORS[k].name + '"><input type="radio" name="color" value="' + k + '"' + ((v.color || 'gold') === k ? ' checked' : '') + '><span style="background:' + COLORS[k].acc + '"></span><i class="sr">' + COLORS[k].name + '</i></label>').join('') + '</fieldset></details>' +
      (p ? '' : (hasCrypto ? '<details class="pin-opt"><summary><span>Protect with a PIN (optional)</span><span class="tog" aria-hidden="true"></span></summary><p class="hint">Keeps teammates and siblings out of this diary on a shared device.</p>' +
        '<div class="grid2"><div class="field"><label for="pf-pin">PIN (4 to 8 digits)</label><input id="pf-pin" name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div>' +
        '<div class="field"><label for="pf-pin2">Repeat PIN</label><input id="pf-pin2" name="pin2" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div></div></details>' : '') +
        (termsOk() ? '' : '<label class="check agree"><input type="checkbox" name="agree" id="pf-agree"> <span>I agree to the <a href="#terms">Terms &amp; Privacy Notice</a>. Players younger than 18 years: please read them with a parent or guardian.</span></label>')) +
      '<button class="btn block" type="submit">' + (p ? 'Save player card' : 'Create player card') + '</button>' +
      '<p class="hint">We never ask for birthdays, phone numbers, or photos.</p></form>';
  }
  function footer() { return '<p class="footer">&copy; 2026 Plate 450, LLC. All rights reserved. Plate 450 Diary v' + VERSION + ' &middot; Free for every ballplayer &middot; <a href="#terms">Terms &amp; Privacy</a>' + (CONTACT_EMAIL ? ' &middot; <a href="mailto:' + esc(CONTACT_EMAIL) + '">Contact Us</a>' : '') + '</p>'; }
  function emptyState(icon, title, text, btn) {
    return '<div class="card empty"><div class="big" aria-hidden="true">' + icon + '</div><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + (btn || '') + '</div>';
  }
  function gameItem(g, withActions) {
    const lines = [];
    if (S.hasBat(g)) lines.push('<div class="line">⚾ ' + esc(batText(g.bat)) + '</div>');
    if (S.hasPit(g)) lines.push('<div class="line">🔥 ' + esc(pitText(g.pit)) + '</div>');
    if (S.hasFld(g)) lines.push('<div class="line">🧤 ' + esc(fldLine(g)) + '</div>');
    if (Rv.has(g)) {
      const cnt = (k) => { const s = {}; g.rv.forEach((e) => e[k].forEach((id) => { s[id] = 1; })); return Object.keys(s).length; };
      lines.push('<div class="line">📝 Review: ' + cnt('well') + ' went well &middot; ' + cnt('work') + ' to work on</div>');
    }
    const head = (g.result ? '<span class="pill ' + g.result + '">' + g.result + '</span>' : '') +
      (g.us !== null && g.us !== undefined ? '<b class="gscore">' + g.us + '&ndash;' + g.them + '</b> &middot; ' : '') +
      esc(fmtDate(g.date)) + (g.opp ? ' &middot; vs ' + esc(g.opp) : '');
    const sub = [g.season, g.team, g.level].filter(Boolean).map(esc).join(' &middot; ');
    return '<li><div class="meta">' + head + '</div>' + lines.join('') + '<div class="meta">' + sub + '</div>' +
      (withActions ? '<div class="row" style="margin-top:8px"><button class="btn ghost small" data-action="edit-game" data-id="' + esc(g.id) + '">Edit</button><button class="btn ghost small" data-action="delete-game" data-id="' + esc(g.id) + '">Delete</button></div>' : '') + '</li>';
  }

  /* ---------- views ---------- */
  /* Shown on Log, Career and Goals when no player card exists yet: explains why and lets the visitor create one right here. */
  const SHARE_ICO = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="16" cy="8" r="5"/><path d="M13.3 5.6c1 .6 1.5 1.5 1.6 2.6M18.7 10.4c-1-.6-1.5-1.5-1.6-2.6"/><path d="M3 12.5l5-1.6M4 17l5.5-2.4M7 21l4.5-3"/></svg>';
  function viewNeedPlayer(tab) {
    const T = {
      log: ['✍️', 'Create a card to start logging', 'Log needs a player card to save games. Then you can log batting, pitching and fielding after every game.'],
      career: ['📊', 'Create a card to see your stats', 'Career needs a player card. Your totals, season tables and trend charts appear here once you have logged a game.'],
      goals: ['🎯', 'Create a card to set goals', 'Goals needs a player card. Then you can set goals and unlock badges as your numbers grow.']
    }[tab];
    ui.wantTab = tab;
    return '<section class="card hero need"><p class="eyebrow">Step 1 of 2 &middot; Free and private</p>' +
      '<h2><span aria-hidden="true">' + T[0] + '</span> ' + esc(T[1]) + '</h2>' +
      '<p class="muted">' + esc(T[2]) + ' It takes about 20 seconds: just a name and where you play. No birthday, no email.</p></section>' +
      '<section class="card"><h3>Create your player card</h3>' + playerForm(null) + '</section>';
  }
  function matchCard(p) {
    return '<section class="card match-card" data-tour="match"><div class="row between"><div><p class="eyebrow">New</p><b>Match Up</b><br><span class="muted small">' + (ext.gearOn && ext.gearOn() ? 'Compare me with me, invite friends to compare stats, or play GearDown.' : 'Level up against your old self, or invite a friend to compare stats') + '</span></div><a class="btn small" href="#matchup">Open</a></div></section>';
  }
  function tourCard() {
    if (!window.Tour || !window.Tour.needsCard(window.Tour.getState())) return '';
    return '<section class="card tour-card-home"><div class="row between"><div><b>New here? Take the tour</b><br><span class="muted small">' + window.Tour.STEPS.length + ' short steps. Pause any time.</span></div><button class="btn small" data-action="tour-start">Take the tour</button></div></section>';
  }
  function viewHome(p) {
    if (!p) {
      return '<section class="card hero"><p class="eyebrow">Free &middot; Private &middot; No sign-up needed</p>' +
        '<h2>Build your baseball career, one game at a time.</h2>' +
        '<p class="muted">Log games in under a minute, watch your batting, pitching and fielding numbers grow, and earn badges along the way.</p>' +
        '<div class="stats"><div class="stat"><b>3</b><span>Stat types</span></div><div class="stat"><b>Opt-in</b><span>Online sign-in</span></div><div class="stat"><b>Free</b><span>No paywall</span></div></div></section>' + tourCard() +
        '<section class="card" data-tour="player"><h3>Start your player card</h3>' + playerForm(null) + '</section>' +
        '<section class="card" data-tour="iq"><h3>Test your Game IQ</h3><p class="muted">Try five real game situations: what would you do? No sign-up needed.</p><a class="btn ghost block" href="#iq">Try a Game IQ round &rarr;</a></section>' +
        (ext.homeCard ? ext.homeCard(null) : '') + '<section class="card"><h3>How it works</h3><ol class="steps">' +
        '<li><div><b>Create a player card.</b><br><span class="muted">Just a name and where you play. No birthday, no email.</span></div></li>' +
        '<li><div><b>Log a game.</b><br><span class="muted">Big buttons built for the bleachers, or <a href="#print">print a sheet</a> to fill in by hand at the game.</span></div></li>' +
        '<li><div><b>Watch your career grow.</b><br><span class="muted">AVG, OBP, ERA and more are calculated for you, with trend charts.</span></div></li>' +
        '<li><div><b>Set goals, earn badges.</b><br><span class="muted">Your numbers stay private on your own device.</span></div></li></ol></section>' + footer();
    }
    const bat = S.batting(p.games), pit = S.pitching(p.games, p.innings);
    const earned = S.badges(p.games).filter((b) => b.earned).length;
    const recent = S.sortGames(p.games).reverse().slice(0, 3);
    const streak = S.hitStreak(p.games);
    const col = COLORS[p.color] || COLORS.gold, chip = [p.jersey ? '#' + p.jersey : '', p.fav].filter(Boolean).join(' &middot; ');
    return '<section class="card hero team" data-tour="player" style="--team:' + col.acc + '">' + (chip ? '<a class="jchip" href="#about" data-action="edit-card" aria-label="Jersey and position. Tap to edit your card">' + chip + '</a>' : '') + '<p class="eyebrow">' + esc(placeText(p)) + '</p><h2>Welcome back, ' + esc(p.name) + '!</h2>' +
      '<p class="muted">' + (p.games.length ? 'You have logged ' + plural(p.games.length, 'game') + '. Keep the story going.' : 'Log your first game to start your career card.') + '</p>' +
      '<div class="stats four"><div class="stat"><b>' + p.games.length + '</b><span>Games</span></div><div class="stat"><b>' + S.fmtRate(bat.avg) + '</b><span>AVG</span></div><div class="stat"><b>' + S.fmtEra(pit.era) + '</b><span>ERA</span></div><div class="stat"><b>' + earned + '</b><span>Badges</span></div></div>' +
      '<div class="row wrap" style="margin-top:16px"><button class="btn grow" data-action="go" data-to="log">Log a game &rarr;</button><button class="btn ghost grow" data-action="go" data-to="career">My career</button></div>' +
      (p.games.length ? '<button class="btn ghost block" style="margin-top:10px" data-action="share-open">' + SHARE_ICO + ' Share my player card</button>' : '') + '<p style="margin:12px 0 0;text-align:center"><button class="link" data-action="edit-card">Edit my card: jersey, position, team color</button></p></section>' +
      (ext.gearHome ? ext.gearHome() : '') + tourCard() + matchCard(p) + installCard() + addPlayerCard() + idolCard(p) + iqHomeCard(p) + (ext.homeCard ? ext.homeCard(p) : '') +
      (streak.current >= 2 ? '<section class="card"><b>🔥 ' + streak.current + '-game hit streak!</b><span class="muted small"> Best: ' + streak.best + '</span></section>' : '') +
      '<section class="card fold-card">' + fold(p.id + ':recent', 'Recent games', recent.length ? 'Last ' + recent.length : '', recent.length ? '<ul class="games">' + recent.map((g) => gameItem(g, true)).join('') + '</ul>' : '<p class="muted">Nothing yet. Your first game is a big one!</p>', true) + '</section>' +
      '<section class="card"><div class="row between"><div><b>No phone in the dugout?</b><br><span class="muted small">Print a game sheet, fill it in by hand, then enter it here later.</span></div><a class="btn small" href="#print">Print</a></div></section>' +
      footer() + safeCard();
  }

  function stepper(sec, key, label, val, opts) {
    opts = opts || {};
    const id = 'f-' + sec + '-' + (opts.idx !== undefined ? opts.idx + '-' : '') + key;
    const idx = opts.idx !== undefined ? ' data-idx="' + opts.idx + '"' : '';
    return '<div class="stepper' + (opts.wide ? ' wide' : '') + '"><label for="' + id + '">' + esc(label) + '</label><div class="ctl">' +
      '<input id="' + id + '" type="number" inputmode="numeric" min="0" max="' + (opts.max || S.GAME_MAX[key] || 99) + '" value="' + val + '" data-sec="' + sec + '" data-key="' + key + '"' + idx + '>' +
      '<button type="button" data-action="step" data-d="1" aria-label="Increase ' + esc(label) + '">▲</button>' +
      '<button type="button" data-action="step" data-d="-1" aria-label="Decrease ' + esc(label) + '">▼</button></div></div>';
  }

  function scoreHint(d) {
    const us = Rv.cleanScore(d.us), them = Rv.cleanScore(d.them);
    if (us !== null && them !== null) return 'Saved as a <b>' + { W: 'win', L: 'loss', T: 'tie' }[Rv.resultOf(us, them)] + '</b> (' + us + '&ndash;' + them + '). The result is filled in from the score.';
    return 'Add both scores and the result fills itself in. Or leave them blank and pick a result above.';
  }
  function rvChips(idx, kind, sel) {
    return Rv.GROUPS.map((g) => '<div class="rv-grp"><span class="rv-gl">' + esc(g[1]) + '</span><div class="chips rv-chips">' +
      Rv.TOPICS.filter((x) => x.group === g[0]).map((x) => '<button type="button" class="chip' + (sel.indexOf(x.id) >= 0 ? ' on' : '') + '" data-action="rv-tag" data-idx="' + idx + '" data-kind="' + kind + '" data-id="' + x.id + '" aria-pressed="' + (sel.indexOf(x.id) >= 0) + '">' + esc(x.label) + '</button>').join('') + '</div></div>').join('');
  }
  function revEditor(d) {
    const entries = d.rv.map((e, idx) => {
      const title = e.i === 0
        ? '<h3 class="sub-h">Whole game</h3>'
        : '<div class="row between"><div class="field" style="margin:0"><label for="rv-i-' + idx + '">Inning</label><select id="rv-i-' + idx + '" data-rvi="1" data-idx="' + idx + '">' +
          Array.from({ length: 12 }, (_, k) => '<option value="' + (k + 1) + '"' + (k + 1 === e.i ? ' selected' : '') + '>' + (k + 1) + '</option>').join('') + '</select></div>' +
          '<button type="button" class="btn ghost small" data-action="rv-remove" data-idx="' + idx + '" aria-label="Remove inning ' + e.i + ' notes">✕ Remove</button></div>';
      return '<div class="rv-entry">' + title +
        '<h4>✅ What went well</h4><details' + (e.well.length ? ' open' : '') + '><summary>Pick topics</summary>' + rvChips(idx, 'well', e.well) + '</details>' +
        '<label class="sr" for="rv-wn-' + idx + '">Notes on what went well</label><textarea id="rv-wn-' + idx + '" rows="2" maxlength="' + Rv.NOTE_MAX + '" data-rv="wn" data-idx="' + idx + '" placeholder="In my own words: what did I do well?">' + esc(e.wn) + '</textarea>' +
        '<h4>🎯 What to work on</h4><details' + (e.work.length ? ' open' : '') + '><summary>Pick topics</summary>' + rvChips(idx, 'work', e.work) + '</details>' +
        '<label class="sr" for="rv-kn-' + idx + '">Notes on what to work on</label><textarea id="rv-kn-' + idx + '" rows="2" maxlength="' + Rv.NOTE_MAX + '" data-rv="kn" data-idx="' + idx + '" placeholder="What do I want to fix, and how?">' + esc(e.kn) + '</textarea></div>';
    }).join('');
    return '<p class="hint">Look back at the game like a pro. Tap topics and add a note on what went well and what to work on. Your <a href="#plan">Improvement Plan</a> turns these into a progress chart you can share with a coach.</p>' + entries +
      (d.rv.length < Rv.MAX_ENTRIES ? '<button type="button" class="btn ghost block" data-action="rv-add">+ Add notes for an inning</button>' : '');
  }
  function viewLog(p) {
    if (!ui.draft) ui.draft = newDraft(p);
    const d = ui.draft, editing = !!d.id, tab = ui.logTab;
    const editBar = editing ? '<div class="notice edit-bar" role="status"><b>Editing a saved game</b> &middot; ' + esc(fmtDate(d.date)) + (d.opp ? ' vs ' + esc(d.opp) : '') + '<br><span class="small">Fix anything that is wrong, then tap Save changes. Your career totals update right away.</span></div>' : '';
    let fields = '';
    if (tab === 'bat') {
      fields = '<div class="steppers">' + BAT_FIELDS.map((f) => stepper('bat', f[0], f[1], d.bat[f[0]])).join('') + '</div>' +
        '<p class="hint">At-bats (AB) do <b>not</b> include walks, hit-by-pitch, or sacrifice flies and bunts. Those have their own boxes and count toward on-base percentage instead.</p>';
    } else if (tab === 'pit') {
      fields = '<div class="steppers">' +
        '<div class="stepper wide"><label for="f-pit-ip">Innings pitched <span class="muted">(like 3 1/3)</span></label><div class="ctl">' +
        '<button type="button" data-action="ipstep" data-d="-1" aria-label="Subtract one out (one third of an inning)">−</button>' +
        '<input id="f-pit-ip" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. 3 1/3" value="' + esc(d.pit.ip) + '" data-ip="1">' +
        '<button type="button" data-action="ipstep" data-d="1" aria-label="Add one out (one third of an inning)">+</button></div></div>' +
        PIT_FIELDS.map((f) => stepper('pit', f[0], f[1], d.pit[f[0]])).join('') + stepper('pit', 'pitches', 'Pitches thrown', d.pit.pitches, { wide: true }) + '</div>' +
        '<p class="hint">Write innings the baseball way: <b>3 1/3</b> means 3 innings and 1 out, and <b>3.1</b> works too. The − and + buttons move one out (⅓ inning) at a time.</p>' +
        '<p class="hint"><b>ER</b> is earned runs only. Runs that score because of a fielding error are unearned: they count in Runs allowed but not in ERA.</p><p class="hint">Tracking pitches helps you and your coach follow your league’s pitch-count and rest rules.</p>';
    } else {
      const catcherHint = '<p class="hint"><b>CS</b> is a runner you threw out trying to steal (you normally get an assist too). <b>CI</b> is catcher\u2019s interference. It is scored as an error on the catcher, so add it to Errors as well.</p>';
      const fm = d.fldMode;
      const posOpts = (sel, blankLabel) => POSITIONS.map((x) => '<option value="' + x + '"' + (x === sel ? ' selected' : '') + '>' + (x || blankLabel) + '</option>').join('');
      const modeBtn = (k, label) => '<button type="button" data-action="fldmode" data-val="' + k + '" aria-pressed="' + (fm === k) + '">' + label + '</button>';
      fields = '<div class="seg" role="group" aria-label="Fielding style">' + modeBtn('game', 'Whole game') + modeBtn('inning', 'By inning') + '</div>';
      if (fm === 'game') {
        fields += '<div class="field"><label for="f-pos">Position played</label><select id="f-pos" data-field="pos">' + posOpts(d.pos, 'Not sure / skip') + '</select></div>' +
          '<div class="steppers">' + FLD_FIELDS.map((f) => stepper('fld', f[0], f[1], d.fld[f[0]])).join('') + '</div>' +
          (d.pos === 'C' ? '<h3 class="sub-h">Catcher</h3><div class="steppers">' + CATCHER_FIELDS.map((f) => stepper('fld', f[0], f[1], d.fld[f[0]])).join('') + '</div>' + catcherHint : '') +
          '<p class="hint">Played more than one position? Switch to <b>By inning</b> to record each inning separately.</p>';
      } else {
        const innOpts = (sel) => Array.from({ length: 12 }, (_, k) => '<option value="' + (k + 1) + '"' + (k + 1 === sel ? ' selected' : '') + '>' + (k + 1) + '</option>').join('');
        fields += d.fi.map((r, idx) => '<div class="fi-row"><div class="fi-top">' +
          '<div class="field"><label for="fi-i-' + idx + '">Inning</label><select id="fi-i-' + idx + '" data-fi="i" data-idx="' + idx + '">' + innOpts(r.i) + '</select></div>' +
          '<div class="field"><label for="fi-pos-' + idx + '">Position</label><select id="fi-pos-' + idx + '" data-fi="pos" data-idx="' + idx + '">' + posOpts(r.pos, 'Choose') + '</select></div>' +
          '<button type="button" class="btn ghost small fi-x" data-action="fi-remove" data-idx="' + idx + '" aria-label="Remove inning ' + r.i + ' row">✕</button></div>' +
          '<div class="steppers three">' + FLD_FIELDS.map((f) => stepper('fi', f[0], f[1], r[f[0]], { idx: idx })).join('') + '</div>' +
          (r.pos === 'C' ? '<div class="steppers" style="margin-top:8px">' + CATCHER_FIELDS.map((f) => stepper('fi', f[0], f[1], r[f[0]] || 0, { idx: idx })).join('') + '</div>' : '') + '</div>').join('') +
          (d.fi.some((r) => r.pos === 'C') ? catcherHint : '') +
          '<button type="button" class="btn ghost block" data-action="fi-add">+ Add inning</button>' +
          '<p class="hint">Add a row for each inning you played in the field. Pick the position even if you had no chances; it still counts as an inning at that spot. Innings you sat out can be skipped.</p>';
      }
    }
    const segBtn = (k, label) => '<button type="button" data-action="seg" data-grp="logTab" data-val="' + k + '" aria-pressed="' + (tab === k) + '">' + label + '</button>';
    if (tab === 'rev') fields = revEditor(d);
    return editBar + '<section class="card"><h2>' + (editing ? 'Edit game' : 'Log a game') + '</h2><p class="muted">For ' + esc(p.name) + '. Fill in only what applies. Logging from paper? <a href="#print">Print a game sheet</a> for next time.</p>' +
      '<div class="field"><label for="f-date">Game date</label><input id="f-date" type="date" data-field="date" value="' + esc(d.date) + '"></div>' +
      '<div class="grid2"><div class="field"><label for="f-season">Season</label><input id="f-season" type="text" maxlength="30" data-field="season" value="' + esc(d.season) + '" placeholder="Spring 2026"></div>' +
      '<div class="field"><label for="f-team">Team <span class="muted">(optional)</span></label><input id="f-team" type="text" maxlength="40" data-field="team" value="' + esc(d.team) + '" placeholder="Cubs"></div></div>' +
      '<div class="grid2"><div class="field"><label for="f-level">Level</label><select id="f-level" data-field="level"><option value="">Choose level</option>' +
      LEVELS.map((l) => '<option' + (l === d.level ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="f-result">Result</label><select id="f-result" data-field="result">' +
      [['', 'Skip'], ['W', 'Win'], ['L', 'Loss'], ['T', 'Tie']].map((x) => '<option value="' + x[0] + '"' + (x[0] === d.result ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></div></div>' +
      '<div class="grid2"><div class="field"><label for="f-opp">Opponent <span class="muted">(optional)</span></label><input id="f-opp" type="text" maxlength="40" data-field="opp" value="' + esc(d.opp) + '" placeholder="Team name"></div>' +
      '<div class="field"><label for="f-jersey">Jersey # <span class="muted">(optional)</span></label><input id="f-jersey" type="text" inputmode="numeric" maxlength="2" data-field="jersey" value="' + esc(d.jersey || '') + '" placeholder="7"></div></div>' +
      '<div class="grid2"><div class="field"><label for="f-us">Final score: us</label><input id="f-us" type="number" inputmode="numeric" min="0" max="99" data-field="us" value="' + esc(d.us) + '" placeholder="0"></div>' +
      '<div class="field"><label for="f-them">Final score: them</label><input id="f-them" type="number" inputmode="numeric" min="0" max="99" data-field="them" value="' + esc(d.them) + '" placeholder="0"></div></div>' +
      '<p class="hint" id="score-hint" aria-live="polite">' + scoreHint(d) + '</p></section>' +
      '<section class="card"><div class="seg" role="group" aria-label="Stat type">' + segBtn('bat', 'Batting') + segBtn('pit', 'Pitching') + segBtn('fld', 'Fielding') + segBtn('rev', 'Review') + '</div>' + fields + '<p class="live" id="live-sum" aria-live="polite">' + esc(liveText(d)) + '</p></section>' +
      '<div class="error" id="log-errors" hidden role="alert"></div>' +
      '<div class="row wrap"><button class="btn grow" data-action="save-game">' + (editing ? 'Save changes' : 'Save game') + '</button>' +
      (editing ? '<button class="btn ghost" data-action="cancel-edit">Cancel</button>' : '') + '</div>';
  }

  function chartSvg(points, metric) {
    if (points.length < 2) return '<p class="muted">Log 2 or more games with these stats to see your trend line.</p>';
    const W = 320, H = 150, pl = 38, pr = 10, pt = 12, pb = 24;
    const fmt = (v) => (metric === 'era' || metric === 'whip' ? S.fmtEra(v) : S.fmtRate(v));
    const vals = points.map((q) => q.value);
    let min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (min === max) { min -= 0.05; max += 0.05; }
    const padv = (max - min) * 0.15;
    min = Math.max(0, min - padv); max += padv;
    const x = (i) => pl + (W - pl - pr) * (i / (points.length - 1));
    const y = (v) => pt + (H - pt - pb) * (1 - (v - min) / (max - min));
    const line = points.map((q, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(q.value).toFixed(1)).join(' ');
    const dots = points.length <= 40 ? points.map((q, i) => '<circle class="dot" cx="' + x(i).toFixed(1) + '" cy="' + y(q.value).toFixed(1) + '" r="3"/>').join('') : '';
    const label = 'Running ' + metric.toUpperCase() + ' over ' + points.length + ' games, from ' + fmt(vals[0]) + ' to ' + fmt(vals[vals.length - 1]) + '.';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">' +
      '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(max).toFixed(1) + '" y2="' + y(max).toFixed(1) + '"/>' +
      '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(min).toFixed(1) + '" y2="' + y(min).toFixed(1) + '"/>' +
      '<text x="' + (pl - 5) + '" y="' + (y(max) + 3).toFixed(1) + '" text-anchor="end">' + fmt(max) + '</text>' +
      '<text x="' + (pl - 5) + '" y="' + (y(min) + 3).toFixed(1) + '" text-anchor="end">' + fmt(min) + '</text>' +
      '<path class="line" d="' + line + '"/>' + dots +
      '<text x="' + pl + '" y="' + (H - 6) + '">' + esc(fmtDate(points[0].date)) + '</text>' +
      '<text x="' + (W - pr) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(fmtDate(points[points.length - 1].date)) + '</text></svg>';
  }

  const TILES = {
    bat: (t) => [['G', t.g], ['AB', t.ab], ['H', t.h], ['2B', t.d], ['3B', t.t], ['HR', t.hr], ['RBI', t.rbi], ['R', t.r], ['BB', t.bb], ['K', t.k], ['SB', t.sb], ['AVG', S.fmtRate(t.avg), 1], ['OBP', S.fmtRate(t.obp), 1], ['SLG', S.fmtRate(t.slg)], ['OPS', S.fmtRate(t.ops), 1]],
    pit: (t) => [['G', t.g], ['IP', t.ipText], ['H', t.h], ['R', t.r], ['ER', t.er], ['BB', t.bb], ['K', t.k], ['Pitches', t.pitches], ['ERA', S.fmtEra(t.era), 1], ['WHIP', S.fmtEra(t.whip), 1]],
    fld: (t) => [['G', t.g], ['PO', t.po], ['A', t.a], ['E', t.e], ['TC', t.tc], ['FPCT', S.fmtRate(t.fpct), 1]].concat(t.cs || t.ci ? [['CS', t.cs], ['CI', t.ci]] : [])
  };
  const COLS = {
    bat: [['G', 'g'], ['AB', 'ab'], ['H', 'h'], ['HR', 'hr'], ['RBI', 'rbi'], ['AVG', 'avg', 'rate'], ['OBP', 'obp', 'rate'], ['OPS', 'ops', 'rate']],
    pit: [['G', 'g'], ['IP', 'ipText'], ['K', 'k'], ['BB', 'bb'], ['ER', 'er'], ['ERA', 'era', 'era'], ['WHIP', 'whip', 'era']],
    fld: [['G', 'g'], ['PO', 'po'], ['A', 'a'], ['E', 'e'], ['FPCT', 'fpct', 'rate']]
  };
  const CHARTS = { bat: [['avg', 'AVG'], ['obp', 'OBP'], ['slg', 'SLG']], pit: [['era', 'ERA'], ['whip', 'WHIP']], fld: [['fpct', 'FPCT']] };
  const HAS = { bat: S.hasBat, pit: S.hasPit, fld: S.hasFld };
  function compute(sec, games, inn) { return sec === 'bat' ? S.batting(games) : sec === 'pit' ? S.pitching(games, inn) : S.fielding(games); }
  function cell(t, col) { const v = t[col[1]]; return col[2] === 'rate' ? S.fmtRate(v) : col[2] === 'era' ? S.fmtEra(v) : v; }

  /* ---------- collapsible sections (open or closed is remembered on this device) ---------- */
  const FOLD_KEY = 'plate450.folds';
  function foldState() { try { return JSON.parse(localStorage.getItem(FOLD_KEY)) || {}; } catch (e) { return {}; } }
  function foldOpen(key, def) { const s = foldState(); return Object.prototype.hasOwnProperty.call(s, key) ? !!s[key] : def; }
  function setFold(key, open) {
    const s = foldState(); s[key] = open ? 1 : 0;
    const ks = Object.keys(s); if (ks.length > 300) ks.slice(0, ks.length - 300).forEach((k) => { delete s[k]; });
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(s)); } catch (e) { /* storage full or blocked: the state just resets next time */ }
  }
  /* title is HTML; count is a short text shown on the right of the heading. */
  function fold(key, title, count, body, def, cls) {
    return '<details class="fold' + (cls ? ' ' + cls : '') + '" data-fold="' + esc(key) + '"' + (foldOpen(key, def !== false) ? ' open' : '') + '><summary><span class="fold-t">' + title + '</span>' +
      (count ? '<span class="fold-n">' + esc(count) + '</span>' : '') + '<span class="fold-i" aria-hidden="true"></span></summary><div class="fold-b">' + body + '</div></details>';
  }
  document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.dataset && d.dataset.fold) setFold(d.dataset.fold, d.open); }, true);

  /* ---------- plain-language reading of the numbers ---------- */
  function seasonLabel(g) { return g.season + (g.team ? ' (' + g.team + ')' : ''); }
  function sayRate(v) { return S.fmtRate(v); }
  function oneIn(x) { const n = Math.round(x * 10); return n <= 0 ? 'fewer than 1' : String(n); }
  function plainWords(sec, t, label, inn) {
    if (!t.g) return '';
    const out = [];
    const when = label === 'All time' ? 'Over your whole career' : 'In ' + label;
    if (sec === 'bat') {
      out.push(when + ' you have batted in ' + plural(t.g, 'game') + ': ' + t.h + (t.h === 1 ? ' hit' : ' hits') + ' in ' + t.ab + ' at-bats, a ' + sayRate(t.avg) + ' batting average. Average is hits divided by at-bats, so .250 means one hit every four tries.');
      if (t.obp !== null && t.pa) out.push('You reached base about ' + oneIn(t.obp) + ' times out of every 10 plate appearances (OBP ' + sayRate(t.obp) + '). Walks count here, so a patient eye helps.');
      const xb = t.d + t.t + t.hr;
      if (xb) out.push('You have ' + plural(xb, 'extra-base hit') + (t.hr ? ', including ' + plural(t.hr, 'home run') : '') + ', and ' + t.rbi + ' RBI.'); else if (t.rbi) out.push('You drove in ' + plural(t.rbi, 'run') + '.');
      if (t.sb) out.push('You stole ' + plural(t.sb, 'base') + '.');
    } else if (sec === 'pit') {
      out.push(when + ' you pitched ' + t.ipText + (/^1(\.0)?$/.test(String(t.ipText)) ? ' inning in ' : ' innings in ') + plural(t.g, 'game') + ', with ' + plural(t.k, 'strikeout') + ' and ' + plural(t.bb, 'walk') + '.');
      if (t.era !== null) out.push('Your ERA is ' + S.fmtEra(t.era) + '. That is the earned runs you give up per ' + inn + '-inning game, so lower is better.');
      if (t.whip !== null) out.push('WHIP is ' + S.fmtEra(t.whip) + ': the batters you let on base each inning. Fewer is better.');
    } else {
      out.push(when + ' you handled ' + t.tc + ' fielding ' + (t.tc === 1 ? 'chance' : 'chances') + ' and made the play on ' + (t.po + t.a) + ' of them.');
      if (t.fpct !== null) out.push('Fielding percentage is ' + sayRate(t.fpct) + ', about ' + Math.round(t.fpct * 100) + ' clean plays out of every 100 chances.');
    }
    return out.map((x) => '<p>' + esc(x) + '</p>').join('');
  }
  function dirWord(d, eps, hi) { return Math.abs(d) < eps ? 'held steady' : (d > 0) === !!hi ? 'improved' : 'dipped'; }
  function seasonChanges(sec, grp, inn) {
    const rows = grp.filter((g) => g.games.some(HAS[sec])).map((g) => ({ label: seasonLabel(g), t: compute(sec, g.games, inn) }));
    const lines = [];
    for (let i = rows.length - 1; i >= 1 && lines.length < 3; i--) {
      const cur = rows[i], prev = rows[i - 1];
      let head = esc(cur.label) + ' vs ' + esc(prev.label) + ': ', parts = [], note = '';
      if (sec === 'bat') {
        if (cur.t.ab < 10 || prev.t.ab < 10) { lines.push('<li><b>' + head + '</b>too few at-bats to compare fairly yet (needs 10 in each season).</li>'); continue; }
        const da = cur.t.avg - prev.t.avg;
        parts.push('average ' + dirWord(da, 0.005, true) + ' from ' + sayRate(prev.t.avg) + ' to ' + sayRate(cur.t.avg));
        if (cur.t.obp !== null && prev.t.obp !== null) parts.push('on-base ' + dirWord(cur.t.obp - prev.t.obp, 0.005, true) + ' (' + sayRate(prev.t.obp) + ' to ' + sayRate(cur.t.obp) + ')');
        parts.push('home runs ' + prev.t.hr + ' to ' + cur.t.hr);
        note = da >= 0.005 ? 'Nice progress.' : da <= -0.005 ? 'Averages swing a lot over a few games, so keep logging to see the bigger picture.' : '';
      } else if (sec === 'pit') {
        if (cur.t.outs < 9 || prev.t.outs < 9) { lines.push('<li><b>' + head + '</b>too few innings to compare fairly yet (needs 3 in each season).</li>'); continue; }
        const de = cur.t.era - prev.t.era;
        parts.push('ERA ' + dirWord(de, 0.05, false) + ' from ' + S.fmtEra(prev.t.era) + ' to ' + S.fmtEra(cur.t.era));
        parts.push('strikeouts ' + prev.t.k + ' to ' + cur.t.k);
        note = de <= -0.05 ? 'Giving up fewer runs is the goal, so that is a good sign.' : de >= 0.05 ? 'ERA bounces around in small samples, so look at the trend over time.' : '';
      } else {
        if (cur.t.tc < 10 || prev.t.tc < 10) { lines.push('<li><b>' + head + '</b>too few fielding chances to compare fairly yet (needs 10 in each season).</li>'); continue; }
        const df = cur.t.fpct - prev.t.fpct;
        parts.push('fielding percentage ' + dirWord(df, 0.005, true) + ' from ' + sayRate(prev.t.fpct) + ' to ' + sayRate(cur.t.fpct));
        note = df >= 0.005 ? 'Cleaner plays mean more outs for your team.' : '';
      }
      lines.push('<li><b>' + head + '</b>' + esc(parts.join('; ')) + '. ' + esc(note) + '</li>');
    }
    return lines;
  }

  function viewCareer(p) {
    if (!p.games.length) {
      return emptyState('📊', 'Your career card is waiting', 'Log a game and your totals, season table and trend charts will appear here.', '<button class="btn" data-action="go" data-to="log">Log your first game</button>');
    }
    const seasons = S.seasonNames(p.games);
    if (ui.careerSeason && seasons.indexOf(ui.careerSeason) < 0) ui.careerSeason = '';
    const pool = ui.careerSeason ? p.games.filter((g) => g.season === ui.careerSeason) : p.games;
    const sec = ui.careerTab, inn = p.innings;
    const t = compute(sec, pool, inn);
    const label = ui.careerSeason || 'All time';
    const grp = S.groups(p.games);

    const matchCta = '<section class="card match-card"><div class="row between"><div><b>Match Up</b><br><span class="muted small">' + (ext.gearOn && ext.gearOn() ? 'Compare me with me, invite friends to compare stats, or play GearDown.' : 'Compare me with me, or invite a friend') + '</span></div><a class="btn small" href="#matchup">Open</a></div></section>';
    const planCta = matchCta + '<section class="card"><div class="row between"><div><b>My improvement plan</b><br><span class="muted small">See which habits are fixed and which still need work</span></div><button class="btn small" data-action="go" data-to="plan">Open</button></div></section>';
    const shareCta = planCta + '<section class="card" data-tour="share"><div class="row between"><div><b>Show off your card</b><br><span class="muted small">A shareable image and link for friends and family</span></div><button class="btn small" data-action="share-open">Share</button></div></section>';
    const path = shareCta + '<section class="card fold-card">' + fold(p.id + ':path', 'My path', plural(grp.length, 'season'), '<ul class="path">' + grp.map((g) =>
      '<li><b>' + esc(g.season) + (g.level ? '<span class="level">' + esc(g.level) + '</span>' : '') + '</b><span class="muted small">' + (g.team ? esc(g.team) + ' &middot; ' : '') + plural(g.games.length, 'game') + '</span></li>').join('') + '</ul>') + '</section>';

    const segBtn = (k, l) => '<button type="button" data-action="seg" data-grp="careerTab" data-val="' + k + '" aria-pressed="' + (sec === k) + '">' + l + '</button>';
    let body = '';
    if (!t.g) {
      body = '<p class="muted">No ' + { bat: 'batting', pit: 'pitching', fld: 'fielding' }[sec] + ' stats logged for ' + esc(label.toLowerCase()) + ' yet.</p>';
    } else {
      body = '<div class="tiles">' + TILES[sec](t).map((x) => '<div class="tile' + (x[2] ? ' hl' : '') + '"><b>' + esc(x[1]) + '</b><span>' + x[0] + '</span></div>').join('') + '</div>';
      if (sec === 'fld') {
        const bp = S.fieldingByPosition(pool);
        if (bp.length) {
          const hasC = bp.some((r) => r.pos === 'C');
          body += '<h3 style="margin:16px 0 8px">By position</h3><div class="scroll"><table><thead><tr><th>Pos</th><th>G</th><th>Inn</th><th>PO</th><th>A</th><th>E</th><th>FPCT</th>' + (hasC ? '<th>CS</th><th>CI</th>' : '') + '</tr></thead><tbody>' +
            bp.map((r) => '<tr><td><b>' + esc(r.pos) + '</b></td><td>' + r.g + '</td><td>' + (r.inn || '\u2014') + '</td><td>' + r.po + '</td><td>' + r.a + '</td><td>' + r.e + '</td><td>' + S.fmtRate(r.fpct) + '</td>' +
              (hasC ? '<td>' + (r.pos === 'C' ? r.cs : '\u2014') + '</td><td>' + (r.pos === 'C' ? r.ci : '\u2014') + '</td>' : '') + '</tr>').join('') +
            '</tbody></table></div><p class="hint">Inn counts only the innings you logged by inning.' + (hasC ? ' CS = caught stealing, CI = catcher\u2019s interference.' : '') + '</p>';
        }
      }
    }

    const chartList = CHARTS[sec];
    if (ui.chart[sec] === undefined || !chartList.some((c) => c[0] === ui.chart[sec])) ui.chart[sec] = chartList[0][0];
    const metric = ui.chart[sec];
    const chartSeg = chartList.length > 1 ? '<div class="seg" role="group" aria-label="Chart stat">' + chartList.map((c) => '<button type="button" data-action="chart" data-val="' + c[0] + '" aria-pressed="' + (metric === c[0]) + '">' + c[1] + '</button>').join('') + '</div>' : '';
    const trend = '<section class="card"><h3>Trend: running ' + chartList.filter((c) => c[0] === metric)[0][1] + '</h3>' + chartSeg + '<div class="chart-wrap">' + chartSvg(S.series(pool, metric, inn), metric) + '</div></section>';

    const rows = grp.filter((g) => g.games.some(HAS[sec])).map((g) => {
      const gt = compute(sec, g.games, inn);
      return '<tr><td>' + esc(g.season) + (g.team ? ' &middot; ' + esc(g.team) : '') + '</td>' + COLS[sec].map((c) => '<td>' + cell(gt, c) + '</td>').join('') + '</tr>';
    });
    const all = compute(sec, p.games, inn);
    const table = rows.length ? '<section class="card"><h3>Season by season</h3><div class="scroll"><table><thead><tr><th>Season</th>' + COLS[sec].map((c) => '<th>' + c[0] + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') +
      '<tr><td><b>Career</b></td>' + COLS[sec].map((c) => '<td><b>' + cell(all, c) + '</b></td>').join('') + '</tr></tbody></table></div></section>' : '';

    const log = S.sortGames(pool).reverse();
    const words = plainWords(sec, t, label, inn);
    const sc = seasonChanges(sec, grp, inn);
    const plain = words ? '<section class="card plain"><h3>What the numbers mean</h3>' + words + '</section>' : '';
    const changes = '<section class="card plain"><h3>Season over season</h3>' + (sc.length ? '<ul class="chg">' + sc.join('') + '</ul>' : '<p class="muted">Once you have two seasons with ' + { bat: 'batting', pit: 'pitching', fld: 'fielding' }[sec] + ' stats, you will see how this season compares with the last one.</p>') + '</section>';
    const bySeason = [], idx = {};
    log.forEach((g) => { const k = g.season; if (idx[k] === undefined) { idx[k] = bySeason.length; bySeason.push({ season: k, games: [] }); } bySeason[idx[k]].games.push(g); });
    const logBody = '<div class="row wrap fold-tools"><button type="button" class="btn ghost small" data-action="fold-all" data-val="1">Expand all</button><button type="button" class="btn ghost small" data-action="fold-all" data-val="0">Collapse all</button></div>' +
      bySeason.map((s, i) => fold(p.id + ':log:' + s.season, esc(s.season), plural(s.games.length, 'game'), '<ul class="games">' + s.games.map((g) => gameItem(g, true)).join('') + '</ul>', i === 0, 'fold-sub')).join('');
    const logCard = '<section class="card fold-card">' + fold(p.id + ':log', 'Game log <span class="muted small">(' + esc(label) + ')</span>', plural(log.length, 'game'), logBody, true) + '</section>';
    return path +
      '<section class="card"><div class="row between wrap" style="margin-bottom:12px"><h3 style="margin:0">Stats</h3><select aria-label="Season filter" data-setting="careerSeason" style="width:auto;min-height:40px"><option value="">All time</option>' +
      seasons.map((s) => '<option' + (s === ui.careerSeason ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></div>' +
      '<div class="seg" role="group" aria-label="Stat type">' + segBtn('bat', 'Batting') + segBtn('pit', 'Pitching') + segBtn('fld', 'Fielding') + '</div>' + body + '</section>' +
      plain + trend + changes + table + logCard +
      '<button class="btn ghost block" data-action="summary">Copy career summary</button><div style="height:16px"></div>';
  }

  function viewGoals(p) {
    const bs = S.badges(p.games), n = bs.filter((b) => b.earned).length;
    const badges = '<section class="card"><h3>Badges <span class="muted small">' + n + ' of ' + bs.length + '</span></h3><div class="badges">' + bs.map((b) =>
      '<div class="badge' + (b.earned ? ' on' : '') + '"><div class="ic" aria-hidden="true">' + b.icon + '</div><div><b>' + esc(b.name) + '</b><span>' + esc(b.desc) + '</span>' + (b.earned ? '<span style="color:var(--gold)">Earned ' + esc(fmtDate(b.date)) + '</span>' : '<span>Locked</span>') + '</div></div>').join('') + '</div></section>';

    const goals = p.goals.map((g) => {
      const m = S.metricById(g.metric), st = S.goalStatus(g, p.games, p.innings);
      const scope = g.scope === 'career' ? 'Career' : g.scope;
      const cur = st.value === null ? '—' : S.fmtMetric(g.metric, st.value);
      const tgt = S.fmtMetric(g.metric, g.target);
      const cmp = m.better === 'low' ? 'at or below ' + tgt : 'reach ' + tgt;
      return '<div class="goal' + (st.met ? ' met' : '') + '"><div class="row between"><div><b>' + esc(m.label) + '</b> <span class="muted small">&middot; ' + esc(scope) + '</span></div>' +
        '<button class="link small" data-action="delete-goal" data-id="' + esc(g.id) + '" aria-label="Delete goal ' + esc(m.label) + '">Delete</button></div>' +
        '<div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(st.pct * 100) + '"><span style="width:' + Math.round(st.pct * 100) + '%"></span></div>' +
        '<div class="small muted">' + (st.met ? '<span style="color:var(--good)">✓ Goal met!</span> ' : '') + 'Now ' + esc(cur) + ' &middot; goal: ' + esc(cmp) + '</div></div>';
    }).join('');
    return badges + '<section class="card"><div class="row between" style="margin-bottom:8px"><h3 style="margin:0">My goals</h3><button class="btn small" data-action="add-goal">+ Add goal</button></div>' +
      (goals || '<p class="muted">Set a target like 20 hits this season or a .300 average, and watch the bar fill up.</p>') + '</section>';
  }

  function viewAbout(p) {
    const edit = p ? '<section class="card" id="player-card"><h3>Player card</h3>' + playerForm(p) +
      '<div class="field" style="margin-top:14px"><label for="s-inn">Innings in a regulation game</label><select id="s-inn" data-setting="innings"><option value="6"' + (p.innings === 6 ? ' selected' : '') + '>6 innings</option><option value="7"' + (p.innings === 7 ? ' selected' : '') + '>7 innings</option></select><p class="hint">Used to calculate ERA. Check your league’s rules.</p></div></section>' : '';
    const sec = p ? '<section class="card"><h3>Player ID &amp; PIN</h3>' +
      '<p>Player ID <b class="pid">' + esc(fmtPid(p.pid)) + '</b></p>' +
      '<p class="muted small">Two players can share a name, so every card gets a random ID that tells them apart. It is not tied to a real person, and it appears on share cards.</p>' +
      (p.lock ? '<p><b>PIN is on.</b></p><div class="row wrap"><button class="btn ghost grow" data-action="lock-now">Lock now</button><button class="btn ghost grow" data-action="pin-change">Change PIN</button><button class="btn ghost grow" data-action="pin-remove">Remove PIN</button></div>'
        : (hasCrypto ? '<p><b>No PIN set.</b></p><button class="btn block" data-action="pin-set">Set a PIN</button>' : '<p class="muted">PINs need a secure (https) connection, so they are not available here.</p>')) +
      '<p class="hint">A PIN keeps teammates, siblings, and curious friends out of this diary on a shared device. It does not encrypt the data stored in this browser, and it travels with your backup file.</p></section>' : '';
    const backup = '<section class="card" data-tour="backup"><h3>Backup &amp; restore</h3><p class="muted">' + (ext.signedIn && ext.signedIn() ? 'Your stats are on this device and also saved online in your parent account. A backup file is still a good extra copy.' : 'Your stats live only in this browser. Export a backup file now and then, especially before clearing browser data or switching phones.') + '</p>' +
      (db.players.length ? '<p><b>Last backup:</b> ' + esc(backupAgo()) + (backupDue() ? ' <span style="color:var(--gold)">&middot; time for a new one</span>' : '') + '</p>' : '') +
      (ui.persist ? '<p class="hint">Browser storage protection is on, so your browser is less likely to clear this data on its own.</p>' : '') +
      '<div class="row wrap"><button class="btn grow" data-action="export">Export backup</button><button class="btn ghost grow" data-action="import">Import backup</button></div>' +
      (p && p.games.length ? '<button class="btn ghost block" data-action="export-csv" style="margin-top:8px">Export ' + esc(p.name) + '’s games (spreadsheet)</button>' : '') +
      '<p class="hint">The backup file is plain text (JSON) that can be read in any text editor and imported back here. The spreadsheet (CSV) opens in Excel, Numbers or Google Sheets.</p>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden></section>';
    const danger = (p ? '<button class="btn danger block" data-action="reset-player" style="margin-bottom:10px">Delete ' + esc(p.name) + '’s data</button>' : '') +
      (db.players.length ? '<button class="btn danger block" data-action="reset-all">Erase everything on this device</button>' : '');
    return '<section class="card hero"><p class="eyebrow">About</p><h2>A free diary for every ballplayer</h2>' +
      '<p class="muted">Plate 450 Diary helps players and parents keep a lasting record of batting, pitching and fielding across every season, from the first tee ball swing and beyond. It is free, with no paywall and no ads.</p></section>' +
      '<section class="card"><div class="row between"><div><b>Guided tour</b><br><span class="muted small">A quick walk through the app, one step at a time</span></div><button class="btn small" data-action="tour-start">Replay the tour</button></div></section>' +
      '<section class="card"><h3>Your privacy</h3><p><b>What is stored:</b> a name or nickname, a city and state or ZIP code, the stats you enter, a random Player ID, and (if you choose) a PIN. All of it stays on your device. By default nothing leaves your device, except anonymous counts (such as that the app was opened or a game was saved) that carry no name, ID or stats, and, only if you play the optional GearDown game, anonymous game moves that show you only as a position, like Catcher. If a parent or guardian chooses to sign in, the diary is also saved online under their email so it can follow them across devices.</p>' +
      '<p><b>What we mean by tracking.</b> We do not track individual players: no profiles, no following you across other sites or apps, no advertising or analytics cookies or third-party trackers, nothing sold or shared for advertising, and no link between anonymous counts and a name, device or account. We do count anonymous totals, such as how many times the app was opened or a game was saved, so we can see where the diary is used and improve it. The full definition is in the <a href="#terms">Terms &amp; Privacy Notice</a>.</p>' +
      '<p><b>What we never ask for:</b> birthdates, phone numbers, photos, passwords, or payment info. An email address is asked for only if a parent or guardian turns on online saving.</p>' +
      '<p class="muted small">Clearing your browser data erases it, so keep a backup. Read the full <a href="#terms">Terms &amp; Privacy Notice</a>.' + (db.terms ? ' You agreed to version ' + db.terms.v + ' on ' + esc(db.terms.at) + '.' : '') + '</p></section>' +
      '<section class="card"><h3>Coaches, trainers &amp; teams</h3><p class="muted">Find a trainer, clinic or travel ball team, or request a listing (listings are reviewed and approved first).</p><div class="row wrap dir-btns"><a class="btn grow" href="#learn/directory">Browse directory</a><a class="btn ghost grow" href="#find-list">Request a listing</a></div></section>' +

      '<section class="card"><h3>Print sheets</h3><p class="muted">Take a paper game sheet or season grid to the field, then enter the numbers later.</p><a class="btn block" href="#print">Open printable sheets</a></section>' +
      edit + sec + (ext.aboutCard ? ext.aboutCard(p) : '') + backup + (danger ? '<section class="card"><h3>Reset</h3>' + danger + '</section>' : '') +
      '<section class="card"><h3>The fine print</h3><p class="muted small">Plate 450 Diary is owned and operated by Plate 450, LLC, a California limited liability company. Plate 450 and Plate 450 Diary are trademarks of Plate 450, LLC. It is an independent project. It is not affiliated with or endorsed by Little League International, GameChanger, Sports Connect, or any league. Stats are self-reported by families and are not official records. Accessibility: large tap targets, keyboard navigation, and screen reader labels are built in; tell us if something is hard to use.</p></section>' + footer();
  }

  function viewCard(c) {
    const f = cardFacts(c), info = {};
    S.badges([]).forEach((b) => { info[b.id] = b; });
    const mine = player();
    return '<section class="card hero"><p class="eyebrow">' + esc([c.k, c.lv].filter(Boolean).join(' · ') || 'Player card') + '</p><h2>' + esc(c.n) + '</h2>' +
      '<p class="muted">' + esc([c.j ? '#' + c.j : '', c.ps, c.t, c.l, plural(c.g, 'game')].filter(Boolean).join(' · ')) + '</p>' + (c.id ? '<p class="small">Player ID <b class="pid">' + esc(fmtPid(c.id)) + '</b></p>' : '') +
      '<div class="stats">' + f.heads.map((h) => '<div class="stat"><b>' + esc(h[1]) + '</b><span>' + esc(h[0]) + '</span></div>').join('') + '</div>' +
      '<div class="stats four">' + f.rows.map((r) => '<div class="stat"><b>' + esc(r[1]) + '</b><span>' + esc(r[0]) + '</span></div>').join('') + '</div>' +
      (c.b.length ? '<div class="chips">' + c.b.map((id) => '<span class="chip">' + info[id].icon + ' ' + esc(info[id].name) + '</span>').join('') + '</div>' : '') + '</section>' +
      '<section class="card"><h3>' + (mine ? 'Welcome back' : 'Think you can top that?') + '</h3>' +
      '<p class="muted">' + (mine ? 'This card was shared with you.' : 'Build your own player card in under a minute. Free, no sign-up, and no email or birthday needed.') + '</p>' +
      '<button class="btn block" data-action="go" data-to="' + (mine ? 'career' : 'home') + '">' + (mine ? 'Back to my diary' : 'Create my card →') + '</button></section>' + footer();
  }

  /* ---------- Game IQ simulator ---------- */
  const POS_XY = { bat: [80, 152], '1': [146, 104], '2': [100, 58], '3': [54, 104], P: [100, 106], C: [100, 166], '1B': [138, 98], '2B': [122, 74], SS: [78, 74], '3B': [62, 98], LF: [34, 46], CF: [100, 22], RF: [166, 46] };
  const POS_NAME = { bat: 'the batter', '1': 'the runner on first', '2': 'the runner on second', '3': 'the runner on third', P: 'the pitcher', C: 'the catcher', '1B': 'the first baseman', '2B': 'the second baseman', SS: 'the shortstop', '3B': 'the third baseman', LF: 'the left fielder', CF: 'the center fielder', RF: 'the right fielder' };
  const BASE_XY = [[146, 104], [100, 58], [54, 104]], BASE_WORD = ['first', 'second', 'third'];
  function iqData(p) { return p ? p.iq : (ui.simGuest || (ui.simGuest = emptyIq())); }
  function sitLabel(t) {
    const on = BASE_WORD.filter((w, i) => t.b[i]);
    return 'Baseball diamond. ' + (on.length ? 'Runners on ' + on.join(' and ') + '.' : 'Bases empty.') + ' ' + t.outs + (t.outs === 1 ? ' out' : ' outs') + '. You are ' + POS_NAME[t.you] + '.';
  }
  function diamondSvg(t) {
    const bag = (xy, on) => '<polygon class="bag' + (on ? ' on' : '') + '" points="' + xy[0] + ',' + (xy[1] - 8) + ' ' + (xy[0] + 8) + ',' + xy[1] + ' ' + xy[0] + ',' + (xy[1] + 8) + ' ' + (xy[0] - 8) + ',' + xy[1] + '"/>';
    const y = POS_XY[t.you];
    return '<svg class="diamond" viewBox="0 12 200 156" role="img" aria-label="' + esc(sitLabel(t)) + '">' +
      '<path class="grass" d="M100 150 L190 60 A127 127 0 0 0 10 60 Z"/>' +
      '<polygon class="dirt" points="100,152 162,98 100,40 38,98"/><polygon class="turf" points="100,138 140,102 100,66 60,102"/>' +
      '<circle class="mound" cx="100" cy="104" r="7"/><line class="chalk" x1="100" y1="150" x2="190" y2="60"/><line class="chalk" x1="100" y1="150" x2="10" y2="60"/>' +
      BASE_XY.map((xy, i) => bag(xy, t.b[i])).join('') +
      '<polygon class="plate" points="100,144 107,150 104,157 96,157 93,150"/>' +
      t.b.map((on, i) => on ? '<circle class="runner" cx="' + BASE_XY[i][0] + '" cy="' + BASE_XY[i][1] + '" r="6"/>' : '').join('') +
      '<circle class="you" cx="' + y[0] + '" cy="' + y[1] + '" r="12"/></svg>';
  }
  function scoreboard(t) {
    return '<div class="sb"><div><b>Inning ' + t.inn + '</b></div><div class="outs" role="img" aria-label="' + t.outs + (t.outs === 1 ? ' out' : ' outs') + '">' +
      [0, 1, 2].map((i) => '<i class="out' + (i < t.outs ? ' on' : '') + '"></i>').join('') + '<span>' + t.outs + (t.outs === 1 ? ' out' : ' outs') + '</span></div>' +
      '<div>Us <b>' + t.us + '</b> &ndash; <b>' + t.them + '</b> Them</div>' + (t.cnt ? '<div>Count <b>' + esc(t.cnt) + '</b></div>' : '') + '</div>';
  }
  function iqRankBlock(d) {
    const total = Sim.SCENARIOS.length, m = Sim.masteredCount(d.r), rk = Sim.rank(m, total);
    return '<div class="rank"><div class="rank-ic" aria-hidden="true">' + rk.icon + '</div><div class="grow"><b>' + esc(rk.name) + '</b>' + (d.ms ? ' <span class="chip">👑 Game IQ Master</span>' : '') + '<span class="muted small"> &middot; ' + m + ' of ' + total + ' situations mastered</span>' +
      '<div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(rk.pct * 100) + '"><span style="width:' + Math.round(rk.pct * 100) + '%"></span></div>' +
      '<div class="small muted">' + (rk.next ? rk.need + ' more to reach ' + esc(rk.next) : 'Top rank reached!') + ' &middot; ' + d.xp + ' XP (experience points)' + (d.best ? ' &middot; best streak ' + d.best : '') + '</div></div></div>';
  }
  /* Situation of the day: one scenario per calendar day, the same for everyone. The streak is days in a row played; missing a day simply starts a new run. */
  function dailyId() {
    const ids = Sim.ids(); if (!ids.length) return '';
    const t = today(); let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 1000003;
    return ids[h % ids.length];
  }
  function dailyDone(d) { return !!d.dy && d.dy.l === today(); }
  function dailyStreak(d) {
    if (!d.dy || !d.dy.l) return 0;
    const y = new Date(); y.setDate(y.getDate() - 1);
    return d.dy.l === today() || d.dy.l === y.getFullYear() + '-' + pad(y.getMonth() + 1) + '-' + pad(y.getDate()) ? d.dy.s : 0;
  }
  function dailyCard(d, compact) {
    if (!Sim.SCENARIOS.length) return '';
    const done = dailyDone(d), s = dailyStreak(d);
    const line = done ? '✓ Done today. Come back tomorrow for a new one.' : 'One quick situation. Make the call.';
    return '<section class="card daily"><div class="row between"><div><b>📅 Situation of the day</b><br><span class="muted small">' + line + (s >= 2 ? ' &middot; <b>' + s + ' days in a row</b>' : '') + '</span></div>' +
      '<button class="btn small' + (done ? ' ghost' : '') + '" data-action="sim-daily">' + (done ? 'Replay' : 'Play') + '</button></div></section>';
  }
  /* My Idol: a poster-style badge for a favorite MLB or AUSL player. Names are typed by the player, or picked from a list for signed-in users. */
  function idolLink(i) {
    return i.lg === 'AUSL' ? 'https://theausl.com/' : 'https://www.mlb.com/search?q=' + encodeURIComponent(i.n);
  }
  function idolCard(p) {
    const i = p.idol, col = COLORS[p.color] || COLORS.gold;
    if (!i) return '<section class="card" data-tour="idol"><div class="row between"><div><b>🖼️ My Idol</b><br><span class="muted small">Stick a favorite player on your wall.</span></div><button class="btn small ghost" data-action="idol-edit">Add</button></div></section>';
    return '<section class="card idol" data-tour="idol" style="--team:' + col.acc + '"><div class="idol-mat"><div class="idol-frame"><div class="idol-canvas"><p class="eyebrow">My Idol</p><h3>' + esc(i.n) + '</h3><div class="idol-rule"></div><span class="idol-tag">' + esc(i.lg) + '</span></div></div></div>' +
      '<div class="row wrap" style="margin-top:12px"><a class="btn small grow" href="' + esc(idolLink(i)) + '" target="_blank" rel="noopener noreferrer">' + (i.lg === 'AUSL' ? 'AUSL website' : 'See stats on MLB.com') + ' &#8599;</a><button class="btn small ghost" data-action="idol-edit">Change</button></div>' +
      '<p class="hint">Not affiliated with or endorsed by any league, team or player.</p></section>';
  }
  function idolModal(list) {
    const p = player(), i = p.idol || { n: '', lg: 'MLB' };
    const pick = list && list.length ? '<div class="field"><label for="idol-pick">Pick from the list</label><select id="idol-pick" name="pick"><option value="">Choose a player</option>' +
      list.map((x, k) => '<option value="' + k + '">' + esc(x.n) + ' (' + esc(x.lg) + ')</option>').join('') + '</select></div><p class="hint">Or type any name below.</p>' : '';
    openModal('<h3>My Idol</h3><form data-form="idol" novalidate><div class="error" data-errbox hidden role="alert"></div>' + pick +
      '<div class="field"><label for="idol-n">Player name</label><input id="idol-n" name="n" maxlength="40" autocomplete="off" value="' + esc(i.n) + '"></div>' +
      '<div class="field"><label for="idol-lg">League</label><select id="idol-lg" name="lg">' + IDOL_LEAGUES.map((x) => '<option' + (x === i.lg ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></div>' +
      (list === null ? '<p class="hint">Sign in (About tab) to pick from a list of players. This stays on this device unless a parent signs in.</p>' : '') +
      '<div class="actions">' + (p.idol ? '<button type="button" class="btn ghost" data-action="idol-clear">Remove</button>' : '') + '<button type="button" class="btn ghost" data-action="modal-close">Cancel</button><button class="btn" type="submit">Save</button></div></form>' +
      '');
    ui.idolList = list || [];
  }
  function iqHomeCard(p) {
    if (!Sim.SCENARIOS.length) return '';
    const m = Sim.masteredCount(p.iq.r), rk = Sim.rank(m, Sim.SCENARIOS.length);
    return '<div data-tour="daily">' + dailyCard(p.iq) + '</div><section class="card"><div class="row between"><div><b>' + rk.icon + ' Game IQ: ' + esc(rk.name) + '</b><br><span class="muted small">' + m + ' of ' + Sim.SCENARIOS.length + ' situations mastered</span></div><a class="btn small" href="#iq">Train</a></div></section>';
  }
  function viewIq(p) {
    if (ui.sim.pid !== (p ? p.id : '')) { ui.sim.round = null; ui.sim.pid = p ? p.id : ''; }
    const d = iqData(p), r = ui.sim.round;
    if (r && !r.done) return viewIqQuestion(d, r);
    if (r && r.done) return viewIqSummary(p, d, r);
    return viewIqMenu(p, d);
  }
  function viewIqMenu(p, d) {
    if (!Sim.SCENARIOS.length) return emptyState('🧢', 'No situations yet', 'The coaches are still writing the playbook. Check back soon.', '<a class="btn" href="#learn">Back to Learn</a>') + footer();
    const cats = Sim.CATS.map((c) => {
      const list = Sim.inCat(c.id, ui.sim.lvl), m = list.filter((x) => d.r[x.id] && d.r[x.id][2]).length;
      return '<button class="cat" data-action="sim-start" data-cat="' + c.id + '"><span class="cat-ic" aria-hidden="true">' + c.icon + '</span><span class="grow"><b>' + esc(c.name) + '</b><span class="muted small">' + m + ' of ' + list.length + ' mastered</span></span><span class="cat-go" aria-hidden="true">&rsaquo;</span></button>';
    }).join('');
    const lv = Number(ui.sim.lvl) || 0;
    const lvlChips = '<div class="chips lvl" role="group" aria-label="League level" style="margin:14px 0 0"><button class="chip' + (lv ? '' : ' on') + '" data-action="sim-lvl" data-v="0" aria-pressed="' + !lv + '">All</button>' +
      [1, 2, 3].map((n) => { const l = Sim.inCat('mix', n), m = l.filter((x) => d.r[x.id] && d.r[x.id][2]).length; return l.length ? '<button class="chip' + (lv === n ? ' on' : '') + '" data-action="sim-lvl" data-v="' + n + '" aria-pressed="' + (lv === n) + '">' + Sim.LEVELS[n] + ' <span class="small">' + m + '/' + l.length + '</span></button>' : ''; }).join('') + '</div>' +
      '<p class="hint">' + (lv ? '<b>' + Sim.LEVELS[lv] + '</b>: ' + esc(Sim.LEVEL_INFO[lv]) + '. ' : '') + 'A is the basics, AA is tougher, AAA is big-league smarts.</p>';
    return '<section class="card hero"><p class="eyebrow">Game IQ Simulator</p><h2>Make the call.</h2>' +
      '<p class="muted">Real game situations. Pick the best play, learn why, and come back to the ones you missed until you have mastered them. Great ballplayers win with their heads, not just their arms.</p>' +
      iqRankBlock(d) + '<p class="hint"><b>XP = experience points.</b> You earn them every time you make the right call.</p></section>' + dailyCard(d) + '<section class="card"><h3>League level</h3>' + lvlChips + '<button class="btn block" data-action="sim-start" data-cat="mix" style="margin-top:14px">Play a 5-question round &rarr;</button></section>' +
      '<section class="card"><h3>Practice by skill</h3><div class="cats">' + cats + '</div></section>' +
      (p ? '' : '<section class="card"><h3>Keep your progress</h3><p class="muted">Create a free player card to save your Game IQ. No email or birthday needed.</p><button class="btn ghost block" data-action="go" data-to="home">Create my card</button></section>') + footer();
  }
  function viewIqQuestion(d, r) {
    const sc = Sim.byId(r.ids[r.i]), order = r.orders[r.i], answered = r.picked >= 0, cat = Sim.catOf(sc.cat), last = r.i + 1 >= r.ids.length;
    const dots = r.ids.map((id, k) => '<i class="dot' + (k < r.results.length ? (r.results[k] ? ' ok' : ' no') : (k === r.i ? ' cur' : '')) + '"></i>').join('');
    const opts = order.map((oi, k) => {
      let cls = 'opt';
      if (answered) { if (oi === sc.ans) cls += ' right'; else if (k === r.picked) cls += ' wrong'; }
      return '<button class="' + cls + '" data-action="sim-pick" data-i="' + k + '"' + (answered ? ' disabled' : '') + '><b>' + 'ABCD'[k] + '</b><span>' + esc(sc.opts[oi]) + '</span></button>';
    }).join('');
    let fb = '';
    if (answered) {
      const ok = r.last && r.last.ok;
      fb = '<div id="sim-feedback" class="feedback ' + (ok ? 'good' : 'bad') + '" role="status"><b>' + (ok ? 'Great read!' + (r.last.xp ? ' +' + r.last.xp + ' XP' : '') : 'Not this time. Here is the play:') + '</b>' +
        (ok ? '' : '<p class="best">' + esc(sc.opts[sc.ans]) + '</p>') + '<p>' + esc(sc.why) + '</p><p class="tipline">Remember: ' + esc(sc.tip) + '</p>' +
        '<button class="btn block" data-action="sim-next">' + (last ? 'See my results' : 'Next situation &rarr;') + '</button></div>';
    }
    return '<div class="row between" style="margin-bottom:8px"><button class="link small" data-action="sim-menu">&larr; Menu</button><span class="muted small">Question ' + (r.i + 1) + ' of ' + r.ids.length + '</span></div>' +
      '<div class="dots" aria-hidden="true">' + dots + '</div>' +
      '<section class="card"><div class="chips"><span class="chip">' + cat.icon + ' ' + esc(cat.name) + '</span><span class="chip">' + esc(Sim.LEVELS[sc.lvl]) + '</span></div>' +
      scoreboard(sc.sit) + diamondSvg(sc.sit) + '<p class="hint" style="text-align:center">Gold ring: you &middot; Orange dots: runners</p>' +
      '<h3 class="sim-q">' + esc(sc.q) + '</h3><div class="opts" role="group" aria-label="Answer choices">' + opts + '</div>' + fb + '</section>';
  }
  function viewIqSummary(p, d, r) {
    const ok = r.results.filter(Boolean).length, n = r.ids.length;
    const stars = ok === n ? 'Perfect round!' : ok >= n - 1 ? 'Great round!' : ok >= Math.ceil(n / 2) ? 'Solid round.' : 'Keep training. Every miss is a lesson.';
    const rows = r.ids.map((id, k) => {
      const sc = Sim.byId(id), c = Sim.catOf(sc.cat);
      return '<li class="' + (r.results[k] ? 'ok' : 'no') + '"><span class="mark" aria-label="' + (r.results[k] ? 'Correct' : 'Missed') + '">' + (r.results[k] ? '✓' : '✗') + '</span><div><b>' + c.icon + ' ' + esc(c.name) + '</b><br><span class="muted small">' + esc(sc.tip) + '</span></div></li>';
    }).join('');
    const rk = Sim.rank(Sim.masteredCount(d.r), Sim.SCENARIOS.length);
    return '<section class="card hero"><p class="eyebrow">' + (r.daily ? 'Situation of the day' : 'Round complete') + '</p><h2>' + (r.daily ? (ok ? 'Nice read!' : 'Good try. Now you know.') : ok + ' of ' + n + ' correct') + '</h2>' + (r.daily && r.dayStreak >= 2 ? '<p><b>📅 ' + r.dayStreak + ' days in a row!</b></p>' : '') + '<p class="muted">' + stars + '</p>' +
      '<div class="stats"><div class="stat"><b>' + ok + '/' + n + '</b><span>Score</span></div><div class="stat"><b>+' + r.xp + '</b><span>XP (experience points)</span></div><div class="stat"><b>' + r.best + '</b><span>Best streak</span></div></div></section>' +
      '<section class="card"><h3>This round</h3><ul class="recap">' + rows + '</ul></section>' +
      '<section class="card">' + iqRankBlock(d) + '</section>' +
      (p ? '' : '<section class="card"><h3>Save your Game IQ</h3><p class="muted">You are playing as a guest. Create a free player card and this progress comes with you.</p><button class="btn block" data-action="go" data-to="home">Create my card</button></section>') +
      '<div class="row wrap">' + (r.daily ? '<button class="btn grow" data-action="sim-start" data-cat="mix">Play a 5-question round</button>' : '<button class="btn grow" data-action="sim-start" data-cat="' + esc(r.cat) + '">Play again</button>') + '<button class="btn ghost grow" data-action="sim-menu">Menu</button></div><div style="height:16px"></div>';
  }

  function viewLock(p) {
    return '<section class="card hero"><p class="eyebrow">&#128274; Locked</p><h2>Hi, ' + esc(p.name) + '!</h2>' +
      '<p class="muted">Enter your PIN to open this diary. <span class="pid">' + esc(fmtPid(p.pid)) + '</span></p>' +
      '<form data-form="unlock" novalidate><div class="error" data-errbox hidden role="alert"></div>' +
      '<div class="field"><label for="ul-pin">PIN</label><input id="ul-pin" name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div>' +
      '<button class="btn block" type="submit">Unlock</button></form>' +
      '<div class="row wrap" style="margin-top:10px">' + (db.players.length > 1 ? '<button class="btn ghost grow" data-action="open-players">Switch player</button>' : '') +
      '<button class="btn ghost grow" data-action="forgot-pin">Forgot PIN?</button></div></section>' + footer();
  }

  function viewTerms() {
    const em = esc(CONTACT_EMAIL);
    const mail = CONTACT_EMAIL ? '<a href="mailto:' + em + '">' + em + '</a>' : 'the contact details on the site where you found this app';
    const row = (a, b, c) => '<tr><td data-label="Who">' + a + '</td><td data-label="Why">' + b + '</td><td data-label="What they receive">' + c + '</td></tr>';
    return '<section class="card hero"><p class="eyebrow">Version ' + TERMS_V + ' &middot; In plain English</p><h2>Terms &amp; Privacy</h2>' +
      '<p class="muted">Plate 450 Diary is a free stat diary from Plate 450 for baseball and softball players of all ages, with their families and coaches. There are no ads, no purchases, no chat, no public profiles, and no tracking of individual players. It is built to be suitable for everyone, including our youngest ballplayers.</p></section>' +

      '<section class="card terms"><h3>Privacy notice</h3>' +
      '<p><b>The short version:</b> every feature works with no account, and by default everything you enter stays in your own browser, where we cannot see it. The only things the app sends us without an account are anonymous counts, such as that the app was opened or a game was saved, never names, stats or any ID, and, only if someone chooses to play the optional GearDown game, anonymous game moves (section 2). If a parent or guardian chooses to sign in with their email, the diary is also saved on our online service so it can follow the family across devices. We do not sell your information, show ads, or use trackers.</p>' +
      '<div style="border-left:4px solid var(--gold);padding:8px 12px;margin:12px 0"><p><b>What we mean by tracking.</b> We do not track individual players. That means we do not build a profile of a person, follow anyone across other sites or apps, use advertising or analytics cookies or third-party trackers, sell or share personal information for advertising, or link anonymous usage counts to a name, device or account.</p>' +
      '<p>We do measure two things: anonymous counts (a visit, a saved game, an optional source label, and a city, state or ZIP if one was typed), and, for optional parent accounts, totals such as how many accounts logged a game recently and which leagues’ links brought them. We use these only to understand overall use and improve the platform and player experience. We may share them only as aggregated totals that identify no one, as described in section 3. Additional details are in sections 2 and 4.</p></div>' +
      '<p class="muted small">This summary is for orientation. The sections below are the operative terms.</p>' +

      '<h4>1. Who we are and where this applies</h4><p>Plate 450 Diary is made by Plate 450, LLC, a California limited liability company (Plate 450, we, us), the business responsible for the information described here. It is offered to families in the United States and is not written as a privacy notice under the laws of any other country. You can reach a person about anything on this page at ' + mail + '.</p>' +

      '<h4>2. What we collect</h4>' +
      '<p><b>On your device only (the default).</b></p><ul><li>A name or nickname, and an optional city and state or ZIP code</li><li>The games and stats you enter, your goals, Game IQ progress, and the review notes you write about each game</li><li>Optional extras you choose: a jersey number, favorite position, team color, and the name of a favorite pro player (“My Idol”, not affiliated with or endorsed by any league, team or player)</li><li>A random Player ID made on your device</li><li>If you choose one, a scrambled (hashed) PIN and recovery code</li></ul>' +
      '<p><b>Anonymous usage counts, with or without an account.</b> So we can see how the diary is used and where to focus our outreach, the app sends small anonymous counts:</p><ul><li>That the app was opened (at most once a day on a device), and that a game was saved (a count only, never the game’s contents or stats)</li><li>A label showing which link or QR code brought the visit (for example, a league’s flyer)</li><li>The city, state and ZIP code, only if someone typed them on a player card</li></ul>' +
      '<p>These counts are never sent with a name, nickname, Player ID, team, jersey number, stats, device identifier or email address, and we do not store an IP address with them. We keep the individual counts for 12 months, then delete them. Totals that cannot be traced to a person may be kept longer. A place such as a city or ZIP code appears in any report we share outside Plate 450 only when at least five counts are behind it; otherwise it is combined into the state or “unknown”.</p>' +
      '<p><b>Only if a parent or guardian signs in.</b> Their email address, the date and version of the Terms they agreed to, and an online copy of the diary described above (including any PIN hash). Sign-in uses a one-time code sent to that email, so there is no password. We also keep a record of each version of the Terms the parent or guardian agrees to, with the date. To understand overall use we count totals from accounts, such as how many accounts logged a game in the last 30 days; we use the saved game dates only to produce those totals and not to profile a person, and we never join them to the anonymous counts above. If you came through a league’s link or QR code, we also note that link’s label (usually a league’s name) on the new account, only to count how many accounts each league brings. We never show it for a single family, and it is deleted with the account.</p>' +
      '<p><b>Only if an adult sends a directory listing request.</b> The business details typed into the request form: the name of the business, program or team, a description, services, ages, city, state and ZIP codes, website, business email and phone, and notes. These are sent to our listing inbox when the Send button is tapped. They are meant to be published if we approve them, so please do not include anything private. Never include player names or any child’s details.</p>' +
      '<p><b>Only if someone plays GearDown (an optional game for 2 to 4 invited friends, when it is turned on).</b> GearDown never reads or writes a player’s stats and needs no account. To run a game, our online service stores a random game code; for each player, a random token made on their device (kept only as a one-way scrambled value), the baseball or softball position they were dealt (such as Catcher), where they hid their gear, and whether they are still in; and each pitch (who pitched at whom, which square, and whether it was a strike or a ball). It stores no names, nicknames, email addresses, text or photos. A new random token is made for every game, so a game is not linked to a person, a diary, a device or other games. There is no chat, not even preset phrases. We also keep a one-way scrambled version of the visitor’s IP address for up to two days, only to limit how many games one visitor can start, and a Cloudflare Turnstile check runs when a game is started. A game stays with the browser it was started in and cannot be continued elsewhere. Anyone who has a game’s code can join an open game, so a parent or guardian should send invites and share a code only with friends they know.</p>' +
      '<p><b>Optional features switch.</b> So we can turn an optional feature such as GearDown off quickly, the app asks our online service, at most once an hour, whether each optional feature is turned on. The request carries no name, ID or diary information, only the ordinary request details described under Technical data.</p>' +
      '<p><b>Technical data.</b> Like any website, the services that deliver the pages and run the online account (see section 5) may record technical details such as an IP address when a request is made. We do not use those logs to identify or follow anyone.</p>' +
      '<p><b>Never collected:</b> birthdates or ages; phone numbers or home addresses (other than a business’s listing details); photos, video, microphone or camera access; precise location (GPS); payment information; advertising data, cookies, third-party trackers, fonts or scripts; or any tool that follows a person across sites or apps. The only measurements we do are the anonymous counts described above and the GearDown game data described above, which is kept only for 7 days after a game’s last move. We do not ask for health or injury details, so please do not type them into notes.</p>' +

      '<h4>3. What we do not do</h4><p>We do not sell or rent personal information, or share it for advertising. We do not show ads or send data to ad networks. We do not track you across other sites or apps. We do not use diary content to train machine-learning models. We do not use information in ways materially different from the purposes below without telling you first and, where the law requires it, getting consent.</p>' +
      '<p>We may publish or share aggregated totals that identify no one, such as how many players use the diary in a state. They never include names, Player IDs, email addresses or anything that identifies a person, and we do not try to re-identify them.</p>' +

      '<h4>4. How we use information</h4><ul><li>To run the diary, draw your trends and plans, and let you print or share what you choose.</li><li>To save and restore a diary across devices, if a parent or guardian signs in.</li><li>To compare stats in Match Up. When you choose to share an invite, the link, image or QR code holds only your name (if you leave Show my name on), the stretch of games and the stats you picked. Nothing is uploaded, and we cannot see who opens it. Friends you save from an invite stay on your device (up to 10), and the other player’s numbers are never sent anywhere.</li><li>To understand overall use of the diary, including where families find it, and to improve the platform and player experience, using the anonymous counts in section 2 and, for accounts, totals such as how many accounts logged a game recently and which leagues’ links brought them.</li><li>To run GearDown: to deal positions, check each move, answer each pitch and show the result to the players in that game, and to limit abuse.</li><li>To remind you, inside the app and on your device, to back up your diary. These reminders send nothing to us.</li><li>To answer messages sent to us, keep the service secure, fix faults and prevent abuse.</li><li>To meet legal obligations.</li></ul>' +

      '<h4>5. Who else handles information</h4><p>Only service providers that run the site for us, and only for that purpose:</p>' +
      '<table class="ptable"><thead><tr><th>Who</th><th>Why</th><th>What they receive</th></tr></thead><tbody>' +
      row('GitHub Pages', 'Delivers the web pages', 'Ordinary request details (such as IP address). It does not receive your diary.') +
      row('Supabase', 'Online accounts and storage (only if a parent signs in), a small function that passes listing requests to our inbox, a small function that receives the anonymous usage counts, a small function that runs GearDown games, and the on/off switch for optional features', 'The parent’s email and the online copy of the diary. For a listing request: the request text, plus a one-way scrambled version of the sender’s IP address kept for up to two days to limit how many requests one person can send. For usage counts: the counts described in section 2, with no IP address stored. For GearDown: the game data described in section 2, plus a one-way scrambled version of the visitor’s IP address kept for up to two days to limit how many games one visitor can start.') +
      row('Cloudflare Turnstile', 'Checks that a sign-in or listing request comes from a person and not a robot (only when a parent signs in, an adult sends a listing request or someone starts a GearDown game)', 'Ordinary request details (such as IP address) and a browser check. No diary or account information.') +
      row('Email delivery service (Resend)', 'Sends the one-time approval code, and delivers listing requests to our listing inbox', 'The parent’s email address and the code message. For a listing request: the business details typed into the form, including the business email and phone.') +
      row('Our email provider', 'Replying to messages sent to Contact Us', 'Your email address and what you write.') +
      row('Domain registrar', 'Holds the plate450.com name', 'No diary or account information.') + '</tbody></table>' +
      '<p>We may also disclose information if the law requires it, to protect the safety of users, or in a merger, acquisition, financing or sale of the business or its assets, in which case the information may be transferred and we will give notice before it becomes subject to a different policy.</p>' +

      '<h4>6. How long we keep it</h4><ul><li><b>On your device:</b> until you erase it or clear your browser data. That is in your hands.</li><li><b>Online copy and account:</b> until a parent or guardian deletes the account. If an account is not used for 24 months, we will email the parent or guardian, and delete the account and its online copy 30 days later unless they sign in. Residual copies may remain in provider backups for a short time afterward.</li><li><b>Record of Terms you agreed to:</b> on your device until you erase it; for an account, with the account, and deleted when the account is deleted.</li><li><b>GearDown games:</b> deleted 7 days after the last move; a game that is never started is deleted after 24 hours; the scrambled IP address used for limits is deleted after two days.</li><li><b>Anonymous usage counts:</b> individual counts for 12 months, then deleted. Totals that cannot be traced to a person may be kept longer.</li><li><b>Messages to us:</b> only as long as needed to help, then deleted.</li><li><b>Listing requests:</b> kept in our listing inbox only as long as needed to review them and keep a listing accurate, then deleted.</li><li><b>Provider server logs:</b> kept briefly by those providers under their own policies.</li></ul>' +

      '<h4>7. Your choices and rights</h4><p>Wherever you live in the United States, you (or, for a child, the parent or guardian) can:</p><ul><li>Use the app with no account at all. This is the most private option and no feature is withheld for choosing it.</li><li>See, correct or delete any game or goal directly in the app, and export a full backup file, or a spreadsheet (CSV) of a player’s games, from About.</li><li>Delete the online account and copy from About, Delete my online account. This is immediate and cannot be undone. The diary on the device stays unless you also erase it.</li><li>Ask us at ' + mail + ' what we hold about you, for a correction or deletion, or for a copy in a portable format. We confirm the request comes from the account email, respond within 45 days, and never charge for it. If we decline, you can appeal by replying, and you can contact your state Attorney General.</li></ul>' +
      '<p>Several states, including California, Virginia, Colorado, Connecticut, Utah, Texas, Oregon and Montana, give residents extra privacy rights. We offer the rights above to every US resident. Because we do not sell or share information for advertising, there is nothing to opt out of.</p>' +
      '<p>The anonymous counts in section 2 cannot be linked to a person, so we cannot look up, correct or delete the counts of one person. Because they are anonymous, they are not tied to your account.</p>' +

      '<h4>8. Children</h4>' +
      '<p><b>The short version:</b> a child can use Plate 450 Diary fully with no account. Then the only things we receive are the anonymous counts described in section 2, which carry no name, ID or stats, and, only if they play GearDown, anonymous game moves. An online account has to be held by a parent or guardian.</p>' +
      '<ul><li><b>No account, almost no collection.</b> Used without signing in, everything a child enters stays in their own browser and is never sent to us. The only exceptions are the anonymous counts in section 2 and, only if they play the optional GearDown game, the anonymous game moves described there. Neither is linked to a child, and GearDown shows players only as baseball or softball positions.</li><li><b>Accounts are for parents and guardians (18 years or older).</b> A player under 13 must never create an account or enter their own email. The app asks who is setting it up before offering sign-in, and an approval code goes to the parent or guardian’s email. The only account information stored is that email address. We cannot confirm who owns an inbox, so please use your own email and do not give the code to a child unless you have approved the account. By creating an account, you confirm that you are the parent or legal guardian of every player in it.</li><li><b>One account, every player.</b> A parent or guardian’s account holds all of the family’s players. They can review, correct, export or delete everything at any time.</li><li><b>No contact with strangers.</b> There is no chat, comments, public profiles or messaging. GearDown has no chat, not even preset phrases, no names and no photos, and it is by invitation only through a code, link or QR code that a parent or guardian should send. Because anyone holding a code can join an open game, please share a code only with friends you know.</li><li>If a child signed up without permission, we will delete the account and its data. If you think this happened, email ' + mail + ' and we will act promptly.</li><li><b>Other people in a diary.</b> Opponent and team names are free text. Please use first names or initials only and never add other people’s contact details or personal information.</li><li><b>Sharing is the family’s choice.</b> A share card or link contains only what is shown on the card (never the Player ID), and anyone with the link can see it. Please think before posting publicly.</li></ul>' +

      '<h4>9. Security</h4><p>Traffic between the app and the online service uses HTTPS, and each online diary can be read only by its own account. We are straight about the limits: the online copy is not end-to-end encrypted and we can technically access it, a PIN is a privacy lock and not encryption, and no system is perfectly secure. Technology is unpredictable, and despite our best efforts, data can be lost, damaged or exposed. The most protective choice is using the app without an account. Write down your recovery code, because we cannot reset a PIN for you.</p>' +

      '<h4>10. Directory of trainers, coaches and teams</h4><p>The Learn section includes a directory of trainers, coaches, clinics, facilities and travel ball teams. Listings are added by hand at the request of the businesses and teams themselves and contain business contact details only, never player information. We do not run background checks, verify credentials or results, or endorse anyone listed, and we are not part of any agreement between you and a listing. Do your own research, meet in public or with other families, and never let a child arrange anything alone: a parent or guardian should always make the contact. Links go to outside websites with their own rules and privacy practices.</p>' +
      '<p>Adults who run a business, program or team can ask to be listed. If you tap Send on the request form, the business details you typed (including your business email and phone) are emailed to our listing inbox so we can review them by hand; if you use Email it or Copy text instead, they go only where you send them. Nothing is published until we approve it, and you can ask us to change or remove a listing at any time by writing to us. The Terms of use below set out what a business confirms when it submits a listing.</p>' +

      '<h4>11. Artificial intelligence (AI)</h4><p>There is no artificial intelligence in Plate 450 Diary today. The trends, plans, game reviews and Game IQ come from fixed rules we wrote, not from an AI model, and nothing in your diary is sent to an AI service. We may use AI tools to look at overall anonymous totals, such as how many games were saved last month, to understand how the diary is used. Those totals contain no player or parent details. If we ever add a feature that uses AI with your information, we will update these Terms first, ask a parent or guardian to agree again, tell you which provider is used and what it would receive, and explain that provider’s privacy practices. We do not use diary content to train machine-learning models.</p>' +

      '<h4>12. Changes and contact</h4><p>If this notice changes in a meaningful way, the version number above changes. Before you can keep using the diary you will see a screen that lists what changed and asks a parent or guardian to agree again, and we will email account holders. If you do not agree, you can save a backup and erase your data, and delete your online account, from that screen; while you have not agreed, the app sends us nothing. For a change that affects information already collected from a child, we will ask the parent or guardian first. Questions, requests and everything else: ' + mail + '.</p></section>' +

      '<section class="card terms"><h3>Terms of use</h3>' +
      '<ol><li><b>What this is.</b> Plate 450 Diary is a free tool provided by Plate 450, LLC, a California limited liability company (Plate 450), for keeping your own baseball or softball stats. By using it you agree to these terms and to the privacy notice above. If you do not agree, please do not use it.</li>' +
      '<li><b>Where it is offered.</b> The service is offered to families in the United States. We make no promise that it is suitable or available elsewhere.</li>' +
      '<li><b>Families first.</b> The app has no age limit, but players younger than 18 years should set it up and use it with a parent or guardian, who is responsible for what is entered and shared. An online account may be created only by a parent or guardian aged 18 years or older. By creating one, that adult accepts these terms for the family, takes responsibility for the account, and confirms that they are the parent or legal guardian of every player in it.</li>' +
      '<li><b>Your account.</b> You are responsible for activity under your account and for keeping your email account secure. Do not share one-time codes or recovery codes, and do not let anyone else use your account. Tell us at ' + mail + ' if you think someone has used it without permission. We are not responsible for losses that happen because an account was not kept secure.</li>' +
      '<li><b>Your content.</b> You own everything you enter. We claim no ownership. If you sign in, you give us a limited permission to store, copy and display it only to run the service for you, and that permission ends when you delete it or your account. You are responsible for having the right to what you add.</li>' +
      '<li><b>Feedback and quotes.</b> If you send us ideas or feedback, we may use them freely without paying you or crediting you. We will not use your name, your child’s name or a quote from you in our marketing without your written permission.</li>' +
      '<li><b>Our property.</b> Plate 450, LLC owns the Plate 450 Diary service, including its code, design, text, graphics, content and the names and logos “Plate 450” and “Plate 450 Diary”, which are trademarks of Plate 450, LLC (apart from your content and third parties’ content). We give you a limited, personal, revocable permission to use the service for its intended purpose. Do not copy, resell, reverse engineer or build a competing service from it; do not use our names or logos without written permission.</li>' +
      '<li><b>Anonymous counts and aggregate data.</b> We may create and use anonymous, aggregated totals from the use of the service, as described in the privacy notice, to understand and improve the service, and we may share those totals only in a form that identifies no one. This data does not identify you or your child.</li>' +
      '<li><b>Your data, your job.</b> Unless a parent or guardian signs in to save online, your stats live in your browser. Clearing browser data, switching phones, or private browsing can erase them. The app may remind you to back up, and you can export a backup file from About. Please export backups. Online saving is a convenience, not a guaranteed archive. Technology is unpredictable and, despite our best efforts, data can be lost, and we cannot promise to recover lost data.</li>' +
      '<li><b>Be kind and be careful.</b> Enter only information about yourself or your own child. Do not enter other people’s private details. Use a first name or nickname. Do not use the app to harass anyone, break the law, try to reach someone else’s account, or disrupt or copy it. Do not scrape the site or use automated tools to access it except through the app itself; probe or test its security; or get around its safeguards, such as the bot check or request limits. In GearDown, play only with friends you know, share a game code only with them, and do not try to see another player’s hidden gear, take more than one seat in a game, or overload the game.</li>' +
      '<li><b>Not medical, training or coaching advice.</b> Plate 450 Diary is an informational diary and learning tool. Game IQ, trivia, the Learn section and the improvement plan are general educational material, not advice for any one person, and they do not replace a coach, trainer, doctor or physical therapist. If you feel pain, stop and talk to a qualified professional.</li>' +
      '<li><b>Risks of sports.</b> Baseball and softball carry a risk of injury. You, and a parent or guardian for a child, accept those risks and are responsible for decisions you make using the app. To the extent the law allows, you release Plate 450 from claims arising from playing sports or from relying on the app’s educational material.</li>' +
      '<li><b>Listings are not endorsements.</b> The directory is a convenience. We do not vet, rank or guarantee the people and teams in it, and you deal with them at your own risk. Listings are for adults to read, and parents or guardians make all contact on behalf of children.</li>' +
      '<li><b>Listing submissions.</b> If you ask to be listed, you confirm that (a) you are authorized to submit the information for your business, program or team, (b) it is accurate and does not include any player’s or child’s information, and (c) you have the right to give it to us. You give us a free, non-exclusive permission to publish, edit, shorten and remove the listing, and to link to your website. We may decline or remove a listing at any time. Listings are free unless we agree otherwise in writing, including any “Featured” placement. You will defend and reimburse us for claims, losses and costs (including reasonable legal fees) arising from your listing or your breach of this section.</li>' +
      '<li><b>Copyright and other complaints.</b> If you believe content on the service infringes your copyright or another right, write to our Copyright Agent at ' + mail + ' with the details the law requires (identification of the work, the material and where it is, your contact details, a good-faith statement and a statement made under penalty of perjury that you are the owner or authorized to act). We may remove material and end the access of people who repeatedly infringe.</li>' +
      '<li><b>Sponsors.</b> Plate 450 may sponsor teams or events. Sponsoring does not mean a team, league or coach endorses, or is part of, Plate 450 or Plate 450 Diary.</li>' +
      '<li><b>Not official.</b> Stats are self-reported and not official league records. Check with your league for official numbers.</li>' +
      '<li><b>Independent project.</b> Plate 450 Diary is not affiliated with or endorsed by Major League Baseball, the AUSL, USA Baseball, USA Softball, Little League Baseball and Softball, Babe Ruth League, PONY Baseball and Softball, the NCAA, GameChanger, TeamSnap, or any other league, governing body, team or app. Their names belong to their owners and appear only for identification.</li>' +
      '<li><b>Ending things.</b> You can stop using the service at any time and delete your account from About. We may suspend or end access if these terms are seriously broken or the law requires it, and we may delete an account that has been inactive for 24 months, as described in the privacy notice. We may change or stop parts of the service; for a meaningful change we will tell you. Sections that by their nature should continue after the service ends (including ownership, disclaimers, liability, indemnity and disputes) continue to apply.</li>' +
      '<li><b>As is.</b> The service is provided “as is” and “as available,” without promises that it will always work, be error free, or that stats and guidance are accurate. To the fullest extent the law allows, we are not liable for indirect or consequential damages, lost data, or injury arising from using it, and our total responsibility is limited to the greater of $100 or the amount you paid us. Nothing here limits liability that the law does not allow to be limited, or takes away rights you have under your state’s consumer-protection laws.</li>' +
      '<li><b>Time limit.</b> A claim related to the service must be started within one year after it arose, unless the law gives a longer time that cannot be shortened.</li>' +
      '<li><b>Indemnity.</b> If you use the service in violation of these terms in a way that causes a claim against Plate 450, or you submit a listing (see Listing submissions), you will defend and reimburse us for that claim. This does not apply to ordinary use of the diary by a family.</li>' +
      '<li><b>Governing law and where disputes go.</b> These terms are governed by the law of California, without regard to its conflict-of-law rules. Before filing a claim, each side will first try to resolve it informally by writing to the other, and wait 30 days. Any claim that is not resolved will be brought in the state or federal courts located in California, and you and we consent to those courts. Either side may use small claims court.</li>' +
      '<li><b>Changes.</b> We may update these terms. For meaningful changes the version number changes, we email account holders, and the next time the app opens a parent or guardian is asked to read what changed and agree before going on. We keep a record of the version and date you agree to. If you do not agree, stop using the service; you can save a backup and erase your data, and delete your online account, from the screen that asks.</li>' +
      '<li><b>General.</b> These terms and the privacy notice are the whole agreement between you and Plate 450 about the service. If a part is found unenforceable, the rest still applies. If we do not enforce a part, we do not give it up. You may not transfer your rights under these terms. We may transfer ours, including in a merger, acquisition or sale of the business or its assets. We may give notices by email, by posting in the service, or by the version change described above. These terms are an electronic agreement. If we ever run a contest or giveaway, separate official rules will apply.</li>' +
      '<li><b>Contact.</b> Plate 450, LLC, ' + mail + '.</li></ol>' +
      '<p class="muted small">&copy; 2026 Plate 450, LLC. All rights reserved. Plate 450 and Plate 450 Diary are trademarks of Plate 450, LLC.</p></section>' +
      '<button class="btn ghost block" data-action="go" data-to="' + (player() ? 'about' : 'home') + '">Back</button>' + footer();
  }

  /* ---------- printable sheets (paper game log for the dugout) ---------- */
  const PS_BAT = [['AB', 'At bats'], ['H', 'Hits'], ['2B', 'Doubles'], ['3B', 'Triples'], ['HR', 'Homers'], ['RBI', 'Runs in'], ['R', 'Runs'], ['BB', 'Walks'], ['K', 'Strikeouts'], ['HBP', 'Hit by p.'], ['SF', 'Sac fly'], ['SB', 'Steals']];
  const PS_PIT = [['IP', 'Innings, like 3 1/3'], ['H', 'Hits'], ['R', 'Runs'], ['ER', 'Earned'], ['BB', 'Walks'], ['K', 'Strikeouts'], ['PITCHES', 'Pitches']];
  const PS_FLD = [['PO', 'Putouts'], ['A', 'Assists'], ['E', 'Errors']];
  const PS_CATCH = [['CS', 'Caught stealing'], ['CI', 'Catcher interf.']];
  const PS_FORMATS = [['game', 'Game sheet: fielding for the whole game'], ['gameinn', 'Game sheet: fielding by inning (several positions)'], ['gridbat', 'Season grid: batting (landscape)'], ['gridpf', 'Season grid: pitching & fielding (landscape)']];

  function psField(label, value, cls) {
    return '<div class="ps-f ' + (cls || '') + '"><span>' + label + '</span><div class="ps-line">' + (value ? esc(value) : '') + '</div></div>';
  }
  function psOpts(list) { return '<div class="ps-opts">' + list.map((o) => '<i>' + o + '</i>').join('') + '</div>'; }
  function psBoxes(list, cls) {
    return '<div class="ps-boxes ' + (cls || '') + '">' + list.map((c) => '<div class="ps-bw"><div class="ps-box"></div><div class="ps-lab"><b>' + c[0] + '</b><span>' + c[1] + '</span></div></div>').join('') + '</div>';
  }
  function psSite() { return (location.host + location.pathname).replace(/index\.html$/, '').replace(/\/$/, '') || 'Plate 450 Diary'; }
  function psHead(title, v) {
    return '<header class="ps-head"><div class="ps-title">PLATE 450 DIARY<small>' + title + '</small></div>' + psField('Player', v.name, 'ps-grow') + '</header>';
  }

  function psFieldByInning() {
    let rows = '';
    for (let i = 1; i <= 7; i++) rows += '<tr><th>' + i + '</th><td></td><td></td><td></td><td></td><td></td><td></td></tr>';
    return '<table class="ps-grid ps-inn"><thead><tr><th>INN</th><th class="wd">POSITION</th><th>PO</th><th>A</th><th>E</th><th>CS</th><th>CI</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="ps-note">Write the position you played each inning (P, C, 1B, 2B, 3B, SS, LF, CF, RF). Leave innings you sat out blank. CS and CI are for catchers only (CI also counts as an error). Extra innings? Use the notes lines.</p>';
  }

  function psGameSheet(v, byInning) {
    let tally = '';
    for (let i = 1; i <= (byInning ? 5 : 6); i++) {
      tally += '<div class="ps-ab"><span class="ps-n">' + i + '</span><span class="ps-in"><em>Inn</em></span>' +
        psOpts(['1B', '2B', '3B', 'HR', 'BB', 'K', 'HBP', 'Out', 'Other']) + '<span class="ps-in"><em>RBI</em></span></div>';
    }
    return '<section class="paper">' + psHead('GAME SHEET', v) +
      '<div class="ps-info">' + psField('Date', '') + psField('Season', v.season) + psField('Team', v.team) + psField('Opponent', '') + psField('Level', v.level) +
      '<div class="ps-f"><span>Result (circle)</span><div class="ps-line">' + psOpts(['W', 'L', 'T']) + '</div></div></div>' +
      '<h3 class="ps-h">BATTING <small>Tally each at-bat during the game, then add up the totals.</small></h3>' + tally +
      '<div class="ps-sub">Totals after the game</div>' + psBoxes(PS_BAT) +
      '<p class="ps-note">AB = every turn at bat except a walk, hit-by-pitch, or sacrifice. H = 1B + 2B + 3B + HR.</p>' +
      '<h3 class="ps-h">PITCHING <small>Skip if you did not pitch. Write innings like 3 1/3 (3 innings and 1 out).</small></h3>' + psBoxes(PS_PIT) +
      '<h3 class="ps-h">FIELDING <small>' + (byInning ? 'One row per inning you played in the field.' : 'Skip if you did not play the field. Played more than one position? Use the by-inning sheet.') + '</small></h3>' +
      (byInning ? psFieldByInning() :
        '<div class="ps-row"><div class="ps-f ps-grow"><span>Position (circle)</span><div class="ps-line">' + psOpts(['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']) + '</div></div>' + psBoxes(PS_FLD.concat(PS_CATCH), 'ps-narrow') + '</div><p class="ps-note">CS and CI are for catchers only. Catcher\u2019s interference also counts as an error (E).</p>') +
      '<h3 class="ps-h">NOTES <small>Best moment? One thing to work on?</small></h3><div class="ps-lines">' + (byInning ? '<div></div><div></div>' : '<div></div><div></div><div></div>') + '</div>' +
      '<footer class="ps-foot">&copy; 2026 Plate 450, LLC &middot; Plate 450 Diary &middot; enter these later at ' + esc(psSite()) + ' &rarr; Log tab. The boxes are in the same order as the Log screen.</footer></section>';
  }

  function psGrid(kind, v) {
    const bat = kind === 'gridbat';
    const cols = bat ? PS_BAT.map((c) => c[0]) : ['IP', 'H', 'R', 'ER', 'BB', 'K', 'PITCHES', 'POS', 'PO', 'A', 'E', 'CS', 'CI'];
    const legend = bat
      ? 'AB at bats &middot; H hits &middot; 2B doubles &middot; 3B triples &middot; HR home runs &middot; RBI runs batted in &middot; R runs scored &middot; BB walks &middot; K strikeouts &middot; HBP hit by pitch &middot; SF sacrifice fly &middot; SB stolen bases'
      : 'IP innings pitched, like 3 1/3 &middot; H hits allowed &middot; R runs &middot; ER earned runs &middot; BB walks &middot; K strikeouts &middot; PITCHES pitch count &middot; POS position &middot; PO putouts &middot; A assists &middot; E errors &middot; CS caught stealing and CI catcher\u2019s interference (catchers only). Played several positions in a game? Use the game sheet with fielding by inning.';
    let rows = '';
    for (let i = 1; i <= 12; i++) rows += '<tr><th>' + i + '</th><td></td><td></td>' + cols.map(() => '<td></td>').join('') + '</tr>';
    rows += '<tr class="ps-tot"><th>Σ</th><td colspan="2">Totals</td>' + cols.map(() => '<td></td>').join('') + '</tr>';
    return '<section class="paper land">' + psHead(bat ? 'SEASON GRID · BATTING' : 'SEASON GRID · PITCHING &amp; FIELDING', v) +
      '<div class="ps-info four">' + psField('Season', v.season) + psField('Team', v.team) + psField('Level', v.level) + psField('League / notes', '') + '</div>' +
      '<table class="ps-grid"><thead><tr><th>#</th><th class="wd">Date</th><th class="wd">Opponent</th>' + cols.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="ps-note">' + legend + '</p>' +
      '<footer class="ps-foot">&copy; 2026 Plate 450, LLC &middot; Plate 450 Diary &middot; enter each row later at ' + esc(psSite()) + ' &rarr; Log tab, in the same order as the columns.</footer></section>';
  }

  function viewPrint(p) {
    const st = ui.print;
    const pre = !!p && st.prefill;
    const v = pre
      ? { name: p.name, season: (p.last && p.last.season) || defaultSeason(), team: (p.last && p.last.team) || '', level: (p.last && p.last.level) || '' }
      : { name: '', season: '', team: '', level: '' };
    const copies = Math.max(1, Math.min(10, st.copies));
    let sheets = '';
    for (let i = 0; i < copies; i++) sheets += st.fmt === 'game' ? psGameSheet(v, false) : st.fmt === 'gameinn' ? psGameSheet(v, true) : psGrid(st.fmt, v);
    return '<section class="card noprint"><h2>Print a game sheet</h2>' +
      '<p class="muted">No phone in the dugout? Print before the game, fill it in by hand, then enter the numbers in the <a href="#log">Log tab</a>. The boxes follow the same order as the Log screen.</p>' +
      '<div class="field"><label for="pr-fmt">Sheet type</label><select id="pr-fmt" data-print="fmt">' + PS_FORMATS.map((f) => '<option value="' + f[0] + '"' + (f[0] === st.fmt ? ' selected' : '') + '>' + f[1] + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="pr-copies">How many sheets?</label><input id="pr-copies" type="number" inputmode="numeric" min="1" max="10" value="' + copies + '" data-print="copies"></div>' +
      (p ? '<label class="check"><input type="checkbox" data-print="prefill"' + (st.prefill ? ' checked' : '') + '> Put ' + esc(p.name) + '’s name, team and season on the sheet</label>' : '') +
      '<button class="btn block" data-action="print-now">🖨️ Print or save as PDF</button>' +
      '<ul class="hint tips"><li>In the print dialog, pick <b>Save as PDF</b> to email it to a coach or print it later.</li><li>Season grids print best in <b>landscape</b>. If yours comes out portrait, switch the orientation in the dialog.</li><li>Turn off “Headers and footers” and use default margins for the cleanest page.</li></ul>' +
      '<p class="hint">Below is a preview' + (copies > 1 ? ' of all ' + copies + ' sheets' : '') + '.</p></section>' +
      '<div class="sheets" id="sheets">' + sheets + '</div><div class="noprint" style="height:12px"></div>';
  }

  function fitSheets() {
    const wrap = $('#sheets');
    if (!wrap) return;
    wrap.style.zoom = '1';
    const first = wrap.querySelector('.paper');
    if (!first) return;
    const need = first.offsetWidth, have = main.clientWidth;
    if (need > have) wrap.style.zoom = String(Math.max(0.3, have / need));
  }
  window.addEventListener('resize', () => { if (currentTab() === 'print') fitSheets(); });

  /* ---------- router ---------- */
  function currentTab() {
    let h = (location.hash || '#home').slice(1);
    if (h.indexOf('card=') === 0) return 'card';
    if (h.indexOf('invite=') === 0) return 'matchup';
    if (h === 'print') return 'print';
    if (h === 'terms') return 'terms';
    const base = h.split('/')[0].split('?')[0];
    if (ext.views[base]) return base;
    if (TABS.indexOf(h) < 0) h = 'home';
    if (!player() && h !== 'home' && h !== 'about' && h !== 'iq' && h !== 'log' && h !== 'career' && h !== 'goals') h = 'home';
    return h;
  }
  function currentSub() { const h = (location.hash || '').slice(1); const i = h.indexOf('/'); return i < 0 ? [] : h.slice(i + 1).split('?')[0].split('/').map((x) => { try { return decodeURIComponent(x); } catch (e) { return x; } }); }
  function go(name) { if (location.hash === '#' + name) render(); else location.hash = name; }

  function viewTermsGate() {
    const was = db.terms ? 'Version ' + db.terms.v + (db.terms.at ? ', ' + db.terms.at : '') : 'not recorded';
    const list = (TERMS_CHANGES[TERMS_V] || []).map((x) => '<li>' + esc(x) + '</li>').join('');
    return '<section class="card hero"><p class="eyebrow">Version ' + TERMS_V + ' &middot; Please read and agree</p><h2>' + (db.terms ? 'Our Terms &amp; Privacy have changed' : 'Please agree to our Terms &amp; Privacy') + '</h2>' +
      '<p class="muted">A parent or guardian needs to read these and agree before you keep using Plate 450 Diary. Players younger than 18 years: please read them together. Your stats are untouched.</p></section>' +
      (list ? '<section class="card"><h3>What changed</h3><ul>' + list + '</ul></section>' : '') +
      '<section class="card"><p><a href="#terms">Read the full Terms &amp; Privacy</a> (use Back to return here).</p><p class="muted small">Your last agreement on this device: ' + esc(was) + '.</p>' +
      '<form data-form="terms-accept" novalidate><div class="error" data-errbox hidden role="alert"></div>' +
      '<label class="check agree"><input type="checkbox" name="agree" id="tg-agree"> <span>I agree to the Terms &amp; Privacy Notice (version ' + TERMS_V + '). I am a parent or guardian, or I read it together with one.</span></label>' +
      '<button class="btn block" type="submit" style="margin-top:12px">Agree and continue</button></form>' +
      '<button class="btn ghost block" style="margin-top:10px" data-action="terms-decline">I do not agree</button></section>' + footer();
  }
  function render() {
    const tab = currentTab(), p = player();
    if (tab !== 'log' && tab !== 'career' && tab !== 'goals') ui.wantTab = '';
    let html = '';
    if (ui.flash) { html += '<div class="notice" role="status">' + esc(ui.flash) + '</div>'; ui.flash = ''; }
    if (ui.undo && p && ui.undo.pid === p.id && Date.now() - ui.undo.t < 60000 && tab !== 'card' && tab !== 'terms') html += '<div class="notice" role="status">Game deleted. <button class="link" data-action="undo-delete">Undo</button></div>';
    if (termsGateNeeded() && tab !== 'terms' && tab !== 'card') html += viewTermsGate();
    else if (tab === 'card') {
      let c = null;
      try { c = sanitizeCard(b64d(location.hash.slice(6))); } catch (e) { c = null; }
      html += c ? viewCard(c) : emptyState('🤔', 'That card link looks broken', 'Ask your friend to share it again, or make your own card.', '<button class="btn" data-action="go" data-to="home">Make my own card</button>');
    }
    else if (tab === 'terms') html += viewTerms();
    else if (ext.views[tab]) html += ext.views[tab](p && isUnlocked(p) ? p : null, currentSub());
    else if (!p && (tab === 'log' || tab === 'career' || tab === 'goals')) html += viewNeedPlayer(tab);
    else if (p && !isUnlocked(p)) html += viewLock(p);
    else if (tab === 'print') html += viewPrint(p);
    else if (tab === 'iq') html += viewIq(p);
    else if (tab === 'home') html += viewHome(p);
    else if (tab === 'log') html += viewLog(p);
    else if (tab === 'career') html += viewCareer(p);
    else if (tab === 'goals') html += viewGoals(p);
    else html += viewAbout(p);
    main.innerHTML = html;
    renderChrome(tab, p);
    if (ext.onRender) ext.onRender(tab);
    if (tab === 'print') fitSheets();
    if (ui.lastTab !== tab) { window.scrollTo(0, 0); ui.lastTab = tab; }
    if (ui.scrollTo) { const t = document.getElementById(ui.scrollTo); ui.scrollTo = ''; if (t) setTimeout(() => t.scrollIntoView({ block: 'start' }), 0); }
  }

  /* ---------- actions ---------- */
  function showErrors(box, errs, kind) {
    if (!box) return;
    if (!errs.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.classList.toggle('warn', kind === 'warn');
    box.innerHTML = errs.length === 1 ? esc(errs[0]) : '<ul>' + errs.map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul>';
    box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function setDraftStat(sec, key, raw, max, idx) {
    const v = S.int(raw, max || 99);
    if (!ui.draft) return;
    if (sec === 'fi') { if (ui.draft.fi[idx]) ui.draft.fi[idx][key] = v; } else ui.draft[sec][key] = v;
    updateLive();
  }
  function liveText(d) {
    const p = player(), sec = draftToSections(d);
    if (ui.logTab === 'bat') {
      const b = S.batting([{ bat: sec.bat }]);
      return b.pa + (b.pa === 1 ? ' plate appearance' : ' plate appearances') + ' (at-bats + walks + hit-by-pitch + sacrifices)' +
        (b.ab ? ' \u00B7 AVG ' + S.fmtRate(b.avg) : '') + (b.pa ? ' \u00B7 OBP ' + S.fmtRate(b.obp) : '');
    }
    if (ui.logTab === 'pit') {
      if (sec.ipBad) return 'Innings: write it like 3 1/3, 3 2/3, or 4 (3.1 and 3.2 work too).';
      const pi = S.pitching([{ pit: sec.pit }], p ? p.innings : 6), un = sec.pit.r - sec.pit.er;
      return S.fmtInnings(sec.pit.outs) + ' IP \u00B7 ' + plural(sec.pit.er, 'earned run') + (un > 0 ? ' + ' + un + ' unearned (unearned runs do not count toward ERA)' : '') +
        (sec.pit.outs ? ' \u00B7 ERA this game ' + S.fmtEra(pi.era) : '');
    }
    const f = S.fielding([{ fld: sec.fld }]);
    if (d.fldMode === 'inning') {
      const inn = new Set(sec.fi.map((r) => r.i + '|' + r.pos)).size;
      return plural(inn, 'inning') + ' in the field \u00B7 ' + plural(f.tc, 'chance') + (f.tc ? ' \u00B7 FPCT ' + S.fmtRate(f.fpct) : '') + (f.cs ? ' \u00B7 ' + f.cs + ' CS' : '') + (f.ci ? ' \u00B7 ' + f.ci + ' CI' : '');
    }
    return plural(f.tc, 'chance') + (f.tc ? ' \u00B7 FPCT ' + S.fmtRate(f.fpct) : '') + (f.cs ? ' \u00B7 ' + f.cs + ' CS' : '') + (f.ci ? ' \u00B7 ' + f.ci + ' CI' : '');
  }
  function updateLive() {
    const el = $('#live-sum');
    if (el && ui.draft) el.textContent = liveText(ui.draft);
  }

  function earnedIds(games) { return S.badges(games).filter((b) => b.earned).map((b) => b.id); }

  /* Short, positive call-outs shown after a game is saved: firsts, personal bests, milestones. */
  function cheersFor(game, prior, allGames) {
    const out = [];
    const maxOf = (arr, sec, k) => arr.reduce((m, g) => Math.max(m, (g[sec] && g[sec][k]) || 0), 0);
    const tot = (arr, sec, k) => arr.reduce((n, g) => n + ((g[sec] && g[sec][k]) || 0), 0);
    if (!prior.length) out.push(['🎉', 'First game in the books! Every career starts here.']);
    if (S.hasBat(game)) {
      if (game.bat.hr > 0 && tot(prior, 'bat', 'hr') === 0) out.push(['💥', 'Your first career home run!']);
      if (game.bat.h > 0 && prior.some(S.hasBat) && tot(prior, 'bat', 'h') === 0) out.push(['⚾', 'Your first career hit!']);
      if (game.bat.sb > 0 && tot(prior, 'bat', 'sb') === 0) out.push(['💨', 'Your first stolen base!']);
    }
    if (S.hasPit(game) && game.pit.k > 0 && prior.some(S.hasPit) && tot(prior, 'pit', 'k') === 0) out.push(['🔥', 'Your first strikeout on the mound!']);
    const sameSeason = prior.filter((g) => g.season === game.season);
    let bests = 0;
    [['bat', 'h', 'hit', 'hits'], ['bat', 'hr', 'home run', 'home runs'], ['bat', 'rbi', 'RBI', 'RBI'], ['bat', 'r', 'run scored', 'runs scored'], ['bat', 'sb', 'stolen base', 'stolen bases'], ['pit', 'k', 'strikeout', 'strikeouts']].forEach((m) => {
      const sec = m[0], k = m[1], v = game[sec] ? game[sec][k] : 0;
      if (bests >= 2 || v < 2 || !prior.some(sec === 'bat' ? S.hasBat : S.hasPit)) return;
      const word = v + ' ' + (v === 1 ? m[2] : m[3]);
      if (v > maxOf(prior, sec, k)) { out.push(['🏆', 'Career high: ' + word + ' in a game!']); bests++; }
      else if (sameSeason.length && v > maxOf(sameSeason, sec, k)) { out.push(['⭐', 'Season high: ' + word + ' in a game!']); bests++; }
    });
    const n = allGames.length;
    if ([5, 10, 25, 50, 75, 100, 150, 200].indexOf(n) >= 0 && n > 1) out.push(['📅', n + ' games logged. That is real dedication!']);
    const st = S.hitStreak(allGames);
    if (st.current >= 3) out.push(['🔥', st.current + '-game hit streak!']);
    return out.slice(0, 3);
  }
  function confettiHtml() {
    const cols = ['#EF9F27', '#F5EFE0', '#62AEF5', '#6CC574', '#EF6A5E', '#B994F5'];
    let h = '<div class="confetti" aria-hidden="true">';
    for (let i = 0; i < 24; i++) h += '<i style="left:' + Math.round(((i * 37) % 100)) + '%;background:' + cols[i % cols.length] + ';animation-delay:' + ((i % 8) * 0.12).toFixed(2) + 's;animation-duration:' + (1.8 + (i % 5) * 0.25).toFixed(2) + 's"></i>';
    return h + '</div>';
  }
  function saveGame() {
    const p = player(), d = ui.draft;
    if (!p || !d) return;
    const sec = draftToSections(d), errs = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) errs.push('Pick the game date.');
    if (!str(d.season, 30)) errs.push('Add a season name, like "Spring 2026".');
    const check = S.validateGame(sec.bat, sec.pit, sec.fld, { inn: p.innings });
    check.errors.forEach((m) => errs.push(m));
    if (sec.ipBad) errs.push('Innings pitched should look like 3 1/3, 3 2/3, or 4 (3.1 and 3.2 work too).');
    const vf = d.fldMode === 'inning' ? S.validateFi(d.fi) : { errors: [], warnings: [] };
    vf.errors.forEach((m) => errs.push(m));
    const sUs = Rv.cleanScore(d.us), sThem = Rv.cleanScore(d.them);
    if ((String(d.us).trim() !== '' || String(d.them).trim() !== '') && (sUs === null || sThem === null)) errs.push('Enter both final scores (0 to 99), or leave both blank.');
    const rvIn = d.rv.filter((e) => e.well.length || e.work.length || e.wn.trim() || e.kn.trim());
    const rvInn = rvIn.map((e) => e.i);
    if (rvInn.some((v, k) => rvInn.indexOf(v) !== k)) errs.push('Two review notes are for the same inning. Pick different innings or remove one.');
    if (!S.anyPositive(sec.bat) && !S.anyPositive(sec.pit) && !S.anyPositive(sec.fld) && !sec.fi.length && sUs === null && !rvIn.length) errs.push('Enter at least one stat, a final score, or a review note before saving.');
    showErrors($('#log-errors'), errs);
    if (errs.length) return;
    const vc = d.fldMode === 'inning' ? [] : S.validateCatcher(sec.fld, d.pos);
    const warns = check.warnings.concat(vf.warnings, vc);
    if (d.date > today()) warns.push('That game date is in the future. Double-check the date.');
    const wkey = warns.join('|');
    if (warns.length && ui.ackKey !== wkey) {
      ui.ackKey = wkey;
      showErrors($('#log-errors'), warns.concat(['Fix the numbers, or tap Save again if they are right.']), 'warn');
      return;
    }
    ui.ackKey = '';

    const before = earnedIds(p.games);
    const priorGames = p.games.filter((g) => g.id !== (d.id || ''));
    const game = cleanGame(Object.assign({ id: d.id || uid('g'), created: d.created || Date.now(), date: d.date, season: d.season, team: d.team, level: d.level, jersey: d.jersey, opp: d.opp, result: d.result, us: d.us, them: d.them, rv: d.rv, pos: d.fldMode === 'inning' ? '' : d.pos }, sec));
    const idx = p.games.findIndex((g) => g.id === game.id);
    if (idx >= 0) p.games[idx] = game; else p.games.push(game);
    p.last = { season: game.season, team: game.team, level: game.level, jersey: game.jersey };
    save();
    const after = S.badges(p.games).filter((b) => b.earned && before.indexOf(b.id) < 0);
    const wasEdit = !!d.id;
    if (!wasEdit && ext.onGameSaved) { try { ext.onGameSaved(); } catch (e2) { /* counts never block saving */ } }
    const cheers = wasEdit ? [] : cheersFor(game, priorGames, p.games);
    ui.draft = null;
    ui.logTab = 'bat';
    renderChrome(currentTab(), p);

    const bits = [];
    if (S.hasBat(game)) bits.push(batText(game.bat));
    if (S.hasPit(game)) bits.push(pitText(game.pit));
    if (S.hasFld(game)) bits.push(fldLine(game));
    openModal((after.length || cheers.length ? confettiHtml() : '') + '<div class="celebrate" aria-hidden="true">' + (after.length || cheers.length ? '🎉' : '⚾') + '</div><h3 style="text-align:center">' + (wasEdit ? 'Game updated!' : 'Game logged!') + '</h3>' +
      '<p style="text-align:center">' + bits.map(esc).join('<br>') + '</p>' +
      (cheers.length ? '<ul class="cheers" role="status">' + cheers.map((c) => '<li><span aria-hidden="true">' + c[0] + '</span><b>' + esc(c[1]) + '</b></li>').join('') + '</ul>' : '') +
      (after.length ? '<div class="earned">' + after.map((b) => b.icon + ' New badge: ' + esc(b.name)).join('<br>') + '</div>' : '') +
      '<button class="btn block" style="margin-top:16px" data-action="share-game" data-id="' + esc(game.id) + '">' + SHARE_ICO + ' Share this game</button>' +
      '<button class="btn ghost block" style="margin-top:10px" data-action="edit-game" data-id="' + esc(game.id) + '">✏️ Fix a mistake in this game</button>' +
      '<div class="actions"><button class="btn ghost" data-action="after-save" data-id="log">Log another</button><button class="btn" data-action="after-save" data-id="career">See my career</button></div>');
  }

  function openGoalModal(p) {
    const seasons = S.seasonNames(p.games);
    const groups = {};
    S.METRICS.forEach((m) => { (groups[m.group] = groups[m.group] || []).push(m); });
    const opts = Object.keys(groups).map((g) => '<optgroup label="' + g + '">' + groups[g].map((m) => '<option value="' + m.id + '">' + esc(m.label) + '</option>').join('') + '</optgroup>').join('');
    openModal('<h3>Add a goal</h3><form data-form="goal" novalidate><div class="error" data-errbox hidden role="alert"></div>' +
      '<div class="field"><label for="g-metric">What do you want to improve?</label><select id="g-metric" name="metric">' + opts + '</select></div>' +
      '<div class="field"><label for="g-target">Target</label><input id="g-target" name="target" type="text" inputmode="decimal" placeholder="e.g. 20, or .300"><p class="hint">For averages type a decimal like .300. For ERA and WHIP the goal is to finish at or below the target.</p></div>' +
      '<div class="field"><label for="g-scope">Over</label><select id="g-scope" name="scope"><option value="career">Whole career</option>' + seasons.map((s) => '<option>' + esc(s) + '</option>').join('') + '</select></div>' +
      '<div class="actions"><button type="button" class="btn ghost" data-action="modal-close">Cancel</button><button type="submit" class="btn">Add goal</button></div></form>');
  }

  function summaryText(p) {
    const lines = [p.name + (placeText(p) ? ' – ' + placeText(p) : ''), 'Career summary (' + plural(p.games.length, 'game') + ')'];
    const b = S.batting(p.games), pi = S.pitching(p.games, p.innings), f = S.fielding(p.games);
    if (b.g) lines.push('Batting: ' + S.fmtRate(b.avg) + ' AVG, ' + S.fmtRate(b.obp) + ' OBP, ' + S.fmtRate(b.slg) + ' SLG | ' + b.h + ' H, ' + b.hr + ' HR, ' + b.rbi + ' RBI, ' + b.bb + ' BB, ' + b.sb + ' SB');
    if (pi.g) lines.push('Pitching: ' + S.fmtEra(pi.era) + ' ERA, ' + S.fmtEra(pi.whip) + ' WHIP | ' + pi.ipText + ' IP, ' + pi.k + ' K, ' + pi.bb + ' BB');
    if (f.g) lines.push('Fielding: ' + S.fmtRate(f.fpct) + ' FPCT | ' + f.po + ' PO, ' + f.a + ' A, ' + f.e + ' E');
    const bs = S.badges(p.games).filter((x) => x.earned);
    if (bs.length) lines.push('Badges: ' + bs.map((x) => x.name).join(', '));
    lines.push('Tracked with Plate 450 Diary');
    return lines.join('\n');
  }

  function exportBackup() {
    const json = JSON.stringify(Object.assign({ app: 'plate450-diary', exported: new Date().toISOString() }, db), null, 2);
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'plate450-diary-backup-' + today() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      db.bk = today(); db.bkN = totalGames(); db.snooze = ''; db.nz = nudgeNext(); save();
      ui.flash = 'Backup file created. Keep it somewhere safe, like email or cloud storage.';
      render();
    } catch (e) {
      openModal('<h3>Copy your backup</h3><p class="muted">Your browser blocked the download. Copy this text into a file ending in .json.</p><textarea class="copybox" readonly>' + esc(json) + '</textarea><div class="actions"><button class="btn" data-action="modal-close">Done</button></div>');
    }
  }


  function exportCsv() {
    const p = player(); if (!p) return;
    const text = '﻿' + S.gamesCsv(p.games);
    const slug = String(p.name || 'player').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'player';
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'plate450-games-' + slug + '-' + today() + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      ui.flash = 'Spreadsheet saved. Open it in Excel, Numbers or Google Sheets.';
      render();
    } catch (e) {
      openModal('<h3>Copy your spreadsheet</h3><p class="muted">Your browser blocked the download. Copy this text into a file ending in .csv.</p><textarea class="copybox" readonly>' + esc(text) + '</textarea><div class="actions"><button class="btn" data-action="modal-close">Close</button></div>');
    }
  }

  function importBackup(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { openModal('<h3>File too large</h3><p>That does not look like a Plate 450 Diary backup.</p><div class="actions"><button class="btn" data-action="modal-close">OK</button></div>'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      let incoming;
      try { incoming = sanitizeDb(JSON.parse(String(reader.result))); } catch (e) { incoming = null; }
      if (!incoming || !incoming.players.length) {
        openModal('<h3>Could not import</h3><p>That file does not contain any Plate 450 Diary players.</p><div class="actions"><button class="btn" data-action="modal-close">OK</button></div>');
        return;
      }
      let added = 0, skipped = 0;
      incoming.players.forEach((pl) => {
        if (db.players.some((x) => x.id === pl.id || x.pid === pl.pid)) { skipped++; return; }
        if (db.players.length >= 12) { skipped++; return; }
        db.players.push(pl); added++;
      });
      if (!db.active && db.players[0]) db.active = db.players[0].id;
      save();
      ui.flash = added ? 'Imported ' + plural(added, 'player') + (skipped ? ' (' + skipped + ' already here, skipped).' : '.') : 'Nothing new to import. Those players are already here.';
      render();
    };
    reader.onerror = () => openModal('<h3>Could not read file</h3><div class="actions"><button class="btn" data-action="modal-close">OK</button></div>');
    reader.readAsText(file);
  }

  function shareOptions(p) {
    const opts = [['all', 'Career so far']];
    const last = S.sortGames(p.games).slice(-1)[0];
    if (last) opts.push(['game:' + last.id, 'Latest game (' + fmtDate(last.date) + ')']);
    S.seasonNames(p.games).forEach((s) => opts.push([s, s]));
    return opts;
  }
  function shareBase() { return location.href.split('#')[0]; }
  function refreshShare() {
    const p = player();
    if (!p || !ui.share || !$('#share-canvas')) return;
    const c = buildCard(p, ui.share.scope, ui.share.city);
    ui.share.card = c;
    drawCard($('#share-canvas'), c);
    $('#share-url').value = shareBase() + '#card=' + b64e(c);
  }
  function openShare(scope) {
    const p = player();
    if (!p || !p.games.length) return;
    const opts = shareOptions(p);
    const sc = opts.some((o) => o[0] === scope) ? scope : 'all';
    ui.share = { scope: sc, city: false, card: null };
    openModal('<button type="button" class="modal-x" data-action="modal-close" aria-label="Close">\u00d7</button><h3 class="share-h">Share your card</h3>' +
      '<div class="share-ctl"><label for="sh-scope">What to show</label><select id="sh-scope" data-share="scope">' + opts.map((o) => '<option value="' + esc(o[0]) + '"' + (o[0] === sc ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></div>' +
      '<label class="check"><input type="checkbox" data-share="city"> Show my city &amp; state on the card</label>' +
      '<canvas id="share-canvas" class="share-canvas" aria-label="Preview of your player card"></canvas>' +
      '<input id="share-url" class="share-url" type="text" readonly tabindex="-1" aria-hidden="true">' +
      '<p class="hint">Shared image and link contain only what you see on the card. <a href="#matchup" data-action="modal-close">Compare stats with a friend →</a></p>' +
      '<div class="share-actions"><button class="btn" data-action="share-image">Share image</button><button class="btn ghost" data-action="share-link">Share link</button><button class="btn ghost" data-action="copy-link">Copy link</button></div>');
    refreshShare();
  }
  function copyFromInput(el, label) {
    const inp = $('#share-url');
    const done = () => { el.textContent = label; };
    const fallback = () => { inp.focus(); inp.select(); try { document.execCommand('copy'); done(); } catch (e) { el.textContent = 'Press Ctrl/Cmd+C'; } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, fallback); else fallback();
  }
  function shareImage(el) {
    const cv = $('#share-canvas'), c = ui.share && ui.share.card;
    if (!cv || !c) return;
    cv.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], 'plate450-diary-' + (c.n.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'card') + '.png', { type: 'image/png' });
      const text = c.n + ' on Plate 450 Diary – build your own card free: ' + shareBase();
      if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], text: text }).catch(() => {}); return; }
      try {
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        el.textContent = 'Saved ✓';
      } catch (e) { el.textContent = 'Press and hold the image to save'; }
    }, 'image/png');
  }

  function waitText(sec) { return sec >= 90 ? Math.ceil(sec / 60) + ' minutes' : sec + ' seconds'; }
  function pinField(id, name, label) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + name + '" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div>';
  }
  function openPinModal(mode) {
    const title = { set: 'Set a PIN', change: 'Change PIN', remove: 'Remove PIN' }[mode];
    openModal('<h3>' + title + '</h3><form data-form="pin" data-mode="' + mode + '" novalidate><div class="error" data-errbox hidden role="alert"></div>' +
      (mode !== 'set' ? pinField('pm-cur', 'cur', 'Current PIN') : '') +
      (mode !== 'remove' ? pinField('pm-pin', 'pin', mode === 'set' ? 'New PIN (4 to 8 digits)' : 'New PIN') + pinField('pm-pin2', 'pin2', 'Repeat PIN') : '') +
      '<div class="actions"><button type="button" class="btn ghost" data-action="modal-close">Cancel</button><button class="btn" type="submit">' + (mode === 'remove' ? 'Remove PIN' : 'Save PIN') + '</button></div></form>');
  }
  function showRecovery(rec) {
    const shown = rec.slice(0, 4) + '-' + rec.slice(4, 8) + '-' + rec.slice(8);
    openModal('<h3>Save your recovery code</h3><p class="recovery" id="rec-code">' + esc(shown) + '</p>' +
      '<p class="muted">If you ever forget your PIN, this code lets you remove it. We cannot recover it for you, so write it down or save it somewhere private. It will not be shown again.</p>' +
      '<div class="actions"><button class="btn ghost" data-action="copy-recovery">Copy</button><button class="btn" data-action="modal-close">I saved it</button></div>');
  }

  // Shared with the Learn and Studio screens (js/learn.js, js/studio.js).
  function recordQuiz(p, id, score, total) {
    if (!p) return;
    const d = iqData(p), old = d.qz[id];
    if (!old || old[1] !== total || score > old[0]) d.qz[id] = [score, total];
    d.xp += score * 2;
    save();
  }
  window.DDApp = {
    ext: ext, paintBanner: () => renderBanner(), Sim: Sim, content: () => CONTENT, preview: () => PREVIEW, contactEmail: CONTACT_EMAIL, esc: esc,
    player: () => { const p = player(); return p && isUnlocked(p) ? p : null; },
    iqData: iqData, recordQuiz: recordQuiz, diamondSvg: diamondSvg, scoreboard: scoreboard, render: render, go: go, footer: footer, emptyState: emptyState,
    flash: (m) => { ui.flash = m; }, save: () => save(), getDb: () => (demo ? demo.real : db), setDb: setDb, setConsent: () => { db.cons = { v: TERMS_V, at: today() }; if (!termsOk()) db.terms = { v: TERMS_V, at: today() }; save(); }, termsState: termsState, termsVersion: () => TERMS_V, syncConsent: () => { if (db.terms && (!db.cons || db.cons.v < db.terms.v)) { db.cons = { v: db.terms.v, at: db.terms.at }; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ } return true; } return false; }, sanitizeDb: sanitizeDb, openModal: openModal, closeModal: closeModal,
    demo: { on: demoOn, off: demoOff, active: () => !!demo },
    shareBase: shareBase, colors: COLORS, fmtPid: fmtPid, closeShare: () => closeModal()
  };

  const actions = {
    'theme-cycle': () => { const c = themePref(), n = c === 'auto' ? 'light' : c === 'light' ? 'dark' : 'auto'; setTheme(n); ui.flash = 'Theme: ' + n.charAt(0).toUpperCase() + n.slice(1); render(); },
    'theme-set': (el) => { setTheme(el.dataset.v); render(); },
    'sim-start': (el) => {
      const cat = Sim.catOf(el.dataset.cat) ? el.dataset.cat : 'mix', d = iqData(player());
      const ids = Sim.pickRound(d.r, cat, 5, undefined, ui.sim.lvl);
      ui.sim.round = { cat: cat, ids: ids, i: 0, picked: -1, orders: ids.map((id) => Sim.shuffle(Sim.byId(id).opts.length)), results: [], xp: 0, streak: 0, best: 0, last: null, done: false };
      render(); window.scrollTo(0, 0);
    },
    'install-hide': () => { try { localStorage.setItem(INSTALL_KEY, '1'); } catch (e) { /* ignore */ } render(); },
    'install-now': () => { const e = installEvt; installEvt = null; if (e && e.prompt) { e.prompt(); } render(); },
    'idol-edit': () => {
      ui.idolList = [];
      if (ext.idols) { ext.idols().then((l) => { if (!$('#idol-n')) idolModal(l); }); idolModal(null); }
      else idolModal(null);
    },
    'idol-clear': () => { const p = player(); if (!p) return; p.idol = null; save(); closeModal(); render(); },
    'sim-daily': () => {
      const id = dailyId(); if (!id) return;
      { const pp = player(); ui.sim.pid = pp ? pp.id : ''; }
      ui.sim.round = { cat: 'mix', ids: [id], i: 0, picked: -1, orders: [Sim.shuffle(Sim.byId(id).opts.length)], results: [], xp: 0, streak: 0, best: 0, last: null, done: false, daily: true };
      if (location.hash !== '#iq') location.hash = '#iq'; else render();
      window.scrollTo(0, 0);
    },
    'sim-pick': (el) => {
      const r = ui.sim.round;
      if (!r || r.done || r.picked >= 0) return;
      const k = Number(el.dataset.i), sc = Sim.byId(r.ids[r.i]), order = r.orders[r.i];
      if (!sc || !(k >= 0 && k < order.length)) return;
      const ok = order[k] === sc.ans, p = player(), d = iqData(p), rec = d.r[sc.id] || [0, 0, 0], first = rec[0] === 0;
      const totalSc = Sim.SCENARIOS.length, wasAll = totalSc > 0 && Sim.masteredCount(d.r) === totalSc;
      rec[0] = Math.min(9999, rec[0] + 1); if (ok) rec[1] = Math.min(9999, rec[1] + 1); rec[2] = ok ? 1 : 0; d.r[sc.id] = rec;
      const xp = ok ? (first ? 10 : 5) : 0;
      d.xp = Math.min(999999, d.xp + xp);
      r.streak = ok ? r.streak + 1 : 0; r.best = Math.max(r.best, r.streak); d.best = Math.min(99, Math.max(d.best, r.streak));
      let becameMaster = false;
      if (!wasAll && totalSc > 0 && Sim.masteredCount(d.r) === totalSc) { d.ms = 1; becameMaster = true; }
      r.results.push(ok); r.xp += xp; r.picked = k; r.last = { ok: ok, xp: xp };
      if (r.daily && !dailyDone(d)) {
        const prev = dailyStreak(d); d.dy = d.dy || { l: '', s: 0, b: 0 };
        d.dy.s = Math.min(9999, prev + 1); d.dy.b = Math.max(d.dy.b || 0, d.dy.s); d.dy.l = today();
        d.xp = Math.min(999999, d.xp + 5); r.xp += 5; r.last.xp += 5; r.dayStreak = d.dy.s;
      }
      if (p) save();
      render();
      if (becameMaster) openModal(confettiHtml() + '<div class="celebrate" aria-hidden="true">👑</div><h3 style="text-align:center">Game IQ Master!</h3><p style="text-align:center">You have mastered every situation. That makes you a <b>Legend</b>. New situations get added over time, so keep checking back.</p><div class="actions"><button class="btn" data-action="modal-close">Keep playing</button></div>');
      setTimeout(() => { const f = $('#sim-feedback'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 30);
    },
    'sim-next': () => {
      const r = ui.sim.round;
      if (!r || r.picked < 0) return;
      if (r.i + 1 >= r.ids.length) r.done = true; else { r.i++; r.picked = -1; r.last = null; }
      render(); window.scrollTo(0, 0);
    },
    'sim-lvl': (el) => { ui.sim.lvl = [1, 2, 3].indexOf(Number(el.dataset.v)) >= 0 ? Number(el.dataset.v) : 0; render(); },
    'sim-menu': () => { ui.sim.round = null; render(); window.scrollTo(0, 0); },
    'terms-decline': () => openModal('<h3>That is okay</h3><p>We cannot offer the diary without agreement to the Terms, so it stays paused. Your stats are yours: you can save a backup file or erase them' + (ext.signedIn && ext.signedIn() ? ', and you can delete your online account' : '') + '. While you have not agreed, the app sends us nothing at all, not even anonymous counts.</p>' +
      '<div class="actions" style="flex-direction:column;align-items:stretch"><button class="btn" data-action="export">Save a backup file</button>' + (ext.signedIn && ext.signedIn() ? '<button class="btn ghost" data-action="cloud-del">Delete my online account</button>' : '') + '<button class="btn danger" data-action="reset-all">Erase everything on this device</button><button class="btn ghost" data-action="modal-close">Go back</button></div>'),
    'snooze-safe': () => { db.snooze = addDays(7); db.nz = nudgeNext(); save(); render(); },
    'nudge-online': () => { db.nz = nudgeNext(); save(); const f = ext.actions['cloud-open']; if (f) f(); },
    'lock-now': () => { const p = player(); if (p && p.lock) { setUnlocked(p.id, false); go('home'); } },
    'fold-all': (el) => { const open = el.dataset.val === '1'; const host = el.closest('details[data-fold]'); if (host) host.querySelectorAll('details[data-fold]').forEach((d) => { d.open = open; }); },
    'pin-set': () => openPinModal('set'),
    'pin-change': () => openPinModal('change'),
    'pin-remove': () => openPinModal('remove'),
    'forgot-pin': () => {
      openModal('<h3>Forgot your PIN?</h3><p class="muted">Enter the recovery code you saved when you set the PIN. It will remove the PIN so you can set a new one.</p>' +
        '<form data-form="recover" novalidate><div class="error" data-errbox hidden role="alert"></div>' +
        '<div class="field"><label for="rc-code">Recovery code</label><input id="rc-code" name="code" type="text" autocomplete="off" autocapitalize="characters" maxlength="14" placeholder="XXXX-XXXX-XXXX"></div>' +
        '<div class="actions"><button type="button" class="btn ghost" data-action="modal-close">Cancel</button><button class="btn" type="submit">Remove PIN</button></div></form>' +
        '<p class="hint">No code? The only way in is to delete this player from this device and start a new card. Backup files keep the same PIN.</p>' +
        '<button class="btn danger block" data-action="reset-player">Delete this player</button>');
    },
    'copy-recovery': (el) => {
      const t = ($('#rec-code') || {}).textContent || '';
      const done = () => { el.textContent = 'Copied ✓'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => { el.textContent = 'Select and copy it'; }); else el.textContent = 'Select and copy it';
    },
    go: (el) => go(el.dataset.to),
    'print-now': () => { try { window.print(); } catch (e) { /* ignore */ } },
    'share-open': () => openShare('all'),
    'edit-card': (el, e) => { if (e) e.preventDefault(); ui.scrollTo = 'player-card'; go('about'); },
    'share-game': (el) => { closeModal(); openShare('game:' + el.dataset.id); },
    'share-image': (el) => shareImage(el),
    'share-link': (el) => {
      const c = ui.share && ui.share.card;
      if (!c) return;
      if (navigator.share) navigator.share({ title: 'Plate 450 Diary', text: c.n + '’s player card', url: $('#share-url').value }).catch(() => {});
      else copyFromInput(el, 'Link copied ✓');
    },
    'copy-link': (el) => copyFromInput(el, 'Link copied ✓'),
    'modal-close': () => closeModal(),
    'modal-bg': (el, e) => { if (e.target === el) closeModal(); },
    seg: (el) => { ui[el.dataset.grp] = el.dataset.val; render(); },
    chart: (el) => { ui.chart[ui.careerTab] = el.dataset.val; render(); },
    step: (el) => {
      const input = el.parentNode.querySelector('input'), max = Number(input.max) || 99;
      const v = Math.max(0, Math.min(max, S.int(input.value, max) + Number(el.dataset.d)));
      input.value = v;
      setDraftStat(input.dataset.sec, input.dataset.key, v, max, input.dataset.idx === undefined ? undefined : Number(input.dataset.idx));
    },
    ipstep: (el) => {
      const input = $('#f-pit-ip');
      const cur = S.parseInnings(input.value);
      const outs = Math.max(0, Math.min(60, (cur === null ? 0 : cur) + Number(el.dataset.d)));
      input.value = outs ? S.fmtInnings(outs) : '';
      ui.draft.pit.ip = input.value;
      updateLive();
    },
    fldmode: (el) => {
      const d = ui.draft;
      d.fldMode = el.dataset.val;
      if (d.fldMode === 'inning' && !d.fi.length) d.fi.push({ i: 1, pos: d.pos || '', po: d.fld.po, a: d.fld.a, e: d.fld.e, cs: d.fld.cs, ci: d.fld.ci });
      render();
    },
    'fi-add': () => {
      const d = ui.draft, last = d.fi[d.fi.length - 1];
      if (d.fi.length >= 12) return;
      d.fi.push({ i: Math.min(12, last ? last.i + 1 : 1), pos: last ? last.pos : '', po: 0, a: 0, e: 0, cs: 0, ci: 0 });
      render();
    },
    'fi-remove': (el) => { ui.draft.fi.splice(Number(el.dataset.idx), 1); render(); },
    'save-game': () => saveGame(),
    'after-save': (el) => { closeModal(); go(el.dataset.id); },
    'cancel-edit': () => { ui.draft = null; go('career'); },
    'rv-tag': (el) => {
      const e = ui.draft && ui.draft.rv[Number(el.dataset.idx)];
      if (!e || !(el.dataset.kind === 'well' || el.dataset.kind === 'work') || !Rv.topic(el.dataset.id)) return;
      const list = e[el.dataset.kind], at = list.indexOf(el.dataset.id);
      if (at >= 0) list.splice(at, 1);
      else if (list.length >= Rv.MAX_TAGS) { showErrors($('#log-errors'), ['Pick up to ' + Rv.MAX_TAGS + ' topics per list. Focus on the biggest ones.'], 'warn'); return; }
      else list.push(el.dataset.id);
      el.classList.toggle('on', at < 0); el.setAttribute('aria-pressed', String(at < 0));
      showErrors($('#log-errors'), []);
    },
    'rv-add': () => {
      const d = ui.draft; if (!d || d.rv.length >= Rv.MAX_ENTRIES) return;
      let n = 1; while (d.rv.some((e) => e.i === n) && n < 12) n++;
      d.rv.push(blankRv(n)); render();
    },
    'rv-remove': (el) => { const d = ui.draft, k = Number(el.dataset.idx); if (!d || !d.rv[k] || d.rv[k].i === 0) return; d.rv.splice(k, 1); render(); },
    'edit-game': (el) => {
      const g = player().games.find((x) => x.id === el.dataset.id);
      if (!g) return;
      closeModal();
      ui.draft = draftFromGame(g); ui.logTab = 'bat'; go('log'); window.scrollTo(0, 0);
    },
    'undo-delete': () => {
      const u = ui.undo, p = player();
      ui.undo = null;
      if (!u || !p || u.pid !== p.id || p.games.some((x) => x.id === u.game.id)) { render(); return; }
      p.games.push(u.game); save(); ui.flash = 'Game restored.'; render();
    },
    'delete-game': (el) => confirmModal('Delete this game?', 'This removes it from your career totals. Tap Undo right after if it was a mistake.', 'Delete game', 'confirm-delete-game', el.dataset.id),
    'confirm-delete-game': (el) => {
      const p = player(), gone = p.games.find((g) => g.id === el.dataset.id);
      p.games = p.games.filter((g) => g.id !== el.dataset.id);
      if (gone) ui.undo = { pid: p.id, game: gone, t: Date.now() };
      save(); closeModal(); render();
    },
    'new-player': () => { closeModal(); openModal('<h3>Add a player</h3>' + playerForm(null)); },
    'open-players': () => {
      openModal('<h3>Players</h3><div class="stack">' + db.players.map((p) =>
        '<button class="btn ' + (p.id === db.active ? '' : 'ghost') + ' block player-pick" data-action="switch-player" data-id="' + esc(p.id) + '"><span>' + (p.lock ? '🔒 ' : '') + esc(p.name) + (p.id === db.active ? ' ✓' : '') + '</span><small>' + esc([placeText(p), fmtPid(p.pid)].filter(Boolean).join(' · ')) + '</small></button>').join('') + '</div>' +
        '<div class="actions"><button class="btn ghost" data-action="modal-close">Close</button><button class="btn" data-action="new-player">+ Add player</button></div>');
    },
    'switch-player': (el) => { db.active = el.dataset.id; ui.draft = null; ui.careerSeason = ''; save(); closeModal(); render(); },
    'add-goal': () => openGoalModal(player()),
    'delete-goal': (el) => { const p = player(); p.goals = p.goals.filter((g) => g.id !== el.dataset.id); save(); render(); },
    summary: () => {
      const p = player();
      openModal('<h3>Career summary</h3><p class="muted">Copy and paste into a text, email, or social post.</p><textarea class="copybox" id="sum-text" readonly>' + esc(summaryText(p)) + '</textarea><div class="actions"><button class="btn ghost" data-action="modal-close">Close</button><button class="btn" data-action="copy-summary">Copy</button></div>');
    },
    'copy-summary': (el) => {
      const ta = $('#sum-text');
      const done = () => { el.textContent = 'Copied ✓'; };
      const fallback = () => { ta.focus(); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { el.textContent = 'Press Ctrl/Cmd+C'; } };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, fallback); else fallback();
    },
    export: () => exportBackup(),
    'export-csv': () => exportCsv(),
    import: () => { const f = $('#import-file'); if (f) f.click(); },
    'reset-player': () => confirmModal('Delete ' + player().name + '’s data?', 'All of this player’s games and goals will be removed from this device. Export a backup first if you might want them back.', 'Delete player', 'confirm-reset-player'),
    'confirm-reset-player': () => {
      db.players = db.players.filter((p) => p.id !== db.active);
      db.active = db.players[0] ? db.players[0].id : null;
      ui.draft = null; save(); closeModal(); go('home'); render();
    },
    'reset-all': () => confirmModal('Erase everything?', 'Every player, game, and goal on this device will be deleted. This cannot be undone.', 'Yes, erase everything', 'confirm-reset-all'),
    'confirm-reset-all': () => { db = emptyDb(); ui.draft = null; save(); window.dispatchEvent(new Event('plate450:erase')); closeModal(); go('home'); render(); }
  };

  const forms = {
    'terms-accept': (f) => {
      if (!(f.elements.agree && f.elements.agree.checked)) { showErrors(f.querySelector('[data-errbox]'), ['Please tick the box to agree, or choose I do not agree.']); return; }
      db.terms = { v: TERMS_V, at: today() };
      if (ext.signedIn && ext.signedIn()) db.cons = { v: TERMS_V, at: today() };   // an account holder's agreement is recorded with the account on the next sync
      ui.flash = 'Thank you. You agreed to version ' + TERMS_V + ' on ' + today() + '.';
      save(); render();     // stay where you were (an invite link, a game) instead of dropping to Home
    },
    idol: (f) => {
      const p = player(), el = f.elements; if (!p) return;
      const k = el.pick && el.pick.value !== '' ? ui.idolList[Number(el.pick.value)] : null;
      const idol = cleanIdol(k ? { n: k.n, lg: k.lg, src: 'list' } : { n: el.n.value, lg: el.lg.value, src: 'typed' });
      if (!idol) { showErrors(f.querySelector('[data-errbox]'), ['Add a player name (at least 2 letters).']); return; }
      p.idol = idol; save(); closeModal(); ui.flash = 'Idol saved.'; render();
    },
    player: (f) => {
      const id = f.dataset.id, el = f.elements;
      const data = { name: str(el.name.value, 40), city: str(el.city.value, 40), state: el.state.value, zip: String(el.zip.value).replace(/\s/g, '') };
      const jerseyIn = el.jersey ? String(el.jersey.value).trim() : '';
      data.jersey = cleanJersey(jerseyIn);
      data.fav = el.fav && FAV_POS.indexOf(el.fav.value) >= 0 ? el.fav.value : '';
      const colSel = f.querySelector('input[name=color]:checked');
      data.color = colSel && colSel.value !== 'gold' && COLORS[colSel.value] ? colSel.value : '';
      const errs = [];
      if (jerseyIn && !data.jersey) errs.push('A jersey number is 1 or 2 digits, like 7 or 24.');
      if (!data.name) errs.push('Add a first name or nickname.');
      if (data.zip && !/^\d{5}$/.test(data.zip)) errs.push('A ZIP code should be 5 digits.');
      if (!data.zip && !(data.city && data.state)) errs.push('Add a city and state, or just a ZIP code.');
      const pin = !id && el.pin ? String(el.pin.value) : '', pin2 = !id && el.pin2 ? String(el.pin2.value) : '';
      if (!id) {
        if (!termsOk() && !(el.agree && el.agree.checked)) errs.push('Please agree to the Terms & Privacy Notice to continue.');
        if (pin || pin2) { if (!/^\d{4,8}$/.test(pin)) errs.push('A PIN is 4 to 8 digits.'); else if (pin !== pin2) errs.push('The two PINs do not match.'); }
      }
      showErrors(f.querySelector('[data-errbox]'), errs);
      if (errs.length) return;
      if (id) {
        const p = db.players.find((x) => x.id === id);
        Object.assign(p, data);
        ui.flash = 'Player card saved.';
      } else {
        if (db.players.length >= 12) { showErrors(f.querySelector('[data-errbox]'), ['This device can hold up to 12 players.']); return; }
        const np = cleanPlayer(Object.assign({ id: uid('p'), created: Date.now(), innings: 6, games: [], goals: [] }, data));
        const commit = (rec) => {
          if (!termsOk()) db.terms = { v: TERMS_V, at: today() };
          if (ui.simGuest) { np.iq = cleanIq(ui.simGuest); ui.simGuest = null; }
          ui.sim.round = null;
          db.players.push(np); db.active = np.id; ui.draft = null; ui.careerSeason = '';
          ui.flash = 'Player card created. Log your first game when you are ready!';
          const dest = ui.wantTab === 'goals' ? 'goals' : 'log'; ui.wantTab = '';
          save(); askPersist(); closeModal(); go(dest);
          if (rec) showRecovery(rec);
        };
        if (pin) {
          const btn = f.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
          makeLock(pin).then((r) => { np.lock = r.lock; setUnlocked(np.id, true); commit(r.recovery); }, () => { if (btn) btn.disabled = false; showErrors(f.querySelector('[data-errbox]'), ['Could not set the PIN on this browser.']); });
        } else commit(null);
        return;
      }
      save(); closeModal(); render();
    },
    unlock: (f) => {
      const p = player();
      if (!p || !p.lock) { render(); return; }
      const pin = String(f.elements.pin.value), box = f.querySelector('[data-errbox]');
      if (!/^\d{4,8}$/.test(pin)) { showErrors(box, ['Enter your 4 to 8 digit PIN.']); return; }
      tryPin(p, pin).then((r) => {
        if (r.ok) { setUnlocked(p.id, true); render(); return; }
        const b2 = document.querySelector('form[data-form=unlock] [data-errbox]'), inp = document.querySelector('form[data-form=unlock] input');
        showErrors(b2, [r.wait ? 'Too many tries. Wait ' + waitText(r.wait) + ', or use Forgot PIN.' : 'That PIN is not right. ' + r.left + ' ' + (r.left === 1 ? 'try' : 'tries') + ' left before a short pause.']);
        if (inp) { inp.value = ''; inp.focus(); }
      });
    },
    pin: (f) => {
      const p = player(), mode = f.dataset.mode, el = f.elements, box = f.querySelector('[data-errbox]');
      if (!p) return;
      const cur = el.cur ? String(el.cur.value) : '', pin = el.pin ? String(el.pin.value) : '', pin2 = el.pin2 ? String(el.pin2.value) : '';
      const errs = [];
      if (mode !== 'set' && !/^\d{4,8}$/.test(cur)) errs.push('Enter your current PIN.');
      if (mode !== 'remove') { if (!/^\d{4,8}$/.test(pin)) errs.push('A PIN is 4 to 8 digits.'); else if (pin !== pin2) errs.push('The two PINs do not match.'); }
      showErrors(box, errs);
      if (errs.length) return;
      const apply = () => {
        if (mode === 'remove') { p.lock = null; save(); closeModal(); ui.flash = 'PIN removed.'; render(); return; }
        makeLock(pin).then((r) => { p.lock = r.lock; setUnlocked(p.id, true); save(); closeModal(); ui.flash = 'PIN saved.'; render(); showRecovery(r.recovery); });
      };
      if (mode === 'set') { apply(); return; }
      tryPin(p, cur).then((r) => {
        if (r.ok) apply();
        else showErrors(box, [r.wait ? 'Too many tries. Wait ' + waitText(r.wait) + '.' : 'That is not your current PIN.']);
      });
    },
    recover: (f) => {
      const p = player(), box = f.querySelector('[data-errbox]');
      if (!p || !p.lock) return;
      const code = normCode(f.elements.code.value);
      if (code.length !== 12) { showErrors(box, ['The recovery code has 12 letters and numbers.']); return; }
      derive(code, p.lock.rs, p.lock.it).then((h) => {
        if (h !== p.lock.rh) { showErrors(box, ['That recovery code does not match.']); return; }
        p.lock = null; setUnlocked(p.id, true); save(); closeModal(); ui.flash = 'PIN removed. You can set a new one in About.'; render();
      });
    },
    goal: (f) => {
      const p = player(), el = f.elements;
      const m = S.metricById(el.metric.value);
      let t = parseFloat(String(el.target.value).trim().replace(/^\./, '0.'));
      if (m && m.id === 'ip') { const o = S.parseInnings(el.target.value); t = o === null || o <= 0 ? NaN : o / 3; }
      const errs = [];
      if (!m) errs.push('Pick a stat.');
      if (!isFinite(t) || t <= 0) errs.push('Enter a target greater than zero.');
      else if (m && m.kind === 'rate' && t > 1) errs.push('Averages are between .000 and 1.000, like .300.');
      showErrors(f.querySelector('[data-errbox]'), errs);
      if (errs.length) return;
      if (m.kind === 'count' && m.id !== 'ip') t = Math.round(t);
      if (p.goals.length >= 60) return;
      p.goals.push({ id: uid('o'), metric: m.id, target: t, scope: el.scope.value, created: Date.now() });
      save(); closeModal(); render();
    }
  };

  /* ---------- events ---------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action] || ext.actions[el.dataset.action];
    if (fn) fn(el, e);
  });
  document.addEventListener('submit', (e) => {
    const kind = e.target.dataset && e.target.dataset.form;
    if (!kind || (!forms[kind] && !ext.forms[kind])) return;
    e.preventDefault();
    (forms[kind] || ext.forms[kind])(e.target);
  });
  function onField(e) {
    const t = e.target;
    if (t.dataset && t.dataset.rv && ui.draft && ui.draft.rv[Number(t.dataset.idx)]) ui.draft.rv[Number(t.dataset.idx)][t.dataset.rv] = t.value;
    else if (t.dataset && t.dataset.rvi && ui.draft && ui.draft.rv[Number(t.dataset.idx)]) ui.draft.rv[Number(t.dataset.idx)].i = Number(t.value) || 1;
    else if (t.dataset && t.dataset.sec) {
      setDraftStat(t.dataset.sec, t.dataset.key, t.value, Number(t.max) || 99, t.dataset.idx === undefined ? undefined : Number(t.dataset.idx));
      if (t.value !== '' && Number(t.value) > (Number(t.max) || 99)) t.value = String(Number(t.max) || 99);
    }
    else if (t.dataset && t.dataset.ip && ui.draft) { ui.draft.pit.ip = t.value; updateLive(); }
    else if (t.dataset && t.dataset.fi !== undefined && ui.draft) {
      const row = ui.draft.fi[Number(t.dataset.idx)];
      if (row) {
        const was = row[t.dataset.fi];
        row[t.dataset.fi] = t.dataset.fi === 'i' ? (S.int(t.value, 12) || 1) : t.value;
        if (t.dataset.fi === 'pos' && (was === 'C') !== (t.value === 'C')) render(); else updateLive();
      }
    } else if (t.id === 'f-pos' && ui.draft) {
      const was = ui.draft.pos;
      ui.draft.pos = t.value;
      if ((was === 'C') !== (t.value === 'C')) render();
    }
    else if (t.dataset && t.dataset.field && ui.draft) {
      ui.draft[t.dataset.field] = t.value;
      if (t.dataset.field === 'us' || t.dataset.field === 'them') { const h = $('#score-hint'); if (h) h.innerHTML = scoreHint(ui.draft); }
    }
  }
  document.addEventListener('input', onField);
  document.addEventListener('change', (e) => {
    onField(e);
    const t = e.target;
    if (t.id === 'idol-pick' && t.value !== '' && ui.idolList[Number(t.value)]) { const k = ui.idolList[Number(t.value)], n = $('#idol-n'), g = $('#idol-lg'); if (n) n.value = k.n; if (g) g.value = k.lg; }
    if (t.dataset && t.dataset.ip && ui.draft) {
      const o = S.parseInnings(t.value);
      if (o !== null) { t.value = o ? S.fmtInnings(o) : ''; ui.draft.pit.ip = t.value; updateLive(); }
      return;
    }
    if (t.dataset && t.dataset.print) {
      if (t.dataset.print === 'copies') ui.print.copies = Math.max(1, Math.min(10, S.int(t.value, 10) || 1));
      else if (t.dataset.print === 'prefill') ui.print.prefill = t.checked;
      else ui.print.fmt = t.value;
      render();
      return;
    }
    if (t.dataset && t.dataset.share && ui.share) {
      if (t.dataset.share === 'scope') ui.share.scope = t.value; else ui.share.city = t.checked;
      refreshShare();
      return;
    }
    if (t.id === 'import-file') { importBackup(t.files && t.files[0]); t.value = ''; return; }
    if (t.dataset && t.dataset.setting === 'careerSeason') { ui.careerSeason = t.value; render(); }
    if (t.dataset && t.dataset.setting === 'innings') { const p = player(); if (p) { p.innings = Number(t.value) === 7 ? 7 : 6; save(); ui.flash = 'Saved. ERA now uses ' + p.innings + '-inning games.'; render(); } }
  });
  document.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('.stepper input')) setTimeout(() => { try { e.target.select(); } catch (err) { /* ignore */ } }, 0); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#modal-root').firstChild) closeModal(); });
  window.addEventListener('hashchange', render);

  askPersist();
  render();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }
})();

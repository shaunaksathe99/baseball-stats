/* Plate 450 Diary - anonymous usage counts.
   Sends two kinds of tiny counts to our own server so we can see how the diary is used and where outreach works:
   "visit" (at most once a day on a device) and "game" (a game was saved; the count only, never its contents).
   Each count carries: the event, a source label from the link or QR code that brought the visit (?s=label), and the
   city / state / ZIP only if someone typed them on a player card. NEVER sent: names, Player ID, team, jersey, stats,
   any device identifier or email. The server stores no IP address with a count. Nothing is sent in the tour examples,
   in Studio preview, or when testing on localhost. Plain description: Terms & Privacy, sections 2 and 4. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else { var api = factory(root); root.Usage = api; if (root.DDApp) api.boot(root.DDApp); }
})(typeof self !== 'undefined' ? self : this, function (win) {
  'use strict';
  var STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');

  /* ---------- pure helpers (tested in Node) ---------- */
  function cleanSource(s) { s = String(s == null ? '' : s).toLowerCase().trim(); return /^[a-z0-9][a-z0-9-]{0,39}$/.test(s) ? s : ''; }
  function cleanCity(s) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return /^[A-Za-z][A-Za-z .'\-]{0,39}$/.test(s) ? s : ''; }
  function cleanState(s) { s = String(s == null ? '' : s).toUpperCase().trim(); return STATES.indexOf(s) >= 0 ? s : ''; }
  function cleanZip(s) { s = String(s == null ? '' : s).trim(); return /^\d{5}$/.test(s) ? s : ''; }
  // The one place a payload is built. Only these five fields can ever leave the device.
  function payload(event, source, loc) {
    if (event !== 'visit' && event !== 'game') return null;
    loc = loc || {};
    return { e: event, s: cleanSource(source), c: cleanCity(loc.city), st: cleanState(loc.state), z: cleanZip(loc.zip) };
  }
  function pickLoc(db) {
    var ps = (db && db.players) || [], p = null;
    ps.forEach(function (x) { if (!p && x.id === db.active) p = x; });
    if (!p || !(p.city || p.state || p.zip)) ps.forEach(function (x) { if ((!p || !(p.city || p.state || p.zip)) && (x.city || x.state || x.zip)) p = x; });
    return p ? { city: p.city, state: p.state, zip: p.zip } : {};
  }

  /* ---------- the rest needs a browser ---------- */
  var DAY_KEY = 'plate450.usage.day', SRC_KEY = 'plate450.src';
  function boot(A) {
    var cfg = (win && win.DD_CLOUD) || {};
    var url = String(cfg.url || '').replace(/\/+$/, ''), key = String(cfg.anonKey || '');
    var on = /^https:\/\/[a-z0-9.-]+$/i.test(url) && key.length > 20;
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test((win.location && win.location.hostname) || '');
    if (!on || (local && !win.DD_USAGE_TEST)) return;
    function ls(get, k, v) { try { if (get) return win.localStorage.getItem(k); win.localStorage.setItem(k, v); } catch (e) { /* private mode: no count */ } return null; }
    // Remember where the first visit came from, so later visits and games keep the same label.
    try { var q = new win.URLSearchParams(win.location.search).get('s'); var c = cleanSource(q); if (c) ls(false, SRC_KEY, c); } catch (e) { /* ignore */ }
    function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    // Nothing is sent in the tour examples or Studio preview, or while someone has a diary but has not agreed to the current Terms.
    function blocked() { try { return (A.demo && A.demo.active()) || (A.preview && A.preview()) || (A.termsState && A.termsState() === 'stale'); } catch (e) { return true; } }
    function send(event) {
      if (blocked()) return;
      var body = payload(event, ls(true, SRC_KEY), pickLoc(A.getDb()));
      if (!body) return;
      try {
        win.fetch(url + '/functions/v1/usage-count', { method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
          headers: { 'Content-Type': 'application/json', apikey: key }, body: JSON.stringify(body) }).catch(function () { /* counts are best effort */ });
      } catch (e) { /* ignore */ }
    }
    function visit() {
      if (ls(true, DAY_KEY) === today()) return;
      ls(false, DAY_KEY, today());
      send('visit');
    }
    A.ext.onGameSaved = function () { send('game'); };
    visit();
  }
  return { boot: boot, payload: payload, cleanSource: cleanSource, cleanCity: cleanCity, cleanState: cleanState, cleanZip: cleanZip, pickLoc: pickLoc };
});

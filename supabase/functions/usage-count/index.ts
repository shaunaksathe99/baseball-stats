// Plate 450 Diary: receives one anonymous usage count (a visit, or a saved game) and stores it.
// Deploy with:  supabase functions deploy usage-count --no-verify-jwt
// (--no-verify-jwt because the site's publishable key is not a JWT.)
//
// What is stored per count: day, source label, event, and the city / state / ZIP only if the person typed them.
// What is NEVER stored: names, Player ID, team, jersey, stats, device identifiers, email, or an IP address.
// There is deliberately no per-visitor rate limit (that would need an IP hash); a daily cap for everyone protects the database.
//
// Secrets: none beyond the ones every function gets (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).
//   ALLOWED_ORIGINS  optional, comma separated, default "https://diary.plate450.com,https://plate450.com"
//   DAILY_CAP        optional, default 20000 counts per day

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const ORIGINS = env('ALLOWED_ORIGINS', 'https://diary.plate450.com,https://plate450.com').split(',').map((s) => s.trim()).filter(Boolean);
const DAILY_CAP = Number(env('DAILY_CAP', '20000')) || 20000;
const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));

function cors(origin: string | null) {
  const ok = origin && ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin! : ORIGINS[0] ?? '',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
function reply(status: number, origin: string | null) {
  return new Response(status === 204 ? null : JSON.stringify({ ok: status < 300 }), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
}
async function db(path: string, init: RequestInit = {}) {
  const url = env('SUPABASE_URL') + '/rest/v1/' + path, key = env('SUPABASE_SERVICE_ROLE_KEY');
  return fetch(url, { ...init, headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
}

// Each field is accepted only in its exact expected shape; anything else becomes empty (the count is still kept).
const source = (v: unknown) => { const s = String(v ?? '').toLowerCase().trim(); return /^[a-z0-9][a-z0-9-]{0,39}$/.test(s) ? s : ''; };
const city = (v: unknown) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return /^[A-Za-z][A-Za-z .'\-]{0,39}$/.test(s) ? s : ''; };
const state = (v: unknown) => { const s = String(v ?? '').toUpperCase().trim(); return STATES.has(s) ? s : ''; };
const zip = (v: unknown) => { const s = String(v ?? '').trim(); return /^\d{5}$/.test(s) ? s : ''; };

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return reply(405, origin);
  if (!origin || !ORIGINS.includes(origin)) return reply(403, origin);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply(400, origin); }
  if (b.e !== 'visit' && b.e !== 'game') return reply(400, origin);

  const row = { event: b.e, source: source(b.s), city: city(b.c), state: state(b.st), zip: zip(b.z) };
  try {
    const today = new Date().toISOString().slice(0, 10);
    const r = await db('usage_counts?select=id&day=eq.' + today, { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0' } });
    const m = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '');
    if (m && Number(m[1]) >= DAILY_CAP) return reply(204, origin);   // quietly drop the extras
    const ins = await db('usage_counts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!ins.ok) { console.error('usage insert failed', ins.status, (await ins.text()).slice(0, 300)); return reply(502, origin); }
  } catch (e) { console.error('usage database error', String(e)); return reply(502, origin); }
  return reply(204, origin);
});

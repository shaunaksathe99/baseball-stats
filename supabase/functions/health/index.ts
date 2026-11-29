// Plate 450 Diary: health check for uptime monitors. Answers {"ok":true} when the database responds.
// Deploy with:  supabase functions deploy health --no-verify-jwt
// It returns no data about anyone (no counts, no names, nothing). Point an uptime monitor at:
//   https://<your-project>.supabase.co/functions/v1/health
// The app also calls it when a sync fails, to tell "our service is down" apart from "your connection is down".
// Secrets: none beyond the ones every function gets (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const ORIGINS = env('ALLOWED_ORIGINS', 'https://diary.plate450.com,https://plate450.com').split(',').map((s) => s.trim()).filter(Boolean);

function headers(origin: string | null) {
  const h: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (origin && ORIGINS.includes(origin)) { h['Access-Control-Allow-Origin'] = origin; h['Access-Control-Allow-Headers'] = 'content-type, apikey, authorization'; h['Access-Control-Allow-Methods'] = 'GET, OPTIONS'; }
  return h;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(JSON.stringify({ ok: false }), { status: 405, headers: headers(origin) });
  let ok = false;
  try {
    const r = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/health_ping', {
      method: 'POST', signal: AbortSignal.timeout(4000),
      headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), 'Content-Type': 'application/json' }, body: '{}',
    });
    ok = r.ok && (await r.json()) === true;
  } catch { ok = false; }
  return new Response(JSON.stringify({ ok }), { status: ok ? 200 : 503, headers: headers(origin) });
});

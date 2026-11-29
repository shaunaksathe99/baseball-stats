// Plate 450 Diary: monthly housekeeping for the anonymous usage counts (Terms & Privacy, sections 2 and 6).
// Rolls individual counts older than 12 months into state-level totals, then deletes the individual counts.
// Deploy with:  supabase functions deploy usage-purge --no-verify-jwt
// Secrets:  CRON_SECRET (the scheduler sends it in the x-cron-secret header)
//           HEARTBEAT_PURGE_URL  optional: a heartbeat-monitor address (for example from Healthchecks.io) that is pinged after each good run,
//                          so you are alerted if the monthly run ever stops happening.
// Schedule it once a month (see cloud/SETUP.md).

const env = (k: string, d = '') => Deno.env.get(k) ?? d;

Deno.serve(async (req: Request) => {
  const secret = env('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('no', { status: 403 });
  try {
    const r = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/usage_purge', {
      method: 'POST',
      headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), 'Content-Type': 'application/json' }, body: '{}',
    });
    if (!r.ok) throw new Error('usage_purge ' + r.status);
  } catch (e) { console.error('usage-purge error', String(e)); return new Response('error', { status: 502 }); }
  const hb = env('HEARTBEAT_PURGE_URL');
  if (hb) { try { await fetch(hb, { signal: AbortSignal.timeout(5000) }); } catch { /* the monitor will notice a missing ping */ } }
  return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
});

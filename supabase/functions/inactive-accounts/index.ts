// Plate 450 Diary: housekeeping for accounts unused for 24 months (see Terms & Privacy, section 6).
// Each run: (1) emails the parent or guardian of accounts that have been inactive for 24 months minus 30 days,
// (2) deletes accounts that were warned 30 or more days ago and did not come back.
// Deploy with:  supabase functions deploy inactive-accounts --no-verify-jwt
// Secrets:  RESEND_API_KEY, CRON_SECRET (any long random text; the scheduler sends it in the x-cron-secret header)
//           INACTIVE_FROM  optional, default "Plate 450 Diary <no-reply@mail.plate450.com>"
//           HEARTBEAT_INACTIVE_URL  optional: a heartbeat-monitor address (for example from Healthchecks.io), pinged after each good run so you are alerted if the daily run stops
// It also runs the GearDown purge (public.gd_purge). Schedule it once a day (see cloud/SETUP.md). Nothing here is reachable without the secret.

const env = (k: string, d = '') => Deno.env.get(k) ?? d;

async function rpc(name: string, args: Record<string, unknown> = {}) {
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(name + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

Deno.serve(async (req: Request) => {
  const secret = env('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('no', { status: 403 });
  // GearDown housekeeping: deletes games 7 days after their last move. Best effort (it does nothing until cloud/geardown.sql has been run).
  try { await rpc('gd_purge'); } catch (e) { console.error('gd_purge', String(e)); }
  const key = env('RESEND_API_KEY');
  if (!key) return new Response('config', { status: 500 });
  let warned = 0, deleted = 0;
  try {
    const due: { user_id: string; email: string }[] = await rpc('inactive_due');
    const sent: string[] = [];
    for (const u of due) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env('INACTIVE_FROM', 'Plate 450 Diary <no-reply@mail.plate450.com>'), to: [u.email],
          subject: 'Your Plate 450 Diary online account will be deleted in 30 days',
          text: 'Hello,\n\nThis is the parent or guardian email for an online Plate 450 Diary account that has not been used for almost two years. ' +
            'As described in our Terms & Privacy, we delete unused online accounts and their saved diaries.\n\n' +
            'To keep the account, open https://diary.plate450.com and sign in with this email address within 30 days. ' +
            'If you do nothing, the online copy will be deleted. A diary kept on a device is not affected.\n\n' +
            'Questions: contact@plate450.com\n\nPlate 450, LLC',
        }),
      });
      if (r.ok) sent.push(u.user_id); else console.error('notice email refused', r.status);
    }
    if (sent.length) await rpc('inactive_mark', { ids: sent });
    warned = sent.length;
    deleted = Number(await rpc('inactive_delete'));
  } catch (e) { console.error('inactive-accounts error', String(e)); return new Response('error', { status: 502 }); }
  const hb = env('HEARTBEAT_INACTIVE_URL');
  if (hb) { try { await fetch(hb, { signal: AbortSignal.timeout(5000) }); } catch { /* the monitor will notice a missing ping */ } }
  return new Response(JSON.stringify({ warned, deleted }), { headers: { 'Content-Type': 'application/json' } });
});

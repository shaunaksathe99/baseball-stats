// Plate 450 Diary: emails account holders when the Terms & Privacy change (see Terms, "Changes").
// Run it BY HAND after you publish a new Terms version, once a day until it reports sent: 0 (Resend's free plan allows about 100 emails a day).
// Deploy with:  supabase functions deploy terms-notice --no-verify-jwt
// Secrets:  RESEND_API_KEY, CRON_SECRET (the same as inactive-accounts), TERMS_FROM optional (default "Plate 450 Diary <no-reply@mail.plate450.com>")
// Call it:
//   curl -X POST https://<project>.supabase.co/functions/v1/terms-notice -H "x-cron-secret: <CRON_SECRET>" -H "Content-Type: application/json" \
//     -d '{"version":7,"changes":["New: a plain-English definition of what we mean by tracking.","..."]}'
// Each account is emailed once per version (recorded in terms_notices) and never if it already accepted that version.

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const BATCH = 90;

async function rpc(name: string, args: Record<string, unknown>) {
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(name + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.status === 204 ? null : r.json();
}

Deno.serve(async (req: Request) => {
  const secret = env('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('no', { status: 403 });
  const key = env('RESEND_API_KEY');
  if (!key) return new Response('config', { status: 500 });
  let b: { version?: number; changes?: unknown };
  try { b = await req.json(); } catch { return new Response('json', { status: 400 }); }
  const version = Number(b.version);
  if (!Number.isInteger(version) || version < 1 || version > 99) return new Response('version', { status: 400 });
  const changes = (Array.isArray(b.changes) ? b.changes : []).map((x) => String(x).replace(/[\r\n]+/g, ' ').slice(0, 240)).slice(0, 8);

  let sent = 0, failed = 0;
  try {
    const due: { user_id: string; email: string }[] = await rpc('terms_notice_due', { v: version, limit_n: BATCH });
    const ok: string[] = [];
    for (const u of due) {
      const text = 'Hello,\n\nThis is the parent or guardian email for a Plate 450 Diary online account. We updated our Terms & Privacy (version ' + version + ').\n\n' +
        (changes.length ? 'What changed:\n' + changes.map((c) => '- ' + c).join('\n') + '\n\n' : '') +
        'You can read the full text at https://diary.plate450.com/#terms . The next time you open the diary you will be asked to read it and agree before you go on. ' +
        'If you do not agree, you can save a backup and delete your data and online account from that screen.\n\nQuestions: contact@plate450.com\n\nPlate 450, LLC';
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env('TERMS_FROM', 'Plate 450 Diary <no-reply@mail.plate450.com>'), to: [u.email], subject: 'Plate 450 Diary: our Terms & Privacy were updated', text }),
      });
      if (r.ok) ok.push(u.user_id); else { failed++; console.error('terms notice refused', r.status); }
    }
    if (ok.length) await rpc('terms_notice_mark', { v: version, ids: ok });
    sent = ok.length;
  } catch (e) { console.error('terms-notice error', String(e)); return new Response('error', { status: 502 }); }
  return new Response(JSON.stringify({ sent, failed, note: sent >= BATCH ? 'More may remain: run again tomorrow.' : 'Done for now.' }), { headers: { 'Content-Type': 'application/json' } });
});

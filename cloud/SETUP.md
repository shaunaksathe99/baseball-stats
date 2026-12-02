# Turning on online accounts (about 20 minutes, free)

Plate 450 Diary works fully offline. Online accounts are switched on only when you fill in two values in `js/cloud-config.js`.

**How it works:** a parent or guardian signs in with their email, gets a one-time code, and the diary is saved to a private row that only they can read. Edits sync on their own, and a new phone gets everything after signing in.

## 1. Create the project
1. Sign up at supabase.com (free) and create a project named `plate450`. Pick the region closest to your players.
2. **SQL Editor → New query**, paste all of `cloud/schema.sql`, press **Run**.

## 2. Make the email show a code (important)
Supabase's default email only has a link; the app needs a code.
1. **Authentication → Emails → Templates → Magic Link** (also edit **Confirm signup**).
2. Subject: `Your Plate 450 Diary code`
3. Body, for example:
   ```
   <h2>Approve a Plate 450 Diary account</h2>
   <p>Someone asked to save a Plate 450 Diary online with this email address as the parent or guardian.</p>
   <p>If that was you, or you approved it for your child, the approval code is: <b>{{ .Token }}</b></p>
   <p>If you did not expect this, do not share the code. Just ignore this email and nothing will be created. Players under 13 should not make accounts on their own.</p>
   ```
4. **Authentication → Sign In / Providers → Email**: keep "Enable email provider" on, turn **Confirm email** on, set the OTP length to 6.

## 3. Send from your own address (before launch)
Supabase's built-in sender is limited to a few emails per hour and is for testing only.
1. Create a free account with an email service (Resend, Brevo or Postmark) and verify `plate450.com`.
2. **Authentication → Emails → SMTP Settings**: enable custom SMTP and paste the service's details. Sender: `no-reply@plate450.com`.

## 4. Allow your site
**Authentication → URL Configuration**: set Site URL to `https://diary.plate450.com` and add the same under Redirect URLs.

## 5. Plug it into the app
**Project Settings → API**: copy the **Project URL** and the **anon public** key into `js/cloud-config.js`:
```js
window.DD_CLOUD = { url: 'https://xxxx.supabase.co', anonKey: 'eyJ...' };
```
Upload `js/cloud-config.js` to GitHub. The anon key is meant to be public. The data is protected by the rules in `schema.sql`. Never put the **service_role** key anywhere in the site.

## 6. Test it
Open the site → About → Sign in. Use your own email, enter the code, then check **Table Editor → diaries** for your row. Sign in on a second device to see it sync.

## How parent approval works
1. The app asks "Who is setting this up?". Anyone who says they are a player or under 18 is told to ask a parent, and the sign-in is blocked on that browser for 24 hours (this is a courtesy, not security: clearing site data resets it).
2. A parent or guardian gives their own email and ticks the consent box.
3. Supabase emails the approval code to that address. Nothing is stored until the code is entered.
4. The date and Terms version are saved with the diary (`cons`).

One account holds all of a family's players, up to 12, and they switch between them with the name button at the top.

Limit: email cannot prove who owns the inbox, so a child with their own email or a parent's unlocked phone could still approve it. This is the same "email plus consent" approach other family apps use. It is not formal verifiable parental consent.

## Before you launch (not code)
- `CONTACT_EMAIL` in `js/app.js` is set to contact@plate450.com. The Terms & Privacy page promises a way to ask what is stored or have it removed.
- Under-13 players: the sign-in screen says only a parent or guardian (18+) may create the account and stores only their email. This is a simple consent step. If you plan to market to young children or grow widely, have a lawyer review it against COPPA.
- Supabase is a data processor. Keep their terms (supabase.com/privacy) in mind when you describe who holds the data.

## What gets stored
The parent's email and one JSON copy of the diary (names or nicknames, optional city/state/ZIP, stats, goals, reviews, Player IDs, PIN hashes). Nothing else. Guests who never sign in send nothing anywhere.

## Good to know
- Newest save wins per game on the same device; when two devices change things at once, the two diaries are combined, so a game deleted on one device can come back.
- "Erase everything on this device" does not touch the online copy. **Delete my online account** does.

## My Idol list (optional)

1. In Supabase, open SQL Editor, paste the contents of `cloud/idols.sql`, and press Run.
2. Open Table Editor > `idols` to add, rename or remove players. Only signed-in users can read the list; nobody can change it from the app.
3. Signed-out visitors can still type any player's name. It stays on their device.


## Directory listing requests by email (optional, about 15 minutes)

The "Request a listing" form can send each request straight to a Resend inbox. The site never holds the Resend key: a small Supabase function does the sending. Every request is still reviewed by hand before anything is published, and the "Email it" and "Copy text" buttons keep working as a fallback.

1. **Resend, receiving address.** In Resend, open **Emails -> Receiving** and copy your receiving address, for example `listing@xxxx.resend.app`. (A custom domain works too if you add the MX record Resend shows.) Mail sent there appears in the Receiving tab.
2. **Resend, API key.** **API Keys -> Create API Key**, permission **Sending access**. Copy it once.
3. **Supabase table.** SQL Editor -> New query, paste all of `cloud/listing.sql`, Run. It holds only one-way scrambled IP hashes for the rate limit.
4. **Supabase CLI.** Install it (supabase.com/docs/guides/cli), then in this folder run `supabase login` and `supabase link --project-ref jjldpvkfnnoxrswlrcjl`.
5. **Secrets.** Run these, replacing the values:
   ```
   supabase secrets set RESEND_API_KEY=re_xxxxxxxx
   supabase secrets set LISTING_TO=listing@xxxx.resend.app
   supabase secrets set TURNSTILE_SECRET=your-turnstile-secret-key
   supabase secrets set RATE_SALT=any-long-random-text
   ```
   Optional: `LISTING_FROM` (default `Plate 450 Diary <no-reply@mail.plate450.com>`) and `ALLOWED_ORIGINS` (default `https://diary.plate450.com,https://plate450.com`). To test from your computer, add `http://localhost:8000` to `ALLOWED_ORIGINS` and remove it afterwards.
6. **Deploy.** `supabase functions deploy listing-request --no-verify-jwt`. The flag is needed because the site's publishable key is not a JWT; the function checks Cloudflare Turnstile itself.
7. **Turnstile hostnames.** In Cloudflare, make sure `diary.plate450.com` is allowed for the same Turnstile widget the sign-in uses.
8. **Test.** On the live site open Learn -> Directory -> Request a listing, fill it in, tap Prepare, then Send. The email should appear in Resend's Receiving tab within a minute.

Protections: Cloudflare Turnstile, a hidden trap field that bots fill in, a limit of 3 requests per visitor per hour and 40 per day in total (so the free Resend plan, 100 emails a day shared with sign-in codes, is safe), and length and format checks on the server. If the function is not deployed or fails, the form shows a friendly message and the person can still use Email it or Copy text.


## Anonymous usage counts (about 10 minutes)

The app sends two tiny anonymous counts, so you can see where usage comes from without any account or per-player tracking: a **visit** (at most once a day per device) and a **game saved** (the count only). Each count carries a source label from the link or QR code (`?s=lakeside-league`) and the city / state / ZIP only if the person typed them on a player card. The server stores no IP address, name, Player ID, device ID or email. Nothing is sent from localhost, the tour examples or Studio preview. The Terms & Privacy page (sections 2 to 7) describes exactly this, so do not change what is sent without changing that text.

1. **SQL.** SQL Editor -> New query, paste all of `cloud/usage.sql`, Run. (Tables: `usage_counts`, `usage_rollup`; views: `usage_totals`, `usage_by_source`, `usage_by_state`, `usage_places_raw`; function: `usage_report`.)
2. **Deploy.** `supabase functions deploy usage-count --no-verify-jwt` (same CLI login and link as the listing function). No secrets are needed. Optional: `DAILY_CAP` (default 20000 counts a day) and `ALLOWED_ORIGINS`.
3. **Test.** Open the live site in a fresh browser profile, then SQL Editor: `select * from public.usage_totals;`. The count is sent once per day per device, so use a new private window (close all other private windows first, they share storage). If the function's Logs show `permission denied for table usage_counts`, the `service_role` grants are missing: run the two `grant` lines near the top of `usage.sql` (and the one in `listing.sql` for the listing function). Open `https://diary.plate450.com/?s=test-link` and check `select * from public.usage_by_source;`.
4. **Reading the numbers.**
   - Founders: `usage_totals` (lifetime, last 30, 60, 90 days), `usage_by_source`, `usage_by_state`, `usage_places_raw` (raw city / ZIP, never share this one).
   - Anything shared with partners, funders or a buyer: `select * from public.usage_report(90);` It shows a city or ZIP only when at least 5 counts are behind it and folds smaller places into the state. The floor counts events, not unique devices, because there is no device identifier. Do not share overlapping periods that would let someone subtract a small place out.
5. **12-month retention.** Once a month run `select public.usage_purge();` (it rolls rows older than a year into state-level totals, then deletes the raw rows), or enable the `pg_cron` extension and uncomment the schedule line at the bottom of `usage.sql`.
6. **Source labels.** Give every outreach channel its own label: `https://diary.plate450.com/?s=` plus lowercase letters, numbers and dashes (up to 40), for example `?s=flyer-lakeside-ll`, `?s=coach-garcia`, `?s=ig-bio`. The label is remembered on that device for later visits.

## Account numbers and unused-account cleanup (about 15 minutes)

1. **SQL.** Paste all of `cloud/metrics.sql` and Run (after `schema.sql`). Then `select * from public.account_metrics;` shows accounts, new in 30 days, accounts that logged a game in the last 30 and 90 days; `select * from public.account_retention;` shows 30-day retention by signup month. Counts only: no emails.
2. **Unused accounts.** The Terms promise an email 30 days before an account unused for 24 months is deleted. Deploy the function: `supabase functions deploy inactive-accounts --no-verify-jwt`, and set `supabase secrets set CRON_SECRET=any-long-random-text` (it also uses `RESEND_API_KEY`).
3. **Run it daily.** Supabase Dashboard -> Integrations -> Cron (or `pg_cron`), a daily HTTP request to `https://jjldpvkfnnoxrswlrcjl.supabase.co/functions/v1/inactive-accounts` with the header `x-cron-secret: <your CRON_SECRET>`. Until accounts are two years old it finds nothing, so you can set this up later, but do it before the first account turns 23 months old (late 2028).
4. **Test safely.** In SQL Editor `select * from public.inactive_due();` lists who would be emailed today. Do not run the function against real accounts for testing.


## Terms updates: acceptance records and change notices (about 10 minutes)

When the Terms change in a meaningful way, `TERMS_V` in `js/app.js` goes up by one and every existing user sees a "Terms updated" screen (what changed, a tick box, Agree, or I do not agree) before they can keep using the diary. Agreement is never automatic. Edit the list `TERMS_CHANGES` next to `TERMS_V` so the screen says what changed. Typo fixes and wording clean-ups should NOT bump the version, because a bump interrupts every family. Avoid bumps in January to March (registration season).

1. **SQL.** Paste all of `cloud/terms.sql` and Run (after `schema.sql`). It creates `terms_acceptances` (a permanent history: one row per account per version, with our server's time), copies any agreement already saved in existing accounts, and keeps recording new ones automatically when a diary syncs.
2. **Who accepted what.** `select * from public.terms_version_counts;` (counts per latest version, safe to share). `select * from public.account_terms_status where latest_version < 7 or latest_version is null;` lists accounts still on an older version (founders only; it shows emails).
3. **Email account holders after a new version.** Deploy `supabase functions deploy terms-notice --no-verify-jwt` (uses the same `RESEND_API_KEY` and `CRON_SECRET`). After the new site is live, call it by hand (example is at the top of `supabase/functions/terms-notice/index.ts`) with the version and the same bullet list as `TERMS_CHANGES`. It emails each account once per version, up to 90 a day (Resend's free plan limit is about 100); run it again the next day until it reports 0.
4. **Guests (no account) are not recorded on our side, by design.** Their agreement lives on their own device and the app asks them on their next visit. If someone asks us to prove what they agreed to, we can only show account holders.
5. **If an account is deleted,** its acceptance rows go with it (the Terms say so). If counsel wants consent proof kept after deletion, that is a policy decision to make with them first.


## Version 8 additions: health check, league labels, founders dashboard, monitoring (about 40 minutes)

Do these in order. Nothing here changes what visitors see until the matching site build is live.

1. **SQL.** Run these in this order, each pasted whole into SQL Editor: `schema.sql`, `usage.sql`, `metrics.sql`, `terms.sql`, and last `cloud/v8.sql` (it stops with a message naming any script you have not run yet). It adds: `health_ping()` (used by the health function), the table `account_source` and `note_account_source()` (the league label of a new account, stored only if the account is under 15 minutes old and has none yet), the table `founders` and `founder_overview(days)` (totals only; floor of 5), and a grant so the purge function can run.
2. **Founders list.** Add each founder (use the email you sign in with): `insert into public.founders (email) values ('you@example.com');`. Anyone not on the list gets nothing back from `founder_overview`.
3. **Deploy the functions.**
   - `supabase functions deploy health --no-verify-jwt` (the site calls it only when a sync fails, to tell "Sync hit a snag" from "Sync is down". It returns `{"ok":true}` and no data.)
   - `supabase functions deploy usage-purge --no-verify-jwt`
   - Redeploy `inactive-accounts` (it now pings a heartbeat after a good run).
4. **Secrets** (project-wide, so the two heartbeat names must differ): `supabase secrets set HEARTBEAT_INACTIVE_URL=<ping address> HEARTBEAT_PURGE_URL=<ping address>`. Create the two checks at Healthchecks.io (free): period 1 day plus a 1 day grace for the daily run, 1 month plus 3 days for the purge. Email both founders on alert. Never put these addresses in a document or the repo.
5. **Schedule.** Supabase Dashboard -> Integrations -> Cron: `usage-purge` monthly with header `x-cron-secret: <CRON_SECRET>`; `inactive-accounts` daily (as above).
6. **Uptime monitor.** Create a free monitor (UptimeRobot or Better Stack) on `https://diary.plate450.com/` and on `https://<project>.supabase.co/functions/v1/health` (expect HTTP 200 and `ok`). Alert both founders by email and text. Also subscribe to the status pages of Supabase, GitHub, Cloudflare and Resend.
7. **Turnstile for the Studio dashboard.** The founders dashboard signs in from `http://localhost:8000/#studio/dashboard`. In Cloudflare Turnstile add `localhost` to the allowed hostnames of the site key (keep `diary.plate450.com`).
8. **Test.** Sign in on the Studio, open Founders dashboard: you should see totals. With an email not on the list you should see "Not on the founders list".
9. **Terms Version 8 test (before deploying the site).** Terms Version 8 (AI statement, league name noted on accounts, spreadsheet export, a definition of "tracking") re-prompts everyone. Before it goes live: with the previous live version (7), create a few test accounts, accept, and sign out. Then deploy Version 8, sign in, and check that you are re-prompted, that `select * from public.terms_acceptances order by accepted_at;` shows version 7 then 8, that the terms-notice email arrives (`terms-notice` with version 8 and the same bullets as `TERMS_CHANGES`), and that "I do not agree" behaves as the screen says.
10. **League labels.** A person who opens a link such as `https://diary.plate450.com/?s=reno-s-2027-ll` has that label remembered on the device. If they create an account, the most recent label on the device at sign-up is stored once against the new account (never changed later). Use the Studio **Link & QR maker** (see `STUDIO-README.md`) so labels always follow `city-season-year-league`, 40 characters or fewer, never a person's name.

## GearDown and the feature switch (optional, about 20 minutes)

GearDown is a friendly hidden-gear game for 2 to 4 invited friends. It ships **off**. Do these steps early so you can test it on your own devices, but do not switch it on for the public until counsel has reviewed the Terms & Privacy update (version 8 describes it) and that version is live.

1. **SQL.** Run `cloud/geardown.sql` once in SQL Editor (after `v8.sql`). It creates the `feature_flags` table (with `geardown` set to `off`), the four game tables, `founder_set_flag` and `gd_purge`. Safe to run again.
   **Upgrading an earlier copy (December 2, 2026 update):** run the new `cloud/geardown.sql` again. It is safe to run twice and adds the 4x4 size, the turn clock, colors and softball columns. Then redeploy the function (step 2) before opening the new site, or the new screens will talk to an older referee.
2. **Deploy the function with the CLI.** `supabase functions deploy geardown --no-verify-jwt`. Use the CLI, not the dashboard's single-file editor, because the function folder has two files (`index.ts` and `core.mjs`, the game rules). It uses secrets you already set for the listing function: `TURNSTILE_SECRET` (the bot check when a game is started) and optionally `RATE_SALT` and `ALLOWED_ORIGINS`. Nothing new is needed.
3. **Redeploy `inactive-accounts`.** `supabase functions deploy inactive-accounts --no-verify-jwt`. Its daily run now also calls `gd_purge`, which deletes games 7 days after their last move. Make sure the daily schedule from the earlier section exists; without it old games would stay until the next `create`.
4. **Switch it on to test (you only).** In SQL Editor: `update public.feature_flags set state = 'on', updated_at = now() where name = 'geardown';` Signed in as a founder you can instead run `select public.founder_set_flag('geardown', 'on');`. The three states are `off` (hidden everywhere, games paused), `finish_only` (no new games; games already in progress continue) and `on`. The app reads the switch at most once an hour, so a change can take up to an hour to reach a phone that already has the page open; open the site in a new tab to see it sooner.
5. **Test with two phones.** Start a game on one, join on the other with the link, code or QR. The game does not run on `localhost`, so test on the live site. The test sign-ups and any test games are deleted automatically after 7 days.
6. **Emergency off.** Run the update again with `off`. Nothing is deleted; games are paused and removed by the purge 7 days after their last move.

What gets stored is listed in the Database Reference (sections 2.11 to 2.15) and in the Terms & Privacy section 2.

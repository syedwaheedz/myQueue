# myQueue

A live token queue for clinics, labs, shops and offices, on Android, iPhone and the web, built with Expo (React Native) and Supabase.

- **Visitors (no app needed):** scan the poster, type a name, get a token, and wait anywhere. The page shows the number being served, how many are ahead and a rough wait. Free alerts arrive when 2 people are ahead and when it is their turn, in the app or in the browser. They can leave the queue with one tap.
- **Front desk (app or web):** give tokens at the desk too, Next, Not here (skip), Recall, Pause with a message, send the tracking link on WhatsApp. One tab per queue.
- **Owners:** several queues per place (a doctor, a counter, "Men's section"), each with its own A4 poster (logo, name, section, address, QR). Turn scan-to-join on or off, set a daily token limit, add staff by email, see a visit report for 7, 14 or 30 days.
- **Display board:** big red LED-style numbers for every open queue on a TV, tablet or old phone. Keeps the screen on.
- Labels in English with Telugu underneath (`src/lib/i18n.ts`). Check the Telugu wording with local staff before printing.

## Database choice and cost

Supabase (managed PostgreSQL) in the **Mumbai (ap-south-1)** region, on the **Pro plan at $25 a month** for real use.

The Pro plan includes: no pausing (the free plan pauses after a week without use), daily backups kept 7 days (the free plan has none), 8 GB of disk with Micro compute (1 GB RAM) covered by the included $10 compute credit, 100,000 monthly active users, 250 GB of data transfer, 500 live connections and 5 million live messages, and 2 million Edge Function calls. The spend cap is on by default, so the bill can't grow past $25 by surprise. These figures are from supabase.com/pricing in December 2026; check them before you sign up.

Why Supabase: the app needs live updates to every waiting phone, sign-in, file storage for logos, a nightly cleanup job and a function that sends alerts. Supabase has all of these on one bill, and it is plain PostgreSQL, so the data can move to any Postgres host later. Neon is cheaper when idle but has no built-in live updates or functions. Firebase would mean rewriting the data layer.

**Rough capacity on Pro:** a busy clinic gives about 150 tokens a day. Each token row is well under 1 KB, so 100 places for a year stays under 1 GB. The limit to watch first is 500 live connections: each open visitor page or board holds one while it is on screen.

Browser and app alerts cost nothing. WhatsApp or SMS alerts are not built in; WhatsApp Business messages are charged per message by Meta.

## Project layout

| Path | What it is |
| --- | --- |
| `src/app/` | Screens: home, scan, `p/` place page, `j/` join form, `q/` live token, `board/`, `poster/`, `staff/` sign-in, desk, settings and report, `privacy` |
| `src/lib/queue.ts` | Queue rules and wait maths, shared by every screen; tests in `queue.test.ts` |
| `src/lib/backend.ts` | Data layer: demo mode (on the device) or Supabase |
| `supabase/migrations/` | Tables, row-level security, queue functions, abuse limits, nightly cleanup, logo storage |
| `supabase/tests/` | 46 database checks (`run.sh`) |
| `supabase/functions/notify-turn/` | Sends app and browser alerts |
| `public/sw.js` | Service worker that shows browser alerts |
| `.github/workflows/` | Checks on every push, app builds, over-the-air updates |

## Run the demo

With no `.env`, the app runs in demo mode with one place, code `demo`, two queues, and data kept on the device.

```
npm install
npx expo start
```

## Checks

```
npm test                          # queue rules and links (14 tests)
npm run typecheck                 # TypeScript
npm run export:web                # web build
PGHOST=... PGUSER=postgres bash supabase/tests/run.sh   # database (needs an empty Postgres 15+ database)
```

GitHub runs all of these on every push.

## Going live

### 1. Supabase

1. Create a project at supabase.com in the **Mumbai** region, then upgrade it to Pro before real use.
2. Database > Extensions: turn on **pg_cron** (for the nightly cleanup).
3. SQL editor: paste and run `supabase/migrations/20261211000000_init.sql`. Or with the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
4. Authentication > Email templates > Magic link: put `{{ .Token }}` in the email so staff receive a 6-digit code.
5. Authentication > SMTP: add your own email sender. Supabase's built-in sender allows only a few emails an hour.
6. Copy `.env.example` to `.env` and fill in the project URL and anon key from Project settings > API.

### 2. Alerts

1. Make a VAPID key pair once: `npx web-push generate-vapid-keys`. The public key goes in `EXPO_PUBLIC_VAPID_PUBLIC_KEY`.
2. Edge Functions: deploy `notify-turn` (`npx supabase functions deploy notify-turn`, or paste it in the dashboard editor).
3. Edge Functions > Secrets: `WEBHOOK_SECRET` (a long random value), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (`mailto:` plus your support email).
4. Database > Webhooks: on UPDATE of `public.queue_state`, call `notify-turn` with the header `x-webhook-secret` set to the same value.

On iPhones, browser alerts work only after the visitor adds the page to the home screen (iOS 16.4 or later). The page tells them how. Android browsers work straight away.

### 3. Web page

`npm run export:web` builds `dist/`. Host it on Vercel, Netlify or Cloudflare Pages with every path rewritten to `index.html`. Its address is `EXPO_PUBLIC_WEB_URL`; posters, the board and WhatsApp links point there.

### 4. Android and iPhone builds (EAS)

1. Make an account at expo.dev, run `npx eas-cli@latest init` to create the project (it fills in `extra.eas.projectId`), then `npx eas-cli@latest update:configure` to switch on over-the-air updates.
2. Add the `EXPO_PUBLIC_*` values as EAS environment variables for the `preview` and `production` environments (expo.dev > project > Environment variables, or `eas env:create`). Cloud builds read them from there, not from GitHub.
3. The app ID is `com.syedwaheedz.myqueue`. Change it in `app.json` now if you want another; it can't change after the first store release.
4. Create an access token on expo.dev and add it to the GitHub repository as the secret `EXPO_TOKEN`.
5. GitHub > Actions > EAS build > Run workflow. `preview` gives an Android APK to install directly; `production` gives store builds.
6. iOS signing needs an Apple Developer account, set up once with `eas credentials`.
7. JavaScript-only fixes: GitHub > Actions > EAS update. Installed apps pick it up on next launch.

### 5. Crash reports (optional)

Make a project at sentry.io and put its DSN in `EXPO_PUBLIC_SENTRY_DSN`. Names, phone numbers and IP addresses are not sent. Source map upload is off by default (`SENTRY_DISABLE_AUTO_UPLOAD` in `eas.json`); add `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` as EAS secrets to turn it on.

### 6. Store release (needs your accounts)

- Google Play Console: one-time registration fee. Apple Developer Program: yearly fee.
- Privacy policy: the in-app page is at `/privacy` on your web address. Add your legal name and a contact email first.
- Data safety and App Privacy forms: the app collects names and phone numbers typed by visitors (deleted daily), staff emails, alert tokens, and optional crash reports. No ads, no tracking.
- Account deletion: staff can delete their account in the app (Business sign in > Delete my account), which both stores require.
- Screenshots: the join form, the live token page, the front desk and the board.

## How visitor data is protected

- Anyone can read a queue's live counter and token numbers, never names or phones (`public_tokens` view).
- Only a place's signed-in staff can read tokens or move its queues. Every action is a database function that checks membership; owners alone change settings and staff.
- Scan-to-join limits: one open token per phone per queue, 10 joins an hour from one internet address, an optional daily limit, and no joining while a queue is paused.
- Every night, names, phone numbers, phone ids and internet addresses from earlier days are wiped. Token counts and times stay 90 days for the report.
- Logos can be uploaded only by the place's owners, as PNG, JPG or WebP under 512 KB.

## Next steps

Booking a time ahead, WhatsApp Business alerts, and a "please go to counter 3" call for places with several counters.

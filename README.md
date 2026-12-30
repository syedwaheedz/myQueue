# myQueue

A live token queue for clinics, labs, shops and offices, on Android, iPhone and the web, built with Expo (React Native) and Supabase.

- **Visitors (no app needed):** scan today's QR (on the display board or the sheet on the notice board), type a name, get a token, and wait anywhere. The page shows the number being served, how many are ahead and a rough wait. They can leave the queue with one tap.
- **Daily QR:** the join QR changes every day at midnight (India time), so a photo or printout from another day stops working. The board shows today's QR by itself; staff print a fresh sheet each morning for the notice board, so people can join even when the screen is off. If today's QR gets shared outside, staff can make a new one at once.
- **Book from home on WhatsApp:** patients send BOOK and the clinic code (the clinic's WhatsApp link types it for them), pick a section, send the patient's name and tap Book token. Staff can also add a home booking for a patient who phones. Everyone is called in token order.
- **Confirm or lose the turn:** when a person with alerts on (app, browser or WhatsApp) is 3 places away, they are asked to confirm they are coming. No answer in 5 minutes: one reminder. No answer 5 minutes later: the token is cancelled and skipped. They can turn it back on from the alert, the token page or WhatsApp, and then go in right after the person inside. Both numbers can be changed per queue. Tokens with no alerts are never cancelled.
- **Front desk (app or web):** give tokens at the desk too, Next, Not here (skip), Recall, Pause with a message, send the tracking link on WhatsApp. One tab per queue.
- **Owners:** several queues per place (a doctor, a counter, "Men's section"), each with its own A4 sheet (logo, name, section, address, QR, and the date for the daily QR). Turn scan-to-join, the daily QR, WhatsApp booking and confirm alerts on or off, set daily limits, add staff by email, see a visit report for 7, 14 or 30 days.
- **Display board:** big red LED-style numbers for every open queue on a TV, tablet or old phone. Keeps the screen on.
- Labels in English with Telugu underneath (`src/lib/i18n.ts`). Check the Telugu wording with local staff before printing.

## Database choice and cost

Supabase (managed PostgreSQL) in the **Mumbai (ap-south-1)** region, on the **Pro plan at $25 a month** for real use.

The Pro plan includes: no pausing (the free plan pauses after a week without use), daily backups kept 7 days (the free plan has none), 8 GB of disk with Micro compute (1 GB RAM) covered by the included $10 compute credit, 100,000 monthly active users, 250 GB of data transfer, 500 live connections and 5 million live messages, and 2 million Edge Function calls. The spend cap is on by default, so the bill can't grow past $25 by surprise. These figures are from supabase.com/pricing in December 2026; check them before you sign up.

Why Supabase: the app needs live updates to every waiting phone, sign-in, file storage for logos, a nightly cleanup job and a function that sends alerts. Supabase has all of these on one bill, and it is plain PostgreSQL, so the data can move to any Postgres host later. Neon is cheaper when idle but has no built-in live updates or functions. Firebase would mean rewriting the data layer.

**Rough capacity on Pro:** a busy clinic gives about 150 tokens a day. Each token row is well under 1 KB, so 100 places for a year stays under 1 GB. The limit to watch first is 500 live connections: each open visitor page or board holds one while it is on screen.

Browser and app alerts cost nothing. WhatsApp booking and its alerts are replies inside a chat the patient started, which Meta counts as service messages: since 1 October 2026 each business number gets 1,000 free service messages a month, then Meta charges per message (rates on Meta's pricing page). A booking uses about 4 messages and the alerts about 3 more.

## Project layout

| Path | What it is |
| --- | --- |
| `src/app/` | Screens: home, scan, `p/` place page, `j/` join form, `q/` live token, `board/`, `poster/`, `staff/` sign-in, desk, settings and report, `privacy` |
| `src/lib/queue.ts` | Queue rules and wait maths, shared by every screen; tests in `queue.test.ts` |
| `src/lib/backend.ts` | Data layer: demo mode (on the device) or Supabase |
| `supabase/migrations/` | Tables, row-level security, queue functions, abuse limits, nightly cleanup, logo storage |
| `supabase/tests/` | Database checks (`run.sh`) |
| `supabase/functions/notify-turn/` | Sends app, browser and WhatsApp alerts, including confirm requests |
| `supabase/functions/whatsapp/` | WhatsApp booking bot (`bot.ts`, tested in `bot.test.ts`) and Meta webhook (`index.ts`) |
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

GitHub runs all of these on every push. `loadtest/run.mjs` is run by hand against a live project (see Going live, step 1).

## Going live

Everything below can be done from a phone browser: the database and app builds run on GitHub and Expo, so no computer is needed. GitHub settings live under **Settings > Secrets and variables > Actions** in this repository.

### 1. Supabase

1. Create a project at supabase.com in the **Mumbai** region. The free plan is enough for a trial (it pauses after a week without use and has no backups); upgrade to Pro before real use. Upgrading keeps the same project and data.
2. Database > Extensions: turn on **pg_cron** (for the nightly cleanup and the every-minute confirm reminders) and **pg_net** (for alerts).
3. Account > Access tokens: create a token. In GitHub add it as the secret `SUPABASE_ACCESS_TOKEN`. Add the variables `SUPABASE_PROJECT_REF` (the 20 letters in the project's address, `https://<ref>.supabase.co`) and `SUPPORT_EMAIL`.
4. GitHub > Actions > **Set up database** > Run workflow, with "Make new browser alert keys" ticked the first time. It applies the migrations, deploys the `notify-turn` alert function, saves its secrets and connects queue moves to it. The run's summary shows a public key: add it as the variable `EXPO_PUBLIC_VAPID_PUBLIC_KEY`. Run it again after any database change (leave the box unticked).
5. Authentication > Emails > Magic link: put `{{ .Token }}` in the email so staff receive a 6-digit code.
6. Authentication > SMTP: add your own email sender before real use. Supabase's built-in sender allows only a few emails an hour, which is fine for a trial.
7. Project settings > API: add the project URL and the anon (public) key as the variables `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.

With a computer you can instead run `npx supabase db push`, deploy the function with `npx supabase functions deploy notify-turn --no-verify-jwt`, and set the secrets by hand; the workflow file shows each step.

**Load test (optional).** GitHub > Actions > **Load test** > Run workflow sends pretend clinic traffic to the project: by default 3 clinics, each with a desk giving a token and calling the next person every 10 seconds (about 20 times a busy real desk) and 45 phones and display boards watching live, for 10 minutes. The run's summary shows how fast each step was and how many screens heard each change. It makes its own test clinics and a test staff account (`loadtest-…@example.com`) and removes them at the end; running it again also removes anything a cancelled run left. Keep clinics x screens under 190 on the free plan, which allows 200 live connections. Each default run uses roughly 150 MB of the free plan's 5 GB monthly data.

### WhatsApp booking (optional)

Needs a WhatsApp Business number on Meta's Cloud API. Use a number that is not on the WhatsApp app, so it doesn't clash with any number you already use for marketing.

1. In your Meta app (developers.facebook.com), add the WhatsApp product and the new number. Make a system user token with `whatsapp_business_messaging` access.
2. In GitHub add the secrets `WA_ACCESS_TOKEN` (that token), `WA_APP_SECRET` (App settings > Basic > App secret) and `WA_VERIFY_TOKEN` (any long random text you make up). Add the variable `EXPO_PUBLIC_WHATSAPP_NUMBER` (the number with country code, digits only, for example `919876543210`).
3. Run **Set up database** again. It deploys the `whatsapp` function and saves the secrets.
4. In the Meta app, WhatsApp > Configuration: callback URL `https://<ref>.supabase.co/functions/v1/whatsapp`, verify token = your `WA_VERIFY_TOKEN`, then subscribe to **messages**.
5. In the myQueue app, each queue's settings: turn on "People can book from home on WhatsApp". The desk then shows a WhatsApp booking link and poster.

The bot replies only inside chats the patient starts, so no message templates are needed.

### 2. Web page

Visitors join and follow their token on the web page, and posters and the board point there.

1. At pages.cloudflare.com, create a project from this GitHub repository. Build command `npx expo export --platform web`, output folder `dist`, and the same `EXPO_PUBLIC_*` values as environment variables. Cloudflare Pages serves `index.html` for every path because the build has no `404.html`.
2. Add the page's address (for example `https://myqueue.pages.dev`) as the variable `EXPO_PUBLIC_WEB_URL`, and redeploy the page once.

Any static host works if it rewrites every path to `index.html` (Vercel and Netlify need a rewrite rule).

### 3. Android and iPhone builds (EAS)

1. Make an account at expo.dev and create an access token (Account settings > Access tokens). Add it in GitHub as the secret `EXPO_TOKEN`.
2. The app ID is `com.syedwaheedz.myqueue`. Change it in `app.json` now if you want another; it can't change after the first store release.
3. GitHub > Actions > **EAS build** > Run workflow. `preview` gives an Android APK to install directly; `production` gives store builds. The first run creates the `myqueue` project on Expo and its Android signing key; every run copies the `EXPO_PUBLIC_*` variables to Expo, where cloud builds read them.
4. Open expo.dev on the phone > myqueue > Builds, and install the APK when it is done.
5. iOS signing needs an Apple Developer account, set up once with `eas credentials`.
6. JavaScript-only fixes: GitHub > Actions > EAS update. Installed apps pick it up on next launch.

### 4. App alerts on Android

Browser alerts work without this. Alerts inside the Android app need Firebase Cloud Messaging: make a Firebase project, add an Android app with the ID above, and upload its FCM V1 service account key on expo.dev > myqueue > Credentials. Until then, turning on alerts inside the Android app shows an error; browser alerts still work.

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
- Today's join code comes from a secret per place that only staff functions and the display board (with its own board key) can read.
- The WhatsApp function accepts only requests signed with the Meta app secret, and handles each message once.
- Only a place's signed-in staff can read tokens or move its queues. Every action is a database function that checks membership; owners alone change settings and staff.
- Scan-to-join limits: one open token per phone per queue, 10 joins an hour from one internet address, an optional daily limit, and no joining while a queue is paused.
- Every night, names, phone numbers, phone ids and internet addresses from earlier days are wiped. Token counts and times stay 90 days for the report.
- Logos can be uploaded only by the place's owners, as PNG, JPG or WebP under 512 KB.

## Next steps

Booking for a later day or a time slot, and a "please go to counter 3" call for places with several counters.

# Clinic Token

A live token queue for clinics in Android, iOS and web, built with Expo (React Native) and Supabase.

- **Front desk (app):** issue tokens, tap Next, Skip, Recall, Pause with a message, start a new day, send the tracking link on WhatsApp, show the clinic QR code, add staff.
- **Patients (app or no-install web page):** scan the clinic QR or open the WhatsApp link to see the token now being served, how many are ahead and a rough wait. App users can turn on push alerts for "2 ahead of you" and "your turn".
- **Display board:** big red LED-style number for a TV, tablet or old phone in the waiting room; keeps the screen on.
- Labels in English with Telugu underneath (`src/lib/i18n.ts`; check the Telugu wording with local clinics).

One codebase builds the Android app, the iPhone app and the web patient page.

## Project layout

| Path | What it is |
| --- | --- |
| `src/app/` | Screens (Expo Router): home, scan, `q/[slug]` patient, `staff/` sign-in and front desk, `board/[slug]` |
| `src/lib/queue.ts` | Queue rules and wait maths, shared by every screen; tests in `queue.test.ts` |
| `src/lib/backend.ts` | Data layer: demo mode (on-device) or Supabase |
| `supabase/schema.sql` | Tables, row-level security and queue functions |
| `supabase/functions/notify-turn/` | Edge Function that sends push alerts |
| `.github/workflows/eas-build.yml` | Builds the apps in the cloud from GitHub (no Mac or PC needed) |

## Run the demo

With no `.env`, the app runs in demo mode with one clinic, code `demo`, and data kept on the device.

```
npm install
npx expo start
```

Scan the QR code in the terminal with Expo Go on a phone. Push alerts and the camera need a development or store build.

## Checks

```
npm test            # queue rules (8 tests)
npm run typecheck   # TypeScript
npm run export:web  # web build
```

`supabase/schema.sql` was tested on PostgreSQL 16 with a stand-in for Supabase's auth schema: staff actions, refusals for non-staff and anonymous users, the public view hiding names and phones, clinic creation, adding staff and push sign-up.

## Going live

### 1. Supabase (free tier is enough for a pilot)

1. Create a project at supabase.com. Pick the Mumbai region for India.
2. SQL editor: paste and run `supabase/schema.sql`.
3. Authentication > Email templates > Magic link: put `{{ .Token }}` in the email so staff receive a 6-digit code. The app signs staff in with that code.
4. Authentication > SMTP: add your own email sender before real use. Supabase's built-in sender only allows a few emails an hour.
5. Copy `.env.example` to `.env` and fill in the project URL and anon key from Project settings > API, plus `EXPO_PUBLIC_WEB_URL` (step 3 below).

### 2. Push alerts

1. Edge Functions: create `notify-turn` from `supabase/functions/notify-turn/index.ts` (dashboard editor, or `npx supabase functions deploy notify-turn`).
2. Edge Functions > Secrets: add `WEBHOOK_SECRET` with a long random value.
3. Database > Webhooks: on UPDATE of `public.queue_state`, call the `notify-turn` function, with an HTTP header `x-webhook-secret` set to the same value.

### 3. Web patient page

`npm run export:web` builds `dist/`. Host it on Vercel, Netlify or Cloudflare Pages with all paths rewritten to `index.html`. Its address is `EXPO_PUBLIC_WEB_URL`; QR codes and WhatsApp links point there, so patients need no app.

### 4. Android and iOS builds (EAS)

1. Create a free account at expo.dev, create a project named `clinic-token`, and put its project ID in `app.json` under `extra.eas.projectId`.
2. Change `com.syedwaheedz.clinictoken` in `app.json` if you want a different app ID. It cannot change after the first store release.
3. Create an access token on expo.dev and add it to the GitHub repository as the secret `EXPO_TOKEN`. Add the three `EXPO_PUBLIC_*` values as repository variables.
4. GitHub > Actions > EAS build > Run workflow. `preview` gives an Android APK to install directly; `production` gives store builds.
5. iOS signing needs an Apple Developer account. Set it up once on expo.dev or with `eas credentials`, using an App Store Connect API key.

### 5. Store release (needs your accounts)

- Google Play Console: one-time registration fee. Apple Developer Program: yearly fee.
- Both stores need a privacy policy link. The app collects optional patient names and phone numbers (kept by the clinic for the day), staff emails, and push tokens.
- Store screenshots: the front desk, the patient screen and the board.

## How patient data is protected

- Anyone can read a clinic's live counter and token numbers, never names or phones (`public_tokens` view).
- Only the clinic's signed-in staff can read tokens or move the queue. Every action is a database function that checks staff membership.
- Only owners can add staff. Push subscriptions are write-only for patients.
- Tokens are tied to a date (India time), and the queue starts again from 1 each day.

## Next steps

Several counters per place (labs, pharmacies, service desks), booking ahead, and WhatsApp Business alerts for patients without the app.

# HSG Telangana Attendance Portal — What Is Left From Your End

Everything in code (SQL fixes, Render crash/permission hardening, SMTP Test Mail UI/API, Weekly HQ Missed Check-Out Summary Emails, Individual Staff AI Motivational Emails, and Frontend `"Failed to fetch"` diagnostics) is built and verified in this repository.

Follow the steps below once you are back at your desk to wire live keys and trigger your first test email. **No secrets or private keys are committed to Git.**

---

## What Was Fixed Automatically While You Were Away

1. **Supabase `punch_rpc_test.sql` Error (`42703: column "v_valid_checkin_photo" does not exist`)**:
   - Fixed line 378 of [punch_rpc_test.sql](backend/supabase/tests/punch_rpc_test.sql) from `v_valid_checkin_photo` to the declared `v_valid_photo`.
2. **Render `42501: permission denied for table admin_emails` + `"Failed to fetch"` Crash**:
   - Wrapped the entire HTTP server handler in a top-level `try/catch` in [server.ts](backend/src/server.ts) so failed Supabase calls return structured JSON errors instead of crashing Node and dropping sockets.
   - Added `is_admin()` RPC fallback inside `verifyAdminJwt` ([supabaseAdminService.ts](backend/src/supabaseAdminService.ts)) plus explicit `42501` diagnostics telling you whenever `SUPABASE_SERVICE_ROLE_KEY` is still holding an `anon`/publishable key.
   - Added [018_fix_grants_and_weekly_digest.sql](backend/supabase/migrations/018_fix_grants_and_weekly_digest.sql) granting `service_role` full schema/table/function privileges, seeding all 3 HQ admin Gmail accounts, and adding weekly email switches on `app_config`.
3. **Voroa `Backend URL (VITE_BACKEND_URL) is not configured` Error**:
   - Updated [dataClient.ts](frontend/src/services/dataClient.ts) to clearly distinguish missing `VITE_BACKEND_URL` vs Render cold-start/CORS network errors instead of raw `"Failed to fetch"`.
4. **Immediate Test Mail + Weekly HQ & Individual AI Staff Emails**:
   - Added `POST /api/admin/send-test-email` + **Send Test Mail** control in **Admin → Settings → Telemetry & Storage** (pre-filled with `snehith.hindhustanscouts@gmail.com, www.hindustanscoutsandguidestg@gmail.com, siddarthpatelkama9@gmail.com`).
   - Added `POST /api/jobs/weekly-reports` + [weeklyReportService.ts](backend/src/weeklyReportService.ts) (plus Monday `08:00 IST` auto-scheduler hook):
     - **Weekly HQ Admin Mail** (`snehith.hindhustanscouts@gmail.com`, `www.hindustanscoutsandguidestg@gmail.com`, `hindustanscoutsandguidestg@gmail.com`): lists who missed Check-Out (`checkin_at` without Check-Out or approved DOC), how many staff attended properly (`>=80%` compliance & zero missed Check-Outs), average score, and per-staff summary table.
     - **Individual Staff Weekly AI Motivational Mail**: sends each approved staff member a personalized summary powered by Gemini `gemini-2.5-flash` (when `GEMINI_API_KEY` is set on Render) or built-in HSG Coaching Templates (if `GEMINI_API_KEY` is left empty).

---

## Step 1 — Run Pending SQL Files in Supabase SQL Editor (2 mins)

Open **Supabase Dashboard → SQL Editor** for project `rfpxrhubjfsgvxyylhjg` and run in order:

1. [`backend/supabase/migrations/017_offline_vault_leaves_notifications_tour.sql`](backend/supabase/migrations/017_offline_vault_leaves_notifications_tour.sql) *(skip only if you already ran full `017` previously)*
2. [`backend/supabase/migrations/018_fix_grants_and_weekly_digest.sql`](backend/supabase/migrations/018_fix_grants_and_weekly_digest.sql)
3. [`backend/supabase/migrations/019_permanent_selfies_and_transfer_telemetry.sql`](backend/supabase/migrations/019_permanent_selfies_and_transfer_telemetry.sql) *(keeps selfies permanent without expiry and stores summaries in Supabase without deleting raw telemetry until safely transferred to Firebase)*
4. [`backend/supabase/tests/punch_rpc_test.sql`](backend/supabase/tests/punch_rpc_test.sql) *(safe `ROLLBACK` self-test — confirms every RPC assertion passes cleanly)*

Also enable **Cloud Firestore API** + create your `(default)` Firestore database in Firebase (`hsgtg-a5c04`) so detailed older traces transfer smoothly:
1. Open [Enable Cloud Firestore API (`hsgtg-a5c04`)](https://console.developers.google.com/apis/api/firestore.googleapis.com/overview?project=hsgtg-a5c04) and click **Enable**.
2. Open **Firebase Console → Project `hsgtg-a5c04` → Build → Firestore Database → Create database** (choose Standard/Native mode & Production rules; the Render backend service account bypasses client rules safely). Wait ~2 minutes, then click **Transfer Traces to Firebase** in Admin Settings.

Also copy your **real** Supabase **Service Role Secret Key**:
- Go to **Supabase Dashboard → Project Settings → API → Project API keys**
- Copy the **`service_role` (`secret`)** key *(starts with `eyJ...` or `sb_secret_...` — **NEVER** use the `anon` / `sb_publishable_...` key on Render!)*.

---

## Step 2 — Update Render Environment Variables (`hsg-backend`)

Open **Render → `hsg-backend` → Environment** and set/verify every key below, then click **Save & Deploy**:

| Key | Value / Where to Get It |
| --- | --- |
| `PORT` | `10000` *(or keep your existing Render port)* |
| `SUPABASE_URL` | `https://rfpxrhubjfsgvxyylhjg.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Paste your **`service_role` Secret key** from Step 1 *(fixes `42501 permission denied`)* |
| `CORS_ORIGIN` | `https://hindusthanscoutsandguidestg.onvoroa.com,http://localhost,capacitor://localhost` |
| `WEBHOOK_SHARED_SECRET` | Any strong 32+ character random string *(required in production)* |
| `CRON_SECRET` | Strong 32+ character random string *(shared with `cron-job.org` `x-cron-secret` header)* |
| `ADMIN_ALERT_EMAIL` | `snehith.hindhustanscouts@gmail.com,www.hindustanscoutsandguidestg@gmail.com,hindustanscoutsandguidestg@gmail.com` |
| `GMAIL_ALERT_WEBHOOK_URL` | **Required on Render Free Tier (HTTPS Port 443 — fixes SMTP `Connection timeout`)**: Deploy [`backend/scripts/gmail_apps_script_relay.gs`](backend/scripts/gmail_apps_script_relay.gs) in Google Apps Script (`https://script.google.com`) under your Gmail (`Execute as: Me`, `Who has access: Anyone`) and paste the `/exec` URL here |
| `BREVO_API_KEY` | *(Alternative to `GMAIL_ALERT_WEBHOOK_URL`)* Brevo HTTP API key if using Brevo over HTTPS port 443 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | *(Optional fallback — only works on Paid Render or VPS; Render Free Tier blocks ports 465 & 587)* |
| `ALERT_FROM_EMAIL` | `HSG Telangana HQ <hindustanscoutsandguidestg@gmail.com>` |
| `GEMINI_API_KEY` | *(Optional)* Primary Google AI Studio key for Gemini 2.5 Flash staff coaching prose |
| `GEMINI_API_KEY_2` | *(Optional)* 1st backup Gemini API key — auto-used immediately if `GEMINI_API_KEY` errors or hits quota (with 24h cooldown) |
| `GEMINI_API_KEY_3` | *(Optional)* 2nd backup Gemini API key — auto-used if both `GEMINI_API_KEY` and `GEMINI_API_KEY_2` fail (if all 3 fail, falls back cleanly to HSG templates) |
| `ENABLE_AUTO_EMAIL_CRON` | `false` *(Recommended when using `cron-job.org` so internal 15-min timer lets `cron-job.org` send at exact IST times)* |
| `FIREBASE_PROJECT_ID` | `hsgtg-a5c04` |
| `FIREBASE_CLIENT_EMAIL` | `firebase-adminsdk-fbsvc@hsgtg-a5c04.iam.gserviceaccount.com` |
| `FIREBASE_PRIVATE_KEY` | Paste the `private_key` value from your downloaded `hsgtg-a5c04-firebase-adminsdk-*.json` file |
| `FIREBASE_ARCHIVE_ENABLED` | `true` |

---

## Step 3 — Set `VITE_BACKEND_URL` in Voroa & Redeploy Frontend

Your Voroa screenshot showed `VITE_ADMIN_EMAIL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_SUPABASE_URL` marked **BUILD**, but `VITE_BACKEND_URL` was missing.

Open **Voroa → `hindusthanscoutsandguidestg` → Environment → Add variable**:

| Key | Value | Build-time (`BUILD`)? |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | `https://rfpxrhubjfsgvxyylhjg.supabase.co` | **Yes (Tick Build-time)** |
| `VITE_SUPABASE_ANON_KEY` | Your Supabase `anon` / publishable key | **Yes (Tick Build-time)** |
| `VITE_ADMIN_EMAIL` | `hindustanscoutsandguidestg@gmail.com,snehith.hindhustanscouts@gmail.com,www.hindustanscoutsandguidestg@gmail.com` | **Yes (Tick Build-time)** |
| `VITE_BACKEND_URL` | `https://hsg-backend-snox.onrender.com` | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_API_KEY` | Firebase Web App `apiKey` *(from Firebase Console → Project Settings → Web app `hsgtg-a5c04`)* | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_AUTH_DOMAIN` | `hsgtg-a5c04.firebaseapp.com` | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_PROJECT_ID` | `hsgtg-a5c04` | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_STORAGE_BUCKET` | `hsgtg-a5c04.firebasestorage.app` | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `870806832976` | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_APP_ID` | Your Firebase Web `appId` *(from `hsgtg-a5c04` Web app snippet)* | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_MEASUREMENT_ID` | Your Firebase `measurementId` *(Analytics)* | **Yes (Tick Build-time)** |
| `VITE_FIREBASE_VAPID_KEY` | Web Push certificate public key *(Firebase Console → Project Settings → Cloud Messaging → Web Push certificates → Generate key pair)* | **Yes (Tick Build-time)** |

Then click **Manual Deploy** on Voroa so Vite bakes `VITE_BACKEND_URL` into the compiled JavaScript bundle.

---

## Step 4 — Android Firebase & GitHub Automatic In-App APK Updates (One-Time Setup)

Your `frontend/android/app/google-services.json` is wired for `in.hsgtelangana.attendance` (safely git-ignored), and GitHub Actions (`Release Android APK & Sync Version Metadata`) builds `hsg-telangana-latest.apk` directly into GitHub Releases on every `v*.*.*` tag push.

### Do You Need to Send APKs on WhatsApp?
- **Website / PWA (`https://hindusthanscoutsandguidestg.onvoroa.com/`)**: Updates automatically with zero manual sending.
- **Staff already on `v1.1` (build with in-app updater)**: They **already** check GitHub Releases + Voroa `app-version.json` on startup and show a 1-tap **Download Latest APK** banner — **NO WhatsApp needed IF** you put the **exact same keystore** that built `v1.1` into GitHub Secrets (`ANDROID_DEBUG_KEYSTORE_BASE64`, command below).
- **Staff on older `v1.0` (before updater existed)** — *or if you switch to a brand-new Release Keystore (`ANDROID_KEYSTORE_BASE64`)*: Send this **`v1.2.0`** APK via WhatsApp **one final time** (if changing keystore, ask them to uninstall the old build once first). From `v1.2.0` onward, **every future GitHub Release updates in one tap inside the app forever — zero WhatsApp needed**.

### Add GitHub Repository Secrets (Repo → Settings → Secrets and variables → Actions)

Add all `VITE_*` variables from Step 3 (except Voroa-only build toggle) PLUS:
1. Copy Base64 of your Firebase `google-services.json` (`GOOGLE_SERVICES_JSON_BASE64`):
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("P:\hsg\frontend\android\app\google-services.json")) | Set-Clipboard
   ```
2. Copy Base64 of your Windows Android Studio `debug.keystore` so GitHub APKs update **over existing phones without uninstalling** (`ANDROID_DEBUG_KEYSTORE_BASE64`):
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\.android\debug.keystore")) | Set-Clipboard
   ```
   *(Or use a permanent Release `.jks` with `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.)*
3. Once added, open **GitHub → Actions → Release Android APK & Sync Version Metadata** on tag **`v1.2.0`** and click **Re-run all jobs** if the first run paused on missing secrets.

To build an APK manually on Android Studio anytime:
```powershell
cd P:\hsg\frontend
npm run build
npx cap sync android
cd android
.\gradlew assembleRelease
```

---

## Step 5 — Schedule External Cron Jobs (`cron-job.org`)

To prevent Render Free Tier from sleeping and guarantee exact IST email dispatch:

| Schedule (IST / UTC) | Method | URL | Headers Required |
| --- | --- | --- | --- |
| Every **12 minutes** *(Keep-Alive)* | `GET` | `https://hsg-backend-snox.onrender.com/health` | None *(never saves telemetry)* |
| Every **12 minutes** *(Frontend Optional)* | `GET` | `https://hindusthanscoutsandguidestg.onvoroa.com/health.json` | None *(static 200 JSON, never saves telemetry)* |
| Daily **`08:30 IST`** (`03:00 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/send-push-reminder?slot=checkin_830&async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`09:00 IST`** (`03:30 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/send-push-reminder?slot=checkin_900&async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`09:15 IST`** (`03:45 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/send-push-reminder?slot=checkin_915&async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`09:28 IST`** (`03:58 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/send-push-reminder?slot=checkin_928&async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`15:35 IST`** (`10:05 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/send-push-reminder?slot=checkout_1530&async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`16:30 IST`** (`11:00 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/send-push-reminder?slot=checkout_1630&async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`20:05 IST`** (`14:35 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/telemetry-rollup` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| Daily **`20:10 IST`** (`14:40 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/nightly-digest?async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| **Mondays `08:00 IST`** (`02:30 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/weekly-reports?async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |
| **Sundays `23:30 IST`** (`18:00 UTC`) | `POST` | `https://hsg-backend-snox.onrender.com/api/jobs/archive-to-firebase?async=true` | `x-cron-secret: <YOUR_CRON_SECRET>` |

> **Why `?async=true` on email/archive cron URLs?** `cron-job.org` free tier aborts HTTP requests after 30 seconds. `?async=true` returns `202 Accepted` immediately while Render finishes Gemini summaries + SMTP/Firestore dispatch cleanly in background, and Render shares same-day IST dedupe so no duplicate mails go out.

---

## Step 6 — Immediate Verification Test Once Deployed

1. Open `https://hindusthanscoutsandguidestg.onvoroa.com/` and sign in as an Admin (`hindustanscoutsandguidestg@gmail.com` or `snehith.hindhustanscouts@gmail.com`).
2. Open **Settings → Telemetry & Storage**.
3. Under **SMTP Email Verification Recipients**, verify `snehith.hindhustanscouts@gmail.com, www.hindustanscoutsandguidestg@gmail.com, siddarthpatelkama9@gmail.com` is filled in and click **Send Test Mail**.
4. Confirm you receive `[HSG Telangana Attendance] SMTP & Automated Email Verification Test` in all 3 inboxes!
5. Weekly HQ Admin summaries and Individual Staff AI Performance emails run automatically every **Monday `08:00 IST`** (via `cron-job.org` `/api/jobs/weekly-reports?async=true` and Render scheduler).

# HSG Telangana — Android APK & Web Release Workflow

Use this checklist for **every app release** so staff automatically receive 1-tap online updates instead of manual WhatsApp APK sharing.

---

## Option A — Push a Semver Tag From `main` (Recommended)

```bash
# 1. Increment version across version.json, package.json, app-version.json & build.gradle
node scripts/sync-version.mjs --version-name 1.2.0 --version-code 3
node scripts/sync-version.mjs --check

# 2. Run full verification suites (backend + frontend + Playwright E2E)
cd backend && npm run typecheck && npm test && npm run build && cd ..
cd frontend && npm run typecheck && npm test && npm run build && npm run test:e2e && cd ..

# 3. Commit & push main, then push the release tag
git add -A
git commit -m "chore(release): prepare v1.2.0"
git push origin main
git tag v1.2.0
git push origin v1.2.0
```

## Option B — Run GitHub Actions Manually

1. Open GitHub → **Actions** → **Release Android APK & Sync Version Metadata** → **Run workflow**.
2. Enter `version_name` (e.g. `1.2.0`) and optional `version_code` (integer strictly greater than all prior builds).
3. GitHub Actions builds the app, packages `hsg-telangana-v<version>.apk` + `hsg-telangana-latest.apk`, and publishes the GitHub Release (`latest`).

---

## Required GitHub Repository Secrets (One-Time Setup)

GitHub Actions needs these Secrets (**Repo → Settings → Secrets and variables → Actions**) so every GitHub-built APK connects to your live Supabase/Firebase backends and signs with the **exact same Android keystore** (required by Android OS for in-place updates):

| Secret Name | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://rfpxrhubjfsgvxyylhjg.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Your Supabase publishable / `anon` key |
| `VITE_BACKEND_URL` | `https://hsg-backend-snox.onrender.com` |
| `VITE_ADMIN_EMAIL` | Comma-separated authorized HQ admin emails |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`, `VITE_FIREBASE_VAPID_KEY` | Web/FCM config baked into Capacitor WebView bundle |
| `GOOGLE_SERVICES_JSON_BASE64` | Base64-encoded `frontend/android/app/google-services.json` for native Android FCM push |
| `ANDROID_KEYSTORE_BASE64` + `ANDROID_KEYSTORE_PASSWORD` + `ANDROID_KEY_ALIAS` + `ANDROID_KEY_PASSWORD` | Production release `.jks`/`.keystore` (preferred), **OR** `ANDROID_DEBUG_KEYSTORE_BASE64` matching the laptop `debug.keystore` that already signed phones on `v1.1` |

> **Why Keystore Consistency Matters on Android:** Android refuses to install an update over an existing APK if the signing certificates differ. Keeping the same keystore in GitHub Secrets ensures every future GitHub Release updates seamlessly over the installed app in one tap via Chrome without needing WhatsApp or uninstalling.

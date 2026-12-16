# AGENTS.md — Repository Engineering & Release Instructions

Every AI agent (Antigravity, Cursor, Codex, Claude Code, GitHub Copilot, or human maintainer) working in this repository MUST follow these rules on every change.

---

## 1. Mandatory App Release & Versioning Workflow (Every User-Facing App Update)

Whenever changes touch the web/mobile application (`frontend/`, Capacitor Android `frontend/android/`, or features consumed by mobile staff/admins):

1. **Single-Source Version Bump (Never hand-edit single files)**:
   Run from repo root:
   ```bash
   node scripts/sync-version.mjs --version-name <X.Y.Z> --version-code <N>
   ```
   Verify every manifest (`version.json`, `frontend/package.json`, `frontend/public/app-version.json`, `frontend/android/app/build.gradle`) matches:
   ```bash
   node scripts/sync-version.mjs --check
   ```
2. **Always Publish a Cumulative GitHub Release Tag**:
   - Keep `apkUrl` in `version.json` / `frontend/public/app-version.json` set to `https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-telangana-latest.apk` so staff on ANY older version jump straight to the newest APK in a single tap without WhatsApp forwarding or intermediate version hops.
   - Commit and push changes to `main`, then **create and push a matching semver tag** (`git tag v<X.Y.Z>` then `git push origin v<X.Y.Z>`) **OR** trigger GitHub Actions → **Release Android APK & Sync Version Metadata** with `version_name=<X.Y.Z>`.
   - See [RELEASE_WORKFLOW.md](RELEASE_WORKFLOW.md) for the exact step-by-step release and APK signing checklist.

---

## 2. Verification Before Pushing

Before pushing any commit or release tag to `main`:
- Root check: `node scripts/sync-version.mjs --check`
- Backend (`backend/`): `npm run typecheck`, `npm test`, `npm run build`
- Frontend (`frontend/`): `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`

---

## 3. Architecture & Data Integrity Guardrails

- **Selfies never expire**: Verification selfies in Supabase Storage (`attendance-selfies`) are preserved permanently (never add expiry timers or selfie deletion buttons).
- **Telemetry preservation**: Daily and monthly telemetry summaries live permanently in Supabase (`daily_telemetry_summaries`, `monthly_employee_summaries`); older detailed `telemetry_events` transfer safely to Firebase Firestore (`hsg_telemetry_raw_archive`) BEFORE clearing Supabase hot rows and remain queryable via `/api/admin/archived-telemetry`.
- **Weekly staff emails**: Keep headings strictly `"Weekly Performance"`, subject `"Your Weekly Performance (...)"`, simple everyday English, individual delivery containing only that person's own metrics & `"Your weekly rank is <rank> out of <total>"`, score tiers (`>=85%` Good, `71%–84%` Average, `<=70%` Below Average), and never mention `"Exemplary Consistency"`, `"Mentor Note"`, or `"Gemini"`.
- **Secrets safety**: Never commit `.env`, `.env.local`, `google-services.json`, `.jks`/`.keystore` files, or API/service-role keys.

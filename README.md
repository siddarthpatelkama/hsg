# Hindustan Scouts & Guides (Telangana) — Staff Attendance Portal

Official geo-fenced, live-camera-verified staff attendance PWA, Android APK, and backend service suite for **Hindustan Scouts & Guides — Telangana State Headquarters**.

## Separated Repository Architecture

The workspace is cleanly divided into two independently deployable packages:

- **`frontend/`** — React + TypeScript + Vite PWA + Tailwind CSS + Capacitor Android (`in.hsgtelangana.attendance`)
  - Institutional HSG Telangana & WFIS branding (`#0B2545`, `#F97316`, `#15803D`)
  - Single-Admin Google routing (`VITE_ADMIN_EMAIL` + Supabase `admin_emails` RLS)
  - Live camera-only capture (`getUserMedia` / Capacitor Camera — zero `<input type="file">`)
  - Strict `200 m` geofence DOM gate + client/native `MockLocationPlugin` anti-fake-GPS
  - Admin 7-tab portal (Overview, Daily Register + Selfie Viewer, Monthly Mon–Sat Report, Profile Metrics, Schools Manager with Google Places / Leaflet OSM fallback, Staff Directory, Setup & Connectors)
  - Deployable independently to **Vercel** (`frontend/vercel.json`) or **Netlify** (`frontend/netlify.toml`)

- **`backend/`** — Standalone Node/TypeScript API & Webhook Relay + Supabase SQL & Edge Functions
  - `backend/src/` — Independently deployable Express/HTTP service for server-side geofence validation, Google Sheets webhook relay, and Gmail/Resend alert notification (`backend/render.yaml`, `backend/DEPLOY.md`)
  - `backend/supabase/migrations/001_schema_and_rls.sql` — Tables, `is_admin()`, RLS policies, private `attendance-selfies` storage bucket, and Telangana seed data
  - `backend/supabase/migrations/002_rpc_anti_cheat.sql` — `haversine_meters`, `get_or_link_my_employee`, `upsert_my_employee_profile`, `record_security_alert`, and atomic IST `submit_attendance_action` RPC
  - `backend/supabase/functions/` — Deno Edge Functions (`sheets-sync`, `alert-notifier`)

---

## Root Convenience Commands

```bash
# Install dependencies in both frontend/ and backend/
npm run install:all

# Configure frontend/.env.local first (from frontend/.env.example) and start Vite
npm run dev

# Start frontend or backend individually
npm run dev:frontend
npm run dev:backend

# Run TypeScript checks, unit tests, and production builds across both packages
npm run typecheck
npm test
npm run build

# Sync Capacitor Android project
npm run cap:sync
```

---

## Independent Deployment Guide

### 1. Backend (`backend/` + Supabase)

1. Execute `backend/supabase/migrations/001_schema_and_rls.sql` and `backend/supabase/migrations/002_rpc_anti_cheat.sql` in your Supabase SQL Editor.
2. Insert your designated admin Gmail into `public.admin_emails` and update `public.app_config.admin_email`.
3. Enable **Google OAuth** in Supabase Authentication and add your frontend URLs (`http://localhost:5173/**`, `https://your-frontend.vercel.app/**`, `https://localhost/**`).
4. Optionally deploy `backend/` to **Render** (`backend/render.yaml`) or any Node 20+ host, and deploy Edge Functions from `backend/supabase/functions/`. See `backend/DEPLOY.md`.

### 2. Frontend (`frontend/`)

1. Configure `frontend/.env.local` (or Vercel/Netlify environment variables) from `frontend/.env.example`:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_ADMIN_EMAIL`
   - `VITE_GOOGLE_MAPS_API_KEY` (optional; defaults to Leaflet + OSM + Nominatim)
2. Deploy `frontend/` directly to **Vercel** (root directory: `frontend`) or **Netlify** (base directory: `frontend`).
3. For Android APK:
   ```bash
   cd frontend
   npm run build
   npx cap sync android
   cd android && ./gradlew assembleDebug
   ```
   See `frontend/README.md` for full details.

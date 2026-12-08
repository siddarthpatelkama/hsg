# HSG Telangana Attendance — Frontend (React + Vite PWA + Capacitor Android)

Standalone frontend package for the **Hindustan Scouts & Guides (Telangana) Staff Attendance Portal**.

## Local Development

### Localhost Dev Preview Mode (Zero Backend Setup Required)

When `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are empty and the app runs on `localhost` or `127.0.0.1`, it runs in **Localhost Dev Preview Mode** backed by `localStorage` with 5 pre-seeded Telangana schools and demo staff.

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Environment Variables

Copy `.env.example` to `.env.local`:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_ADMIN_EMAIL=your-admin-gmail@gmail.com
VITE_GOOGLE_MAPS_API_KEY=
```

- Leave `VITE_GOOGLE_MAPS_API_KEY` blank to use the built-in **Leaflet + OpenStreetMap + Nominatim** school lookup and `200 m` circle editor.

## Typecheck, Unit Tests & Production PWA Build

```bash
npm run typecheck
npm test
npm run build
```

Production assets (including `dist/manifest.webmanifest` and `dist/sw.js`) are generated in `dist/`.

## Independent Frontend Deployment

### Vercel
Set the project **Root Directory** to `frontend` in Vercel. `vercel.json` configures:
- Build command: `npm run build`
- Output directory: `dist`
- SPA rewrite: `/(.*) -> /index.html`

### Netlify
Set the **Base directory** to `frontend` in Netlify. `netlify.toml` configures:
- Build command: `npm run build`
- Publish directory: `dist`
- SPA redirect: `/* -> /index.html` (status 200)

## Capacitor Android APK Build

The `android/` folder includes `in.hsgtelangana.attendance.MockLocationPlugin` for hardware/OS mock-GPS detection and `FileProvider` configuration for live camera capture.

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

Windows PowerShell: `.\gradlew.bat assembleDebug`.
Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`.

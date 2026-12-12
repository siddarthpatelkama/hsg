# HSG Telangana Backend Deployment Guide

The backend directory (`p:\hsg\backend\`) contains two independently deployable layers:

1. **Supabase PostgreSQL + Storage + Deno Edge Functions (`backend/supabase/`)**
2. **Standalone Node/TypeScript API & Webhook Relay (`backend/src/`)**

---

## 1. Deploy Supabase Backend (`backend/supabase/`)

1. Create a Supabase project and link your local CLI from `backend/`:
   ```bash
   cd backend
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```
2. Push SQL migrations (`001_schema_and_rls.sql` & `002_rpc_anti_cheat.sql`):
   ```bash
   npx supabase db push
   ```
   *(Or run `001_schema_and_rls.sql` then `002_rpc_anti_cheat.sql` directly in the Supabase SQL Editor.)*
3. Update the placeholder admin email in Supabase SQL Editor:
   ```sql
   DELETE FROM public.admin_emails WHERE email = 'replace-with-admin@gmail.com';
   INSERT INTO public.admin_emails (email) VALUES ('your-admin@gmail.com') ON CONFLICT (email) DO NOTHING;
   UPDATE public.app_config SET admin_email = 'your-admin@gmail.com';
   ```
4. Enable **Google OAuth** in Supabase Dashboard (`Authentication -> Providers -> Google`).
5. Deploy Deno Edge Functions and configure secrets:
   ```bash
   npx supabase functions deploy sheets-sync
   npx supabase functions deploy alert-notifier
   npx supabase secrets set GOOGLE_SHEETS_WEBHOOK_URL="https://script.google.com/..."
   npx supabase secrets set RESEND_API_KEY="re_..."
   npx supabase secrets set ALERT_ADMIN_EMAIL="your-admin@gmail.com"
   ```
6. Create a Supabase Database Webhook on `public.cheat_alerts` (`INSERT`) pointing to your `alert-notifier` Edge Function (or Node relay `/api/webhooks/alert-notifier`).

---

## 2. Deploy Standalone Node/TypeScript Service (`backend/src/`)

### Local Development
```bash
cd backend
cp .env.example .env
npm install
npm run typecheck
npm run test
npm run build
npm start
```

### Render Deployment (`render.yaml`)
1. Connect your GitHub repository to Render as a Blueprint or Web Service with `Root Directory: backend`.
2. Build Command: `npm install --include=dev && npm run build` *(ensures TypeScript compiles even when `NODE_ENV=production` is set)*
3. Start Command: `npm start`
4. Health Check Path: `/health`
5. Configure environment variables (`CORS_ORIGIN`, `WEBHOOK_SHARED_SECRET`, `GOOGLE_SHEETS_WEBHOOK_URL`, `RESEND_API_KEY`, `GMAIL_ALERT_WEBHOOK_URL`, `ADMIN_ALERT_EMAIL`) in the Render Dashboard.

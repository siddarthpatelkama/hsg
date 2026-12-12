import React from 'react';
import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  KeyRound,
  Map,
  ShieldCheck,
  Smartphone,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { AppConfig, AuthSession } from '../../types/domain';
import {
  getConfiguredAdminEmail,
  getGoogleMapsApiKey,
  isSupabaseConfigured,
} from '../../services/supabaseClient';
import { StatusBadge } from '../common/StatusBadge';

export interface ConnectorsSetupTabProps {
  session: AuthSession;
  appConfig: AppConfig;
  runtimeMode: 'supabase' | 'misconfigured';
  schoolsCount: number;
  employeesCount: number;
}

export const ConnectorsSetupTab: React.FC<ConnectorsSetupTabProps> = ({
  session,
  appConfig,
  runtimeMode,
  schoolsCount,
  employeesCount,
}) => {
  const supabaseReady = isSupabaseConfigured();
  const configuredAdminEmail = getConfiguredAdminEmail();
  const googleMapsKey = getGoogleMapsApiKey();

  const checklistItems = [
    {
      label: 'Supabase URL & Anon Key configured (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`)',
      done: supabaseReady,
    },
    {
      label: 'Authorized Admin Gmail(s) configured in `admin_emails` (and optional `VITE_ADMIN_EMAIL`)',
      done: Boolean(configuredAdminEmail || appConfig.admin_email),
    },
    {
      label: 'Live authenticated session mode is `supabase`',
      done: runtimeMode === 'supabase',
    },
    {
      label: 'At least 1 active Telangana school registered with 200 m geofence',
      done: schoolsCount > 0,
    },
    {
      label: 'Staff directory populated (`employees` records active)',
      done: employeesCount > 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-hsg-navy">
          Setup, Connectors &amp; Production Readiness
        </h2>
        <p className="text-sm text-slate-600">
          Live environment verification for Supabase SQL/RLS, Google OAuth,
          Maps, Edge Functions, Webhook Relay, and Android APK packaging
        </p>
      </div>

      {/* Honest Live Status Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Supabase & RLS */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="h-5 w-5 text-hsg-navy" />
              <h3 className="text-sm font-bold text-hsg-navy">
                Supabase PostgreSQL, RLS &amp; Storage
              </h3>
            </div>
            <StatusBadge variant={supabaseReady ? 'success' : 'warning'}>
              {supabaseReady ? 'Configured' : 'Setup Required'}
            </StatusBadge>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {supabaseReady
              ? 'Frontend is connected to the configured Supabase project. Ensure both SQL migrations have been applied in SQL Editor.'
              : 'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set in frontend/.env.local.'}
          </p>
          <div className="mt-3 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700">
            <div>1. backend/supabase/migrations/001_schema_and_rls.sql</div>
            <div>2. backend/supabase/migrations/002_rpc_anti_cheat.sql</div>
            <div>3. Private bucket: attendance-selfies</div>
          </div>
        </div>

        {/* Google OAuth & Single-Admin */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-hsg-navy" />
              <h3 className="text-sm font-bold text-hsg-navy">
                Google OAuth &amp; Single-Admin Lock
              </h3>
            </div>
            <StatusBadge
              variant={configuredAdminEmail ? 'success' : 'warning'}
            >
              {configuredAdminEmail ? 'VITE_ADMIN_EMAIL Set' : 'Env Fallback'}
            </StatusBadge>
          </div>
          <div className="mt-2 space-y-1 text-xs text-slate-600">
            <div>
              Active Session:{' '}
              <strong className="text-slate-900">{session.email}</strong> (
              {session.mode})
            </div>
            <div>
              Configured <code>VITE_ADMIN_EMAIL</code>:{' '}
              <strong className="text-slate-900">
                {configuredAdminEmail || 'Not set in .env'}
              </strong>
            </div>
            <div>
              App Config Admin:{' '}
              <strong className="text-slate-900">{appConfig.admin_email}</strong>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Enable Google Provider in Supabase Auth and insert your designated
            Admin Gmail into <code>public.admin_emails</code> so{' '}
            <code>public.is_admin()</code> RLS authorizes Admin actions.
          </p>
        </div>

        {/* Google Maps / OpenStreetMap */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Map className="h-5 w-5 text-hsg-navy" />
              <h3 className="text-sm font-bold text-hsg-navy">
                School Map &amp; Address Lookup
              </h3>
            </div>
            <StatusBadge variant={googleMapsKey ? 'success' : 'info'}>
              {googleMapsKey
                ? 'Google Maps + Places Active'
                : 'OpenStreetMap + Leaflet Active'}
            </StatusBadge>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {googleMapsKey
              ? 'VITE_GOOGLE_MAPS_API_KEY is detected. Schools Manager uses Google Places Autocomplete and Google Maps geofence circles.'
              : 'VITE_GOOGLE_MAPS_API_KEY is blank. Schools Manager uses OpenStreetMap Nominatim lookup and the interactive Leaflet map out of the box.'}
          </p>
        </div>

        {/* Edge Functions & Backend Webhook Relay */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="h-5 w-5 text-hsg-navy" />
              <h3 className="text-sm font-bold text-hsg-navy">
                Google Sheets &amp; Gmail Alert Connectors
              </h3>
            </div>
            <StatusBadge variant="neutral">External Secret Setup</StatusBadge>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Configure these secrets in Supabase Edge Functions or in the
            standalone <code>backend/</code> Render Webhook Relay (status
            cannot be probed from the browser):
          </p>
          <div className="mt-2.5 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700">
            <div>Edge: backend/supabase/functions/sheets-sync/index.ts</div>
            <div>Edge: backend/supabase/functions/alert-notifier/index.ts</div>
            <div>Relay: POST /api/webhooks/sheets-sync</div>
            <div>Relay: POST /api/webhooks/alert-notifier</div>
            <div className="pt-1 text-slate-500">
              Backend SMTP Secrets: SMTP_HOST, SMTP_PORT, SMTP_SECURE,
              SMTP_USER, SMTP_PASS, ADMIN_ALERT_EMAIL, WEBHOOK_SHARED_SECRET,
              optional GOOGLE_SHEETS_WEBHOOK_URL
            </div>
          </div>
        </div>
      </div>

      {/* Android APK Build Instructions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2.5">
          <Smartphone className="h-5 w-5 text-hsg-navy" />
          <h3 className="text-sm font-bold text-hsg-navy">
            Android APK Packaging (Capacitor + Native MockLocationPlugin)
          </h3>
        </div>
        <p className="mt-1.5 text-xs text-slate-600">
          Native Android builds include <code>MockLocationPlugin.java</code>{' '}
          for OS-level mock location detection, provider inspection, and
          mock-GPS app package scanning alongside live-camera-only capture.
        </p>
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
          <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-hsg-navy" />
          <div className="space-y-1 overflow-x-auto">
            <div>cd frontend</div>
            <div>npm run build</div>
            <div>npx cap sync android</div>
            <div>cd android &amp;&amp; ./gradlew assembleDebug</div>
          </div>
        </div>
      </div>

      {/* Production Security Checklist */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-hsg-green" />
          <h3 className="text-sm font-bold text-hsg-navy">
            Production Go-Live Security Checklist
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {checklistItems.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 py-2.5 text-xs"
            >
              <span className="text-slate-700">{item.label}</span>
              {item.done ? (
                <span className="inline-flex items-center gap-1 font-semibold text-hsg-green">
                  <CheckCircle2 className="h-4 w-4" /> Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                  <XCircle className="h-4 w-4" /> Pending
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

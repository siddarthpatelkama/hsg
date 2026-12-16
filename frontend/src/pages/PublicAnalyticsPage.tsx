import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Database,
  EyeOff,
  Lock,
  Navigation,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type { PublicAnalyticsSummary } from '../types/domain';
import { dataClient } from '../services/dataClient';
import {
  formatHHMMTo12Hour,
  getIstDateString,
} from '../services/monthlyReport';

export interface PublicAnalyticsPageProps {
  onNavigateHome: () => void;
  onOpenLegal?: (doc: 'privacy' | 'terms') => void;
}

function formatHourRange12(hour24: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 || 12;
  return `${h12} ${period}`;
}

export const PublicAnalyticsPage: React.FC<PublicAnalyticsPageProps> = ({
  onNavigateHome,
  onOpenLegal,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getIstDateString().slice(0, 7)
  );
  const [summary, setSummary] = useState<PublicAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [screenshotMode, setScreenshotMode] = useState<boolean>(false);

  const loadAnalytics = useCallback(async (month: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await dataClient.getPublicAnalyticsSummary(month);
      setSummary(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load aggregated state analytics.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics(selectedMonth);
  }, [loadAnalytics, selectedMonth]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const prevTitle = document.title;
    document.title =
      'Operations & Verification Analytics — Hindustan Scouts & Guides Telangana';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const kpis = summary?.kpis;
  const dailyPulse = summary?.daily_pulse ?? [];
  const districtRows = summary?.district_summary ?? [];
  const hourlyCadence = summary?.hourly_cadence ?? [];

  const maxDailyCheckins = useMemo(
    () => Math.max(1, ...dailyPulse.map((d) => d.checkins)),
    [dailyPulse]
  );

  const maxHourlyVal = useMemo(
    () =>
      Math.max(
        1,
        ...hourlyCadence.map((h) => Math.max(h.checkins, h.checkouts))
      ),
    [hourlyCadence]
  );

  const telemetryTotalEntries =
    (kpis?.app_opens_month ?? 0) + (kpis?.app_resumes_month ?? 0);

  const engineeringLedger = [
    {
      layer: 'Geofence Verification',
      spec: 'Server-authoritative Haversine SQL RPC with GPS accuracy gating',
    },
    {
      layer: 'Offline Field Resilience',
      spec: 'Android Hardware Keystore punch signing + monotonic clock tamper guard',
    },
    {
      layer: 'Live Selfie Liveness',
      spec: 'Camera-only capture + on-device MediaPipe face check + 120s signed URLs',
    },
    {
      layer: 'Telemetry Storage Pipeline',
      spec: `${summary?.telemetry_retention_days ?? 30}-day hot traces compacted to SQL rollups & Firestore cold archive`,
    },
    {
      layer: 'Auth & Push Dispatch',
      spec: 'PKCE Google OAuth + scheduled FCM reminders & multi-key AI digest rotation',
    },
  ];

  return (
    <div
      data-testid="public-analytics-page"
      className="safe-page-shell min-h-[100dvh] bg-[#FBFBFA] text-[#111827]"
    >
      {/* Minimal Single-Row Header */}
      <header className="border-b border-[#EAEAEA] bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="Hindustan Scouts & Guides Telangana Crest"
              className="h-9 w-9 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-[#0B2545]">
                Hindustan Scouts &amp; Guides — Telangana
              </p>
              <p className="truncate text-xs text-slate-500">
                Aggregated Operations &amp; Field Verification Metrics
              </p>
            </div>
          </div>

          {screenshotMode ? (
            <button
              type="button"
              data-testid="exit-screenshot-mode-btn"
              onClick={() => setScreenshotMode(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-[#FBFBFA] px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Show Controls
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="toggle-screenshot-mode-btn"
                onClick={() => setScreenshotMode(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-[#FBFBFA]"
                title="Hide controls for a clean LinkedIn showcase capture"
              >
                <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                Clean View
              </button>
              <button
                type="button"
                data-testid="public-analytics-portal-btn"
                onClick={onNavigateHome}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#1F2937] active:scale-[0.98]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Portal Login
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-8 sm:py-10">
        {/* Editorial Intro + Unified Control Strip */}
        <section className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAEA] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600">
              <Lock className="h-3 w-3 text-[#15803D]" />
              Zero-PII Public Telemetry · Audit Window{' '}
              <span className="font-mono text-[#111827]">{selectedMonth}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#111827] sm:text-3xl">
              Telangana Field Operations &amp; Verification Snapshot
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              Statewide attendance verification, school geofence adherence,
              offline hardware-signed resilience, and telemetry compaction ratios
              without exposing staff identities or locations.
            </p>
          </div>

          {!screenshotMode && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="public-analytics-month">
                Select analytics month
              </label>
              <input
                id="public-analytics-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 font-mono text-xs font-medium text-[#111827] focus:border-[#0B2545] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void loadAnalytics(selectedMonth)}
                disabled={loading}
                aria-label="Refresh public analytics"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>
            </div>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-900"
          >
            {error}
          </div>
        )}

        {summary && !summary.available && summary.error && (
          <div
            role="status"
            data-testid="public-analytics-migration-notice"
            className="rounded-xl border border-amber-200 bg-[#FEFCE8] px-4 py-3 text-xs font-medium text-amber-950"
          >
            {summary.error}
          </div>
        )}

        {loading && !summary ? (
          <div
            data-testid="public-analytics-skeleton"
            className="space-y-6"
          >
            <div className="grid grid-cols-1 divide-y divide-[#EAEAEA] rounded-xl border border-[#EAEAEA] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="space-y-3 p-6">
                  <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                  <div className="h-7 w-20 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-32 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-xl border border-[#EAEAEA] bg-white" />
          </div>
        ) : (
          <>
            {/* Band 1: 4 Unified Hero Metrics (Hairline Grid, Zero Shadows) */}
            <section
              aria-label="Key performance metrics"
              className="grid grid-cols-1 divide-y divide-[#EAEAEA] rounded-xl border border-[#EAEAEA] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4"
            >
              <div className="p-6">
                <p className="text-xs font-medium text-slate-500">
                  Active field footprint
                </p>
                <p
                  data-testid="public-kpi-campuses"
                  className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#111827]"
                >
                  {kpis?.active_schools ?? 0}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  Campuses across {kpis?.districts_covered ?? 0} district(s) ·{' '}
                  {kpis?.approved_staff ?? 0} staff
                </p>
              </div>

              <div className="p-6 sm:border-t lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">
                  Shift completion rate
                </p>
                <p
                  data-testid="public-kpi-shift-completion"
                  className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#111827]"
                >
                  {kpis && kpis.total_checkins > 0
                    ? `${kpis.shift_completion_rate_pct}%`
                    : '—'}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  {kpis?.completed_shifts ?? 0} verified shifts /{' '}
                  {kpis?.total_checkins ?? 0} check-ins
                </p>
              </div>

              <div className="p-6 sm:border-t lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">
                  Geofence &amp; timing
                </p>
                <p
                  data-testid="public-kpi-geofence"
                  className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#15803D]"
                >
                  {kpis &&
                  kpis.inside_geofence_punches + kpis.outside_exception_punches >
                    0
                    ? `${kpis.geofence_compliance_pct}%`
                    : '—'}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  Inside campus radius ·{' '}
                  {kpis && kpis.total_checkins > 0
                    ? `${kpis.on_time_rate_pct}% on-time`
                    : '—'}
                </p>
              </div>

              <div className="p-6 sm:border-t lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">
                  GPS lock &amp; offline resilience
                </p>
                <p className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#0B2545]">
                  {kpis?.median_gps_accuracy_m !== null &&
                  kpis?.median_gps_accuracy_m !== undefined
                    ? `±${kpis.median_gps_accuracy_m}m`
                    : '—'}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  Median lock precision · {kpis?.offline_sealed_punches ?? 0}{' '}
                  offline sealed
                </p>
              </div>
            </section>

            {/* Band 2: Asymmetric Bento (7/5 Split) */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7: Daily Attendance Pulse */}
              <div className="flex flex-col justify-between rounded-xl border border-[#EAEAEA] bg-white p-6 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111827]">
                        Daily Verified Attendance Pulse
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Check-ins vs completed check-out verification across{' '}
                        {kpis?.working_days_elapsed ?? 0} working day(s)
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm bg-[#0B2545]" />
                        Completed Shift
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-sm bg-[#D97706]" />
                        Pending Out
                      </span>
                    </div>
                  </div>

                  {dailyPulse.length === 0 ? (
                    <div className="mt-8 flex h-40 items-center justify-center rounded-lg border border-dashed border-[#EAEAEA] bg-[#FAFAFA] text-xs text-slate-500">
                      No daily attendance activity recorded in {selectedMonth}{' '}
                      yet.
                    </div>
                  ) : (
                    <div className="mt-6 flex items-end gap-2.5 overflow-x-auto pb-2">
                      {dailyPulse.map((day) => {
                        const completedH = Math.max(
                          day.completed_shifts > 0 ? 10 : 0,
                          Math.round(
                            (day.completed_shifts / maxDailyCheckins) * 116
                          )
                        );
                        const pendingH = Math.max(
                          day.pending_checkout > 0 ? 8 : 0,
                          Math.round(
                            (day.pending_checkout / maxDailyCheckins) * 116
                          )
                        );
                        return (
                          <div
                            key={day.date}
                            className="flex min-w-[40px] flex-1 flex-col items-center gap-1.5"
                          >
                            <span className="font-mono text-[10px] font-medium tabular-nums text-slate-500">
                              {day.checkins}
                            </span>
                            <div className="flex h-32 items-end gap-1">
                              <div
                                className="w-3 rounded-t bg-[#0B2545]"
                                style={{ height: `${completedH}px` }}
                                title={`${day.date}: ${day.completed_shifts} completed shifts`}
                              />
                              <div
                                className="w-3 rounded-t bg-[#D97706]"
                                style={{ height: `${pendingH}px` }}
                                title={`${day.date}: ${day.pending_checkout} pending checkout`}
                              />
                            </div>
                            <span className="font-mono text-[10px] tabular-nums text-slate-500">
                              {day.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="mt-6 grid grid-cols-3 divide-x divide-[#EAEAEA] rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] py-2.5 text-center text-xs">
                  <div>
                    <span className="block text-[11px] text-slate-500">
                      Full Day
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#111827]">
                      {kpis?.full_day_shifts ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">
                      Half Day
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#111827]">
                      {kpis?.half_day_shifts ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">
                      Admin DOC Closed
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0B2545]">
                      {kpis?.approved_doc_count ?? 0}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right 5: Integrity & Lifecycle Precision Bars */}
              <div className="rounded-xl border border-[#EAEAEA] bg-white p-6 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111827]">
                      Verification &amp; System Ratios
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Live enforcement &amp; storage compaction signals
                    </p>
                  </div>
                  <CheckCircle2
                    className="h-4 w-4 text-[#15803D]"
                    strokeWidth={1.75}
                  />
                </div>

                <div className="mt-6 space-y-5 text-xs">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-medium text-slate-700">
                        Geofence inside-perimeter rate
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#111827]">
                        {kpis?.geofence_compliance_pct ?? 0}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full bg-[#15803D]"
                        style={{
                          width: `${Math.min(
                            100,
                            kpis?.geofence_compliance_pct ?? 0
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {kpis?.inside_geofence_punches ?? 0} inside vs{' '}
                      {kpis?.outside_exception_punches ?? 0} outside exceptions
                    </p>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-medium text-slate-700">
                        Camera live capture completion
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#111827]">
                        {kpis?.camera_completion_rate_pct ?? 0}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full bg-[#0B2545]"
                        style={{
                          width: `${Math.min(
                            100,
                            kpis?.camera_completion_rate_pct ?? 0
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {kpis?.camera_opens_month ?? 0} opens ·{' '}
                      {kpis?.camera_cancels_month ?? 0} cancels ·{' '}
                      {kpis?.ai_liveness_verified ?? 0} AI liveness passed
                    </p>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-medium text-slate-700">
                        Session exit telemetry capture
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#111827]">
                        {kpis?.exit_capture_rate_pct ?? 0}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full bg-[#475569]"
                        style={{
                          width: `${Math.min(
                            100,
                            kpis?.exit_capture_rate_pct ?? 0
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {kpis?.app_closes_bg_month ?? 0} closes/bg across{' '}
                      {telemetryTotalEntries} entries ({kpis?.app_opens_month ?? 0}{' '}
                      opens + {kpis?.app_resumes_month ?? 0} resumes)
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-3 text-xs">
                    <div>
                      <span className="flex items-center gap-1 text-[11px] text-slate-500">
                        <Database className="h-3 w-3" />
                        Hot vs Rollups
                      </span>
                      <p className="mt-1 font-mono font-semibold tabular-nums text-[#111827]">
                        {kpis?.telemetry_hot_events ?? 0} /{' '}
                        {(kpis?.daily_summary_rows ?? 0) +
                          (kpis?.monthly_summary_rows ?? 0)}
                      </p>
                    </div>
                    <div>
                      <span className="flex items-center gap-1 text-[11px] text-slate-500">
                        <Camera className="h-3 w-3" />
                        Push Devices
                      </span>
                      <p className="mt-1 font-mono font-semibold tabular-nums text-[#111827]">
                        {kpis?.push_enabled_devices ?? 0} active
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Band 3: District Coverage + Production Architecture Ledger */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 6: Anonymized District Coverage */}
              <div className="overflow-hidden rounded-xl border border-[#EAEAEA] bg-white lg:col-span-6">
                <div className="flex items-center justify-between border-b border-[#EAEAEA] px-6 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111827]">
                      District Coverage Summary
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Regional totals only — individual schools and staff remain
                      private
                    </p>
                  </div>
                  <Navigation
                    className="h-4 w-4 text-slate-400"
                    strokeWidth={1.75}
                  />
                </div>

                {districtRows.length === 0 ? (
                  <p className="px-6 py-10 text-center text-xs text-slate-500">
                    No active campus district data available yet for{' '}
                    {selectedMonth}.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-[#EAEAEA] text-left text-xs">
                      <thead className="bg-[#FAFAFA] text-[11px] font-medium text-slate-500">
                        <tr>
                          <th className="px-6 py-2.5">District</th>
                          <th className="px-3 py-2.5 text-right">Campuses</th>
                          <th className="px-3 py-2.5 text-right">Punches</th>
                          <th className="px-6 py-2.5 text-right">Inside %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAEAEA]">
                        {districtRows.map((d) => (
                          <tr
                            key={d.district}
                            className="transition hover:bg-[#FAFAFA]"
                          >
                            <td className="px-6 py-2.5 font-medium text-[#111827]">
                              {d.district}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                              {d.campuses}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#111827]">
                              {d.total_punches}
                            </td>
                            <td className="px-6 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                              {d.compliance_pct !== null
                                ? `${d.compliance_pct}%`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {hourlyCadence.length > 0 && (
                  <div className="border-t border-[#EAEAEA] bg-[#FAFAFA] px-6 py-4">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>IST Punch Window (7 AM – 7 PM)</span>
                      <span className="font-mono">
                        Cutoff {formatHHMMTo12Hour(summary?.checkin_cutoff_ist ?? '09:30')}{' '}
                        · Out{' '}
                        {formatHHMMTo12Hour(
                          summary?.full_day_checkout_after_ist ?? '15:30'
                        )}
                      </span>
                    </div>
                    <div className="mt-3 flex items-end gap-1.5">
                      {hourlyCadence.map((slot) => {
                        const inH =
                          slot.checkins > 0
                            ? Math.max(
                                4,
                                Math.round((slot.checkins / maxHourlyVal) * 32)
                              )
                            : 2;
                        const outH =
                          slot.checkouts > 0
                            ? Math.max(
                                4,
                                Math.round((slot.checkouts / maxHourlyVal) * 32)
                              )
                            : 2;
                        return (
                          <div
                            key={slot.hour_ist}
                            className="flex flex-1 flex-col items-center gap-1"
                            title={`${formatHourRange12(slot.hour_ist)}: ${slot.checkins} in / ${slot.checkouts} out`}
                          >
                            <div className="flex h-8 items-end gap-0.5">
                              <div
                                className="w-1.5 rounded-t bg-[#0B2545]"
                                style={{ height: `${inH}px` }}
                              />
                              <div
                                className="w-1.5 rounded-t bg-[#D97706]"
                                style={{ height: `${outH}px` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Right 6: Engineering & Security Architecture Ledger */}
              <div className="overflow-hidden rounded-xl border border-[#EAEAEA] bg-white lg:col-span-6">
                <div className="flex items-center justify-between border-b border-[#EAEAEA] px-6 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111827]">
                      System Architecture &amp; Safeguards
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Production controls enforcing verified field operations
                    </p>
                  </div>
                  <ShieldCheck
                    className="h-4 w-4 text-[#0B2545]"
                    strokeWidth={1.75}
                  />
                </div>

                <dl className="divide-y divide-[#EAEAEA]">
                  {engineeringLedger.map((item) => (
                    <div
                      key={item.layer}
                      className="grid grid-cols-1 gap-1 px-6 py-3.5 sm:grid-cols-12 sm:gap-4"
                    >
                      <dt className="text-xs font-semibold text-[#111827] sm:col-span-4">
                        {item.layer}
                      </dt>
                      <dd className="text-xs leading-relaxed text-slate-600 sm:col-span-8">
                        {item.spec}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEA] bg-[#FAFAFA] px-6 py-3 text-[11px] text-slate-600 tabular-nums">
                  <span>
                    Security Alerts Handled:{' '}
                    <strong className="font-mono text-[#111827]">
                      {kpis?.resolved_security_alerts ?? 0} resolved
                    </strong>{' '}
                    · {kpis?.open_security_alerts ?? 0} open
                  </span>
                  <span className="font-mono text-slate-500">
                    Stack: React · Capacitor · PostgreSQL RPC · Firestore
                  </span>
                </div>
              </div>
            </section>
          </>
        )}

        {/* Minimal Footer */}
        <footer className="flex flex-col justify-between gap-3 border-t border-[#EAEAEA] pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>
            Public anonymized analytics endpoint — zero staff names, emails, HSG
            IDs, GPS points, or selfies are exposed.
          </p>
          <nav
            aria-label="Analytics footer links"
            className="flex shrink-0 items-center gap-4 font-medium text-[#111827]"
          >
            <a
              href="/privacy"
              onClick={(e) => {
                if (onOpenLegal) {
                  e.preventDefault();
                  onOpenLegal('privacy');
                }
              }}
              className="hover:underline"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                if (onOpenLegal) {
                  e.preventDefault();
                  onOpenLegal('terms');
                }
              }}
              className="hover:underline"
            >
              Terms
            </a>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateHome();
              }}
              className="hover:underline"
            >
              Portal
            </a>
          </nav>
        </footer>
      </main>
    </div>
  );
};

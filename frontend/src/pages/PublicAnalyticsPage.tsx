import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Database,
  EyeOff,
  Lock,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { PublicAnalyticsSummary } from '../types/domain';
import { dataClient } from '../services/dataClient';
import { startFirebasePerfTrace } from '../services/firebaseClient';
import {
  formatHHMMTo12Hour,
  getIstDateString,
} from '../services/monthlyReport';
import { TelanganaFootprintMapCard } from '../components/analytics/TelanganaFootprintMapCard';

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
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);

  const loadAnalytics = useCallback(async (month: string) => {
    setLoading(true);
    setError(null);
    const traceHandle = startFirebasePerfTrace('public_analytics_fetch');
    try {
      const res = await dataClient.getPublicAnalyticsSummary(month);
      setSummary(res);
      setHoveredDayIndex(
        res.daily_pulse.length > 0 ? res.daily_pulse.length - 1 : null
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load aggregated state analytics.'
      );
    } finally {
      traceHandle.stop();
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
      'Operations & App Usage Analytics · Hindustan Scouts & Guides Telangana';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const kpis = summary?.kpis;
  const dailyPulse = summary?.daily_pulse ?? [];
  const districtRows = summary?.district_summary ?? [];
  const hourlyCadence = summary?.hourly_cadence ?? [];

  const activeDayDetail = useMemo(() => {
    if (dailyPulse.length === 0) return null;
    const idx =
      hoveredDayIndex !== null &&
      hoveredDayIndex >= 0 &&
      hoveredDayIndex < dailyPulse.length
        ? hoveredDayIndex
        : dailyPulse.length - 1;
    return dailyPulse[idx] ?? null;
  }, [dailyPulse, hoveredDayIndex]);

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

  const totalAppSessions =
    (kpis?.app_opens_month ?? 0) + (kpis?.app_resumes_month ?? 0);

  return (
    <div
      data-testid="public-analytics-page"
      className="safe-page-shell min-h-[100dvh] bg-[#FBFBFA] text-[#111827]"
    >
      {/* Minimal Single-Row Header */}
      {!screenshotMode && (
        <header className="border-b border-[#EAEAEA] bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src="/logos/hsg-telangana-logo.png"
                alt="Hindustan Scouts & Guides Telangana Crest"
                className="h-9 w-9 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-[#0B2545]">
                  Hindustan Scouts &amp; Guides, Telangana
                </p>
                <p className="truncate text-xs text-slate-500">
                  Live Attendance &amp; App Usage Analytics
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="public-analytics-month">
                Select analytics month
              </label>
              <input
                id="public-analytics-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-md border border-[#EAEAEA] bg-[#FBFBFA] px-3 py-1.5 font-mono text-xs font-medium text-[#111827] focus:border-[#0B2545] focus:bg-white focus:outline-none"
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
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                data-testid="toggle-screenshot-mode-btn"
                onClick={() => setScreenshotMode(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-[#FBFBFA]"
                title="Hide navigation bar for clean analytics view"
              >
                <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                Clean View
              </button>
              <button
                type="button"
                data-testid="public-analytics-portal-btn"
                onClick={onNavigateHome}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0B2545] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#163663] active:scale-[0.98]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Portal Login
              </button>
            </div>
          </div>
        </header>
      )}

      {screenshotMode && (
        <button
          type="button"
          data-testid="exit-screenshot-mode-btn"
          onClick={() => setScreenshotMode(false)}
          className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm backdrop-blur-sm transition hover:bg-slate-100"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Show Controls
        </button>
      )}

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-8 sm:py-9">
        {/* Direct Analytics Header Strip (Zero Quotations) */}
        <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAEA] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600">
              <Lock className="h-3 w-3 text-[#15803D]" />
              Zero-PII Public Analytics ·{' '}
              <span className="font-mono text-[#111827]">{selectedMonth}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#111827] sm:text-3xl">
              Telangana Operations &amp; App Usage Analytics
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
            <span className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1">
              Cutoff{' '}
              <strong className="font-mono text-[#0F172A]">
                {formatHHMMTo12Hour(summary?.checkin_cutoff_ist ?? '09:30')} IST
              </strong>
            </span>
            <span className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1">
              Out{' '}
              <strong className="font-mono text-[#0F172A]">
                {formatHHMMTo12Hour(
                  summary?.full_day_checkout_after_ist ?? '15:30'
                )}{' '}
                IST
              </strong>
            </span>
          </div>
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
          <div data-testid="public-analytics-skeleton" className="space-y-6">
            <div className="grid grid-cols-1 divide-y divide-[#EAEAEA] rounded-xl border border-[#EAEAEA] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="space-y-3 p-6">
                  <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                  <div className="h-7 w-20 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-32 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
            <div className="h-72 animate-pulse rounded-xl border border-[#EAEAEA] bg-white" />
          </div>
        ) : (
          <>
            {/* Band 1: 4 Unified Hero Metrics */}
            <section
              aria-label="Key performance metrics"
              className="grid grid-cols-1 divide-y divide-[#EAEAEA] rounded-xl border border-[#EAEAEA] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4"
            >
              <div className="p-5 sm:p-6">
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

              <div className="p-5 sm:border-t sm:p-6 lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">
                  Shift completion rate
                </p>
                <p
                  data-testid="public-kpi-shift-completion"
                  className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#111827]"
                >
                  {kpis && kpis.total_checkins > 0
                    ? `${kpis.shift_completion_rate_pct}%`
                    : '-'}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  {kpis?.completed_shifts ?? 0} completed /{' '}
                  {kpis?.total_checkins ?? 0} check-ins
                </p>
              </div>

              <div className="p-5 sm:border-t sm:p-6 lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">
                  Geofence &amp; punctuality
                </p>
                <p
                  data-testid="public-kpi-geofence"
                  className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#15803D]"
                >
                  {kpis &&
                  kpis.inside_geofence_punches + kpis.outside_exception_punches >
                    0
                    ? `${kpis.geofence_compliance_pct}%`
                    : '-'}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  Inside perimeter ·{' '}
                  {kpis && kpis.total_checkins > 0
                    ? `${kpis.on_time_rate_pct}% on-time`
                    : 'no punches'}
                </p>
              </div>

              <div className="p-5 sm:border-t sm:p-6 lg:border-t-0">
                <p className="text-xs font-medium text-slate-500">
                  App usage sessions ({selectedMonth})
                </p>
                <p
                  data-testid="public-kpi-app-usage"
                  className="mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#0B2545]"
                >
                  {totalAppSessions}
                </p>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                  {kpis?.app_opens_month ?? 0} opens ·{' '}
                  {kpis?.app_resumes_month ?? 0} resumes ·{' '}
                  {kpis?.offline_sealed_punches ?? 0} offline
                </p>
              </div>
            </section>

            {/* Band 2: Interactive Regional District Footprint (Telangana Map + Table) */}
            <TelanganaFootprintMapCard
              districtRows={districtRows}
              selectedMonth={selectedMonth}
            />

            {/* Band 3: Daily Attendance Pulse + App Usage & Verification Metrics */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7: Daily Verified Attendance Pulse */}
              <div className="flex flex-col justify-between rounded-xl border border-[#EAEAEA] bg-white p-6 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111827]">
                        Daily Verified Attendance Pulse
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Check-ins vs completed check-outs across{' '}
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

                  {activeDayDetail && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] px-3 py-1.5 text-[11px] text-slate-600 tabular-nums">
                      <span className="font-mono font-semibold text-[#0F172A]">
                        {activeDayDetail.date}
                      </span>
                      <span>
                        {activeDayDetail.checkins} check-ins ·{' '}
                        {activeDayDetail.completed_shifts} completed ·{' '}
                        {activeDayDetail.on_time} on-time ·{' '}
                        {activeDayDetail.pending_checkout} pending out
                      </span>
                    </div>
                  )}

                  {dailyPulse.length === 0 ? (
                    <div className="mt-8 flex h-40 items-center justify-center rounded-lg border border-dashed border-[#EAEAEA] bg-[#FAFAFA] text-xs text-slate-500">
                      No daily attendance activity recorded in {selectedMonth}{' '}
                      yet.
                    </div>
                  ) : (
                    <div className="mt-6 flex items-end gap-2.5 overflow-x-auto pb-2">
                      {dailyPulse.map((day, idx) => {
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
                        const isHovered = activeDayDetail?.date === day.date;
                        return (
                          <button
                            key={day.date}
                            type="button"
                            onMouseEnter={() => setHoveredDayIndex(idx)}
                            onClick={() => setHoveredDayIndex(idx)}
                            className={`flex min-w-[40px] flex-1 flex-col items-center gap-1.5 rounded-md p-1 transition ${
                              isHovered ? 'bg-[#F3F4F6]' : 'hover:bg-[#FAFAFA]'
                            }`}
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
                          </button>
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

              {/* Right 5: App Usage & Verification Telemetry */}
              <div className="flex flex-col justify-between rounded-xl border border-[#EAEAEA] bg-white p-6 lg:col-span-5">
                <div>
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111827]">
                        App Usage &amp; Verification Metrics
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Live session usage, camera completion &amp; GPS precision
                      </p>
                    </div>
                    <CheckCircle2
                      className="h-4 w-4 text-[#15803D]"
                      strokeWidth={1.75}
                    />
                  </div>

                  {/* 4 App Usage Counters */}
                  <div
                    data-testid="app-usage-metrics-grid"
                    className="mt-4 grid grid-cols-2 gap-2.5 text-xs"
                  >
                    <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-2.5">
                      <span className="block text-[11px] text-slate-500">
                        App Opens
                      </span>
                      <span className="mt-0.5 block font-mono text-base font-semibold tabular-nums text-[#0B2545]">
                        {kpis?.app_opens_month ?? 0}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-2.5">
                      <span className="block text-[11px] text-slate-500">
                        App Resumes
                      </span>
                      <span className="mt-0.5 block font-mono text-base font-semibold tabular-nums text-[#0B2545]">
                        {kpis?.app_resumes_month ?? 0}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-2.5">
                      <span className="block text-[11px] text-slate-500">
                        Closes / Background
                      </span>
                      <span className="mt-0.5 block font-mono text-base font-semibold tabular-nums text-[#111827]">
                        {kpis?.app_closes_bg_month ?? 0}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#EAEAEA] bg-[#FBFBFA] p-2.5">
                      <span className="block text-[11px] text-slate-500">
                        Camera Opens
                      </span>
                      <span className="mt-0.5 block font-mono text-base font-semibold tabular-nums text-[#15803D]">
                        {kpis?.camera_opens_month ?? 0}
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 space-y-4 text-xs">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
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
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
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
                        {kpis?.camera_cancels_month ?? 0} cancels ·{' '}
                        {kpis?.ai_liveness_verified ?? 0} AI verified
                      </p>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-medium text-slate-700">
                          Session exit capture rate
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
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-2.5 text-[11px] tabular-nums">
                      <div>
                        <span className="block text-slate-500">GPS p50</span>
                        <span className="font-mono font-semibold text-[#111827]">
                          {kpis?.median_gps_accuracy_m !== null &&
                          kpis?.median_gps_accuracy_m !== undefined
                            ? `+/-${kpis.median_gps_accuracy_m}m`
                            : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-slate-500">Push App</span>
                        <span className="font-mono font-semibold text-[#111827]">
                          {kpis?.push_enabled_devices ?? 0} active
                        </span>
                      </div>
                      <div>
                        <span className="flex items-center gap-1 text-slate-500">
                          <Database className="h-3 w-3" />
                          Hot/Sum
                        </span>
                        <span className="font-mono font-semibold text-[#111827]">
                          {kpis?.telemetry_hot_events ?? 0}/
                          {(kpis?.daily_summary_rows ?? 0) +
                            (kpis?.monthly_summary_rows ?? 0)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {hourlyCadence.length > 0 && (
                  <div className="mt-5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <Activity className="h-3 w-3 text-[#0B2545]" />
                        IST Punch Window (7 AM - 7 PM)
                      </span>
                      <span>In (Navy) · Out (Amber)</span>
                    </div>
                    <div className="mt-2.5 flex items-end gap-1.5">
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
            </section>
          </>
        )}

        {!screenshotMode && (
          <footer className="flex flex-col justify-between gap-3 border-t border-[#EAEAEA] pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
            <p>
              Aggregated statewide metrics only. Staff names, emails, HSG IDs,
              exact GPS coordinates, and selfies are excluded.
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
        )}
      </main>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  EyeOff,
  FileText,
  Lock,
  Navigation,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  WifiOff,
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

type PipelineGateId =
  | 'gps-integrity'
  | 'geofence-rpc'
  | 'camera-ai'
  | 'offline-vault'
  | 'cold-archive';

function formatHourShort(hour24: number): string {
  const period = hour24 >= 12 ? 'p' : 'a';
  const h12 = hour24 % 12 || 12;
  return `${h12}${period}`;
}

type LinkedInPostTone = 'story' | 'engineering' | 'short';

function buildLinkedInPostDraft(
  summary: PublicAnalyticsSummary | null,
  tone: LinkedInPostTone = 'story'
): string {
  const monthLabel = summary?.month || getIstDateString().slice(0, 7);
  const k = summary?.kpis;
  const campuses = k?.active_schools ?? 0;
  const districts = k?.districts_covered ?? 0;
  const staff = k?.approved_staff ?? 0;
  const checkins = k?.total_checkins ?? 0;
  const completed = k?.completed_shifts ?? 0;
  const completionPct =
    checkins > 0 ? `${k?.shift_completion_rate_pct ?? 0}%` : 'verified live';
  const geofencePct =
    (k?.inside_geofence_punches ?? 0) + (k?.outside_exception_punches ?? 0) > 0
      ? `${k?.geofence_compliance_pct ?? 0}%`
      : 'server-verified';
  const medianGps =
    k?.median_gps_accuracy_m !== null && k?.median_gps_accuracy_m !== undefined
      ? `+/-${k.median_gps_accuracy_m}m`
      : 'sub-20m';
  const offlineCount = k?.offline_sealed_punches ?? 0;
  const telemetryTotal =
    (k?.telemetry_hot_events ?? 0) +
    (k?.daily_summary_rows ?? 0) +
    (k?.monthly_summary_rows ?? 0);

  if (tone === 'short') {
    return [
      `Built a live field verification tracker for ${campuses} campuses across ${districts} districts in Telangana.`,
      ``,
      `WhatsApp selfies kept breaking. Fake GPS apps kept slipping past. Rural signal dropped right at morning assembly.`,
      ``,
      `In ${monthLabel}, ${completed} of ${checkins} shifts closed cleanly (${completionPct}), ${geofencePct} of punches landed inside the 200m school fence (${medianGps} median lock), and ${offlineCount} offline punches synced with hardware Keystore proofs.`,
      ``,
      `Every card runs on aggregated totals. Names, GPS pins, and photos never leave the admin vault.`,
      ``,
      `Live view: https://hindusthanscoutsandguidestg.onvoroa.com/analytics`,
      ``,
      `#BuildInPublic #FullStack #PostgreSQL #React #Telangana`,
    ].join('\n');
  }

  if (tone === 'engineering') {
    return [
      `Most attendance apps break in production because validation stops inside React components instead of reaching the database.`,
      ``,
      `For Hindustan Scouts & Guides Telangana (${campuses} campuses across ${districts} districts in ${monthLabel}), we moved trust checks down to SQL and device hardware:`,
      ``,
      `1. PostgreSQL Haversine RPC recomputes distance to the assigned 200m school fence and blocks mock flags or holiday punches at commit time (${geofencePct} inside fence, ${medianGps} median lock).`,
      `2. Field staff use live camera streams with on-device MediaPipe liveness checks and 120-second signed photo URLs.`,
      `3. Rural offline punches get Android Hardware Keystore EC signatures plus monotonic clock deltas before automatic sync (${offlineCount} offline punches synced).`,
      `4. Nightly jobs compact pin-to-pin traces into SQL rollups and ship older logs to Firestore before Supabase hits free-tier storage limits (${telemetryTotal} signals tracked).`,
      ``,
      `${completed} of ${checkins} shifts finished cleanly (${completionPct}). Zero personal names, IDs, or exact coordinates appear on the public endpoint.`,
      ``,
      `Explore the live system dashboard:`,
      `https://hindusthanscoutsandguidestg.onvoroa.com/analytics`,
      ``,
      `#SystemDesign #PostgreSQL #React #TypeScript #Android #BackendEngineering`,
    ].join('\n');
  }

  return [
    `A Scout Master reaches a rural school gate at 9:10 AM with zero bars of signal, takes a live selfie, and walks into assembly.`,
    ``,
    `Earlier, attendance meant dropping photos in crowded WhatsApp groups. Gallery uploads slipped through. Fake GPS apps broke trust. Nobody knew who finished the full school day until days later.`,
    ``,
    `I shipped one verification loop for Hindustan Scouts & Guides in Telangana. Today ${campuses} campuses across ${districts} districts (${monthLabel}) run with ${staff} onboarded coordinators on a public snapshot updated straight from production.`,
    ``,
    `Check-ins stay inside a 200m school fence (${geofencePct} verified lock at ${medianGps} median accuracy), ${completed} of ${checkins} shifts closed cleanly (${completionPct}), and ${offlineCount} offline punches synced with hardware-signed proof.`,
    ``,
    `Slow rural connections, budget phones, and the morning assembly rush taught us far more than mockups ever could. Treat bad signal as normal.`,
    ``,
    `No names, emails, HSG IDs, exact GPS pins, or photos show up here, while ${telemetryTotal} session signals keep storage and battery dialed in every night.`,
    ``,
    `Live page below. What would you simplify first?`,
    `https://hindusthanscoutsandguidestg.onvoroa.com/analytics`,
    ``,
    `#BuildInPublic #SoftwareEngineering #FieldOps #AndroidDev #PostgreSQL #React`,
  ].join('\n');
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
  const [selectedGate, setSelectedGate] =
    useState<PipelineGateId>('gps-integrity');
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);
  const [copiedPost, setCopiedPost] = useState<boolean>(false);
  const [draftOpen, setDraftOpen] = useState<boolean>(false);
  const [postTone, setPostTone] = useState<LinkedInPostTone>('story');

  const loadAnalytics = useCallback(async (month: string) => {
    setLoading(true);
    setError(null);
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
      'Field Verification Analytics | Hindustan Scouts & Guides Telangana';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const kpis = summary?.kpis;
  const dailyPulse = summary?.daily_pulse ?? [];
  const districtRows = summary?.district_summary ?? [];
  const hourlyCadence = summary?.hourly_cadence ?? [];

  const linkedInDraft = useMemo(
    () => buildLinkedInPostDraft(summary, postTone),
    [summary, postTone]
  );

  const handleCopyLinkedInPost = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(linkedInDraft);
      }
      setCopiedPost(true);
      setDraftOpen(true);
      window.setTimeout(() => setCopiedPost(false), 2600);
    } catch {
      setDraftOpen(true);
    }
  };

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

  const totalLifecycleEvents =
    (kpis?.app_opens_month ?? 0) +
    (kpis?.app_resumes_month ?? 0) +
    (kpis?.app_closes_bg_month ?? 0) +
    (kpis?.camera_opens_month ?? 0);

  const verificationGates = useMemo(
    () => [
      {
        id: 'gps-integrity' as const,
        step: '01',
        title: 'Mock & Clock Integrity',
        shortTag: 'Anti-Spoof',
        icon: <Navigation className="h-4 w-4" strokeWidth={1.75} />,
        threat: 'Fake GPS overlay apps & manual device clock manipulation',
        control:
          'Multi-sample coordinate variance inspection, Android MockLocationCheck plugin, impossible-travel velocity math, and server time drift sync.',
        signal:
          kpis?.median_gps_accuracy_m !== null &&
          kpis?.median_gps_accuracy_m !== undefined
            ? `±${kpis.median_gps_accuracy_m}m median lock accuracy`
            : `${kpis?.resolved_security_alerts ?? 0} security alerts resolved`,
      },
      {
        id: 'geofence-rpc' as const,
        step: '02',
        title: 'Server 200m Haversine',
        shortTag: 'SQL RPC',
        icon: <Server className="h-4 w-4" strokeWidth={1.75} />,
        threat: 'Bypassing React UI constraints via direct API calls',
        control:
          'Authoritative PostgreSQL SECURITY DEFINER RPC recomputes Haversine school distance, assigned campus binding, and holiday/Sunday lockouts.',
        signal:
          (kpis?.inside_geofence_punches ?? 0) +
            (kpis?.outside_exception_punches ?? 0) >
          0
            ? `${kpis?.geofence_compliance_pct ?? 0}% inside campus radius`
            : `${kpis?.active_schools ?? 0} verified school perimeters`,
      },
      {
        id: 'camera-ai' as const,
        step: '03',
        title: 'Live Camera & Liveness',
        shortTag: 'MediaPipe',
        icon: <Camera className="h-4 w-4" strokeWidth={1.75} />,
        threat: 'Pre-saved photo uploads or static screen replays',
        control:
          'Strict camera stream only (zero <input type="file"> paths across field code), on-device MediaPipe face check, GPS/IST watermark, and 120s signed URLs.',
        signal: `${kpis?.camera_completion_rate_pct ?? 0}% camera completion · ${kpis?.ai_liveness_verified ?? 0} AI verified`,
      },
      {
        id: 'offline-vault' as const,
        step: '04',
        title: 'Offline Keystore Vault',
        shortTag: 'Zero-Net',
        icon: <WifiOff className="h-4 w-4" strokeWidth={1.75} />,
        threat: 'Outskirt rural campuses dropping offline during morning assembly',
        control:
          'Signed EC hardware-backed cryptographic envelope in Android Keystore paired with monotonic uptime delta so staff punch Check-In & Check-Out cleanly offline.',
        signal: `${kpis?.offline_sealed_punches ?? 0} offline punches sealed & synced`,
      },
      {
        id: 'cold-archive' as const,
        step: '05',
        title: 'Hot-to-Cold Telemetry',
        shortTag: 'Cost Control',
        icon: <Database className="h-4 w-4" strokeWidth={1.75} />,
        threat: 'Pin-to-pin telemetry logs exhausting free-tier DB storage',
        control: `${summary?.telemetry_retention_days ?? 30}-day hot trace retention compacted nightly into permanent SQL rollups before non-destructive cold transfer to Firestore.`,
        signal: `${kpis?.telemetry_hot_events ?? 0} hot events · ${(kpis?.daily_summary_rows ?? 0) + (kpis?.monthly_summary_rows ?? 0)} compacted rollups`,
      },
    ],
    [kpis, summary?.telemetry_retention_days]
  );

  const activeGate =
    verificationGates.find((g) => g.id === selectedGate) ??
    verificationGates[0];

  const architecturePillars = [
    {
      title: 'Server-Authoritative Verification',
      detail:
        'UI gates guide staff quickly, while PostgreSQL RPCs validate coordinates, assigned campuses, working-day schedules, and selfie object paths.',
    },
    {
      title: 'Zero-Internet Cryptographic Vault',
      detail:
        'Check-Ins & Check-Outs captured offline receive device keystore signatures and monotonic clock stamps before automatic sync when signal returns.',
    },
    {
      title: 'Hot / Warm / Cold Storage Pipeline',
      detail:
        'Pin-to-pin telemetry compacts daily inside Supabase while older detailed traces transfer cleanly to Firestore cold storage.',
    },
    {
      title: 'Multi-Key AI Performance & Push Engine',
      detail:
        'Scheduled IST arrival/departure push reminders plus Monday morning Gemini summary emails with 24h key-pool cooldown fallback.',
    },
  ];

  // Daily chart SVG geometry
  const svgW = 560;
  const svgH = 200;
  const padL = 28;
  const padR = 12;
  const padT = 16;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  return (
    <div
      data-testid="public-analytics-page"
      className="safe-page-shell min-h-[100dvh] bg-[#F6F6F4] text-[#0F172A] antialiased"
    >
      {/* Top Control Chrome — automatically hidden in Screenshot Showcase Frame */}
      {!screenshotMode && (
        <header className="border-b border-[#E5E5E0] bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src="/logos/hsg-telangana-logo.png"
                alt="Hindustan Scouts & Guides Telangana Crest"
                className="h-8 w-8 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold tracking-tight text-[#0B2545] sm:text-sm">
                  Hindustan Scouts &amp; Guides, Telangana
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  Live Field Telemetry &amp; Engineering Showcase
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
                className="rounded-md border border-[#E5E5E0] bg-[#FBFBFA] px-2.5 py-1.5 font-mono text-xs font-medium text-[#0F172A] focus:border-[#0B2545] focus:bg-white focus:outline-none"
              />

              <button
                type="button"
                onClick={() => void loadAnalytics(selectedMonth)}
                disabled={loading}
                aria-label="Refresh public analytics"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-[#FBFBFA] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                type="button"
                data-testid="copy-linkedin-post-btn"
                onClick={() => void handleCopyLinkedInPost()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#0B2545] transition hover:border-slate-300 hover:bg-[#FBFBFA] active:scale-[0.98]"
              >
                {copiedPost ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803D]" />
                    <span>Copied Post</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-500" />
                    <span>Copy LinkedIn Post</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="toggle-screenshot-mode-btn"
                onClick={() => {
                  setDraftOpen(false);
                  setScreenshotMode(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-[#FBFBFA]"
                title="Switch to clean frameless view for LinkedIn screenshots"
              >
                <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                <span>Clean Frame</span>
              </button>

              <button
                type="button"
                data-testid="public-analytics-portal-btn"
                onClick={onNavigateHome}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0B2545] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#163663] active:scale-[0.98]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Portal</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Floating Exit Control when in Clean LinkedIn Screenshot Frame */}
      {screenshotMode && (
        <button
          type="button"
          data-testid="exit-screenshot-mode-btn"
          onClick={() => setScreenshotMode(false)}
          className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E0] bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-white"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Exit Clean Frame
        </button>
      )}

      <main
        className={`mx-auto max-w-6xl space-y-6 px-4 sm:px-8 ${
          screenshotMode ? 'py-8' : 'py-8 sm:py-10'
        }`}
      >
        {/* Expandable LinkedIn Post Copy Drawer */}
        {!screenshotMode && draftOpen && (
          <section
            data-testid="linkedin-post-draft-panel"
            className="rounded-xl border border-[#C6E7D1] bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEAEA] pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="h-4 w-4 text-[#15803D]" />
                <h2 className="text-xs font-semibold text-[#0F172A]">
                  LinkedIn Post Copy ({selectedMonth} Live Data)
                </h2>
                <div
                  role="tablist"
                  aria-label="LinkedIn post style"
                  className="ml-1 inline-flex rounded-md border border-[#E5E5E0] bg-[#FBFBFA] p-0.5"
                >
                  {(
                    [
                      { id: 'story', label: 'Builder Story' },
                      { id: 'engineering', label: 'Tech Breakdown' },
                      { id: 'short', label: 'Short Caption' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="tab"
                      aria-selected={postTone === option.id}
                      data-testid={`linkedin-tone-${option.id}`}
                      onClick={() => setPostTone(option.id)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                        postTone === option.id
                          ? 'bg-[#0B2545] text-white'
                          : 'text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyLinkedInPost()}
                  className="inline-flex items-center gap-1 rounded border border-[#E5E5E0] px-2.5 py-1 text-[11px] font-medium text-[#0B2545] hover:bg-[#FBFBFA]"
                >
                  <Copy className="h-3 w-3" />
                  {copiedPost ? 'Copied!' : 'Copy Again'}
                </button>
                <button
                  type="button"
                  onClick={() => setDraftOpen(false)}
                  className="rounded border border-[#E5E5E0] px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-[#FBFBFA]"
                >
                  Close
                </button>
              </div>
            </div>
            <pre className="mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#FBFBFA] p-3.5 font-sans text-xs leading-relaxed text-slate-700">
              {linkedInDraft}
            </pre>
          </section>
        )}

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
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="h-56 animate-pulse rounded-xl border border-[#E5E5E0] bg-white lg:col-span-7" />
              <div className="h-56 animate-pulse rounded-xl border border-[#E5E5E0] bg-white lg:col-span-5" />
            </div>
            <div className="h-64 animate-pulse rounded-xl border border-[#E5E5E0] bg-white" />
          </div>
        ) : (
          <>
            {/* BAND 1: Editorial Hero + Unified 2x2 Architectural Scoreboard */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7: Problem-to-Proof Narrative */}
              <div className="flex flex-col justify-between rounded-xl border border-[#E5E5E0] bg-white p-6 sm:p-8 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C6E7D1] bg-[#EDF7F0] px-2.5 py-1 text-[11px] font-medium text-[#15803D]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                      Live Production Telemetry
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E5E0] bg-[#FBFBFA] px-2.5 py-1 font-mono text-[11px] text-slate-600">
                      <Lock className="h-3 w-3 text-slate-500" />
                      Zero PII · {selectedMonth}
                    </span>
                  </div>

                  <h1 className="mt-4 text-2xl font-semibold tracking-[-0.03em] text-[#0F172A] sm:text-[34px] sm:leading-[1.12]">
                    Proof at the School Gate, Even Offline
                  </h1>

                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-600">
                    Morning roll calls used to live inside messy WhatsApp
                    groups. Phone clocks get changed. Old selfies get forwarded.
                    Signal drops outside town. Every check-in here locks to a
                    200m school fence, live face check, and offline proof queue.
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#EAEAEA] pt-4 text-xs text-slate-600 tabular-nums">
                  <span>
                    Cutoff:{' '}
                    <strong className="font-mono font-semibold text-[#0F172A]">
                      {formatHHMMTo12Hour(summary?.checkin_cutoff_ist ?? '09:30')} IST
                    </strong>
                  </span>
                  <span>
                    Perimeter:{' '}
                    <strong className="font-mono font-semibold text-[#0F172A]">
                      200m Server RPC
                    </strong>
                  </span>
                  <span>
                    Staff Pool:{' '}
                    <strong className="font-mono font-semibold text-[#0F172A]">
                      {kpis?.approved_staff ?? 0} verified
                    </strong>
                  </span>
                  <span>
                    Push Reachable:{' '}
                    <strong className="font-mono font-semibold text-[#0F172A]">
                      {kpis?.push_enabled_devices ?? 0} devices
                    </strong>
                  </span>
                </div>
              </div>

              {/* Right 5: Tight 2x2 Architectural Bento Scoreboard */}
              <div className="grid grid-cols-2 divide-x divide-y divide-[#E5E5E0] overflow-hidden rounded-xl border border-[#E5E5E0] bg-white lg:col-span-5">
                <div className="flex flex-col justify-between p-5 sm:p-6">
                  <span className="text-xs font-medium text-slate-500">
                    Active Campuses
                  </span>
                  <div className="mt-3">
                    <p
                      data-testid="public-kpi-campuses"
                      className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#0F172A]"
                    >
                      {kpis?.active_schools ?? 0}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      Across {kpis?.districts_covered ?? 0} district(s)
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between p-5 sm:p-6">
                  <span className="text-xs font-medium text-slate-500">
                    Shift Completion
                  </span>
                  <div className="mt-3">
                    <p
                      data-testid="public-kpi-shift-completion"
                      className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#0B2545]"
                    >
                      {kpis && kpis.total_checkins > 0
                        ? `${kpis.shift_completion_rate_pct}%`
                        : '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {kpis?.completed_shifts ?? 0} / {kpis?.total_checkins ?? 0}{' '}
                      check-ins
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between p-5 sm:p-6">
                  <span className="text-xs font-medium text-slate-500">
                    Geofence Precision
                  </span>
                  <div className="mt-3">
                    <p
                      data-testid="public-kpi-geofence"
                      className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#15803D]"
                    >
                      {kpis &&
                      kpis.inside_geofence_punches +
                        kpis.outside_exception_punches >
                        0
                        ? `${kpis.geofence_compliance_pct}%`
                        : '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {kpis?.median_gps_accuracy_m !== null &&
                      kpis?.median_gps_accuracy_m !== undefined
                        ? `GPS p50 ±${kpis.median_gps_accuracy_m}m`
                        : 'Median GPS lock'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between p-5 sm:p-6">
                  <span className="text-xs font-medium text-slate-500">
                    Signals Captured
                  </span>
                  <div className="mt-3">
                    <p
                      data-testid="public-kpi-signals"
                      className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#0F172A]"
                    >
                      {totalLifecycleEvents}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {kpis?.offline_sealed_punches ?? 0} offline ·{' '}
                      {kpis?.ai_liveness_verified ?? 0} AI passed
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* BAND 2: Interactive 5-Gate Verification Pipeline */}
            <section
              data-testid="interactive-verification-pipeline"
              className="rounded-xl border border-[#E5E5E0] bg-white p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    5-Layer Verification Pipeline
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Click any gate to inspect the security guarantee and live telemetry
                    metric
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded border border-[#E5E5E0] bg-[#FBFBFA] px-2.5 py-1 font-mono text-[11px] text-slate-600">
                  <Cpu className="h-3 w-3 text-[#0B2545]" />
                  End-to-End Trust Chain
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                {verificationGates.map((gate) => {
                  const active = gate.id === activeGate.id;
                  return (
                    <button
                      key={gate.id}
                      type="button"
                      data-testid={`pipeline-gate-${gate.id}`}
                      onClick={() => setSelectedGate(gate.id)}
                      className={`group flex flex-col justify-between rounded-lg border p-3.5 text-left transition ${
                        active
                          ? 'border-[#0B2545] bg-[#0B2545] text-white'
                          : 'border-[#E5E5E0] bg-[#FBFBFA] text-[#0F172A] hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            active ? 'text-amber-300' : 'text-slate-400'
                          }`}
                        >
                          {gate.step}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            active
                              ? 'bg-white/15 text-white'
                              : 'border border-[#E5E5E0] bg-white text-slate-600'
                          }`}
                        >
                          {gate.shortTag}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <span
                          className={
                            active ? 'text-white' : 'text-[#0B2545]'
                          }
                        >
                          {gate.icon}
                        </span>
                        <span className="text-xs font-semibold leading-snug">
                          {gate.title}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Gate Deep-Dive Panel */}
              <div
                data-testid="pipeline-gate-detail"
                className="mt-3 grid grid-cols-1 gap-4 rounded-lg border border-[#E5E5E0] bg-[#FBFBFA] p-4 sm:grid-cols-12"
              >
                <div className="sm:col-span-4">
                  <span className="text-[11px] font-medium text-slate-500">
                    Threat Eliminated
                  </span>
                  <p className="mt-1 text-xs font-semibold text-[#0F172A]">
                    {activeGate.threat}
                  </p>
                </div>
                <div className="sm:col-span-5">
                  <span className="text-[11px] font-medium text-slate-500">
                    Architecture Mechanism
                  </span>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {activeGate.control}
                  </p>
                </div>
                <div className="flex flex-col justify-center rounded-md border border-[#E5E5E0] bg-white px-3.5 py-2.5 sm:col-span-3">
                  <span className="text-[10px] font-medium text-slate-500">
                    Measured Signal ({selectedMonth})
                  </span>
                  <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#0B2545]">
                    {activeGate.signal}
                  </p>
                </div>
              </div>
            </section>

            {/* BAND 3: Custom SVG Daily Flow Graph + IST Cadence / Precision Bento */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7: Interactive SVG Daily Verification Pulse */}
              <div className="flex flex-col justify-between rounded-xl border border-[#E5E5E0] bg-white p-6 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[#0F172A]">
                        Daily Attendance &amp; Verification Pulse
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Total check-ins vs completed shift verifications across{' '}
                        {kpis?.working_days_elapsed ?? 0} working day(s)
                      </p>
                    </div>

                    {activeDayDetail ? (
                      <div
                        data-testid="daily-pulse-readout"
                        className="rounded-md border border-[#E5E5E0] bg-[#FBFBFA] px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums"
                      >
                        <span className="font-semibold text-[#0F172A]">
                          {activeDayDetail.date}
                        </span>
                        <span className="ml-2 text-slate-500">
                          {activeDayDetail.completed_shifts}/
                          {activeDayDetail.checkins} verified
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-sm bg-[#0B2545]" />
                          Completed
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-sm bg-[#D97706]" />
                          Pending Out
                        </span>
                      </div>
                    )}
                  </div>

                  {dailyPulse.length === 0 ? (
                    <div className="mt-6 flex h-44 items-center justify-center rounded-lg border border-dashed border-[#E5E5E0] bg-[#FBFBFA] text-xs text-slate-500">
                      No daily check-in records in {selectedMonth} yet.
                    </div>
                  ) : (
                    <div className="mt-5 overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${svgW} ${svgH}`}
                        role="img"
                        aria-label="Daily verified check-ins and completed shifts"
                        className="h-48 w-full min-w-[420px]"
                      >
                        {/* Horizontal hairline reference gridlines */}
                        {[0, 0.5, 1].map((ratio) => {
                          const y = padT + plotH * (1 - ratio);
                          const val = Math.round(maxDailyCheckins * ratio);
                          return (
                            <g key={ratio}>
                              <line
                                x1={padL}
                                x2={svgW - padR}
                                y1={y}
                                y2={y}
                                stroke="#E5E5E0"
                                strokeDasharray={ratio === 0 ? undefined : '3 3'}
                                strokeWidth={1}
                              />
                              <text
                                x={padL - 6}
                                y={y + 3}
                                textAnchor="end"
                                className="fill-slate-400 font-mono text-[10px]"
                              >
                                {val}
                              </text>
                            </g>
                          );
                        })}

                        {dailyPulse.map((day, idx) => {
                          const slotW = plotW / dailyPulse.length;
                          const barW = Math.max(
                            12,
                            Math.min(26, slotW * 0.52)
                          );
                          const cx = padL + idx * slotW + slotW / 2;
                          const totalH =
                            (day.checkins / maxDailyCheckins) * plotH;
                          const compH =
                            (day.completed_shifts / maxDailyCheckins) * plotH;
                          const pendingH = Math.max(0, totalH - compH);
                          const isHovered =
                            activeDayDetail?.date === day.date;

                          return (
                            <g
                              key={day.date}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredDayIndex(idx)}
                              onFocus={() => setHoveredDayIndex(idx)}
                            >
                              {isHovered && (
                                <rect
                                  x={cx - slotW * 0.42}
                                  y={padT - 4}
                                  width={slotW * 0.84}
                                  height={plotH + 8}
                                  rx={4}
                                  fill="#F4F4F0"
                                />
                              )}

                              {/* Pending Check-Out top segment */}
                              {pendingH > 0 && (
                                <rect
                                  x={cx - barW / 2}
                                  y={padT + plotH - totalH}
                                  width={barW}
                                  height={pendingH}
                                  rx={3}
                                  fill="#F59E0B"
                                />
                              )}

                              {/* Completed Shift primary segment */}
                              {compH > 0 && (
                                <rect
                                  x={cx - barW / 2}
                                  y={padT + plotH - compH}
                                  width={barW}
                                  height={compH}
                                  rx={3}
                                  fill="#0B2545"
                                />
                              )}

                              <text
                                x={cx}
                                y={svgH - 8}
                                textAnchor="middle"
                                className={`font-mono text-[10px] ${
                                  isHovered
                                    ? 'fill-[#0F172A] font-semibold'
                                    : 'fill-slate-400'
                                }`}
                              >
                                {day.date.slice(5)}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-4 divide-x divide-[#E5E5E0] rounded-lg border border-[#E5E5E0] bg-[#FBFBFA] py-2.5 text-center text-xs">
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      Work Days
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                      {kpis?.working_days_elapsed ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      Full Day
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                      {kpis?.full_day_shifts ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      Half Day
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                      {kpis?.half_day_shifts ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-500">
                      DOC Closed
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0B2545]">
                      {kpis?.approved_doc_count ?? 0}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right 5: IST Arrival/Departure Rhythm & Precision Meters */}
              <div className="flex flex-col justify-between rounded-xl border border-[#E5E5E0] bg-white p-6 lg:col-span-5">
                <div>
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-[#0F172A]">
                        Integrity Ratios &amp; IST Cadence
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Verification Funnel &amp; Morning/Evening Timing
                      </p>
                    </div>
                    <CheckCircle2
                      className="h-4 w-4 text-[#15803D]"
                      strokeWidth={1.75}
                    />
                  </div>

                  <div className="mt-5 space-y-4 text-xs">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-medium text-slate-700">
                          On-time arrival (&le;{' '}
                          {formatHHMMTo12Hour(
                            summary?.checkin_cutoff_ist ?? '09:30'
                          )}
                          )
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                          {kpis && kpis.total_checkins > 0
                            ? `${kpis.on_time_rate_pct}%`
                            : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEA]">
                        <div
                          className="h-full bg-[#15803D]"
                          style={{
                            width: `${Math.min(
                              100,
                              kpis?.on_time_rate_pct ?? 0
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-medium text-slate-700">
                          Camera live selfie completion
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                          {kpis && kpis.camera_opens_month > 0
                            ? `${kpis.camera_completion_rate_pct}%`
                            : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEA]">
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
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="font-medium text-slate-700">
                          Session lifecycle exit capture
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                          {kpis &&
                          kpis.app_opens_month + kpis.app_resumes_month > 0
                            ? `${kpis.exit_capture_rate_pct}%`
                            : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFEA]">
                        <div
                          className="h-full bg-[#57534E]"
                          style={{
                            width: `${Math.min(
                              100,
                              kpis?.exit_capture_rate_pct ?? 0
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* IST Hourly Bar Histogram (7a - 7p) */}
                <div className="mt-6 rounded-lg border border-[#E5E5E0] bg-[#FBFBFA] p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-medium text-slate-700">
                      IST Punch Window (7a – 7p)
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-sm bg-[#0B2545]" />
                        In
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-sm bg-[#D97706]" />
                        Out
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-end gap-1.5">
                    {(hourlyCadence.length > 0
                      ? hourlyCadence
                      : Array.from({ length: 13 }, (_, i) => ({
                          hour_ist: i + 7,
                          checkins: 0,
                          checkouts: 0,
                        }))
                    ).map((slot) => {
                      const inH =
                        slot.checkins > 0
                          ? Math.max(
                              6,
                              Math.round((slot.checkins / maxHourlyVal) * 44)
                            )
                          : 2;
                      const outH =
                        slot.checkouts > 0
                          ? Math.max(
                              6,
                              Math.round((slot.checkouts / maxHourlyVal) * 44)
                            )
                          : 2;
                      return (
                        <div
                          key={slot.hour_ist}
                          className="flex flex-1 flex-col items-center gap-1"
                          title={`${formatHourShort(slot.hour_ist)}: ${slot.checkins} check-ins / ${slot.checkouts} check-outs`}
                        >
                          <div className="flex h-12 items-end gap-0.5">
                            <div
                              className="w-1.5 rounded-t bg-[#0B2545]"
                              style={{ height: `${inH}px` }}
                            />
                            <div
                              className="w-1.5 rounded-t bg-[#D97706]"
                              style={{ height: `${outH}px` }}
                            />
                          </div>
                          <span className="font-mono text-[9px] text-slate-400">
                            {slot.hour_ist % 3 === 1
                              ? formatHourShort(slot.hour_ist)
                              : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* BAND 4: Regional District Footprint + Engineering Decisions Ledger */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white lg:col-span-6">
                <div className="flex items-center justify-between border-b border-[#E5E5E0] px-6 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#0F172A]">
                      Regional District Footprint
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Aggregated regional counts only — zero individual locations
                    </p>
                  </div>
                  <Navigation
                    className="h-4 w-4 text-slate-400"
                    strokeWidth={1.75}
                  />
                </div>

                {districtRows.length === 0 ? (
                  <p className="px-6 py-12 text-center text-xs text-slate-500">
                    No active campus district summaries recorded for{' '}
                    {selectedMonth}.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-[#EAEAEA] text-left text-xs">
                      <thead className="bg-[#FBFBFA] text-[11px] font-medium text-slate-500">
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
                            className="transition hover:bg-[#FBFBFA]"
                          >
                            <td className="px-6 py-3 font-medium text-[#0F172A]">
                              {d.district}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600">
                              {d.campuses}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-[#0F172A]">
                              {d.total_punches}
                            </td>
                            <td className="px-6 py-3 text-right font-mono tabular-nums text-[#15803D]">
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
              </div>

              <div className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white lg:col-span-6">
                <div className="flex items-center justify-between border-b border-[#E5E5E0] px-6 py-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#0F172A]">
                      Engineering Architecture &amp; Trade-Offs
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      How correctness, offline speed, and DB costs are balanced
                    </p>
                  </div>
                  <ShieldCheck
                    className="h-4 w-4 text-[#0B2545]"
                    strokeWidth={1.75}
                  />
                </div>

                <dl className="divide-y divide-[#EAEAEA]">
                  {architecturePillars.map((pillar) => (
                    <div key={pillar.title} className="px-6 py-3.5">
                      <dt className="text-xs font-semibold text-[#0F172A]">
                        {pillar.title}
                      </dt>
                      <dd className="mt-1 text-xs leading-relaxed text-slate-600">
                        {pillar.detail}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
          </>
        )}

        {/* Crisp Footer — hidden cleanly in Screenshot Showcase Mode */}
        {!screenshotMode && (
          <footer className="flex flex-col justify-between gap-3 border-t border-[#E5E5E0] pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
            <p>
              Statewide totals only. Names, emails, HSG IDs, exact GPS
              coordinates, and selfies never leave the private admin vault.
            </p>
            <nav
              aria-label="Analytics footer links"
              className="flex shrink-0 items-center gap-4 font-medium text-[#0F172A]"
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

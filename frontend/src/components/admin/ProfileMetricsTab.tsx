import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Database,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Users,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CheatAlert,
  DailyTelemetrySummary,
  Employee,
  EmployeeMetricsSummary,
  FirebaseArchiveResult,
  FirebaseStatus,
  Holiday,
  LeaveRequest,
  MonthlyEmployeeSummary,
  PushCoverageSummary,
  School,
  TelemetryEvent,
  TelemetryRollupResult,
  WorkingDayOverride,
  WorkingDaysMode,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import {
  formatIstDateTime,
  getIstDateString,
  isAttendanceCompleted,
} from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';
import { AdminOperationsAnalytics } from './AdminOperationsAnalytics';

export const ALL_EMPLOYEES_METRICS_ID = '__ALL__';

export interface ProfileMetricsTabProps {
  employees: Employee[];
  records: AttendanceRecord[];
  schools: School[];
  telemetryEvents: TelemetryEvent[];
  alerts: CheatAlert[];
  dailyTelemetrySummaries?: DailyTelemetrySummary[];
  monthlyEmployeeSummaries?: MonthlyEmployeeSummary[];
  holidays?: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  pushCoverage?: PushCoverageSummary | null;
  checkinCutoffIst?: string;
  workingDaysMode?: WorkingDaysMode;
  onOpenPublicAnalytics?: () => void;
  telemetryRetentionDays?: 15 | 30;
  onRunTelemetryRollup?: () => Promise<TelemetryRollupResult | void>;
  firebaseStatus?: FirebaseStatus | null;
  onArchiveToFirebase?: () => Promise<FirebaseArchiveResult | void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

export const ProfileMetricsTab: React.FC<ProfileMetricsTabProps> = ({
  employees,
  records,
  schools,
  telemetryEvents,
  alerts,
  dailyTelemetrySummaries = [],
  monthlyEmployeeSummaries = [],
  holidays = [],
  workingDayOverrides = [],
  leaveRequests = [],
  pushCoverage = null,
  checkinCutoffIst = '09:30',
  workingDaysMode = 'mon_sat',
  onOpenPublicAnalytics,
  telemetryRetentionDays = 30,
  onRunTelemetryRollup,
  firebaseStatus = null,
  onArchiveToFirebase,
  onRefresh,
  loading = false,
}) => {
  const todayIst = getIstDateString();
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    employees.length > 0 ? ALL_EMPLOYEES_METRICS_ID : ''
  );
  const [scopeMode, setScopeMode] = useState<'month' | 'date'>('month');
  const [selectedMonth, setSelectedMonth] = useState(todayIst.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(todayIst);
  const [rollingUp, setRollingUp] = useState(false);
  const [archivingFirebase, setArchivingFirebase] = useState(false);
  const [rollupNotice, setRollupNotice] = useState<string | null>(null);
  const [rollupError, setRollupError] = useState<string | null>(null);
  const [archivedEventsByScope, setArchivedEventsByScope] = useState<
    Record<string, TelemetryEvent[]>
  >({});
  const [loadingArchived, setLoadingArchived] = useState(false);

  useEffect(() => {
    if (employees.length === 0) return;
    if (!selectedEmployeeId) {
      setSelectedEmployeeId(ALL_EMPLOYEES_METRICS_ID);
    } else if (
      selectedEmployeeId !== ALL_EMPLOYEES_METRICS_ID &&
      !employees.some((e) => e.id === selectedEmployeeId)
    ) {
      setSelectedEmployeeId(ALL_EMPLOYEES_METRICS_ID);
    }
  }, [employees, selectedEmployeeId]);

  const isAllEmployees = selectedEmployeeId === ALL_EMPLOYEES_METRICS_ID;

  const selectedEmployee = useMemo(
    () =>
      isAllEmployees
        ? null
        : employees.find((e) => e.id === selectedEmployeeId) ?? null,
    [employees, isAllEmployees, selectedEmployeeId]
  );

  const schoolsById = useMemo(
    () => Object.fromEntries(schools.map((s) => [s.id, s])),
    [schools]
  );

  const scopeValue = scopeMode === 'month' ? selectedMonth : selectedDate;
  const archiveFetchKey = `${scopeMode}:${scopeValue}`;

  useEffect(() => {
    if (!firebaseStatus?.firestoreReady) {
      return;
    }
    if (archivedEventsByScope[archiveFetchKey]) {
      return;
    }
    let cancelled = false;
    setLoadingArchived(true);
    void dataClient
      .listArchivedTelemetryEvents(
        scopeMode === 'month'
          ? { monthPrefix: selectedMonth, limit: 2000 }
          : { eventDate: selectedDate, limit: 2000 }
      )
      .then((rows) => {
        if (cancelled) return;
        setArchivedEventsByScope((prev) => ({
          ...prev,
          [archiveFetchKey]: rows,
        }));
        setLoadingArchived(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadingArchived(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    firebaseStatus?.firestoreReady,
    archiveFetchKey,
    scopeMode,
    selectedMonth,
    selectedDate,
    archivedEventsByScope,
  ]);

  const mergedTelemetryEvents = useMemo(() => {
    const archivedRows = archivedEventsByScope[archiveFetchKey] ?? [];
    if (archivedRows.length === 0) {
      return telemetryEvents;
    }
    const byId = new Map<string, TelemetryEvent>();
    telemetryEvents.forEach((ev) => byId.set(ev.id, ev));
    archivedRows.forEach((ev) => {
      if (!byId.has(ev.id)) {
        byId.set(ev.id, { ...ev, source: 'firebase_archive' });
      }
    });
    return Array.from(byId.values());
  }, [telemetryEvents, archivedEventsByScope, archiveFetchKey]);

  const computeMetricsForEmployee = useMemo(() => {
    const matchesScope = (dateStr: string) =>
      scopeMode === 'month'
        ? dateStr.startsWith(selectedMonth)
        : dateStr === selectedDate;

    return (emp: Employee): EmployeeMetricsSummary => {
      const empEmail = emp.email.toLowerCase();
      const empEvents = mergedTelemetryEvents.filter(
        (ev) =>
          (ev.employee_id === emp.id || ev.email.toLowerCase() === empEmail) &&
          matchesScope(ev.event_date)
      );
      const empDailySummaries = dailyTelemetrySummaries.filter(
        (ds) =>
          (ds.employee_id === emp.id || ds.email.toLowerCase() === empEmail) &&
          matchesScope(ds.summary_date)
      );
      const empRecords = records.filter(
        (r) => r.employee_id === emp.id && matchesScope(r.attendance_date)
      );
      const empAlerts = alerts.filter((a) => {
        const sameEmp =
          a.employee_id === emp.id || a.email.toLowerCase() === empEmail;
        if (!sameEmp) return false;
        return matchesScope(getIstDateString(new Date(a.created_at)));
      });

      const rawByDate = new Map<
        string,
        {
          opens: number;
          closesAndBg: number;
          resumes: number;
          camOpen: number;
          camCancel: number;
          photoCaptures: number;
          gps: number;
          blocks: number;
          actionBlocks: number;
          mockSus: number;
        }
      >();
      empEvents.forEach((ev) => {
        const bucket = rawByDate.get(ev.event_date) ?? {
          opens: 0,
          closesAndBg: 0,
          resumes: 0,
          camOpen: 0,
          camCancel: 0,
          photoCaptures: 0,
          gps: 0,
          blocks: 0,
          actionBlocks: 0,
          mockSus: 0,
        };
        if (ev.event_type === 'app_open') bucket.opens += 1;
        else if (
          ev.event_type === 'app_close' ||
          ev.event_type === 'app_background'
        ) {
          bucket.closesAndBg += 1;
        } else if (ev.event_type === 'app_resume') bucket.resumes += 1;
        else if (ev.event_type === 'camera_open') bucket.camOpen += 1;
        else if (ev.event_type === 'camera_cancel') bucket.camCancel += 1;
        else if (ev.event_type === 'photo_capture') bucket.photoCaptures += 1;
        else if (ev.event_type === 'gps_acquire') bucket.gps += 1;
        else if (ev.event_type === 'geofence_blocked') {
          bucket.blocks += 1;
          const trig = String(ev.metadata?.trigger ?? '');
          if (
            trig === 'manual_gps_refresh' ||
            trig === 'server_submit_blocked'
          ) {
            bucket.actionBlocks += 1;
          }
        } else if (
          ev.event_type === 'mock_gps_detected' ||
          ev.event_type === 'security_override_attempt'
        ) {
          bucket.mockSus += 1;
        }
        rawByDate.set(ev.event_date, bucket);
      });

      const summaryByDate = new Map(
        empDailySummaries.map((ds) => [ds.summary_date, ds])
      );
      const mergedDates = new Set([
        ...rawByDate.keys(),
        ...summaryByDate.keys(),
      ]);

      let appOpens = 0;
      let appResumes = 0;
      let appClosesAndBackgrounds = 0;
      let cameraOpens = 0;
      let cameraCancels = 0;
      let photoCaptures = 0;
      let gpsAcquisitions = 0;
      let geofenceBlocks = 0;
      let actionGeofenceBlocks = 0;
      let mockEventsTotal = 0;

      if (mergedDates.size > 0) {
        mergedDates.forEach((d) => {
          const raw = rawByDate.get(d);
          const ds = summaryByDate.get(d);
          appOpens += Math.max(ds?.app_opens ?? 0, raw?.opens ?? 0);
          appResumes += Math.max(ds?.app_resumes ?? 0, raw?.resumes ?? 0);
          appClosesAndBackgrounds += Math.max(
            (ds?.app_closes ?? 0) + (ds?.app_backgrounds ?? 0),
            raw?.closesAndBg ?? 0
          );
          cameraOpens += Math.max(ds?.camera_opens ?? 0, raw?.camOpen ?? 0);
          cameraCancels += Math.max(ds?.camera_cancels ?? 0, raw?.camCancel ?? 0);
          photoCaptures += Math.max(
            ds?.photo_captures ?? 0,
            raw?.photoCaptures ?? 0
          );
          gpsAcquisitions += Math.max(ds?.gps_acquisitions ?? 0, raw?.gps ?? 0);
          geofenceBlocks += Math.max(ds?.geofence_blocks ?? 0, raw?.blocks ?? 0);
          actionGeofenceBlocks += raw?.actionBlocks ?? 0;
          mockEventsTotal += Math.max(
            (ds?.mock_gps_triggers ?? 0) +
              (ds?.security_override_attempts ?? 0),
            raw?.mockSus ?? 0
          );
        });
      } else if (scopeMode === 'month') {
        const mSnap = monthlyEmployeeSummaries.find(
          (m) => m.employee_id === emp.id && m.summary_month === selectedMonth
        );
        if (mSnap) {
          appOpens = mSnap.app_opens;
          appClosesAndBackgrounds = mSnap.app_closes;
          cameraOpens = mSnap.camera_opens;
          cameraCancels = mSnap.camera_cancels;
          gpsAcquisitions = mSnap.gps_acquisitions;
          geofenceBlocks = mSnap.geofence_blocks;
          mockEventsTotal = mSnap.mock_gps_triggers;
        }
      }

      const securityAlertsCount = empAlerts.filter(
        (a) =>
          a.alert_type === 'mock_gps_detected' ||
          a.alert_type === 'security_override_attempt' ||
          a.alert_type === 'impossible_travel'
      ).length;
      const mockOrSuspiciousTriggers = Math.max(
        mockEventsTotal,
        securityAlertsCount
      );

      const completedShifts = empRecords.filter((r) =>
        isAttendanceCompleted(r)
      ).length;

      const totalEntries = appOpens + appResumes;
      const exitCapturePct =
        totalEntries > 0
          ? Math.min(
              100,
              Math.round((appClosesAndBackgrounds / totalEntries) * 1000) / 10
            )
          : null;
      const cameraCompletionPct =
        cameraOpens > 0
          ? Math.min(
              100,
              Math.round(
                (Math.max(photoCaptures, cameraOpens - cameraCancels) /
                  cameraOpens) *
                  1000
              ) / 10
            )
          : null;

      return {
        employeeId: emp.id,
        dateOrMonth: scopeValue,
        appOpens,
        appResumes,
        appClosesAndBackgrounds,
        cameraOpens,
        cameraCancels,
        photoCaptures,
        gpsAcquisitions,
        geofenceBlocks,
        actionGeofenceBlocks,
        mockOrSuspiciousTriggers,
        completedShifts,
        exitCapturePct,
        cameraCompletionPct,
        events: empEvents,
        alerts: empAlerts,
      };
    };
  }, [
    scopeMode,
    selectedMonth,
    selectedDate,
    scopeValue,
    mergedTelemetryEvents,
    dailyTelemetrySummaries,
    monthlyEmployeeSummaries,
    records,
    alerts,
  ]);

  const perEmployeeMetrics = useMemo(
    () =>
      employees.map((emp) => ({
        employee: emp,
        metrics: computeMetricsForEmployee(emp),
      })),
    [employees, computeMetricsForEmployee]
  );

  const summary: EmployeeMetricsSummary = useMemo(() => {
    if (!isAllEmployees && selectedEmployee) {
      return computeMetricsForEmployee(selectedEmployee);
    }

    const matchesScope = (dateStr: string) =>
      scopeMode === 'month'
        ? dateStr.startsWith(selectedMonth)
        : dateStr === selectedDate;

    const allScopeEvents = mergedTelemetryEvents.filter((ev) =>
      matchesScope(ev.event_date)
    );
    const allScopeAlerts = alerts.filter((a) =>
      matchesScope(getIstDateString(new Date(a.created_at)))
    );

    if (perEmployeeMetrics.length === 0) {
      return {
        employeeId: ALL_EMPLOYEES_METRICS_ID,
        dateOrMonth: scopeValue,
        appOpens: 0,
        appResumes: 0,
        appClosesAndBackgrounds: 0,
        cameraOpens: 0,
        cameraCancels: 0,
        photoCaptures: 0,
        gpsAcquisitions: 0,
        geofenceBlocks: 0,
        actionGeofenceBlocks: 0,
        mockOrSuspiciousTriggers: allScopeAlerts.length,
        completedShifts: 0,
        exitCapturePct: null,
        cameraCompletionPct: null,
        events: allScopeEvents,
        alerts: allScopeAlerts,
      };
    }

    const combined = perEmployeeMetrics.reduce<EmployeeMetricsSummary>(
      (acc, item) => ({
        ...acc,
        appOpens: acc.appOpens + item.metrics.appOpens,
        appResumes: (acc.appResumes ?? 0) + (item.metrics.appResumes ?? 0),
        appClosesAndBackgrounds:
          acc.appClosesAndBackgrounds + item.metrics.appClosesAndBackgrounds,
        cameraOpens: acc.cameraOpens + item.metrics.cameraOpens,
        cameraCancels: acc.cameraCancels + item.metrics.cameraCancels,
        photoCaptures:
          (acc.photoCaptures ?? 0) + (item.metrics.photoCaptures ?? 0),
        gpsAcquisitions: acc.gpsAcquisitions + item.metrics.gpsAcquisitions,
        geofenceBlocks: acc.geofenceBlocks + item.metrics.geofenceBlocks,
        actionGeofenceBlocks:
          (acc.actionGeofenceBlocks ?? 0) +
          (item.metrics.actionGeofenceBlocks ?? 0),
        mockOrSuspiciousTriggers:
          acc.mockOrSuspiciousTriggers +
          item.metrics.mockOrSuspiciousTriggers,
        completedShifts: acc.completedShifts + item.metrics.completedShifts,
      }),
      {
        employeeId: ALL_EMPLOYEES_METRICS_ID,
        dateOrMonth: scopeValue,
        appOpens: 0,
        appResumes: 0,
        appClosesAndBackgrounds: 0,
        cameraOpens: 0,
        cameraCancels: 0,
        photoCaptures: 0,
        gpsAcquisitions: 0,
        geofenceBlocks: 0,
        actionGeofenceBlocks: 0,
        mockOrSuspiciousTriggers: 0,
        completedShifts: 0,
        events: allScopeEvents,
        alerts: allScopeAlerts,
      }
    );

    const totalEntries = combined.appOpens + (combined.appResumes ?? 0);
    combined.exitCapturePct =
      totalEntries > 0
        ? Math.min(
            100,
            Math.round((combined.appClosesAndBackgrounds / totalEntries) * 1000) /
              10
          )
        : null;
    combined.cameraCompletionPct =
      combined.cameraOpens > 0
        ? Math.min(
            100,
            Math.round(
              (Math.max(
                combined.photoCaptures ?? 0,
                combined.cameraOpens - combined.cameraCancels
              ) /
                combined.cameraOpens) *
                1000
            ) / 10
          )
        : null;
    return combined;
  }, [
    isAllEmployees,
    selectedEmployee,
    computeMetricsForEmployee,
    perEmployeeMetrics,
    mergedTelemetryEvents,
    alerts,
    scopeMode,
    selectedMonth,
    selectedDate,
    scopeValue,
  ]);

  const dailyActivityBars = useMemo(() => {
    const matchesScope = (dateStr: string) =>
      scopeMode === 'month'
        ? dateStr.startsWith(selectedMonth)
        : dateStr === selectedDate;

    const rawByDate = new Map<string, { opens: number; closes: number }>();
    summary.events.forEach((ev) => {
      const entry = rawByDate.get(ev.event_date) ?? { opens: 0, closes: 0 };
      if (ev.event_type === 'app_open' || ev.event_type === 'app_resume') {
        entry.opens += 1;
      } else if (
        ev.event_type === 'app_close' ||
        ev.event_type === 'app_background'
      ) {
        entry.closes += 1;
      }
      rawByDate.set(ev.event_date, entry);
    });

    const summaryByDate = new Map<string, { opens: number; closes: number }>();
    dailyTelemetrySummaries.forEach((ds) => {
      const sameEmp =
        isAllEmployees ||
        ds.employee_id === selectedEmployeeId ||
        (selectedEmployee &&
          ds.email.toLowerCase() === selectedEmployee.email.toLowerCase());
      if (!sameEmp || !matchesScope(ds.summary_date)) return;
      const existing = summaryByDate.get(ds.summary_date) ?? {
        opens: 0,
        closes: 0,
      };
      summaryByDate.set(ds.summary_date, {
        opens: existing.opens + ds.app_opens + ds.app_resumes,
        closes: existing.closes + ds.app_closes + ds.app_backgrounds,
      });
    });

    const allDates = new Set([...rawByDate.keys(), ...summaryByDate.keys()]);
    const list = Array.from(allDates)
      .map((date) => {
        const r = rawByDate.get(date);
        const s = summaryByDate.get(date);
        return {
          date,
          opens: Math.max(s?.opens ?? 0, r?.opens ?? 0),
          closes: Math.max(s?.closes ?? 0, r?.closes ?? 0),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
    const maxVal = Math.max(
      1,
      ...list.map((d) => Math.max(d.opens, d.closes))
    );
    return { list, maxVal };
  }, [
    summary.events,
    dailyTelemetrySummaries,
    isAllEmployees,
    selectedEmployeeId,
    selectedEmployee,
    scopeMode,
    selectedMonth,
    selectedDate,
  ]);

  const handleRunRollupClick = async () => {
    if (!onRunTelemetryRollup || rollingUp) return;
    setRollingUp(true);
    setRollupNotice(null);
    setRollupError(null);
    try {
      const res = await onRunTelemetryRollup();
      if (res && typeof res === 'object' && 'daily_rows_upserted' in res) {
        const moved = res.transferred_to_firebase_rows ?? 0;
        const moveText =
          moved > 0
            ? `Transferred ${moved} older trace(s) safely to Firebase Firestore`
            : res.transfer_skipped_reason
              ? 'Hot traces kept safely in Supabase until Firebase Firestore is enabled'
              : 'All older traces already in sync';
        setRollupNotice(
          `Supabase summaries updated (${res.daily_rows_upserted} daily, ${res.monthly_rows_upserted} monthly rows) · ${moveText}.`
        );
      } else {
        setRollupNotice('Daily & monthly telemetry summaries refreshed in Supabase.');
      }
    } catch (err) {
      setRollupError(
        err instanceof Error
          ? err.message
          : 'Failed to refresh daily telemetry summary.'
      );
    } finally {
      setRollingUp(false);
    }
  };

  const handleArchiveFirebaseClick = async () => {
    if (!onArchiveToFirebase || archivingFirebase) return;
    setArchivingFirebase(true);
    setRollupNotice(null);
    setRollupError(null);
    try {
      const res = await onArchiveToFirebase();
      if (res && typeof res === 'object') {
        if (res.skipped) {
          setRollupNotice(
            res.reason ??
              'Firebase Firestore is not configured or enabled yet (check backend FIREBASE_* env vars and enable Cloud Firestore API).'
          );
        } else {
          setArchivedEventsByScope({});
          setRollupNotice(
            `Transferred ${res.archived.telemetry_events} older detailed trace(s) to Firebase Firestore; summaries remain permanently in Supabase.`
          );
        }
      }
    } catch (err) {
      setRollupError(
        err instanceof Error ? err.message : 'Firebase trace transfer failed.'
      );
    } finally {
      setArchivingFirebase(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            Staff Profile Telemetry &amp; Audit Metrics
          </h2>
          <p className="text-sm text-slate-600">
            App open/close lifecycle, camera cancels, GPS acquisitions, upload
            timestamps, and anti-cheat alerts per employee
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-semibold text-slate-600">
            <Database className="h-3.5 w-3.5 text-hsg-navy" />
            {telemetryRetentionDays}d Supabase hot · Firebase Archive
          </span>

          {onRunTelemetryRollup && (
            <button
              type="button"
              data-testid="refresh-daily-summary-btn"
              onClick={() => void handleRunRollupClick()}
              disabled={loading || rollingUp}
              className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
            >
              <Database
                className={`h-3.5 w-3.5 ${rollingUp ? 'animate-pulse' : ''}`}
              />
              {rollingUp ? 'Syncing...' : 'Refresh Daily Summary'}
            </button>
          )}

          {onArchiveToFirebase && (
            <button
              type="button"
              data-testid="metrics-archive-firebase-btn"
              onClick={() => void handleArchiveFirebaseClick()}
              disabled={loading || archivingFirebase}
              title={
                firebaseStatus?.firestoreReady
                  ? 'Transfer older detailed traces to Firebase Firestore while keeping summaries in Supabase'
                  : firebaseStatus?.reason ??
                    'Enable Cloud Firestore API on Firebase project to transfer traces'
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-hsg-navy hover:bg-slate-50 disabled:opacity-60"
            >
              <Database className="h-3.5 w-3.5" />
              {archivingFirebase
                ? 'Transferring...'
                : firebaseStatus?.firestoreReady
                  ? 'Transfer Traces to Firebase'
                  : firebaseStatus?.configured
                    ? 'Firestore Setup Needed'
                    : 'Firebase: Not Configured'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setArchivedEventsByScope({});
              void onRefresh();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Telemetry
          </button>
        </div>
      </div>

      {rollupNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900"
        >
          {rollupNotice}
        </div>
      )}

      {rollupError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800"
        >
          {rollupError}
        </div>
      )}

      {/* Employee & Date/Month Picker */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Select Employee
          </label>
          <select
            aria-label="Select employee"
            value={selectedEmployeeId}
            onChange={(e) => setSelectedEmployeeId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900"
          >
            {employees.length === 0 ? (
              <option value="">No staff records available</option>
            ) : (
              <>
                <option value={ALL_EMPLOYEES_METRICS_ID}>
                  All Employees ({employees.length} Staff)
                </option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.hsg_id}) — {emp.designation}
                  </option>
                ))}
              </>
            )}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Scope Mode
          </label>
          <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setScopeMode('month')}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                scopeMode === 'month'
                  ? 'bg-hsg-navy text-white'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              Monthly View
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('date')}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                scopeMode === 'date'
                  ? 'bg-hsg-navy text-white'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              Specific IST Date
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            {scopeMode === 'month' ? 'Select Month' : 'Select IST Date'}
          </label>
          {scopeMode === 'month' ? (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
            />
          ) : (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
            />
          )}
        </div>
      </div>

      {/* Identity / All-Staff Bar */}
      {isAllEmployees && employees.length > 0 ? (
        <div
          data-testid="all-employees-metrics-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0B2545]/10 text-[#0B2545]">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold text-hsg-navy">
                All Employees Combined Metrics
              </span>
              <p className="text-xs text-slate-500">
                Aggregated telemetry, GPS verification &amp; security metrics across{' '}
                {employees.length} staff member(s)
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 tabular-nums">
            {loadingArchived && (
              <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                Syncing Firebase Archive...
              </span>
            )}
            <span>
              Audit Scope: <strong className="text-slate-800">{scopeValue}</strong>
            </span>
          </div>
        </div>
      ) : selectedEmployee ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-hsg-navy">
                {selectedEmployee.full_name}
              </span>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                {selectedEmployee.hsg_id}
              </span>
              <StatusBadge
                variant={
                  selectedEmployee.approval_status === 'approved'
                    ? 'success'
                    : selectedEmployee.approval_status === 'pending'
                    ? 'warning'
                    : 'danger'
                }
              >
                {selectedEmployee.approval_status}
              </StatusBadge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {selectedEmployee.designation} • {selectedEmployee.email} • Assigned:{' '}
              {selectedEmployee.assigned_school_id
                ? schoolsById[selectedEmployee.assigned_school_id]?.name ??
                  selectedEmployee.assigned_school_id
                : 'Unassigned'}
            </p>
          </div>
          <div className="text-xs font-medium text-slate-500 tabular-nums">
            Audit Scope: <strong className="text-slate-800">{scopeValue}</strong>
          </div>
        </div>
      ) : null}

      {/* Summary Telemetry KPI Cards */}
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>App Opens</span>
            <Smartphone className="h-4 w-4 text-hsg-navy" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-hsg-navy">
            {summary.appOpens}
          </p>
          <p className="mt-1 text-[10px] font-medium tabular-nums text-slate-500">
            +{summary.appResumes ?? 0} resumes ·{' '}
            {summary.appOpens + (summary.appResumes ?? 0)} entries
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>Closes / Bg</span>
            <Activity className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {summary.appClosesAndBackgrounds}
          </p>
          <p className="mt-1 text-[10px] font-medium tabular-nums text-slate-500">
            {summary.exitCapturePct !== null &&
            summary.exitCapturePct !== undefined
              ? `${summary.exitCapturePct}% exit capture`
              : 'No session entries'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>Cam Open / Cancel</span>
            <Camera className="h-4 w-4 text-hsg-saffron" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {summary.cameraOpens}{' '}
            <span className="text-sm font-medium text-slate-400">/</span>{' '}
            <span className="text-amber-700">{summary.cameraCancels}</span>
          </p>
          <p className="mt-1 text-[10px] font-medium tabular-nums text-slate-500">
            {summary.cameraCompletionPct !== null &&
            summary.cameraCompletionPct !== undefined
              ? `${summary.cameraCompletionPct}% completion`
              : 'No camera opens'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>GPS Fixes</span>
            <Navigation className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-sky-800">
            {summary.gpsAcquisitions}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>Geofence Blocks</span>
            <MapPin className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-red-700">
            {summary.geofenceBlocks}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>Mock / Suspicious</span>
            <ShieldAlert className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-red-700">
            {summary.mockOrSuspiciousTriggers}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>Shifts Done</span>
            <CheckCircle2 className="h-4 w-4 text-hsg-green" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-hsg-green">
            {summary.completedShifts}
          </p>
        </div>
      </div>

      {/* Daily App Open / Close Activity Bar Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-hsg-navy">
              Daily App Open &amp; Close / Background Activity
            </h3>
            <p className="text-xs text-slate-500">
              Session opens vs closes/backgrounds per IST date in scope
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-hsg-navy" />
              Opens / Resumes
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-hsg-saffron" />
              Closes / Backgrounds
            </span>
          </div>
        </div>

        {dailyActivityBars.list.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            No app lifecycle events recorded in {scopeValue}.
          </p>
        ) : (
          <div className="flex items-end gap-3 overflow-x-auto pb-2 pt-4">
            {dailyActivityBars.list.map((bar) => {
              const openPct = Math.max(
                8,
                Math.round((bar.opens / dailyActivityBars.maxVal) * 100)
              );
              const closePct = Math.max(
                bar.closes > 0 ? 8 : 0,
                Math.round((bar.closes / dailyActivityBars.maxVal) * 100)
              );
              return (
                <div
                  key={bar.date}
                  className="flex min-w-[64px] flex-col items-center gap-1.5"
                >
                  <div className="flex h-28 items-end gap-1.5">
                    <div className="flex flex-col items-center">
                      <span className="mb-1 text-[10px] font-semibold tabular-nums text-hsg-navy">
                        {bar.opens}
                      </span>
                      <div
                        className="w-5 rounded-t bg-hsg-navy"
                        style={{ height: `${Math.round(openPct * 0.9)}px` }}
                        title={`${bar.date}: ${bar.opens} opens/resumes`}
                      />
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="mb-1 text-[10px] font-semibold tabular-nums text-orange-700">
                        {bar.closes}
                      </span>
                      <div
                        className="w-5 rounded-t bg-hsg-saffron"
                        style={{ height: `${Math.round(closePct * 0.9)}px` }}
                        title={`${bar.date}: ${bar.closes} closes/backgrounds`}
                      />
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">
                    {bar.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Per-Employee Telemetry Summary Breakdown when "All Employees" is selected */}
      {isAllEmployees && perEmployeeMetrics.length > 0 && (
        <section
          data-testid="all-employees-metrics-breakdown"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-bold text-hsg-navy">
              All Employees Metrics Breakdown ({perEmployeeMetrics.length})
            </h3>
            <p className="text-xs text-slate-500">
              Tap any staff member to inspect individual daily metrics
            </p>
          </div>

          <div className="divide-y divide-slate-100 sm:hidden">
            {perEmployeeMetrics.map(({ employee: emp, metrics }) => (
              <div key={`all-mob-${emp.id}`} className="space-y-2 p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[#0B2545]">{emp.full_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {emp.hsg_id} · {emp.designation}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedEmployeeId(emp.id)}
                    className="shrink-0 rounded-lg border border-[#0B2545]/25 bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#0B2545] hover:bg-slate-100"
                  >
                    Inspect
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-slate-50 p-2 text-center text-[11px]">
                  <div>
                    <span className="block text-[9px] font-bold uppercase text-slate-400">
                      Opens
                    </span>
                    <span className="font-bold tabular-nums text-[#0B2545]">
                      {metrics.appOpens}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-bold uppercase text-slate-400">
                      Cam
                    </span>
                    <span className="font-bold tabular-nums text-slate-800">
                      {metrics.cameraOpens}/{metrics.cameraCancels}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-bold uppercase text-slate-400">
                      Shifts
                    </span>
                    <span className="font-bold tabular-nums text-[#15803D]">
                      {metrics.completedShifts}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-bold uppercase text-slate-400">
                      Alerts
                    </span>
                    <span className="font-bold tabular-nums text-red-700">
                      {metrics.mockOrSuspiciousTriggers}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto sm:block">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Staff Member</th>
                  <th className="px-3 py-2.5 text-center">App Opens</th>
                  <th className="px-3 py-2.5 text-center">Closes / Bg</th>
                  <th className="px-3 py-2.5 text-center">Cam Open / Cancel</th>
                  <th className="px-3 py-2.5 text-center">GPS Fixes</th>
                  <th className="px-3 py-2.5 text-center">Blocks / Alerts</th>
                  <th className="px-3 py-2.5 text-center">Shifts Done</th>
                  <th className="px-4 py-2.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {perEmployeeMetrics.map(({ employee: emp, metrics }) => (
                  <tr key={`all-row-${emp.id}`} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-[#0F172A]">
                        {emp.full_name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {emp.hsg_id} · {emp.designation}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-[#0B2545]">
                      {metrics.appOpens}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                      {metrics.appClosesAndBackgrounds}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">
                      {metrics.cameraOpens} / {metrics.cameraCancels}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-sky-800">
                      {metrics.gpsAcquisitions}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums text-red-700">
                      {metrics.geofenceBlocks} / {metrics.mockOrSuspiciousTriggers}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold tabular-nums text-[#15803D]">
                      {metrics.completedShifts}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedEmployeeId(emp.id)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0B2545] hover:bg-slate-50"
                      >
                        View Only
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Security Alerts */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-hsg-navy">
            {isAllEmployees
              ? `All Employees Security Alerts (${summary.alerts.length})`
              : `Employee Security Alerts (${summary.alerts.length})`}
          </h3>
          <p className="text-xs text-slate-500">
            Filtered alerts raised in {scopeValue}
          </p>
        </div>

        {summary.alerts.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <CheckCircle2 className="mx-auto h-7 w-7 text-hsg-green/70" />
            <p className="mt-2 text-xs font-medium text-slate-600">
              No security alerts for {isAllEmployees ? 'any employee' : 'this employee'} in{' '}
              {scopeValue}.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {summary.alerts.map((alert) => (
              <div key={alert.id} className="space-y-1.5 px-5 py-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge
                    variant={
                      alert.severity === 'critical' || alert.severity === 'high'
                        ? 'danger'
                        : alert.severity === 'medium'
                        ? 'warning'
                        : 'info'
                    }
                  >
                    {alert.severity.toUpperCase()}
                  </StatusBadge>
                  <StatusBadge variant={alert.resolved ? 'success' : 'warning'}>
                    {alert.resolved ? 'Resolved' : 'Open'}
                  </StatusBadge>
                </div>
                <p className="font-bold text-slate-900">{alert.title}</p>
                <p className="text-slate-600">{alert.description}</p>
                <p className="font-mono text-[10px] tabular-nums text-slate-400">
                  IST {formatIstDateTime(alert.created_at)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* HQ Operations Analytics Continuation (Minimalist Operational Intelligence) */}
      <AdminOperationsAnalytics
        employees={employees}
        schools={schools}
        records={records}
        alerts={alerts}
        holidays={holidays}
        workingDayOverrides={workingDayOverrides}
        leaveRequests={leaveRequests}
        pushCoverage={pushCoverage}
        summary={summary}
        scopeMode={scopeMode}
        selectedMonth={selectedMonth}
        selectedDate={selectedDate}
        isAllEmployees={isAllEmployees}
        selectedEmployee={selectedEmployee}
        checkinCutoffIst={checkinCutoffIst}
        workingDaysMode={workingDaysMode}
        onOpenPublicAnalytics={onOpenPublicAnalytics}
      />
    </div>
  );
};

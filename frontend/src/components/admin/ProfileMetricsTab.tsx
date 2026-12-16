import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Database,
  Download,
  Lock,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import type {
  AdminAuditLog,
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
  School,
  TelemetryEvent,
  TelemetryEventType,
  TelemetryRollupResult,
  WorkingDayOverride,
  WorkingDaysMode,
} from '../../types/domain';
import { exportAuditLogsCsv } from '../../services/excelExport';
import { dataClient } from '../../services/dataClient';
import {
  formatIstDateTime,
  getIstDateString,
} from '../../services/monthlyReport';
import { AttendanceCalendar } from '../common/AttendanceCalendar';
import { StatusBadge } from '../common/StatusBadge';
import { MonthlyReportTab } from './MonthlyReportTab';

export interface ProfileMetricsTabProps {
  employees: Employee[];
  records: AttendanceRecord[];
  schools: School[];
  telemetryEvents: TelemetryEvent[];
  alerts: CheatAlert[];
  dailyTelemetrySummaries?: DailyTelemetrySummary[];
  monthlyEmployeeSummaries?: MonthlyEmployeeSummary[];
  telemetryRetentionDays?: 15 | 30;
  holidays?: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  workingDaysMode?: WorkingDaysMode;
  onAddHoliday?: (input: { holiday_date: string; name: string }) => Promise<void>;
  onAddHolidayRange?: (input: {
    start_date: string;
    end_date?: string;
    name: string;
  }) => Promise<unknown>;
  onSeedAnnualHolidays?: (year: number) => Promise<unknown>;
  onRemoveHoliday?: (id: string) => Promise<void>;
  onDeclareWorkingDay?: (input: {
    override_date: string;
    reason: string;
  }) => Promise<void>;
  onRemoveWorkingOverride?: (id: string) => Promise<void>;
  onRunTelemetryRollup?: () => Promise<TelemetryRollupResult | void>;
  firebaseStatus?: FirebaseStatus | null;
  onArchiveToFirebase?: () => Promise<FirebaseArchiveResult | void>;
  auditLogs?: AdminAuditLog[];
  adminEmail?: string;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

function eventBadgeVariant(
  type: TelemetryEventType
): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (type) {
    case 'checkin_submit':
    case 'checkout_submit':
    case 'photo_capture':
      return 'success';
    case 'mock_gps_detected':
    case 'security_override_attempt':
    case 'geofence_blocked':
      return 'danger';
    case 'camera_cancel':
    case 'app_background':
    case 'app_close':
      return 'warning';
    case 'app_open':
    case 'app_resume':
    case 'gps_acquire':
    case 'camera_open':
      return 'info';
    default:
      return 'neutral';
  }
}

const noopAddHoliday = async () => {};
const noopRemoveHoliday = async () => {};

export const ProfileMetricsTab: React.FC<ProfileMetricsTabProps> = ({
  employees,
  records,
  schools,
  telemetryEvents,
  alerts,
  dailyTelemetrySummaries = [],
  monthlyEmployeeSummaries = [],
  telemetryRetentionDays = 30,
  holidays = [],
  workingDayOverrides = [],
  leaveRequests = [],
  workingDaysMode = 'mon_sat',
  onAddHoliday = noopAddHoliday,
  onAddHolidayRange,
  onSeedAnnualHolidays,
  onRemoveHoliday = noopRemoveHoliday,
  onDeclareWorkingDay,
  onRemoveWorkingOverride,
  onRunTelemetryRollup,
  firebaseStatus = null,
  onArchiveToFirebase,
  auditLogs = [],
  adminEmail = 'State HQ Admin',
  onRefresh,
  loading = false,
}) => {
  const todayIst = getIstDateString();
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    employees[0]?.id ?? ''
  );
  const [scopeMode, setScopeMode] = useState<'month' | 'date'>('month');
  const [selectedMonth, setSelectedMonth] = useState(todayIst.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(todayIst);
  const [timelineOrder, setTimelineOrder] = useState<'asc' | 'desc'>('desc');
  const [timelinePage, setTimelinePage] = useState(1);
  const [timelinePageSize, setTimelinePageSize] = useState<25 | 50>(25);
  const [rollingUp, setRollingUp] = useState(false);
  const [archivingFirebase, setArchivingFirebase] = useState(false);
  const [rollupNotice, setRollupNotice] = useState<string | null>(null);
  const [rollupError, setRollupError] = useState<string | null>(null);
  const [archivedEventsByScope, setArchivedEventsByScope] = useState<
    Record<string, TelemetryEvent[]>
  >({});
  const [loadingArchived, setLoadingArchived] = useState(false);
  const [archivedFetchError, setArchivedFetchError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedEmployeeId && employees.length > 0) {
      setSelectedEmployeeId(employees[0].id);
    } else if (
      selectedEmployeeId &&
      employees.length > 0 &&
      !employees.some((e) => e.id === selectedEmployeeId)
    ) {
      setSelectedEmployeeId(employees[0].id);
    }
  }, [employees, selectedEmployeeId]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmployeeId) ?? null,
    [employees, selectedEmployeeId]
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
    setArchivedFetchError(null);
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
      .catch((err) => {
        if (cancelled) return;
        setArchivedFetchError(
          err instanceof Error
            ? err.message
            : 'Unable to query archived Firebase traces.'
        );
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

  const summary: EmployeeMetricsSummary = useMemo(() => {
    const matchesScope = (dateStr: string) =>
      scopeMode === 'month'
        ? dateStr.startsWith(selectedMonth)
        : dateStr === selectedDate;

    const empEvents = mergedTelemetryEvents.filter((ev) => {
      const sameEmp =
        ev.employee_id === selectedEmployeeId ||
        (selectedEmployee &&
          ev.email.toLowerCase() === selectedEmployee.email.toLowerCase());
      return sameEmp && matchesScope(ev.event_date);
    });

    const empDailySummaries = dailyTelemetrySummaries.filter((ds) => {
      const sameEmp =
        ds.employee_id === selectedEmployeeId ||
        (selectedEmployee &&
          ds.email.toLowerCase() === selectedEmployee.email.toLowerCase());
      return sameEmp && matchesScope(ds.summary_date);
    });

    const empRecords = records.filter(
      (r) => r.employee_id === selectedEmployeeId && matchesScope(r.attendance_date)
    );

    const empAlerts = alerts.filter((a) => {
      const sameEmp =
        a.employee_id === selectedEmployeeId ||
        (selectedEmployee &&
          a.email.toLowerCase() === selectedEmployee.email.toLowerCase());
      if (!sameEmp) return false;
      const alertIstDate = getIstDateString(new Date(a.created_at));
      return matchesScope(alertIstDate);
    });

    // Merge raw telemetry per date with compacted daily summaries without double counting
    const rawByDate = new Map<
      string,
      {
        opens: number;
        closesAndBg: number;
        resumes: number;
        camOpen: number;
        camCancel: number;
        gps: number;
        blocks: number;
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
        gps: 0,
        blocks: 0,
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
      else if (ev.event_type === 'gps_acquire') bucket.gps += 1;
      else if (ev.event_type === 'geofence_blocked') bucket.blocks += 1;
      else if (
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
    let appClosesAndBackgrounds = 0;
    let cameraOpens = 0;
    let cameraCancels = 0;
    let gpsAcquisitions = 0;
    let geofenceBlocks = 0;
    let mockEventsTotal = 0;

    if (mergedDates.size > 0) {
      mergedDates.forEach((d) => {
        const raw = rawByDate.get(d);
        const ds = summaryByDate.get(d);
        appOpens += Math.max(ds?.app_opens ?? 0, raw?.opens ?? 0);
        appClosesAndBackgrounds += Math.max(
          (ds?.app_closes ?? 0) + (ds?.app_backgrounds ?? 0),
          raw?.closesAndBg ?? 0
        );
        cameraOpens += Math.max(ds?.camera_opens ?? 0, raw?.camOpen ?? 0);
        cameraCancels += Math.max(ds?.camera_cancels ?? 0, raw?.camCancel ?? 0);
        gpsAcquisitions += Math.max(ds?.gps_acquisitions ?? 0, raw?.gps ?? 0);
        geofenceBlocks += Math.max(ds?.geofence_blocks ?? 0, raw?.blocks ?? 0);
        mockEventsTotal += Math.max(
          (ds?.mock_gps_triggers ?? 0) + (ds?.security_override_attempts ?? 0),
          raw?.mockSus ?? 0
        );
      });
    } else if (scopeMode === 'month') {
      const mSnap = monthlyEmployeeSummaries.find(
        (m) => m.employee_id === selectedEmployeeId && m.summary_month === selectedMonth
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

    const mockOrSuspiciousTriggers =
      mockEventsTotal +
      empAlerts.filter(
        (a) =>
          a.alert_type === 'mock_gps_detected' ||
          a.alert_type === 'security_override_attempt' ||
          a.alert_type === 'impossible_travel'
      ).length;

    const completedShifts = empRecords.filter(
      (r) => r.checkin_at !== null && r.checkout_at !== null
    ).length;

    const sortedEvents = [...empEvents].sort((a, b) =>
      timelineOrder === 'asc'
        ? a.server_timestamp.localeCompare(b.server_timestamp)
        : b.server_timestamp.localeCompare(a.server_timestamp)
    );

    return {
      employeeId: selectedEmployeeId,
      dateOrMonth: scopeValue,
      appOpens,
      appClosesAndBackgrounds,
      cameraOpens,
      cameraCancels,
      gpsAcquisitions,
      geofenceBlocks,
      mockOrSuspiciousTriggers,
      completedShifts,
      events: sortedEvents,
      alerts: empAlerts,
    };
  }, [
    selectedEmployeeId,
    selectedEmployee,
    scopeMode,
    selectedMonth,
    selectedDate,
    scopeValue,
    mergedTelemetryEvents,
    dailyTelemetrySummaries,
    monthlyEmployeeSummaries,
    records,
    alerts,
    timelineOrder,
  ]);

  useEffect(() => {
    setTimelinePage(1);
  }, [
    selectedEmployeeId,
    scopeMode,
    selectedMonth,
    selectedDate,
    timelineOrder,
    timelinePageSize,
  ]);

  const timelineTotalPages = Math.max(
    1,
    Math.ceil(summary.events.length / timelinePageSize)
  );
  const safeTimelinePage = Math.min(timelinePage, timelineTotalPages);
  const pagedEvents = useMemo(
    () =>
      summary.events.slice(
        (safeTimelinePage - 1) * timelinePageSize,
        safeTimelinePage * timelinePageSize
      ),
    [summary.events, safeTimelinePage, timelinePageSize]
  );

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
        ds.employee_id === selectedEmployeeId ||
        (selectedEmployee &&
          ds.email.toLowerCase() === selectedEmployee.email.toLowerCase());
      if (!sameEmp || !matchesScope(ds.summary_date)) return;
      summaryByDate.set(ds.summary_date, {
        opens: ds.app_opens + ds.app_resumes,
        closes: ds.app_closes + ds.app_backgrounds,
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
              employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({emp.hsg_id}) — {emp.designation}
                </option>
              ))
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

      {/* Employee Identity Bar */}
      {selectedEmployee && (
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
      )}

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
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-slate-500">
            <span>Closes / Bg</span>
            <Activity className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {summary.appClosesAndBackgrounds}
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

      {/* Employee Alerts & Chronological Audit Timeline */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Audit Timeline */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-hsg-navy">
                  Chronological Audit Timeline ({summary.events.length})
                </h3>
                {loadingArchived && (
                  <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                    Loading Firebase Archive...
                  </span>
                )}
                {!loadingArchived &&
                  summary.events.some((ev) => ev.source === 'firebase_archive') && (
                    <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Includes{' '}
                      {
                        summary.events.filter(
                          (ev) => ev.source === 'firebase_archive'
                        ).length
                      }{' '}
                      from Firebase Archive
                    </span>
                  )}
              </div>
              <p className="text-xs text-slate-500">
                Server IST timestamps merging active Supabase traces and Firebase archived traces
                {archivedFetchError ? ` · Firebase notice: ${archivedFetchError}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Timeline events per page"
                value={timelinePageSize}
                onChange={(e) =>
                  setTimelinePageSize(Number(e.target.value) === 50 ? 50 : 25)
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  setTimelineOrder((o) => (o === 'desc' ? 'asc' : 'desc'))
                }
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {timelineOrder === 'desc' ? 'Newest First' : 'Oldest First'}
              </button>
            </div>
          </div>

          {summary.events.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-400">
              No telemetry audit events found for this employee in {scopeValue}.
            </p>
          ) : (
            <>
              <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto">
                {pagedEvents.map((ev) => (
                <div key={ev.id} className="px-5 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <StatusBadge variant={eventBadgeVariant(ev.event_type)}>
                        {ev.event_type}
                      </StatusBadge>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {ev.platform}
                      </span>
                      {ev.source === 'firebase_archive' && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          Firebase Archive
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                      IST {formatIstDateTime(ev.server_timestamp)}
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                    {ev.latitude !== null && ev.longitude !== null && (
                      <span>
                        GPS: {ev.latitude.toFixed(5)}, {ev.longitude.toFixed(5)}
                      </span>
                    )}
                    {ev.accuracy !== null && (
                      <span>Accuracy: ±{Math.round(ev.accuracy)} m</span>
                    )}
                    <span className="font-mono text-[10px] text-slate-400">
                      Session: {ev.session_id}
                    </span>
                  </div>

                  {ev.metadata && Object.keys(ev.metadata).length > 0 && (
                    <pre className="mt-1.5 overflow-x-auto rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[10px] text-slate-600">
                      {JSON.stringify(ev.metadata)}
                    </pre>
                  )}
                </div>
              ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600">
                <span className="tabular-nums">
                  Page {safeTimelinePage} of {timelineTotalPages} ({summary.events.length} events)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="timeline-prev-page"
                    disabled={safeTimelinePage <= 1}
                    onClick={() => setTimelinePage((p) => Math.max(1, p - 1))}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    data-testid="timeline-next-page"
                    disabled={safeTimelinePage >= timelineTotalPages}
                    onClick={() =>
                      setTimelinePage((p) => Math.min(timelineTotalPages, p + 1))
                    }
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Employee Filtered Alerts */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-bold text-hsg-navy">
              Employee Security Alerts ({summary.alerts.length})
            </h3>
            <p className="text-xs text-slate-500">
              Filtered alerts raised in {scopeValue}
            </p>
          </div>

          {summary.alerts.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-hsg-green/70" />
              <p className="mt-2 text-xs font-medium text-slate-600">
                No security alerts for this employee in {scopeValue}.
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
      </div>

      {/* Consolidated Monthly Report & Calendar (shown ONLY in Monthly View) */}
      {scopeMode === 'month' && (
        <div
          data-testid="profile-metrics-monthly-report"
          className="space-y-6 border-t border-slate-200 pt-6"
        >
          <AttendanceCalendar
            employee={selectedEmployee}
            employees={employees}
            onSelectEmployeeId={setSelectedEmployeeId}
            records={records}
            schools={schools}
            holidays={holidays}
            workingDayOverrides={workingDayOverrides}
            leaveRequests={leaveRequests}
            workingDaysMode={workingDaysMode}
            selectedMonth={selectedMonth}
            onMonthChange={setSelectedMonth}
            canManageCalendar
            onDeclareHoliday={onAddHoliday}
            onDeclareHolidayRange={onAddHolidayRange}
            onSeedAnnualHolidays={onSeedAnnualHolidays}
            onRemoveHoliday={onRemoveHoliday}
            onDeclareWorkingDay={onDeclareWorkingDay}
            onRemoveWorkingOverride={onRemoveWorkingOverride}
          />

          <MonthlyReportTab
            embedded
            employees={employees}
            records={records}
            holidays={holidays}
            workingDayOverrides={workingDayOverrides}
            leaveRequests={leaveRequests}
            telemetryEvents={telemetryEvents}
            dailyTelemetrySummaries={dailyTelemetrySummaries}
            monthlyEmployeeSummaries={monthlyEmployeeSummaries}
            workingDaysMode={workingDaysMode}
            selectedMonth={selectedMonth}
            onSelectedMonthChange={setSelectedMonth}
            onAddHoliday={onAddHoliday}
            onAddHolidayRange={onAddHolidayRange}
            onSeedAnnualHolidays={onSeedAnnualHolidays}
            onRemoveHoliday={onRemoveHoliday}
            adminEmail={adminEmail}
            onRefresh={onRefresh}
            loading={loading}
          />
        </div>
      )}

      {/* Immutable Governance Audit Trail (Read-Only + CSV Export) */}
      <section
        data-testid="immutable-audit-log-panel"
        className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm"
      >
        <div className="flex flex-col gap-3 border-b border-[#E2E8F0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#0B2545]" />
              <h3 className="text-sm font-bold text-[#0B2545]">
                Immutable Governance Audit Log ({auditLogs.length})
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Append-only trail of staff approvals, school pin updates, alert resolutions &amp; force-deletions (exportable; cannot be edited or deleted)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="export-audit-csv-btn"
              onClick={() => {
                const csv = exportAuditLogsCsv(auditLogs, adminEmail);
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `hsg-telangana-immutable-audit-${getIstDateString()}.csv`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#133560]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Audit CSV
            </button>
          </div>
        </div>

        {auditLogs.length === 0 ? (
          <p className="px-5 py-6 text-center text-xs text-slate-500">
            No governance audit entries recorded yet (run migration 015 in Supabase SQL Editor to enable automatic audit triggers).
          </p>
        ) : (
          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {auditLogs.slice(0, 50).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col gap-1 px-5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge variant="neutral">{entry.action_type}</StatusBadge>
                    <span className="font-semibold text-[#0F172A]">
                      {entry.target_label || entry.target_table}
                    </span>
                  </div>
                  <p className="text-slate-600">{entry.summary}</p>
                </div>
                <div className="shrink-0 text-left sm:text-right">
                  <p className="font-mono text-[11px] font-semibold text-[#0B2545]">
                    {entry.actor_email}
                  </p>
                  <p className="font-mono text-[10px] tabular-nums text-slate-400">
                    {formatIstDateTime(entry.created_at)} IST
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

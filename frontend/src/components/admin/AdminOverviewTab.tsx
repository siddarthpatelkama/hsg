import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileCheck2,
  History,
  MapPinOff,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AlertSeverity,
  AttendanceRecord,
  AttendanceType,
  CheatAlert,
  Employee,
  LeaveRequest,
  School,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import { formatIstDateTime, getIstDateString } from '../../services/monthlyReport';
import { KpiRowSkeleton, TableRowsSkeleton } from '../common/SkeletonLoaders';
import { StatusBadge } from '../common/StatusBadge';

export interface AdminOverviewTabProps {
  employees: Employee[];
  schools: School[];
  records: AttendanceRecord[];
  alerts: CheatAlert[];
  pendingDocRequests?: AttendanceRecord[];
  leaveRequests?: LeaveRequest[];
  adminCheckinProgress?: {
    checkedInCount: number;
    expectedCount: number;
    onLeaveCount: number;
    pendingNames: string[];
  };
  onReviewDocClosure?: (input: {
    attendanceId: string;
    decision: 'approved' | 'rejected';
    approvedType?: AttendanceType;
    reviewNotes?: string;
  }) => Promise<void>;
  onReviewLeaveRequest?: (input: {
    leaveId: string;
    decision: 'approved' | 'rejected';
    reviewNotes?: string;
  }) => Promise<void>;
  onResolveAlert: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

function severityVariant(
  severity: AlertSeverity
): 'danger' | 'warning' | 'info' | 'neutral' {
  switch (severity) {
    case 'critical':
      return 'danger';
    case 'high':
      return 'danger';
    case 'medium':
      return 'warning';
    case 'low':
    default:
      return 'info';
  }
}

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  employees,
  schools,
  records,
  alerts,
  pendingDocRequests = [],
  leaveRequests = [],
  adminCheckinProgress,
  onReviewDocClosure,
  onReviewLeaveRequest,
  onResolveAlert,
  onRefresh,
  loading = false,
}) => {
  const [showResolved, setShowResolved] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [reviewingDocId, setReviewingDocId] = useState<string | null>(null);
  const [reviewingLeaveId, setReviewingLeaveId] = useState<string | null>(null);
  const [docReviewNotes, setDocReviewNotes] = useState<Record<string, string>>(
    {}
  );
  const [docActionError, setDocActionError] = useState<string | null>(null);
  const [selfiePreviews, setSelfiePreviews] = useState<
    Record<string, { url?: string; loading?: boolean; error?: string }>
  >({});
  const [expandedOverviewSelfie, setExpandedOverviewSelfie] = useState<{
    url: string;
    staffName: string;
    schoolName: string;
    date: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [leavesHistoryOpen, setLeavesHistoryOpen] = useState(false);
  const [leavesHistoryFilter, setLeavesHistoryFilter] = useState<
    'all' | 'approved' | 'rejected'
  >('all');
  const pendingLeaveRequests = useMemo(
    () => leaveRequests.filter((l) => l.status === 'pending'),
    [leaveRequests]
  );
  const approvedLeaves = useMemo(
    () => leaveRequests.filter((l) => l.status === 'approved'),
    [leaveRequests]
  );
  const declinedLeaves = useMemo(
    () => leaveRequests.filter((l) => l.status === 'rejected'),
    [leaveRequests]
  );
  const reviewedLeaves = useMemo(
    () =>
      leaveRequests.filter(
        (l) => l.status === 'approved' || l.status === 'rejected'
      ),
    [leaveRequests]
  );
  const filteredHistoryLeaves = useMemo(() => {
    if (leavesHistoryFilter === 'approved') return approvedLeaves;
    if (leavesHistoryFilter === 'rejected') return declinedLeaves;
    return reviewedLeaves;
  }, [approvedLeaves, declinedLeaves, leavesHistoryFilter, reviewedLeaves]);

  const handleLeaveDecision = async (
    leaveId: string,
    decision: 'approved' | 'rejected'
  ) => {
    if (!onReviewLeaveRequest) return;
    setActionError(null);
    setReviewingLeaveId(leaveId);
    try {
      await onReviewLeaveRequest({ leaveId, decision });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to update leave request.'
      );
    } finally {
      setReviewingLeaveId(null);
    }
  };

  const todayIst = getIstDateString();

  const employeesById = useMemo(
    () => Object.fromEntries(employees.map((e) => [e.id, e])),
    [employees]
  );

  const schoolsById = useMemo(
    () => Object.fromEntries(schools.map((s) => [s.id, s])),
    [schools]
  );

  const stats = useMemo(() => {
    const approvedStaff = employees.filter(
      (e) => e.approval_status === 'approved'
    ).length;
    const pendingStaff = employees.filter(
      (e) => e.approval_status === 'pending'
    ).length;

    const todayRecords = records.filter((r) => r.attendance_date === todayIst);
    const checkedInToday = todayRecords.filter((r) => r.checkin_at !== null).length;
    const checkedOutToday = todayRecords.filter(
      (r) =>
        r.checkin_at !== null &&
        (r.checkout_at !== null || r.doc_closure_status === 'approved')
    ).length;

    const fullDayToday = todayRecords.filter(
      (r) =>
        r.checkin_at !== null &&
        (r.checkout_at !== null || r.doc_closure_status === 'approved') &&
        r.attendance_type === 'full_day'
    ).length;
    const halfDayToday = todayRecords.filter(
      (r) =>
        r.checkin_at !== null &&
        (r.checkout_at !== null || r.doc_closure_status === 'approved') &&
        r.attendance_type === 'half_day'
    ).length;

    const outsideExceptionsToday = todayRecords.filter(
      (r) =>
        r.checkin_geofence_status === 'outside_exception' ||
        r.checkout_geofence_status === 'outside_exception'
    ).length;
    const outsideExceptionsTotal = records.filter(
      (r) =>
        r.checkin_geofence_status === 'outside_exception' ||
        r.checkout_geofence_status === 'outside_exception'
    ).length;

    const unresolvedAlerts = alerts.filter((a) => !a.resolved).length;
    const criticalAlerts = alerts.filter(
      (a) => !a.resolved && (a.severity === 'critical' || a.severity === 'high')
    ).length;

    return {
      approvedStaff,
      pendingStaff,
      checkedInToday,
      checkedOutToday,
      fullDayToday,
      halfDayToday,
      outsideExceptionsToday,
      outsideExceptionsTotal,
      unresolvedAlerts,
      criticalAlerts,
    };
  }, [employees, records, alerts, todayIst]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      if (!showResolved && alert.resolved) return false;
      if (severityFilter !== 'all' && alert.severity !== severityFilter) return false;
      return true;
    });
  }, [alerts, showResolved, severityFilter]);

  const handleResolve = async (id: string) => {
    setActionError(null);
    setResolvingId(id);
    try {
      await onResolveAlert(id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to resolve security alert.'
      );
    } finally {
      setResolvingId(null);
    }
  };

  const handleLoadCheckinSelfie = async (rec: AttendanceRecord) => {
    if (!rec.checkin_photo_path) {
      setSelfiePreviews((prev) => ({
        ...prev,
        [rec.id]: { error: 'No Check-In photo path recorded.' },
      }));
      return;
    }
    setSelfiePreviews((prev) => ({
      ...prev,
      [rec.id]: { loading: true },
    }));
    try {
      const signed = await dataClient.getSelfieSignedUrl(rec.checkin_photo_path);
      setSelfiePreviews((prev) => ({
        ...prev,
        [rec.id]: { url: signed },
      }));
    } catch (err) {
      setSelfiePreviews((prev) => ({
        ...prev,
        [rec.id]: {
          error:
            err instanceof Error
              ? err.message
              : 'Failed to load Check-In selfie.',
        },
      }));
    }
  };

  const handleDocReview = async (
    rec: AttendanceRecord,
    decision: 'approved' | 'rejected',
    approvedType?: AttendanceType
  ) => {
    if (!onReviewDocClosure) return;
    setDocActionError(null);
    setReviewingDocId(rec.id);
    try {
      await onReviewDocClosure({
        attendanceId: rec.id,
        decision,
        approvedType,
        reviewNotes: docReviewNotes[rec.id] ?? '',
      });
    } catch (err) {
      setDocActionError(
        err instanceof Error ? err.message : 'Failed to update DOC request.'
      );
    } finally {
      setReviewingDocId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            State Headquarters Overview
          </h2>
          <p className="text-sm text-slate-600">
            Live attendance &amp; anti-cheat security summary for IST Date{' '}
            <span className="font-semibold text-slate-800">{todayIst}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loading}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60 sm:w-auto sm:self-start"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Live Data
        </button>
      </div>

      {/* 5 KPI Cards */}
      {loading && employees.length === 0 && records.length === 0 ? (
        <>
          <KpiRowSkeleton count={5} />
          <TableRowsSkeleton rows={4} />
        </>
      ) : (
      <>
      {/* Mobile Concept 1 (<640px): Hero Attendance Progress Card + 2x2 Bento KPI Grid */}
      <div
        data-testid="admin-mobile-overview-bento"
        className="space-y-3 sm:hidden"
      >
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Checked In Today (IST)
              </span>
              <p className="mt-1 text-2xl font-bold text-[#15803D] tabular-nums">
                {stats.checkedInToday}{' '}
                <span className="text-sm font-medium text-slate-400">
                  / {stats.approvedStaff} Staff
                </span>
              </p>
            </div>
            <CheckCircle2 className="h-6 w-6 shrink-0 text-[#15803D]" />
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#15803D] transition-all"
              style={{
                width: `${
                  stats.approvedStaff > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (stats.checkedInToday / stats.approvedStaff) * 100
                        )
                      )
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span>{stats.checkedOutToday} completed check-out</span>
            <span className="font-semibold text-[#0B2545] tabular-nums">
              {stats.approvedStaff > 0
                ? Math.min(
                    100,
                    Math.round((stats.checkedInToday / stats.approvedStaff) * 100)
                  )
                : 0}
              % present
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Approved Staff
              </span>
              <Users className="h-4 w-4 text-[#0B2545]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0B2545] tabular-nums">
              {stats.approvedStaff}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {stats.pendingStaff > 0
                ? `${stats.pendingStaff} pending`
                : 'All active'}
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Full / Half Day
              </span>
              <Clock className="h-4 w-4 text-[#D97706]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {stats.fullDayToday}{' '}
              <span className="text-base font-medium text-slate-400">/</span>{' '}
              <span className="text-[#D97706]">{stats.halfDayToday}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Today IST</p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Outside Excp.
              </span>
              <MapPinOff className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">
              {stats.outsideExceptionsToday}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {stats.outsideExceptionsTotal} total
            </p>
          </div>

          <div
            className={`rounded-xl border p-3.5 shadow-sm ${
              stats.unresolvedAlerts > 0
                ? 'border-red-200 bg-red-50/70'
                : 'border-[#E2E8F0] bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                Open Alerts
              </span>
              <ShieldAlert
                className={`h-4 w-4 ${
                  stats.unresolvedAlerts > 0 ? 'text-red-600' : 'text-slate-400'
                }`}
              />
            </div>
            <p
              className={`mt-1.5 text-2xl font-bold tabular-nums ${
                stats.unresolvedAlerts > 0 ? 'text-red-700' : 'text-slate-800'
              }`}
            >
              {stats.unresolvedAlerts}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {stats.criticalAlerts > 0
                ? `${stats.criticalAlerts} high/crit`
                : 'No high risk'}
            </p>
          </div>
        </div>
      </div>

      {/* Desktop 5-Column KPI Grid */}
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Approved Staff
            </span>
            <Users className="h-5 w-5 text-hsg-navy" />
          </div>
          <p className="mt-2 text-3xl font-bold text-hsg-navy">
            {stats.approvedStaff}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.pendingStaff > 0
              ? `${stats.pendingStaff} pending approval`
              : 'All onboarded staff active'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Checked In Today
            </span>
            <CheckCircle2 className="h-5 w-5 text-hsg-green" />
          </div>
          <p className="mt-2 text-3xl font-bold text-hsg-green">
            {stats.checkedInToday}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.checkedOutToday} completed check-out today
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Full vs Half Day
            </span>
            <Clock className="h-5 w-5 text-hsg-saffron" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {stats.fullDayToday}{' '}
            <span className="text-lg font-medium text-slate-400">/</span>{' '}
            <span className="text-hsg-saffron">{stats.halfDayToday}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Full-day vs Half-day today (IST)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Outside Exceptions
            </span>
            <MapPinOff className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-amber-700">
            {stats.outsideExceptionsToday}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.outsideExceptionsTotal} total exception records
          </p>
        </div>

        <div
          className={`rounded-xl border p-4 shadow-sm ${
            stats.unresolvedAlerts > 0
              ? 'border-red-200 bg-red-50/70'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Unresolved Cheat Alerts
            </span>
            <ShieldAlert
              className={`h-5 w-5 ${
                stats.unresolvedAlerts > 0 ? 'text-red-600' : 'text-slate-400'
              }`}
            />
          </div>
          <p
            className={`mt-2 text-3xl font-bold ${
              stats.unresolvedAlerts > 0 ? 'text-red-700' : 'text-slate-800'
            }`}
          >
            {stats.unresolvedAlerts}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {stats.criticalAlerts} critical/high priority open
          </p>
        </div>
      </div>

      {/* Daily Roll-Call & Pending Leave Requests (Elevated above DOC queue so staff leave applications never hide off-screen) */}
      {(adminCheckinProgress || leaveRequests.length > 0) && (
        <section
          data-testid="admin-leave-requests-panel"
          className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0B2545]" />
              <div>
                <h3 className="text-sm font-bold text-[#0B2545]">
                  Daily Roll-Call &amp; Staff Leave Requests
                </h3>
                {adminCheckinProgress && (
                  <p className="text-xs text-slate-600">
                    <strong>
                      {adminCheckinProgress.checkedInCount}/
                      {adminCheckinProgress.expectedCount}
                    </strong>{' '}
                    active staff checked in today ({adminCheckinProgress.onLeaveCount}{' '}
                    on approved leave)
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pendingLeaveRequests.length > 0 && (
                <StatusBadge variant="warning">
                  {pendingLeaveRequests.length} Leave Pending
                </StatusBadge>
              )}
              <button
                type="button"
                data-testid="leaves-approval-history-btn"
                onClick={() => {
                  setLeavesHistoryFilter('all');
                  setLeavesHistoryOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B2545]/25 bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] transition hover:bg-slate-100"
              >
                <History className="h-3.5 w-3.5" />
                <span>Leaves Approval History</span>
                {reviewedLeaves.length > 0 && (
                  <span className="rounded-full bg-[#0B2545] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums">
                    {reviewedLeaves.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {pendingLeaveRequests.length === 0 ? (
            <p className="pt-3 text-xs text-slate-500">
              No pending staff leave requests. Approved leave dates automatically protect staff streaks and exempt working-day totals.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {pendingLeaveRequests.map((lr) => {
                const emp = employeesById[lr.employee_id];
                const busy = reviewingLeaveId === lr.id;
                return (
                  <div
                    key={lr.id}
                    data-testid={`overview-leave-item-${lr.id}`}
                    className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-[#0F172A]">
                        {emp?.full_name ?? 'Staff Member'}{' '}
                        <span className="font-mono text-[11px] font-normal text-slate-500">
                          ({emp?.hsg_id ?? '—'})
                        </span>
                      </p>
                      <p className="text-slate-600">
                        <span className="font-semibold uppercase">
                          {lr.leave_type.replace('_', ' ')}
                        </span>{' '}
                        · {lr.start_date} to {lr.end_date} · {lr.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`overview-approve-leave-${lr.id}`}
                        disabled={busy || !onReviewLeaveRequest}
                        onClick={() =>
                          void handleLeaveDecision(lr.id, 'approved')
                        }
                        className="rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                      >
                        Approve Leave
                      </button>
                      <button
                        type="button"
                        data-testid={`overview-decline-leave-${lr.id}`}
                        disabled={busy || !onReviewLeaveRequest}
                        onClick={() =>
                          void handleLeaveDecision(lr.id, 'rejected')
                        }
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Pending Check-Out Closure Notifications (Request DOC Queue) */}
      <section
        id="admin-doc-requests-panel"
        data-testid="admin-doc-requests-panel"
        className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm"
      >
        <div className="flex flex-col gap-2 border-b border-[#E2E8F0] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-2.5">
            <Bell
              className={`h-5 w-5 ${
                pendingDocRequests.length > 0
                  ? 'text-[#D97706]'
                  : 'text-[#0B2545]'
              }`}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#0B2545]">
                  Pending Check-Out Closure Notifications (Request DOC)
                </h3>
                {pendingDocRequests.length > 0 && (
                  <StatusBadge variant="warning">
                    {pendingDocRequests.length} Awaiting Review
                  </StatusBadge>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Staff who checked in without Check-Out stay as Pending Check-Out on the calendar until approved here.
              </p>
            </div>
          </div>
        </div>

        {docActionError && (
          <div
            role="alert"
            className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 sm:mx-5"
          >
            {docActionError}
          </div>
        )}

        {pendingDocRequests.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <FileCheck2 className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              No pending DOC closure requests
            </p>
            <p className="text-xs text-slate-500">
              Submitted Check-Out closure requests from field staff will appear here for verification.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {pendingDocRequests.map((rec) => {
              const emp = employeesById[rec.employee_id];
              const school = schoolsById[rec.school_id];
              const preview = selfiePreviews[rec.id];
              const isBusy = reviewingDocId === rec.id;

              return (
                <div
                  key={rec.id}
                  data-testid={`doc-request-item-${rec.id}`}
                  className="space-y-3 px-4 py-4 sm:px-5"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge variant="warning">
                          Pending Check-Out
                        </StatusBadge>
                        <StatusBadge variant="info">
                          Requested:{' '}
                          {(rec.doc_requested_attendance_type ??
                            rec.attendance_type) === 'half_day'
                            ? 'Half Day'
                            : 'Full Day'}
                        </StatusBadge>
                        <span className="font-mono text-xs font-bold text-[#0B2545]">
                          {rec.attendance_date}
                        </span>
                      </div>

                      <div>
                        <p className="text-sm font-bold text-[#0F172A]">
                          {emp?.full_name ?? 'Staff Member'}{' '}
                          <span className="font-mono text-xs font-semibold text-slate-500">
                            ({emp?.hsg_id ?? '—'})
                          </span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {emp?.designation ?? 'Staff'} ·{' '}
                          {school?.name ?? rec.school_id}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          Check-In (IST):{' '}
                          <strong className="tabular-nums text-[#0F172A]">
                            {formatIstDateTime(rec.checkin_at)}
                          </strong>
                        </span>
                        {rec.checkin_geofence_status && (
                          <StatusBadge
                            variant={
                              rec.checkin_geofence_status === 'inside'
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {rec.checkin_geofence_status}
                          </StatusBadge>
                        )}
                        {rec.doc_requested_at && (
                          <span className="text-[11px] text-slate-500">
                            Requested: {formatIstDateTime(rec.doc_requested_at)}
                          </span>
                        )}
                      </div>

                      <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-[#92400E]">
                        <strong className="font-semibold">Staff Reason:</strong>{' '}
                        {rec.doc_request_reason?.trim() || 'No reason text supplied.'}
                      </p>

                      {preview && (
                        <div className="pt-1">
                          {preview.loading ? (
                            <p className="text-[11px] text-slate-500">
                              Loading signed Check-In selfie...
                            </p>
                          ) : preview.error ? (
                            <p className="text-[11px] text-rose-600">
                              {preview.error}
                            </p>
                          ) : preview.url ? (
                            <div className="space-y-1.5">
                              <button
                                type="button"
                                data-testid={`overview-selfie-expand-${rec.id}`}
                                onClick={() =>
                                  setExpandedOverviewSelfie({
                                    url: preview.url!,
                                    staffName:
                                      emp?.full_name ?? rec.employee_id,
                                    schoolName: school?.name ?? rec.school_id,
                                    date: rec.attendance_date,
                                  })
                                }
                                aria-label="Open Check-In selfie full page"
                                className="block cursor-zoom-in overflow-hidden rounded-lg border border-[#E2E8F0] bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
                              >
                                <img
                                  src={preview.url}
                                  alt="Check-In verification selfie"
                                  className="h-36 w-48 object-contain"
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedOverviewSelfie({
                                    url: preview.url!,
                                    staffName:
                                      emp?.full_name ?? rec.employee_id,
                                    schoolName: school?.name ?? rec.school_id,
                                    date: rec.attendance_date,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2545] hover:bg-slate-50"
                              >
                                <Maximize2 className="h-3 w-3" />
                                Full Page
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col gap-2 sm:min-w-64">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleLoadCheckinSelfie(rec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-100"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          View Check-In Selfie
                        </button>
                      </div>

                      <input
                        type="text"
                        aria-label={`Review note for ${emp?.full_name ?? rec.id}`}
                        value={docReviewNotes[rec.id] ?? ''}
                        onChange={(e) =>
                          setDocReviewNotes((prev) => ({
                            ...prev,
                            [rec.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional review note (visible to staff)"
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
                      />

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`doc-approve-full-${rec.id}`}
                          disabled={isBusy || !onReviewDocClosure}
                          onClick={() =>
                            void handleDocReview(rec, 'approved', 'full_day')
                          }
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#15803D] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve Full Day
                        </button>
                        <button
                          type="button"
                          data-testid={`doc-approve-half-${rec.id}`}
                          disabled={isBusy || !onReviewDocClosure}
                          onClick={() =>
                            void handleDocReview(rec, 'approved', 'half_day')
                          }
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-emerald-100 disabled:opacity-60"
                        >
                          Approve Half Day
                        </button>
                        <button
                          type="button"
                          data-testid={`doc-reject-${rec.id}`}
                          disabled={isBusy || !onReviewDocClosure}
                          onClick={() => void handleDocReview(rec, 'rejected')}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Real-time Security & Cheat Alert Feed */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-hsg-saffron" />
            <div>
              <h3 className="text-base font-bold text-hsg-navy">
                Security &amp; Anti-Cheat Alert Feed
              </h3>
              <p className="text-xs text-slate-500">
                Mock GPS detections, strict geofence bypass attempts, impossible
                travel &amp; short shifts
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter alert severity"
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as 'all' | AlertSeverity)
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={showResolved}
                onChange={(e) => setShowResolved(e.target.checked)}
                className="rounded border-slate-300 text-hsg-navy"
              />
              Show Resolved
            </label>
          </div>
        </div>

        {actionError && (
          <div className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {actionError}
          </div>
        )}

        {filteredAlerts.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-hsg-green/70" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              No matching security alerts
            </p>
            <p className="text-xs text-slate-500">
              {showResolved
                ? 'No security alerts have been logged for the selected severity.'
                : 'All active anti-cheat alerts are currently resolved.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAlerts.map((alert) => {
              const emp = alert.employee_id
                ? employeesById[alert.employee_id]
                : undefined;
              const school = alert.school_id
                ? schoolsById[alert.school_id]
                : undefined;

              return (
                <div
                  key={alert.id}
                  data-testid={`cheat-alert-${alert.id}`}
                  className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between ${
                    alert.resolved ? 'bg-slate-50/70 opacity-80' : 'bg-white'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge variant={severityVariant(alert.severity)}>
                        {alert.severity.toUpperCase()}
                      </StatusBadge>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                        {alert.alert_type}
                      </span>
                      <span className="text-sm font-bold text-slate-900">
                        {alert.title}
                      </span>
                    </div>

                    <p className="text-sm text-slate-700">{alert.description}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>
                        Staff:{' '}
                        <strong className="text-slate-700">
                          {emp ? `${emp.full_name} (${emp.hsg_id})` : alert.email}
                        </strong>
                      </span>
                      {school && (
                        <span>
                          School:{' '}
                          <strong className="text-slate-700">{school.name}</strong>
                        </span>
                      )}
                      {alert.distance_meters !== null && (
                        <span>
                          Distance:{' '}
                          <strong className="text-slate-700">
                            {Math.round(alert.distance_meters)} m
                          </strong>
                        </span>
                      )}
                      <span>IST: {formatIstDateTime(alert.created_at)}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {alert.resolved ? (
                      <StatusBadge variant="success">
                        Resolved{' '}
                        {alert.resolved_at
                          ? `(${formatIstDateTime(alert.resolved_at)})`
                          : ''}
                      </StatusBadge>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleResolve(alert.id)}
                        disabled={resolvingId === alert.id}
                        className="rounded-lg bg-hsg-navy px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-hsg-navy/90 disabled:opacity-60"
                      >
                        {resolvingId === alert.id ? 'Resolving...' : 'Resolve'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </>
      )}

      {expandedOverviewSelfie && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-Page Check-In Selfie Viewer"
          data-testid="overview-selfie-fullscreen-modal"
          className="no-print fixed inset-0 z-[70] flex flex-col bg-slate-950/95 text-white backdrop-blur-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-950/80 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">
                {expandedOverviewSelfie.staffName} ·{' '}
                {expandedOverviewSelfie.schoolName}
              </p>
              <p className="text-[11px] text-slate-300 tabular-nums">
                Check-In Verification Selfie · {expandedOverviewSelfie.date}
              </p>
            </div>
            <button
              type="button"
              data-testid="overview-selfie-fullscreen-close-btn"
              onClick={() => setExpandedOverviewSelfie(null)}
              aria-label="Close full-page selfie viewer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-red-400/50 bg-red-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-red-500"
            >
              <X className="h-4 w-4" />
              Close
            </button>
          </div>
          <div
            onClick={() => setExpandedOverviewSelfie(null)}
            className="flex min-h-0 flex-1 cursor-pointer items-center justify-center p-3 sm:p-8"
          >
            <img
              src={expandedOverviewSelfie.url}
              alt="Full page Check-In selfie"
              onClick={(e) => e.stopPropagation()}
              className="max-h-full max-w-full cursor-default rounded-2xl border border-white/15 bg-black object-contain shadow-2xl"
            />
          </div>
        </div>
      )}

      {leavesHistoryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Leaves Approval History"
          data-testid="leaves-approval-history-modal"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
        >
          <div className="flex max-h-[86dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center gap-2.5">
                <History className="h-5 w-5 text-[#0B2545]" />
                <div>
                  <h3 className="text-sm font-bold text-[#0B2545] sm:text-base">
                    Leaves Approval History
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Review Approved Leaves and Declined Leaves processed by State HQ
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="leaves-approval-history-close-btn"
                onClick={() => setLeavesHistoryOpen(false)}
                aria-label="Close leaves approval history"
                className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 sm:px-5">
              <button
                type="button"
                data-testid="leaves-history-filter-all"
                onClick={() => setLeavesHistoryFilter('all')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  leavesHistoryFilter === 'all'
                    ? 'bg-[#0B2545] text-white shadow-sm'
                    : 'border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                All Reviewed ({reviewedLeaves.length})
              </button>
              <button
                type="button"
                data-testid="leaves-history-filter-approved"
                onClick={() => setLeavesHistoryFilter('approved')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  leavesHistoryFilter === 'approved'
                    ? 'bg-[#15803D] text-white shadow-sm'
                    : 'border border-emerald-200 bg-emerald-50 text-[#15803D] hover:bg-emerald-100'
                }`}
              >
                Approved Leaves ({approvedLeaves.length})
              </button>
              <button
                type="button"
                data-testid="leaves-history-filter-declined"
                onClick={() => setLeavesHistoryFilter('rejected')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  leavesHistoryFilter === 'rejected'
                    ? 'bg-rose-700 text-white shadow-sm'
                    : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                Declined Leaves ({declinedLeaves.length})
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              {filteredHistoryLeaves.length === 0 ? (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-10 text-center text-xs text-slate-500">
                  {leavesHistoryFilter === 'approved'
                    ? 'No approved leaves recorded yet.'
                    : leavesHistoryFilter === 'rejected'
                      ? 'No declined leaves recorded yet.'
                      : 'No approved or declined leave history recorded yet.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-[#E2E8F0] bg-white">
                  {filteredHistoryLeaves.map((lr) => {
                    const emp = employeesById[lr.employee_id];
                    const isApproved = lr.status === 'approved';
                    return (
                      <div
                        key={lr.id}
                        data-testid={`leaves-history-item-${lr.id}`}
                        className="space-y-1.5 px-4 py-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-bold text-[#0F172A]">
                              {emp?.full_name ?? 'Staff Member'}
                            </span>{' '}
                            <span className="font-mono text-[11px] text-slate-500">
                              ({emp?.hsg_id ?? '—'})
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge variant="info">
                              {lr.leave_type.replace('_', ' ')}
                            </StatusBadge>
                            <StatusBadge
                              variant={isApproved ? 'success' : 'danger'}
                            >
                              {isApproved ? 'Approved' : 'Declined'}
                            </StatusBadge>
                          </div>
                        </div>
                        <p className="font-mono text-[11px] font-semibold text-[#0B2545]">
                          {lr.start_date}
                          {lr.end_date !== lr.start_date
                            ? ` to ${lr.end_date}`
                            : ''}
                        </p>
                        <p className="text-slate-700">{lr.reason}</p>
                        {(lr.reviewed_by || lr.reviewed_at || lr.review_notes) && (
                          <p className="text-[11px] text-slate-500">
                            {isApproved ? 'Approved' : 'Declined'}
                            {lr.reviewed_by ? ` by ${lr.reviewed_by}` : ''}
                            {lr.reviewed_at
                              ? ` · IST ${formatIstDateTime(lr.reviewed_at)}`
                              : ''}
                            {lr.review_notes ? ` · Note: ${lr.review_notes}` : ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

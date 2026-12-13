import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPinOff,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type {
  AlertSeverity,
  AttendanceRecord,
  CheatAlert,
  Employee,
  School,
} from '../../types/domain';
import { formatIstDateTime, getIstDateString } from '../../services/monthlyReport';
import { KpiRowSkeleton, TableRowsSkeleton } from '../common/SkeletonLoaders';
import { StatusBadge } from '../common/StatusBadge';

export interface AdminOverviewTabProps {
  employees: Employee[];
  schools: School[];
  records: AttendanceRecord[];
  alerts: CheatAlert[];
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
  onResolveAlert,
  onRefresh,
  loading = false,
}) => {
  const [showResolved, setShowResolved] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
    const checkedOutToday = todayRecords.filter((r) => r.checkout_at !== null).length;

    const fullDayToday = todayRecords.filter(
      (r) => r.checkin_at !== null && r.attendance_type === 'full_day'
    ).length;
    const halfDayToday = todayRecords.filter(
      (r) => r.checkin_at !== null && r.attendance_type === 'half_day'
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
    </div>
  );
};

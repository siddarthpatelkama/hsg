import React, { useMemo } from 'react';
import {
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  Clock,
  Navigation,
  ShieldCheck,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CheatAlert,
  Employee,
  EmployeeMetricsSummary,
  Holiday,
  LeaveRequest,
  PushCoverageSummary,
  School,
  WorkingDayOverride,
  WorkingDaysMode,
} from '../../types/domain';
import {
  buildEmployeeApprovedLeaveDateMap,
  computeMonthlyWorkingDays,
  formatHHMMTo12Hour,
  getIstDateString,
  getIstTimeHHMM,
  isAttendanceCompleted,
  isAttendancePendingCheckout,
  isCheckinAfterCutoff,
} from '../../services/monthlyReport';

export interface AdminOperationsAnalyticsProps {
  employees: Employee[];
  schools: School[];
  records: AttendanceRecord[];
  alerts: CheatAlert[];
  holidays?: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  pushCoverage?: PushCoverageSummary | null;
  summary: EmployeeMetricsSummary;
  scopeMode: 'month' | 'date';
  selectedMonth: string;
  selectedDate: string;
  isAllEmployees: boolean;
  selectedEmployee: Employee | null;
  checkinCutoffIst?: string;
  workingDaysMode?: WorkingDaysMode;
  onOpenPublicAnalytics?: () => void;
}

function formatHour12Short(hour24: number): string {
  const period = hour24 >= 12 ? 'p' : 'a';
  const h12 = hour24 % 12 || 12;
  return `${h12}${period}`;
}

export const AdminOperationsAnalytics: React.FC<
  AdminOperationsAnalyticsProps
> = ({
  employees,
  schools,
  records,
  alerts,
  holidays = [],
  workingDayOverrides = [],
  leaveRequests = [],
  pushCoverage = null,
  summary,
  scopeMode,
  selectedMonth,
  selectedDate,
  isAllEmployees,
  selectedEmployee,
  checkinCutoffIst = '09:30',
  workingDaysMode = 'mon_sat',
  onOpenPublicAnalytics,
}) => {
  const scopeLabel = scopeMode === 'month' ? selectedMonth : selectedDate;

  const targetEmployees = useMemo(() => {
    if (!isAllEmployees && selectedEmployee) {
      return [selectedEmployee];
    }
    return employees.filter((e) => e.approval_status === 'approved');
  }, [employees, isAllEmployees, selectedEmployee]);

  const targetEmployeeIds = useMemo(
    () => new Set(targetEmployees.map((e) => e.id)),
    [targetEmployees]
  );

  const scopedRecords = useMemo(() => {
    return records.filter((rec) => {
      if (!targetEmployeeIds.has(rec.employee_id)) return false;
      return scopeMode === 'month'
        ? rec.attendance_date.startsWith(selectedMonth)
        : rec.attendance_date === selectedDate;
    });
  }, [records, scopeMode, selectedDate, selectedMonth, targetEmployeeIds]);

  const scopedAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      const dateStr = getIstDateString(new Date(alert.created_at));
      const inScope =
        scopeMode === 'month'
          ? dateStr.startsWith(selectedMonth)
          : dateStr === selectedDate;
      if (!inScope) return false;
      if (isAllEmployees) return true;
      if (!selectedEmployee) return false;
      return (
        alert.employee_id === selectedEmployee.id ||
        alert.email.toLowerCase() === selectedEmployee.email.toLowerCase()
      );
    });
  }, [
    alerts,
    isAllEmployees,
    scopeMode,
    selectedDate,
    selectedEmployee,
    selectedMonth,
  ]);

  const activeWorkingDays = useMemo(() => {
    if (scopeMode === 'date') {
      const dt = new Date(`${selectedDate}T00:00:00Z`);
      const dow = dt.getUTCDay();
      const hasOverride = workingDayOverrides.some(
        (o) => o.override_date === selectedDate
      );
      if (hasOverride) return [selectedDate];
      const isHoliday = holidays.some((h) => h.holiday_date === selectedDate);
      if (
        isHoliday ||
        dow === 0 ||
        (workingDaysMode === 'mon_fri' && dow === 6)
      ) {
        return [];
      }
      return [selectedDate];
    }
    const [yStr, mStr] = selectedMonth.split('-');
    return computeMonthlyWorkingDays(
      Number(yStr),
      Number(mStr),
      holidays,
      undefined,
      workingDaysMode,
      workingDayOverrides
    );
  }, [
    holidays,
    scopeMode,
    selectedDate,
    selectedMonth,
    workingDayOverrides,
    workingDaysMode,
  ]);

  const funnel = useMemo(() => {
    const leaveMap = buildEmployeeApprovedLeaveDateMap(leaveRequests);
    let expectedStaffDays = 0;
    let leaveDays = 0;

    targetEmployees.forEach((emp) => {
      const empLeaves = leaveMap.get(emp.id) ?? new Set<string>();
      activeWorkingDays.forEach((d) => {
        if (empLeaves.has(d)) {
          leaveDays += 1;
        } else {
          expectedStaffDays += 1;
        }
      });
    });

    const withCheckin = scopedRecords.filter((r) => Boolean(r.checkin_at));
    const completed = withCheckin.filter((r) => isAttendanceCompleted(r));
    const pendingDocOrOut = withCheckin.filter((r) =>
      isAttendancePendingCheckout(r)
    );
    const onTimeCompleted = completed.filter(
      (r) => !isCheckinAfterCutoff(r.checkin_at, checkinCutoffIst)
    );
    const lateCompleted = completed.filter((r) =>
      isCheckinAfterCutoff(r.checkin_at, checkinCutoffIst)
    );
    const onTimeTotal = withCheckin.filter(
      (r) => !isCheckinAfterCutoff(r.checkin_at, checkinCutoffIst)
    );
    const approvedDocCount = withCheckin.filter(
      (r) => r.doc_closure_status === 'approved'
    ).length;

    const coveredKey = new Set(
      withCheckin.map((r) => `${r.employee_id}:${r.attendance_date}`)
    );
    let missingDays = 0;
    targetEmployees.forEach((emp) => {
      const empLeaves = leaveMap.get(emp.id) ?? new Set<string>();
      activeWorkingDays.forEach((d) => {
        if (!empLeaves.has(d) && !coveredKey.has(`${emp.id}:${d}`)) {
          missingDays += 1;
        }
      });
    });

    const checkinsCount = withCheckin.length;
    const completedCount = completed.length;
    const shiftCompletionPct =
      checkinsCount > 0
        ? Math.round((completedCount / checkinsCount) * 1000) / 10
        : null;
    const onTimePct =
      checkinsCount > 0
        ? Math.round((onTimeTotal.length / checkinsCount) * 1000) / 10
        : null;

    return {
      expectedStaffDays,
      leaveDays,
      checkinsCount,
      completedCount,
      onTimeCompletedCount: onTimeCompleted.length,
      lateCompletedCount: lateCompleted.length,
      onTimeTotalCount: onTimeTotal.length,
      pendingCheckoutCount: pendingDocOrOut.length,
      approvedDocCount,
      missingDays,
      shiftCompletionPct,
      onTimePct,
    };
  }, [
    activeWorkingDays,
    checkinCutoffIst,
    leaveRequests,
    scopedRecords,
    targetEmployees,
  ]);

  const gpsStats = useMemo(() => {
    const accuracies: number[] = [];
    scopedRecords.forEach((r) => {
      if (typeof r.checkin_accuracy === 'number' && r.checkin_accuracy > 0) {
        accuracies.push(r.checkin_accuracy);
      }
      if (typeof r.checkout_accuracy === 'number' && r.checkout_accuracy > 0) {
        accuracies.push(r.checkout_accuracy);
      }
    });
    if (accuracies.length === 0) {
      summary.events.forEach((ev) => {
        if (
          ev.event_type === 'gps_acquire' &&
          typeof ev.accuracy === 'number' &&
          ev.accuracy > 0
        ) {
          accuracies.push(ev.accuracy);
        }
      });
    }
    accuracies.sort((a, b) => a - b);
    const median =
      accuracies.length > 0
        ? Math.round(accuracies[Math.floor(accuracies.length / 2)])
        : null;

    const offlineCount = scopedRecords.filter(
      (r) => r.is_offline_queued
    ).length;
    const aiPassedCount = scopedRecords.filter(
      (r) => r.ai_liveness_status === 'passed'
    ).length;

    return {
      medianAccuracyM: median,
      offlineCount,
      aiPassedCount,
    };
  }, [scopedRecords, summary.events]);

  const hourlyCadence = useMemo(() => {
    const hours = Array.from({ length: 13 }, (_, idx) => ({
      hour: idx + 7,
      checkins: 0,
      checkouts: 0,
    }));
    const byHour = new Map(hours.map((h) => [h.hour, h]));

    scopedRecords.forEach((rec) => {
      const inHHMM = getIstTimeHHMM(rec.checkin_at);
      if (inHHMM) {
        const h = Number(inHHMM.slice(0, 2));
        const clamped = Math.max(7, Math.min(19, h));
        const bucket = byHour.get(clamped);
        if (bucket) bucket.checkins += 1;
      }
      const outHHMM = getIstTimeHHMM(rec.checkout_at);
      if (outHHMM) {
        const h = Number(outHHMM.slice(0, 2));
        const clamped = Math.max(7, Math.min(19, h));
        const bucket = byHour.get(clamped);
        if (bucket) bucket.checkouts += 1;
      }
    });

    const maxVal = Math.max(
      1,
      ...hours.map((h) => Math.max(h.checkins, h.checkouts))
    );
    return { hours, maxVal };
  }, [scopedRecords]);

  const campusMatrix = useMemo(() => {
    const schoolsById = new Map(schools.map((s) => [s.id, s]));
    const rowsMap = new Map<
      string,
      {
        schoolId: string;
        schoolName: string;
        district: string;
        assignedCount: number;
        checkins: number;
        completed: number;
        onTime: number;
        exceptions: number;
        openAlerts: number;
      }
    >();

    const ensureSchool = (schoolId: string) => {
      const existing = rowsMap.get(schoolId);
      if (existing) return existing;
      const sch = schoolsById.get(schoolId);
      const next = {
        schoolId,
        schoolName: sch?.name ?? 'Assigned Campus',
        district: sch?.district || 'Telangana',
        assignedCount: 0,
        checkins: 0,
        completed: 0,
        onTime: 0,
        exceptions: 0,
        openAlerts: 0,
      };
      rowsMap.set(schoolId, next);
      return next;
    };

    targetEmployees.forEach((emp) => {
      if (emp.assigned_school_id) {
        ensureSchool(emp.assigned_school_id).assignedCount += 1;
      }
    });

    scopedRecords.forEach((rec) => {
      if (!rec.checkin_at) return;
      const row = ensureSchool(rec.school_id);
      row.checkins += 1;
      if (isAttendanceCompleted(rec)) row.completed += 1;
      if (!isCheckinAfterCutoff(rec.checkin_at, checkinCutoffIst)) {
        row.onTime += 1;
      }
      if (
        rec.checkin_geofence_status === 'outside_exception' ||
        rec.checkout_geofence_status === 'outside_exception'
      ) {
        row.exceptions += 1;
      }
    });

    scopedAlerts.forEach((al) => {
      if (!al.resolved && al.school_id) {
        ensureSchool(al.school_id).openAlerts += 1;
      }
    });

    return Array.from(rowsMap.values())
      .filter((r) => r.checkins > 0 || r.assignedCount > 0)
      .sort(
        (a, b) =>
          b.checkins - a.checkins || b.assignedCount - a.assignedCount
      )
      .slice(0, 12);
  }, [checkinCutoffIst, schools, scopedAlerts, scopedRecords, targetEmployees]);

  const funnelSegments = useMemo(() => {
    const total = Math.max(
      1,
      funnel.onTimeCompletedCount +
        funnel.lateCompletedCount +
        funnel.pendingCheckoutCount +
        funnel.leaveDays +
        funnel.missingDays
    );
    return {
      onTimePct: (funnel.onTimeCompletedCount / total) * 100,
      latePct: (funnel.lateCompletedCount / total) * 100,
      pendingPct: (funnel.pendingCheckoutCount / total) * 100,
      leavePct: (funnel.leaveDays / total) * 100,
      missingPct: (funnel.missingDays / total) * 100,
    };
  }, [funnel]);

  const approvedTotal = targetEmployees.length;
  const pushStaffCount = pushCoverage?.distinctStaffCount ?? 0;
  const pushCoveragePct =
    approvedTotal > 0
      ? Math.min(100, Math.round((pushStaffCount / approvedTotal) * 100))
      : null;

  return (
    <section
      data-testid="admin-operations-analytics"
      className="mt-8 space-y-6 border-t border-[#EAEAEA] pt-8"
    >
      {/* Clean Continuation Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-[#111827]">
            Operational Analytics &amp; Shift Integrity
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">
            Decision-grade ratios derived from live attendance punches, school
            geofences, camera captures, and push reachability for{' '}
            <span className="font-mono font-medium text-slate-700">
              {scopeLabel}
            </span>
            .
          </p>
        </div>

        <a
          href="/analytics"
          data-testid="open-public-analytics-link"
          onClick={(e) => {
            if (onOpenPublicAnalytics) {
              e.preventDefault();
              onOpenPublicAnalytics();
            }
          }}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-[#EAEAEA] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition hover:border-slate-300 hover:bg-[#FBFBFA] active:scale-[0.98]"
        >
          <span>Open Public Showcase (/analytics)</span>
          <ArrowUpRight className="h-3.5 w-3.5 text-slate-500" />
        </a>
      </div>

      {/* Unified Hairline KPI Ledger (4 Decision Ratios) */}
      <div className="grid grid-cols-1 divide-y divide-[#EAEAEA] rounded-xl border border-[#EAEAEA] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Shift completion</span>
            <CheckCircle2 className="h-4 w-4 text-[#15803D]" strokeWidth={1.75} />
          </div>
          <p
            data-testid="ops-shift-completion-pct"
            className="mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums text-[#111827]"
          >
            {funnel.shiftCompletionPct !== null
              ? `${funnel.shiftCompletionPct}%`
              : '—'}
          </p>
          <p className="mt-1.5 text-xs tabular-nums text-slate-500">
            {funnel.completedCount} completed / {funnel.checkinsCount} check-ins
            {funnel.pendingCheckoutCount > 0
              ? ` · ${funnel.pendingCheckoutCount} open`
              : ''}
          </p>
        </div>

        <div className="p-5 sm:border-t lg:border-t-0">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>On-time arrival</span>
            <Clock className="h-4 w-4 text-[#0B2545]" strokeWidth={1.75} />
          </div>
          <p
            data-testid="ops-ontime-pct"
            className="mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums text-[#111827]"
          >
            {funnel.onTimePct !== null ? `${funnel.onTimePct}%` : '—'}
          </p>
          <p className="mt-1.5 text-xs tabular-nums text-slate-500">
            {funnel.onTimeTotalCount} on or before{' '}
            {formatHHMMTo12Hour(checkinCutoffIst)} IST
          </p>
        </div>

        <div className="p-5 sm:border-t lg:border-t-0">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Signal &amp; camera health</span>
            <Navigation className="h-4 w-4 text-slate-600" strokeWidth={1.75} />
          </div>
          <p className="mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums text-[#111827]">
            {summary.cameraCompletionPct !== null
              ? `${summary.cameraCompletionPct}%`
              : '—'}
          </p>
          <p className="mt-1.5 text-xs tabular-nums text-slate-500">
            Camera capture · GPS p50{' '}
            {gpsStats.medianAccuracyM !== null
              ? `±${gpsStats.medianAccuracyM} m`
              : '—'}
          </p>
        </div>

        <div className="p-5 sm:border-t lg:border-t-0">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Push &amp; vault status</span>
            <BellRing className="h-4 w-4 text-[#B45309]" strokeWidth={1.75} />
          </div>
          <p className="mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums text-[#111827]">
            {pushCoveragePct !== null ? `${pushCoveragePct}%` : '—'}
          </p>
          <p className="mt-1.5 text-xs tabular-nums text-slate-500">
            {pushStaffCount}/{approvedTotal} FCM active ·{' '}
            {gpsStats.offlineCount} offline sealed
          </p>
        </div>
      </div>

      {/* Funnel + IST Time-of-Day Punch Cadence */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#EAEAEA] bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#111827]">
                Roll-Call Compliance Funnel
              </h4>
              <p className="mt-0.5 text-xs text-slate-500">
                {activeWorkingDays.length} working day(s) ·{' '}
                {funnel.expectedStaffDays} expected staff-days
              </p>
            </div>
            <ShieldCheck
              className="h-4 w-4 shrink-0 text-slate-400"
              strokeWidth={1.75}
            />
          </div>

          <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded bg-[#F1F5F9]">
            <div
              className="bg-[#15803D]"
              style={{ width: `${funnelSegments.onTimePct}%` }}
              title={`On-time complete: ${funnel.onTimeCompletedCount}`}
            />
            <div
              className="bg-[#0B2545]"
              style={{ width: `${funnelSegments.latePct}%` }}
              title={`Late complete: ${funnel.lateCompletedCount}`}
            />
            <div
              className="bg-[#D97706]"
              style={{ width: `${funnelSegments.pendingPct}%` }}
              title={`Pending Check-Out / DOC: ${funnel.pendingCheckoutCount}`}
            />
            <div
              className="bg-[#64748B]"
              style={{ width: `${funnelSegments.leavePct}%` }}
              title={`Approved leave: ${funnel.leaveDays}`}
            />
            <div
              className="bg-[#E11D48]/60"
              style={{ width: `${funnelSegments.missingPct}%` }}
              title={`Unaccounted missing: ${funnel.missingDays}`}
            />
          </div>

          <dl className="mt-4 divide-y divide-[#EAEAEA] text-xs">
            <div className="flex items-center justify-between py-2">
              <dt className="flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-sm bg-[#15803D]" />
                On-time completed shifts
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-[#111827]">
                {funnel.onTimeCompletedCount}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-sm bg-[#0B2545]" />
                Late check-in completed shifts
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-[#111827]">
                {funnel.lateCompletedCount}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-sm bg-[#D97706]" />
                Pending check-out / DOC closure
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-[#B45309]">
                {funnel.pendingCheckoutCount}
                {funnel.approvedDocCount > 0
                  ? ` (${funnel.approvedDocCount} DOC closed)`
                  : ''}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-sm bg-[#64748B]" />
                Approved leave days (exempt)
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-slate-700">
                {funnel.leaveDays}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-sm bg-[#E11D48]/70" />
                Unexplained missing check-ins
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-[#B91C1C]">
                {funnel.missingDays}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-[#EAEAEA] bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#111827]">
                Hourly Punch Cadence (IST)
              </h4>
              <p className="mt-0.5 text-xs text-slate-500">
                Arrival vs departure hours — tracks reminder effectiveness across
                campus shifts
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#0B2545]" />
                Check-In
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#D97706]" />
                Check-Out
              </span>
            </div>
          </div>

          {scopedRecords.length === 0 ? (
            <div className="mt-8 flex h-32 items-center justify-center rounded-lg border border-dashed border-[#EAEAEA] bg-[#FAFAFA] text-xs text-slate-500">
              No attendance punch timestamps recorded in {scopeLabel}.
            </div>
          ) : (
            <div className="mt-6 flex items-end gap-2 overflow-x-auto pb-1">
              {hourlyCadence.hours.map((slot) => {
                const inHeight =
                  slot.checkins > 0
                    ? Math.max(
                        6,
                        Math.round((slot.checkins / hourlyCadence.maxVal) * 92)
                      )
                    : 2;
                const outHeight =
                  slot.checkouts > 0
                    ? Math.max(
                        6,
                        Math.round((slot.checkouts / hourlyCadence.maxVal) * 92)
                      )
                    : 2;
                return (
                  <div
                    key={slot.hour}
                    className="flex min-w-[34px] flex-1 flex-col items-center gap-1.5"
                  >
                    <div className="flex h-28 items-end gap-1">
                      <div
                        className="w-2.5 rounded-t bg-[#0B2545]"
                        style={{ height: `${inHeight}px` }}
                        title={`${formatHour12Short(slot.hour)} check-ins: ${slot.checkins}`}
                      />
                      <div
                        className="w-2.5 rounded-t bg-[#D97706]"
                        style={{ height: `${outHeight}px` }}
                        title={`${formatHour12Short(slot.hour)} check-outs: ${slot.checkouts}`}
                      />
                    </div>
                    <span className="font-mono text-[10px] tabular-nums text-slate-500">
                      {formatHour12Short(slot.hour)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EAEAEA] pt-3 text-[11px] text-slate-500">
            <span>
              AI face liveness verified:{' '}
              <strong className="font-mono text-[#111827]">
                {gpsStats.aiPassedCount}
              </strong>
            </span>
            <span>
              Offline keystore synced:{' '}
              <strong className="font-mono text-[#111827]">
                {gpsStats.offlineCount}
              </strong>
            </span>
            <span>
              Reminder peaks: 8:30–9:30 AM &amp; 3:30–4:30 PM IST
            </span>
          </div>
        </div>
      </div>

      {/* Campus Health Matrix */}
      <div className="overflow-hidden rounded-xl border border-[#EAEAEA] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEAEA] px-5 py-3.5">
          <div>
            <h4 className="text-sm font-semibold text-[#111827]">
              Campus &amp; Geofence Health Matrix
            </h4>
            <p className="mt-0.5 text-xs text-slate-500">
              Identifies schools needing GPS pin recalibration or check-out
              follow-up
            </p>
          </div>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {campusMatrix.length} active campus(es)
          </span>
        </div>

        {campusMatrix.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            No school activity found in {scopeLabel}.
          </p>
        ) : (
          <>
            <div className="divide-y divide-[#EAEAEA] sm:hidden">
              {campusMatrix.map((row) => {
                const compPct =
                  row.checkins > 0
                    ? Math.round((row.completed / row.checkins) * 100)
                    : null;
                return (
                  <div
                    key={`mob-${row.schoolId}`}
                    className="space-y-2 px-4 py-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#111827]">
                          {row.schoolName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {row.district}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#111827]">
                        {compPct !== null ? `${compPct}%` : '—'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-600 tabular-nums">
                      <span>Staff: {row.assignedCount}</span>
                      <span>Punches: {row.checkins}</span>
                      <span>Exceptions: {row.exceptions}</span>
                      <span>Alerts: {row.openAlerts}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="min-w-full divide-y divide-[#EAEAEA] text-left text-xs">
                <thead className="bg-[#FAFAFA] text-[11px] font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Campus</th>
                    <th className="px-3 py-2.5">District</th>
                    <th className="px-3 py-2.5 text-right">Assigned</th>
                    <th className="px-3 py-2.5 text-right">Check-Ins</th>
                    <th className="px-3 py-2.5 text-right">Shift Complete</th>
                    <th className="px-3 py-2.5 text-right">On-Time</th>
                    <th className="px-3 py-2.5 text-right">Exceptions</th>
                    <th className="px-5 py-2.5 text-right">Open Alerts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAEA] bg-white">
                  {campusMatrix.map((row) => {
                    const compPct =
                      row.checkins > 0
                        ? Math.round((row.completed / row.checkins) * 100)
                        : null;
                    const onTimePct =
                      row.checkins > 0
                        ? Math.round((row.onTime / row.checkins) * 100)
                        : null;
                    return (
                      <tr
                        key={row.schoolId}
                        className="transition hover:bg-[#FAFAFA]"
                      >
                        <td className="px-5 py-2.5 font-medium text-[#111827]">
                          {row.schoolName}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {row.district}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {row.assignedCount}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#111827]">
                          {row.checkins}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                          {compPct !== null ? `${compPct}%` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#0B2545]">
                          {onTimePct !== null ? `${onTimePct}%` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#B45309]">
                          {row.exceptions}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#B91C1C]">
                          {row.openAlerts}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
};

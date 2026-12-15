import {
  DESIGNATIONS,
  type ApprovalStatus,
  type AttendanceRecord,
  type DailyTelemetrySummary,
  type Designation,
  type Employee,
  type Holiday,
  type LeaveRequest,
  type MonthlyEmployeeSummary,
  type MonthlyStaffRankEntry,
  type MonthlyStaffSummary,
  type School,
  type StreakMetrics,
  type TelemetryEvent,
  type WorkingDayOverride,
  type WorkingDaysMode,
} from '../types/domain';

const HHMM_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function getIstTimeHHMM(
  iso: string | null | undefined
): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}

export function formatHHMMTo12Hour(hhmm: string): string {
  if (!HHMM_REGEX.test(hhmm)) return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr);
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${period}`;
}

/**
 * Attendance counts as worked/complete ONLY when Check-In is present AND
 * either Check-Out is recorded OR a State HQ Admin approved a Request DOC closure.
 */
export function isAttendanceCompleted(
  record:
    | Pick<AttendanceRecord, 'checkin_at' | 'checkout_at' | 'doc_closure_status'>
    | null
    | undefined
): boolean {
  if (!record || !record.checkin_at) return false;
  return Boolean(record.checkout_at || record.doc_closure_status === 'approved');
}

export function isAttendancePendingCheckout(
  record:
    | Pick<AttendanceRecord, 'checkin_at' | 'checkout_at' | 'doc_closure_status'>
    | null
    | undefined
): boolean {
  if (!record || !record.checkin_at) return false;
  return !record.checkout_at && record.doc_closure_status !== 'approved';
}

export function isCheckinAfterCutoff(
  iso: string | null | undefined,
  cutoffHHMM = '09:30'
): boolean {
  if (!HHMM_REGEX.test(cutoffHHMM)) return false;
  const hhmm = getIstTimeHHMM(iso);
  if (!hhmm) return false;
  return hhmm > cutoffHHMM;
}

export function isFullDayCheckoutBeforeTiming(
  iso: string | null | undefined,
  fullDayAfterHHMM = '15:30',
  attendanceType: 'full_day' | 'half_day' = 'full_day'
): boolean {
  if (attendanceType !== 'full_day') return false;
  if (!HHMM_REGEX.test(fullDayAfterHHMM)) return false;
  const hhmm = getIstTimeHHMM(iso);
  if (!hhmm) return false;
  return hhmm < fullDayAfterHHMM;
}

export function getIstDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function computeMonthlyWorkingDays(
  year: number,
  month1To12: number,
  holidays: Holiday[],
  upToIsoDate?: string,
  workingDaysMode: WorkingDaysMode = 'mon_sat',
  workingDayOverrides: WorkingDayOverride[] = []
): string[] {
  if (month1To12 < 1 || month1To12 > 12 || !Number.isInteger(year)) {
    return [];
  }

  const todayIst = getIstDateString();
  const [curYearStr, curMonthStr] = todayIst.split('-');
  const curYear = Number(curYearStr);
  const curMonth = Number(curMonthStr);

  let effectiveCap: string | null = null;
  if (upToIsoDate) {
    effectiveCap = upToIsoDate;
  } else if (year > curYear || (year === curYear && month1To12 > curMonth)) {
    return [];
  } else if (year === curYear && month1To12 === curMonth) {
    effectiveCap = todayIst;
  }

  const holidaySet = new Set(holidays.map((h) => h.holiday_date));
  const overrideSet = new Set(workingDayOverrides.map((o) => o.override_date));
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const monthStr = String(month1To12).padStart(2, '0');
  const workingDays: string[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(Date.UTC(year, month1To12 - 1, day));
    const dayOfWeek = dt.getUTCDay();
    const iso = `${year}-${monthStr}-${String(day).padStart(2, '0')}`;
    if (effectiveCap && iso > effectiveCap) {
      continue;
    }

    if (overrideSet.has(iso)) {
      workingDays.push(iso);
      continue;
    }

    if (dayOfWeek === 0 || (workingDaysMode === 'mon_fri' && dayOfWeek === 6)) {
      continue;
    }
    if (holidaySet.has(iso)) {
      continue;
    }
    workingDays.push(iso);
  }

  return workingDays;
}

export function buildEmployeeApprovedLeaveDateMap(
  leaveRequests: LeaveRequest[] = []
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const lr of leaveRequests) {
    if (lr.status !== 'approved') continue;
    const dates = getDateRangeInclusive(lr.start_date, lr.end_date, 90);
    let set = map.get(lr.employee_id);
    if (!set) {
      set = new Set();
      map.set(lr.employee_id, set);
    }
    dates.forEach((d) => set!.add(d));
  }
  return map;
}

export function computeMonthlyStaffReport(params: {
  year: number;
  month1To12: number;
  employees: Employee[];
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  telemetryEvents?: TelemetryEvent[];
  dailyTelemetrySummaries?: DailyTelemetrySummary[];
  monthlyEmployeeSummaries?: MonthlyEmployeeSummary[];
  upToIsoDate?: string;
  workingDaysMode?: WorkingDaysMode;
}): MonthlyStaffSummary[] {
  const {
    year,
    month1To12,
    employees,
    records,
    holidays,
    workingDayOverrides = [],
    leaveRequests = [],
    telemetryEvents = [],
    dailyTelemetrySummaries = [],
    monthlyEmployeeSummaries = [],
    upToIsoDate,
    workingDaysMode = 'mon_sat',
  } = params;

  const leaveMap = buildEmployeeApprovedLeaveDateMap(leaveRequests);

  const workingDays = computeMonthlyWorkingDays(
    year,
    month1To12,
    holidays,
    upToIsoDate,
    workingDaysMode,
    workingDayOverrides
  );
  const monthKey = `${year}-${String(month1To12).padStart(2, '0')}`;
  const monthPrefix = `${monthKey}-`;

  const approvedEmployees = employees.filter(
    (emp) => emp.approval_status === 'approved'
  );

  return approvedEmployees.map((emp) => {
    const empRecords = records.filter(
      (rec) =>
        rec.employee_id === emp.id &&
        rec.attendance_date.startsWith(monthPrefix)
    );
    const completedRecords = empRecords.filter((rec) =>
      isAttendanceCompleted(rec)
    );
    const pendingCheckoutDays = empRecords.filter((rec) =>
      isAttendancePendingCheckout(rec)
    ).length;

    const fullDays = completedRecords.filter(
      (rec) => rec.attendance_type === 'full_day'
    ).length;
    const halfDays = completedRecords.filter(
      (rec) => rec.attendance_type === 'half_day'
    ).length;

    const workedDates = new Set(
      completedRecords.map((rec) => rec.attendance_date)
    );
    const empLeaveDates = leaveMap.get(emp.id) ?? new Set<string>();
    const empWorkingDays = workingDays.filter((d) => !empLeaveDates.has(d));
    const missingDates = empWorkingDays.filter((d) => !workedDates.has(d));

    const exceptionCount = empRecords.filter(
      (rec) =>
        rec.checkin_geofence_status === 'outside_exception' ||
        rec.checkout_geofence_status === 'outside_exception'
    ).length;

    const empTelemetry = telemetryEvents.filter(
      (ev) =>
        (ev.employee_id === emp.id ||
          ev.email.trim().toLowerCase() === emp.email.trim().toLowerCase()) &&
        ev.event_date.startsWith(monthPrefix)
    );
    const empDailySummaries = dailyTelemetrySummaries.filter(
      (ds) =>
        ds.employee_id === emp.id && ds.summary_date.startsWith(monthPrefix)
    );

    const rawByDate = new Map<string, { opens: number; blocks: number }>();
    empTelemetry.forEach((ev) => {
      const cur = rawByDate.get(ev.event_date) ?? { opens: 0, blocks: 0 };
      if (ev.event_type === 'app_open') cur.opens += 1;
      if (ev.event_type === 'geofence_blocked') cur.blocks += 1;
      rawByDate.set(ev.event_date, cur);
    });

    const summaryByDate = new Map(
      empDailySummaries.map((ds) => [ds.summary_date, ds])
    );
    const mergedDates = new Set([
      ...rawByDate.keys(),
      ...summaryByDate.keys(),
    ]);

    let blockedEventsCount = 0;
    let totalAppOpens = 0;

    if (mergedDates.size > 0) {
      mergedDates.forEach((d) => {
        const raw = rawByDate.get(d);
        const daily = summaryByDate.get(d);
        totalAppOpens += Math.max(daily?.app_opens ?? 0, raw?.opens ?? 0);
        blockedEventsCount += Math.max(
          daily?.geofence_blocks ?? 0,
          raw?.blocks ?? 0
        );
      });
    } else {
      const monthSnap = monthlyEmployeeSummaries.find(
        (ms) => ms.employee_id === emp.id && ms.summary_month === monthKey
      );
      if (monthSnap) {
        totalAppOpens = monthSnap.app_opens;
        blockedEventsCount = monthSnap.geofence_blocks;
      }
    }

    return {
      employee_id: emp.id,
      full_name: emp.full_name,
      hsg_id: emp.hsg_id,
      email: emp.email,
      designation: emp.designation,
      working_days_in_scope: empWorkingDays.length,
      days_worked: workedDates.size,
      full_days: fullDays,
      half_days: halfDays,
      pending_checkout_days: pendingCheckoutDays,
      missing_checkins_count: missingDates.length,
      missing_dates: missingDates,
      geofence_violations_count: exceptionCount + blockedEventsCount,
      total_app_opens: totalAppOpens,
    };
  });
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const sanitized = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function exportDailyRegisterCsv(
  records: AttendanceRecord[],
  employeesById: Record<string, Employee>,
  schoolsById: Record<string, School>
): string {
  const headers = [
    'Attendance Date',
    'HSG ID',
    'Full Name',
    'Email',
    'Designation',
    'School Name',
    'District',
    'Attendance Type',
    'Check-In (IST)',
    'Check-In Distance (m)',
    'Check-In Geofence',
    'Check-Out (IST)',
    'Check-Out Distance (m)',
    'Check-Out Geofence',
    'Risk Score',
  ];

  const rows = records.map((rec) => {
    const emp = employeesById[rec.employee_id];
    const school = schoolsById[rec.school_id];
    return [
      rec.attendance_date,
      emp?.hsg_id ?? '',
      emp?.full_name ?? '',
      emp?.email ?? '',
      emp?.designation ?? '',
      school?.name ?? '',
      school?.district ?? '',
      rec.attendance_type,
      formatIstDateTime(rec.checkin_at),
      rec.checkin_distance_m ?? '',
      rec.checkin_geofence_status ?? '',
      formatIstDateTime(rec.checkout_at),
      rec.checkout_distance_m ?? '',
      rec.checkout_geofence_status ?? '',
      rec.risk_score,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function exportMonthlyReportCsv(
  summaries: MonthlyStaffSummary[],
  year: number,
  month1To12: number
): string {
  const monthLabel = `${year}-${String(month1To12).padStart(2, '0')}`;
  const headers = [
    'Month',
    'HSG ID',
    'Full Name',
    'Email',
    'Designation',
    'Working Days In Scope',
    'Days Worked',
    'Full Days',
    'Half Days',
    'Missing Check-Ins',
    'Missing Dates',
    'Geofence Violations',
    'Total App Opens',
  ];

  const rows = summaries.map((s) =>
    [
      monthLabel,
      s.hsg_id,
      s.full_name,
      s.email,
      s.designation,
      s.working_days_in_scope,
      s.days_worked,
      s.full_days,
      s.half_days,
      s.missing_checkins_count,
      s.missing_dates.join('; '),
      s.geofence_violations_count,
      s.total_app_opens,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export interface TodayHolidayLockStatus {
  isHolidayClosed: boolean;
  isSunday: boolean;
  isWorkingOverride: boolean;
  holidayName: string | null;
  overrideReason: string | null;
}

export function getTodayHolidayLockStatus(
  todayIso: string,
  holidays: Holiday[],
  workingDayOverrides: WorkingDayOverride[] = []
): TodayHolidayLockStatus {
  const override = workingDayOverrides.find((o) => o.override_date === todayIso);
  const holiday = holidays.find((h) => h.holiday_date === todayIso);
  const [y, m, d] = todayIso.split('-').map(Number);
  const isSunday =
    Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d)
      ? new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0
      : false;

  if (override) {
    return {
      isHolidayClosed: false,
      isSunday,
      isWorkingOverride: true,
      holidayName: null,
      overrideReason: override.reason || 'State HQ Declared Working Day',
    };
  }

  if (holiday) {
    return {
      isHolidayClosed: true,
      isSunday,
      isWorkingOverride: false,
      holidayName: holiday.name,
      overrideReason: null,
    };
  }

  if (isSunday) {
    return {
      isHolidayClosed: true,
      isSunday: true,
      isWorkingOverride: false,
      holidayName: 'Sunday Weekly Off',
      overrideReason: null,
    };
  }

  return {
    isHolidayClosed: false,
    isSunday: false,
    isWorkingOverride: false,
    holidayName: null,
    overrideReason: null,
  };
}

export type CalendarDayVisualStatus =
  | 'present_full'
  | 'present_half'
  | 'pending_checkout'
  | 'on_leave'
  | 'absent'
  | 'holiday'
  | 'sunday'
  | 'upcoming';

export interface CalendarDayCellModel {
  isoDate: string;
  dayNumber: number;
  dayOfWeek: number;
  status: CalendarDayVisualStatus;
  record: AttendanceRecord | null;
  holiday: Holiday | null;
  workingOverride: WorkingDayOverride | null;
  leave?: LeaveRequest | null;
}

export function buildMonthCalendarDays(params: {
  year: number;
  month1To12: number;
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  workingDaysMode?: WorkingDaysMode;
  todayIso?: string;
}): CalendarDayCellModel[] {
  const {
    year,
    month1To12,
    records,
    holidays,
    workingDayOverrides = [],
    leaveRequests = [],
    workingDaysMode = 'mon_sat',
    todayIso = getIstDateString(),
  } = params;

  if (month1To12 < 1 || month1To12 > 12 || !Number.isInteger(year)) {
    return [];
  }

  const recordByDate = new Map(
    records.map((r) => [r.attendance_date, r])
  );
  const holidayByDate = new Map(
    holidays.map((h) => [h.holiday_date, h])
  );
  const overrideByDate = new Map(
    workingDayOverrides.map((o) => [o.override_date, o])
  );
  const leaveByDate = new Map<string, LeaveRequest>();
  for (const lr of leaveRequests) {
    if (lr.status !== 'approved') continue;
    for (const d of getDateRangeInclusive(lr.start_date, lr.end_date, 90)) {
      if (!leaveByDate.has(d)) leaveByDate.set(d, lr);
    }
  }

  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const monthStr = String(month1To12).padStart(2, '0');
  const cells: CalendarDayCellModel[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(Date.UTC(year, month1To12 - 1, day));
    const dayOfWeek = dt.getUTCDay();
    const isoDate = `${year}-${monthStr}-${String(day).padStart(2, '0')}`;
    const record = recordByDate.get(isoDate) ?? null;
    const holiday = holidayByDate.get(isoDate) ?? null;
    const workingOverride = overrideByDate.get(isoDate) ?? null;
    const leave = leaveByDate.get(isoDate) ?? null;

    let status: CalendarDayVisualStatus;
    if (record && isAttendanceCompleted(record)) {
      status =
        record.attendance_type === 'half_day'
          ? 'present_half'
          : 'present_full';
    } else if (record && isAttendancePendingCheckout(record)) {
      status = 'pending_checkout';
    } else if (leave && !holiday && dayOfWeek !== 0) {
      status = 'on_leave';
    } else if (leave && workingOverride) {
      status = 'on_leave';
    } else if (workingOverride) {
      status = isoDate <= todayIso ? 'absent' : 'upcoming';
    } else if (holiday) {
      status = 'holiday';
    } else if (dayOfWeek === 0) {
      status = 'sunday';
    } else if (workingDaysMode === 'mon_fri' && dayOfWeek === 6) {
      status = 'holiday';
    } else if (isoDate <= todayIso) {
      status = 'absent';
    } else {
      status = 'upcoming';
    }

    cells.push({
      isoDate,
      dayNumber: day,
      dayOfWeek,
      status,
      record,
      holiday,
      workingOverride,
      leave,
    });
  }

  return cells;
}

function parseIsoDateUtc(isoDate: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const dt = parseIsoDateUtc(isoDate);
  if (!dt) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes an employee's current and best attendance streaks purely on read
 * from live records, holidays, and working-day overrides. Because it evaluates
 * holidays dynamically rather than mutating a stored integer counter, a
 * holiday added days later automatically heals and restores unbroken streaks.
 */
export function computeEmployeeFailProofStreak(params: {
  employee: Employee;
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  workingDaysMode?: WorkingDaysMode;
  todayIso?: string;
}): StreakMetrics {
  const {
    employee,
    records,
    holidays,
    workingDayOverrides = [],
    leaveRequests = [],
    workingDaysMode = 'mon_sat',
    todayIso = getIstDateString(),
  } = params;

  const leaveMap = buildEmployeeApprovedLeaveDateMap(leaveRequests);
  const empLeaveDates = leaveMap.get(employee.id) ?? new Set<string>();

  const empAttendedDates = new Set<string>();
  let earliestAttended: string | null = null;
  for (const rec of records) {
    if (rec.employee_id === employee.id && isAttendanceCompleted(rec)) {
      empAttendedDates.add(rec.attendance_date);
      if (!earliestAttended || rec.attendance_date < earliestAttended) {
        earliestAttended = rec.attendance_date;
      }
    }
  }

  const holidayDates = new Set(holidays.map((h) => h.holiday_date));
  const overrideDates = new Set(
    workingDayOverrides.map((o) => o.override_date)
  );

  const createdIst = employee.created_at
    ? getIstDateString(new Date(employee.created_at))
    : todayIso;
  const rawStart =
    earliestAttended && earliestAttended < createdIst
      ? earliestAttended
      : createdIst;
  const maxLookbackStart = addDaysIso(todayIso, -730);
  const startDate =
    rawStart > todayIso
      ? todayIso
      : rawStart < maxLookbackStart
        ? maxLookbackStart
        : rawStart;

  let currentStreak = 0;
  let bestStreak = 0;
  let bridgedHolidaysCount = 0;
  let lastAttendedDate: string | null = null;

  let cursor = startDate;
  while (cursor <= todayIso) {
    const dt = parseIsoDateUtc(cursor);
    if (!dt) break;
    const dow = dt.getUTCDay();
    const hasAttendance = empAttendedDates.has(cursor);
    const isOverride = overrideDates.has(cursor);
    const isApprovedLeave = empLeaveDates.has(cursor);
    const isOffDay =
      dow === 0 ||
      (workingDaysMode === 'mon_fri' && dow === 6) ||
      holidayDates.has(cursor);

    if (hasAttendance) {
      currentStreak += 1;
      if (currentStreak > bestStreak) {
        bestStreak = currentStreak;
      }
      lastAttendedDate = cursor;
    } else if ((!isOverride && isOffDay) || isApprovedLeave) {
      if (currentStreak > 0) {
        bridgedHolidaysCount += 1;
      }
    } else if (cursor === todayIso) {
      // Today is still open for check-in; keep active streak intact until day closes.
    } else {
      currentStreak = 0;
      bridgedHolidaysCount = 0;
    }

    cursor = addDaysIso(cursor, 1);
  }

  return {
    currentStreak,
    bestStreak,
    lastAttendedDate,
    bridgedHolidaysCount,
  };
}

export function computeEmployeeMonthlyProgress(params: {
  year: number;
  month1To12: number;
  employee: Employee;
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  workingDaysMode?: WorkingDaysMode;
  todayIso?: string;
}) {
  const {
    year,
    month1To12,
    employee,
    records,
    holidays,
    workingDayOverrides = [],
    leaveRequests = [],
    workingDaysMode = 'mon_sat',
    todayIso = getIstDateString(),
  } = params;

  const rawWorkingDays = computeMonthlyWorkingDays(
    year,
    month1To12,
    holidays,
    params.todayIso,
    workingDaysMode,
    workingDayOverrides
  );
  const empLeaveDates =
    buildEmployeeApprovedLeaveDateMap(leaveRequests).get(employee.id) ??
    new Set<string>();
  const workingDays = rawWorkingDays.filter((d) => !empLeaveDates.has(d));
  const monthPrefix = `${year}-${String(month1To12).padStart(2, '0')}-`;
  const empMonthRecords = records.filter(
    (r) =>
      r.employee_id === employee.id &&
      isAttendanceCompleted(r) &&
      r.attendance_date.startsWith(monthPrefix) &&
      r.attendance_date <= todayIso
  );

  const distinctDates = new Set(empMonthRecords.map((r) => r.attendance_date));
  const fullDays = empMonthRecords.filter(
    (r) => r.attendance_type === 'full_day'
  ).length;
  const halfDays = empMonthRecords.filter(
    (r) => r.attendance_type === 'half_day'
  ).length;
  const workingDaysInScope = workingDays.length;
  const scorePoints = fullDays * 2 + halfDays;
  const attendancePct =
    workingDaysInScope > 0
      ? Math.min(
          100,
          Math.round(((fullDays + halfDays * 0.5) / workingDaysInScope) * 1000) /
            10
        )
      : 0;
  const streak = computeEmployeeFailProofStreak({
    employee,
    records,
    holidays,
    workingDayOverrides,
    leaveRequests,
    workingDaysMode,
    todayIso,
  });

  return {
    workingDaysInScope,
    daysWorked: distinctDates.size,
    fullDays,
    halfDays,
    missedDays: workingDays.filter((d) => !distinctDates.has(d)).length,
    scorePoints,
    attendancePct,
    streak,
  };
}

export function computeStaffLeaderboard(params: {
  year: number;
  month1To12: number;
  employees: Employee[];
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  telemetryEvents?: TelemetryEvent[];
  dailyTelemetrySummaries?: DailyTelemetrySummary[];
  monthlyEmployeeSummaries?: MonthlyEmployeeSummary[];
  upToIsoDate?: string;
  workingDaysMode?: WorkingDaysMode;
  designationFilter?: Designation | 'ALL';
  todayIso?: string;
}): MonthlyStaffRankEntry[] {
  const {
    designationFilter = 'ALL',
    todayIso = getIstDateString(),
    ...rest
  } = params;

  const baseSummaries = computeMonthlyStaffReport(rest);
  const empById = new Map(params.employees.map((e) => [e.id, e]));

  const filtered =
    designationFilter === 'ALL'
      ? baseSummaries
      : baseSummaries.filter((s) => s.designation === designationFilter);

  const enriched: MonthlyStaffRankEntry[] = filtered.map((sum) => {
    const emp = empById.get(sum.employee_id)!;
    const streak = computeEmployeeFailProofStreak({
      employee: emp,
      records: params.records,
      holidays: params.holidays,
      workingDayOverrides: params.workingDayOverrides,
      workingDaysMode: params.workingDaysMode,
      todayIso,
    });
    const scorePoints = sum.full_days * 2 + sum.half_days;
    const attendancePct =
      sum.working_days_in_scope > 0
        ? Math.min(
            100,
            Math.round(
              ((sum.full_days + sum.half_days * 0.5) /
                sum.working_days_in_scope) *
                1000
            ) / 10
          )
        : 0;

    return {
      ...sum,
      rank: 1,
      totalInScope: filtered.length,
      score_points: scorePoints,
      attendance_pct: attendancePct,
      current_streak: streak.currentStreak,
      best_streak: streak.bestStreak,
    };
  });

  enriched.sort((a, b) => {
    if (b.score_points !== a.score_points) {
      return b.score_points - a.score_points;
    }
    if (b.current_streak !== a.current_streak) {
      return b.current_streak - a.current_streak;
    }
    if (b.full_days !== a.full_days) {
      return b.full_days - a.full_days;
    }
    if (a.geofence_violations_count !== b.geofence_violations_count) {
      return a.geofence_violations_count - b.geofence_violations_count;
    }
    return a.full_name.localeCompare(b.full_name);
  });

  for (let i = 0; i < enriched.length; i += 1) {
    if (i === 0) {
      enriched[i].rank = 1;
    } else {
      const prev = enriched[i - 1];
      const cur = enriched[i];
      const tied =
        prev.score_points === cur.score_points &&
        prev.current_streak === cur.current_streak &&
        prev.full_days === cur.full_days;
      cur.rank = tied ? prev.rank : i + 1;
    }
  }

  return enriched;
}

export interface AllStaffCalendarDaySummary {
  isoDate: string;
  presentFullEmployees: Employee[];
  presentHalfEmployees: Employee[];
  pendingCheckoutEmployees: Employee[];
  onLeaveEmployees: Employee[];
  absentEmployees: Employee[];
  totalApproved: number;
  teamStatus:
    | 'all_present'
    | 'all_partial'
    | 'all_absent'
    | 'holiday'
    | 'sunday'
    | 'upcoming';
}

export function buildAllStaffCalendarDayMap(params: {
  year: number;
  month1To12: number;
  employees: Employee[];
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  workingDaysMode?: WorkingDaysMode;
  todayIso?: string;
}): Record<string, AllStaffCalendarDaySummary> {
  const {
    year,
    month1To12,
    employees,
    records,
    holidays,
    workingDayOverrides = [],
    leaveRequests = [],
    workingDaysMode = 'mon_sat',
    todayIso = getIstDateString(),
  } = params;

  const leaveMap = buildEmployeeApprovedLeaveDateMap(leaveRequests);

  const approved = employees.filter((e) => e.approval_status === 'approved');
  const scheduleCells = buildMonthCalendarDays({
    year,
    month1To12,
    records: [],
    holidays,
    workingDayOverrides,
    workingDaysMode,
    todayIso,
  });

  const recordsByDate = new Map<string, Map<string, AttendanceRecord>>();
  records.forEach((rec) => {
    if (!rec.checkin_at) return;
    let empMap = recordsByDate.get(rec.attendance_date);
    if (!empMap) {
      empMap = new Map();
      recordsByDate.set(rec.attendance_date, empMap);
    }
    empMap.set(rec.employee_id, rec);
  });

  const result: Record<string, AllStaffCalendarDaySummary> = {};
  for (const cell of scheduleCells) {
    const dayRecords = recordsByDate.get(cell.isoDate);
    const presentFullEmployees: Employee[] = [];
    const presentHalfEmployees: Employee[] = [];
    const pendingCheckoutEmployees: Employee[] = [];
    const onLeaveEmployees: Employee[] = [];
    const absentEmployees: Employee[] = [];

    for (const emp of approved) {
      const rec = dayRecords?.get(emp.id);
      const empLeaves = leaveMap.get(emp.id);
      const isLeaveDay = Boolean(empLeaves?.has(cell.isoDate));
      if (rec && isAttendanceCompleted(rec)) {
        if (rec.attendance_type === 'half_day') {
          presentHalfEmployees.push(emp);
        } else {
          presentFullEmployees.push(emp);
        }
      } else if (rec && isAttendancePendingCheckout(rec)) {
        pendingCheckoutEmployees.push(emp);
      } else if (cell.status !== 'holiday' && cell.status !== 'sunday' && isLeaveDay) {
        onLeaveEmployees.push(emp);
      } else if (cell.status !== 'holiday' && cell.status !== 'sunday' && cell.isoDate <= todayIso) {
        absentEmployees.push(emp);
      }
    }

    const presentTotal =
      presentFullEmployees.length + presentHalfEmployees.length;
    const expectedCount = Math.max(0, approved.length - onLeaveEmployees.length);
    let teamStatus: AllStaffCalendarDaySummary['teamStatus'];
    if (cell.status === 'holiday') {
      teamStatus = 'holiday';
    } else if (cell.status === 'sunday') {
      teamStatus = 'sunday';
    } else if (cell.isoDate > todayIso) {
      teamStatus = 'upcoming';
    } else if (approved.length === 0) {
      teamStatus = 'all_absent';
    } else if (expectedCount > 0 && presentTotal >= expectedCount) {
      teamStatus = 'all_present';
    } else if (presentTotal > 0 || pendingCheckoutEmployees.length > 0 || onLeaveEmployees.length > 0) {
      teamStatus = 'all_partial';
    } else {
      teamStatus = 'all_absent';
    }

    result[cell.isoDate] = {
      isoDate: cell.isoDate,
      presentFullEmployees,
      presentHalfEmployees,
      pendingCheckoutEmployees,
      onLeaveEmployees,
      absentEmployees,
      totalApproved: approved.length,
      teamStatus,
    };
  }

  return result;
}

export function computeLastNDaysIso(
  days = 30,
  todayIso = getIstDateString()
): string {
  return addDaysIso(todayIso, -Math.max(0, days - 1));
}

export function getDateRangeInclusive(
  startIso: string,
  endIso: string,
  maxDays = 62
): string[] {
  const startDt = parseIsoDateUtc(startIso);
  const endDt = parseIsoDateUtc(endIso);
  if (!startDt || !endDt || endIso < startIso) {
    return [];
  }
  const dates: string[] = [];
  let cursor = startIso;
  while (cursor <= endIso && dates.length < maxDays) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
}

export function getFixedHolidaysForYear(
  year: number
): Array<{ holiday_date: string; name: string }> {
  const y = Number.isInteger(year) ? year : new Date().getFullYear();
  return [
    { holiday_date: `${y}-01-26`, name: 'Republic Day' },
    { holiday_date: `${y}-04-14`, name: 'Ambedkar Jayanti' },
    { holiday_date: `${y}-06-02`, name: 'Telangana Formation Day' },
    { holiday_date: `${y}-08-15`, name: 'Independence Day' },
    { holiday_date: `${y}-10-02`, name: 'Gandhi Jayanti' },
    { holiday_date: `${y}-12-25`, name: 'Christmas Day' },
  ];
}

export interface ParsedStaffCsvRow {
  rowNumber: number;
  full_name: string;
  email: string;
  hsg_id: string;
  designation: Designation;
  assigned_school_id: string | null;
  school_label: string;
  approval_status: ApprovalStatus;
}

export interface ParsedStaffCsvResult {
  validRows: ParsedStaffCsvRow[];
  errors: Array<{ rowNumber: number; message: string }>;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseStaffRosterCsv(
  csvText: string,
  schools: School[]
): ParsedStaffCsvResult {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { validRows: [], errors: [{ rowNumber: 1, message: 'CSV is empty.' }] };
  }

  const headerCells = splitCsvLine(lines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]+/g, '_')
  );
  const hasHeader =
    headerCells.includes('email') || headerCells.includes('full_name');
  const startIdx = hasHeader ? 1 : 0;

  const colIndex = (aliases: string[], fallbackIdx: number) => {
    if (!hasHeader) return fallbackIdx;
    for (const a of aliases) {
      const idx = headerCells.indexOf(a);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const nameIdx = colIndex(['full_name', 'name', 'staff_name'], 0);
  const emailIdx = colIndex(['email', 'gmail', 'email_id'], 1);
  const hsgIdx = colIndex(['hsg_id', 'id', 'staff_id'], 2);
  const desigIdx = colIndex(['designation', 'role'], 3);
  const schoolIdx = colIndex(
    ['school', 'school_name', 'assigned_school', 'assigned_school_id'],
    4
  );

  const validRows: ParsedStaffCsvRow[] = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];

  for (let i = startIdx; i < lines.length; i += 1) {
    const rowNum = i + 1;
    const cols = splitCsvLine(lines[i]);
    const rawName = (nameIdx >= 0 ? cols[nameIdx] : '') ?? '';
    const rawEmail = ((emailIdx >= 0 ? cols[emailIdx] : '') ?? '').toLowerCase();
    const rawHsg = (hsgIdx >= 0 ? cols[hsgIdx] : '') ?? '';
    const rawDesig = (desigIdx >= 0 ? cols[desigIdx] : '') ?? 'Scout Master';
    const rawSchool = (schoolIdx >= 0 ? cols[schoolIdx] : '') ?? '';

    if (!rawName || !rawEmail || !rawHsg) {
      errors.push({
        rowNumber: rowNum,
        message: 'Missing required Full Name, Email, or HSG ID.',
      });
      continue;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      errors.push({
        rowNumber: rowNum,
        message: `Invalid email address "${rawEmail}".`,
      });
      continue;
    }

    const matchedDesig =
      DESIGNATIONS.find(
        (d) => d.toLowerCase() === rawDesig.trim().toLowerCase()
      ) ?? null;
    if (!matchedDesig) {
      errors.push({
        rowNumber: rowNum,
        message: `Unknown designation "${rawDesig}".`,
      });
      continue;
    }

    let matchedSchool: School | undefined;
    if (rawSchool) {
      const needle = rawSchool.trim().toLowerCase();
      matchedSchool = schools.find(
        (s) =>
          s.id.toLowerCase() === needle ||
          s.name.trim().toLowerCase() === needle ||
          s.name.trim().toLowerCase().includes(needle)
      );
    }

    validRows.push({
      rowNumber: rowNum,
      full_name: rawName,
      email: rawEmail,
      hsg_id: rawHsg,
      designation: matchedDesig,
      assigned_school_id: matchedSchool?.id ?? null,
      school_label: matchedSchool?.name ?? (rawSchool || 'Unassigned'),
      approval_status: 'approved',
    });
  }

  return { validRows, errors };
}

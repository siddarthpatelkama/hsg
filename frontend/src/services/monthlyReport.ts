import type {
  AttendanceRecord,
  DailyTelemetrySummary,
  Employee,
  Holiday,
  MonthlyEmployeeSummary,
  MonthlyStaffSummary,
  School,
  TelemetryEvent,
  WorkingDaysMode,
} from '../types/domain';

export function isCheckinAfterCutoff(
  iso: string | null | undefined,
  cutoffHHMM = '09:30'
): boolean {
  if (!iso) return false;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return false;
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(cutoffHHMM)) return false;

  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
  return hhmm > cutoffHHMM;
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
  workingDaysMode: WorkingDaysMode = 'mon_sat'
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
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const monthStr = String(month1To12).padStart(2, '0');
  const workingDays: string[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(Date.UTC(year, month1To12 - 1, day));
    const dayOfWeek = dt.getUTCDay();
    if (dayOfWeek === 0 || (workingDaysMode === 'mon_fri' && dayOfWeek === 6)) {
      continue;
    }
    const iso = `${year}-${monthStr}-${String(day).padStart(2, '0')}`;
    if (effectiveCap && iso > effectiveCap) {
      continue;
    }
    if (holidaySet.has(iso)) {
      continue;
    }
    workingDays.push(iso);
  }

  return workingDays;
}

export function computeMonthlyStaffReport(params: {
  year: number;
  month1To12: number;
  employees: Employee[];
  records: AttendanceRecord[];
  holidays: Holiday[];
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
    telemetryEvents = [],
    dailyTelemetrySummaries = [],
    monthlyEmployeeSummaries = [],
    upToIsoDate,
    workingDaysMode = 'mon_sat',
  } = params;

  const workingDays = computeMonthlyWorkingDays(
    year,
    month1To12,
    holidays,
    upToIsoDate,
    workingDaysMode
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
    const checkedInRecords = empRecords.filter((rec) => rec.checkin_at !== null);

    const fullDays = checkedInRecords.filter(
      (rec) => rec.attendance_type === 'full_day'
    ).length;
    const halfDays = checkedInRecords.filter(
      (rec) => rec.attendance_type === 'half_day'
    ).length;

    const workedDates = new Set(
      checkedInRecords.map((rec) => rec.attendance_date)
    );
    const missingDates = workingDays.filter((d) => !workedDates.has(d));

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
      working_days_in_scope: workingDays.length,
      days_worked: workedDates.size,
      full_days: fullDays,
      half_days: halfDays,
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

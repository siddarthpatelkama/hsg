import { describe, expect, it } from 'vitest';
import type {
  AttendanceRecord,
  Employee,
  Holiday,
  LeaveRequest,
  School,
  TelemetryEvent,
} from '../../types/domain';
import {
  buildAttendanceAppreciation,
  verifyOnDeviceSelfieLiveness,
} from '../faceLivenessService';
import {
  buildAllStaffCalendarDayMap,
  buildMonthCalendarDays,
  computeEmployeeFailProofStreak,
  computeEmployeeMonthlyProgress,
  computeLastNDaysIso,
  computeMonthlyStaffReport,
  computeMonthlyWorkingDays,
  computeStaffLeaderboard,
  escapeCsvCell,
  exportDailyRegisterCsv,
  exportMonthlyReportCsv,
  formatHHMMTo12Hour,
  formatIstDateTime,
  getDateRangeInclusive,
  getFixedHolidaysForYear,
  getTodayHolidayLockStatus,
  isAttendanceCompleted,
  isAttendancePendingCheckout,
  isCheckinAfterCutoff,
  isFullDayCheckoutBeforeTiming,
  parseStaffRosterCsv,
} from '../monthlyReport';
import {
  IMPORTANT_DAYS_CATALOG,
  getMonthlyCalendarTheme,
} from '../calendarThemes';

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    auth_user_id: 'auth-1',
    email: 'ramesh@hsgtelangana.in',
    full_name: 'Ramesh Kumar',
    hsg_id: 'HSG-TG-1001',
    designation: 'Scout Master',
    assigned_school_id: 'school-1',
    approval_status: 'approved',
    profile_locked: true,
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: '2025-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRecord(overrides: Partial<AttendanceRecord> = {}): AttendanceRecord {
  return {
    id: 'rec-1',
    employee_id: 'emp-1',
    school_id: 'school-1',
    attendance_date: '2025-01-02',
    attendance_type: 'full_day',
    checkin_at: '2025-01-02T03:30:00.000Z',
    checkin_lat: 17.4036,
    checkin_lng: 78.5144,
    checkin_accuracy: 10,
    checkin_distance_m: 12,
    checkin_photo_path: 'auth-1/2025-01-02/checkin.jpg',
    checkin_geofence_status: 'inside',
    checkout_at: '2025-01-02T11:30:00.000Z',
    checkout_lat: 17.4036,
    checkout_lng: 78.5144,
    checkout_accuracy: 12,
    checkout_distance_m: 15,
    checkout_photo_path: 'auth-1/2025-01-02/checkout.jpg',
    checkout_geofence_status: 'inside',
    risk_score: 0,
    flags: {},
    ...overrides,
  };
}

describe('computeMonthlyWorkingDays', () => {
  it('includes Monday through Saturday and excludes all Sundays', () => {
    // January 2025 has 31 days; Sundays are Jan 5, 12, 19, 26 -> 27 Mon-Sat working days
    const days = computeMonthlyWorkingDays(2025, 1, [], '2025-01-31');
    expect(days).toHaveLength(27);
    expect(days).not.toContain('2025-01-05');
    expect(days).not.toContain('2025-01-12');
    expect(days).not.toContain('2025-01-19');
    expect(days).not.toContain('2025-01-26');
    // Saturdays must be included
    expect(days).toContain('2025-01-04');
    expect(days).toContain('2025-01-25');
  });

  it('excludes admin-marked holidays and honors upToIsoDate cutoff', () => {
    const holidays: Holiday[] = [
      {
        id: 'h-1',
        holiday_date: '2025-01-01',
        name: 'New Year',
        created_at: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 'h-2',
        holiday_date: '2025-01-15',
        name: 'Sankranti',
        created_at: '2025-01-01T00:00:00.000Z',
      },
    ];
    // Cutoff 2025-01-10: Jan 1..10 has 10 days, minus Sunday Jan 5 and Holiday Jan 1 -> 8 days
    const days = computeMonthlyWorkingDays(2025, 1, holidays, '2025-01-10');
    expect(days).toEqual([
      '2025-01-02',
      '2025-01-03',
      '2025-01-04',
      '2025-01-06',
      '2025-01-07',
      '2025-01-08',
      '2025-01-09',
      '2025-01-10',
    ]);
  });

  it('returns [] for a future month when upToIsoDate is omitted', () => {
    expect(computeMonthlyWorkingDays(2099, 6, [])).toEqual([]);
  });

  it('excludes Saturdays too when workingDaysMode is mon_fri and flags late IST check-ins against cutoff', () => {
    // January 2025 has 31 days; 4 Sundays + 4 Saturdays (Jan 4, 11, 18, 25) -> 23 Mon-Fri working days
    const monFriDays = computeMonthlyWorkingDays(
      2025,
      1,
      [],
      '2025-01-31',
      'mon_fri'
    );
    expect(monFriDays).toHaveLength(23);
    expect(monFriDays).not.toContain('2025-01-04');
    expect(monFriDays).not.toContain('2025-01-25');

    // 03:55 UTC = 09:25 IST (on time vs 09:30), 04:05 UTC = 09:35 IST (late vs 09:30)
    expect(isCheckinAfterCutoff('2025-01-10T03:55:00.000Z', '09:30')).toBe(
      false
    );
    expect(isCheckinAfterCutoff('2025-01-10T04:05:00.000Z', '09:30')).toBe(
      true
    );

    // Full-Day check-out timing check: 08:30 UTC = 14:00 IST (early vs 15:30), 10:05 UTC = 15:35 IST (on time)
    expect(
      isFullDayCheckoutBeforeTiming('2025-01-10T08:30:00.000Z', '15:30', 'full_day')
    ).toBe(true);
    expect(
      isFullDayCheckoutBeforeTiming('2025-01-10T10:05:00.000Z', '15:30', 'full_day')
    ).toBe(false);
    // Half-day check-out before 15:30 IST is normal and must NOT be flagged early
    expect(
      isFullDayCheckoutBeforeTiming('2025-01-10T08:30:00.000Z', '15:30', 'half_day')
    ).toBe(false);
    expect(formatHHMMTo12Hour('09:30')).toBe('09:30 AM');
    expect(formatHHMMTo12Hour('15:30')).toBe('03:30 PM');
  });
});

describe('computeMonthlyStaffReport', () => {
  it('tallies full_day, half_day, distinct days_worked, missing_dates, geofence violations, and app_opens', () => {
    const emp1 = makeEmployee();
    const pendingEmp = makeEmployee({
      id: 'emp-pending',
      email: 'pending@hsgtelangana.in',
      approval_status: 'pending',
    });

    const holidays: Holiday[] = [
      {
        id: 'h-1',
        holiday_date: '2025-01-01',
        name: 'New Year',
        created_at: '2025-01-01T00:00:00.000Z',
      },
    ];
    // Scope: 2025-01-01..2025-01-06 -> working days are Jan 2, 3, 4, 6 (Jan 1 holiday, Jan 5 Sunday)
    const records: AttendanceRecord[] = [
      makeRecord({
        id: 'r-1',
        attendance_date: '2025-01-02',
        attendance_type: 'full_day',
        checkin_geofence_status: 'inside',
        checkout_geofence_status: 'inside',
      }),
      makeRecord({
        id: 'r-2',
        attendance_date: '2025-01-03',
        attendance_type: 'half_day',
        checkin_geofence_status: 'outside_exception',
        checkout_geofence_status: 'inside',
      }),
      makeRecord({
        id: 'r-3',
        attendance_date: '2025-01-04',
        attendance_type: 'full_day',
        checkin_at: null,
        checkout_at: null,
      }),
    ];

    const telemetryEvents: TelemetryEvent[] = [
      {
        id: 't-1',
        employee_id: 'emp-1',
        email: emp1.email,
        session_id: 's-1',
        event_type: 'app_open',
        event_date: '2025-01-02',
        server_timestamp: '2025-01-02T03:25:00.000Z',
        client_timestamp: '2025-01-02T03:25:00.000Z',
        latitude: 17.4036,
        longitude: 78.5144,
        accuracy: 10,
        user_agent: 'vitest',
        platform: 'web',
        metadata: {},
      },
      {
        id: 't-2',
        employee_id: 'emp-1',
        email: emp1.email,
        session_id: 's-2',
        event_type: 'app_open',
        event_date: '2025-01-03',
        server_timestamp: '2025-01-03T03:25:00.000Z',
        client_timestamp: '2025-01-03T03:25:00.000Z',
        latitude: 17.4036,
        longitude: 78.5144,
        accuracy: 10,
        user_agent: 'vitest',
        platform: 'web',
        metadata: {},
      },
      {
        id: 't-3',
        employee_id: 'emp-1',
        email: emp1.email,
        session_id: 's-2',
        event_type: 'geofence_blocked',
        event_date: '2025-01-03',
        server_timestamp: '2025-01-03T03:26:00.000Z',
        client_timestamp: '2025-01-03T03:26:00.000Z',
        latitude: 17.41,
        longitude: 78.5144,
        accuracy: 12,
        user_agent: 'vitest',
        platform: 'web',
        metadata: {},
      },
      // Different month should be excluded
      {
        id: 't-4',
        employee_id: 'emp-1',
        email: emp1.email,
        session_id: 's-3',
        event_type: 'app_open',
        event_date: '2025-02-01',
        server_timestamp: '2025-02-01T03:25:00.000Z',
        client_timestamp: '2025-02-01T03:25:00.000Z',
        latitude: 17.4036,
        longitude: 78.5144,
        accuracy: 10,
        user_agent: 'vitest',
        platform: 'web',
        metadata: {},
      },
    ];

    const report = computeMonthlyStaffReport({
      year: 2025,
      month1To12: 1,
      employees: [emp1, pendingEmp],
      records,
      holidays,
      telemetryEvents,
      upToIsoDate: '2025-01-06',
    });

    expect(report).toHaveLength(1);
    const summary = report[0];
    expect(summary.employee_id).toBe('emp-1');
    expect(summary.working_days_in_scope).toBe(4);
    expect(summary.days_worked).toBe(2);
    expect(summary.full_days).toBe(1);
    expect(summary.half_days).toBe(1);
    expect(summary.missing_dates).toEqual(['2025-01-04', '2025-01-06']);
    expect(summary.missing_checkins_count).toBe(2);
    // 1 outside_exception record + 1 geofence_blocked telemetry event = 2
    expect(summary.geofence_violations_count).toBe(2);
    expect(summary.total_app_opens).toBe(2);
  });
});

describe('CSV escaping and exports', () => {
  it('escapes RFC 4180 special characters and mitigates CSV formula injection', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('+1234')).toBe("'+1234");
    expect(escapeCsvCell('-SUM(A1:A2)')).toBe("'-SUM(A1:A2)");
    expect(escapeCsvCell('@malicious')).toBe("'@malicious");
    expect(escapeCsvCell('Hyderabad, Telangana')).toBe(
      '"Hyderabad, Telangana"'
    );
    expect(escapeCsvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('exports daily register CSV with headers and formula-safe cells', () => {
    const emp = makeEmployee({ full_name: '=Ramesh, Kumar' });
    const school: School = {
      id: 'school-1',
      name: 'HSG Telangana HQ',
      place_id: null,
      address: 'Vidya Nagar',
      district: 'Hyderabad',
      latitude: 17.4036,
      longitude: 78.5144,
      radius_meters: 200,
      geofence_mode: 'strict',
      is_active: true,
      created_at: '2025-01-01T00:00:00.000Z',
    };
    const csv = exportDailyRegisterCsv(
      [makeRecord()],
      { 'emp-1': emp },
      { 'school-1': school }
    );
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Attendance Date,HSG ID,Full Name');
    expect(lines[1]).toContain('"\'=Ramesh, Kumar"');
    expect(lines[1]).toContain('HSG Telangana HQ');
  });

  it('exports monthly report CSV with month label and sanitized cells', () => {
    const csv = exportMonthlyReportCsv(
      [
        {
          employee_id: 'emp-1',
          full_name: '+Anitha',
          hsg_id: 'HSG-TG-1002',
          email: 'anitha@hsgtelangana.in',
          designation: 'Guide Captain',
          working_days_in_scope: 25,
          days_worked: 23,
          full_days: 20,
          half_days: 3,
          missing_checkins_count: 2,
          missing_dates: ['2025-01-10', '2025-01-20'],
          geofence_violations_count: 1,
          total_app_opens: 30,
        },
      ],
      2025,
      1
    );
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Month,HSG ID,Full Name');
    expect(lines[1]).toContain('2025-01,HSG-TG-1002,\'+Anitha');
    expect(lines[1]).toContain('2025-01-10; 2025-01-20');
  });

  it('formats IST timestamps strictly in 12-hour AM/PM clock format', () => {
    const afternoon = formatIstDateTime('2026-12-13T09:46:30.000Z'); // 15:16:30 IST
    expect(afternoon).toMatch(/13\/12\/2026/);
    expect(afternoon).toMatch(/03:16:30\s*pm/i);
    expect(afternoon).not.toContain('15:16:30');
    expect(formatIstDateTime(null)).toBe('');
  });

  it('merges pruned dailyTelemetrySummaries with live telemetryEvents without double counting and falls back to monthlyEmployeeSummaries', () => {
    const emp = makeEmployee();
    const record = makeRecord({ attendance_date: '2025-01-20' });
    const holidays: Holiday[] = [];

    const merged = computeMonthlyStaffReport({
      year: 2025,
      month1To12: 1,
      employees: [emp],
      records: [record],
      holidays,
      dailyTelemetrySummaries: [
        {
          id: 'ds-1',
          employee_id: emp.id,
          email: emp.email,
          summary_date: '2025-01-05', // already pruned from raw telemetryEvents
          app_opens: 4,
          app_closes: 2,
          app_resumes: 1,
          app_backgrounds: 1,
          camera_opens: 2,
          camera_cancels: 0,
          photo_captures: 2,
          gps_acquisitions: 3,
          geofence_blocks: 1,
          mock_gps_triggers: 0,
          security_override_attempts: 0,
          checkin_submits: 1,
          checkout_submits: 1,
          first_event_at: '2025-01-05T03:30:00.000Z',
          last_event_at: '2025-01-05T11:30:00.000Z',
          updated_at: '2025-01-05T12:00:00.000Z',
        },
        {
          id: 'ds-2',
          employee_id: emp.id,
          email: emp.email,
          summary_date: '2025-01-20', // overlaps raw telemetryEvents on same date
          app_opens: 1,
          app_closes: 0,
          app_resumes: 0,
          app_backgrounds: 0,
          camera_opens: 1,
          camera_cancels: 0,
          photo_captures: 1,
          gps_acquisitions: 1,
          geofence_blocks: 0,
          mock_gps_triggers: 0,
          security_override_attempts: 0,
          checkin_submits: 1,
          checkout_submits: 0,
          first_event_at: '2025-01-20T03:30:00.000Z',
          last_event_at: '2025-01-20T03:35:00.000Z',
          updated_at: '2025-01-20T04:00:00.000Z',
        },
      ],
      telemetryEvents: [
        {
          id: 'te-1',
          employee_id: emp.id,
          email: emp.email,
          session_id: 's1',
          event_type: 'app_open',
          event_date: '2025-01-20',
          server_timestamp: '2025-01-20T03:30:00.000Z',
          client_timestamp: '2025-01-20T03:30:00.000Z',
          latitude: null,
          longitude: null,
          accuracy: null,
          user_agent: '',
          platform: 'web',
          metadata: {},
        },
        {
          id: 'te-2',
          employee_id: emp.id,
          email: emp.email,
          session_id: 's2',
          event_type: 'app_open',
          event_date: '2025-01-20',
          server_timestamp: '2025-01-20T08:00:00.000Z',
          client_timestamp: '2025-01-20T08:00:00.000Z',
          latitude: null,
          longitude: null,
          accuracy: null,
          user_agent: '',
          platform: 'web',
          metadata: {},
        },
      ],
      upToIsoDate: '2025-01-20',
    });

    // 4 from Jan-05 compacted + max(1 compacted, 2 live) on Jan-20 = 6 (never double-counted!)
    expect(merged[0].total_app_opens).toBe(6);
    expect(merged[0].geofence_violations_count).toBe(1);
    expect(merged[0].days_worked).toBe(1);

    // Fallback to monthlyEmployeeSummaries when neither raw nor daily rows exist
    const fromMonthlySnap = computeMonthlyStaffReport({
      year: 2025,
      month1To12: 1,
      employees: [emp],
      records: [record],
      holidays,
      monthlyEmployeeSummaries: [
        {
          id: 'ms-1',
          employee_id: emp.id,
          email: emp.email,
          summary_month: '2025-01',
          days_worked: 1,
          full_days: 1,
          half_days: 0,
          geofence_exceptions: 0,
          geofence_blocks: 2,
          app_opens: 11,
          app_closes: 9,
          camera_opens: 3,
          camera_cancels: 0,
          gps_acquisitions: 5,
          mock_gps_triggers: 0,
          completed_shifts: 1,
          last_refreshed_at: '2025-01-21T00:00:00.000Z',
        },
      ],
      upToIsoDate: '2025-01-20',
    });
    expect(fromMonthlySnap[0].total_app_opens).toBe(11);
    expect(fromMonthlySnap[0].geofence_violations_count).toBe(2);
  });

  it('evaluates holiday lock status, working-day overrides on Sundays, and color-coded calendar days accurately', () => {
    const holidays: Holiday[] = [
      {
        id: 'hol-1',
        holiday_date: '2026-12-10',
        name: 'Telangana Special Holiday',
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ];
    const overrides = [
      {
        id: 'ovr-1',
        override_date: '2026-12-13', // Sunday overridden as working day
        reason: 'State HQ Sunday Training Camp',
        created_at: '2026-12-12T00:00:00.000Z',
      },
    ];

    // Normal Sunday (no override) is locked holiday
    expect(getTodayHolidayLockStatus('2026-12-06', holidays, overrides)).toMatchObject({
      isHolidayClosed: true,
      isSunday: true,
      isWorkingOverride: false,
    });
    // Declared holiday is locked holiday
    expect(getTodayHolidayLockStatus('2026-12-10', holidays, overrides)).toMatchObject({
      isHolidayClosed: true,
      holidayName: 'Telangana Special Holiday',
    });
    // Overridden Sunday unlocks as working day
    expect(getTodayHolidayLockStatus('2026-12-13', holidays, overrides)).toMatchObject({
      isHolidayClosed: false,
      isSunday: true,
      isWorkingOverride: true,
      overrideReason: 'State HQ Sunday Training Camp',
    });

    const records: AttendanceRecord[] = [
      makeRecord({ attendance_date: '2026-12-01', attendance_type: 'full_day' }),
      makeRecord({ id: 'att-2', attendance_date: '2026-12-02', attendance_type: 'half_day' }),
    ];

    const cells = buildMonthCalendarDays({
      year: 2026,
      month1To12: 12,
      records,
      holidays,
      workingDayOverrides: overrides,
      todayIso: '2026-12-13',
    });

    const statusOf = (iso: string) =>
      cells.find((c) => c.isoDate === iso)?.status;

    expect(statusOf('2026-12-01')).toBe('present_full'); // green
    expect(statusOf('2026-12-02')).toBe('present_half'); // green
    expect(statusOf('2026-12-03')).toBe('absent');       // red
    expect(statusOf('2026-12-06')).toBe('sunday');       // gray & blank
    expect(statusOf('2026-12-10')).toBe('holiday');      // gray & blank
    expect(statusOf('2026-12-13')).toBe('absent');       // overridden Sunday working day
    expect(statusOf('2026-12-20')).toBe('sunday');       // future Sunday stays gray holiday
    expect(statusOf('2026-12-21')).toBe('upcoming');     // future workday
  });

  it('computes fail-proof streaks that heal retroactively when Admin declares a holiday days later', () => {
    const emp = makeEmployee({
      id: 'emp-streak',
      created_at: '2026-12-08T00:00:00.000Z',
    });

    // Attended Tue Dec 8, Wed Dec 9, Thu Dec 10, missed Fri Dec 11 initially, attended Sat Dec 12 & Mon Dec 14
    const records: AttendanceRecord[] = [
      makeRecord({ id: 's1', employee_id: emp.id, attendance_date: '2026-12-08' }),
      makeRecord({ id: 's2', employee_id: emp.id, attendance_date: '2026-12-09' }),
      makeRecord({ id: 's3', employee_id: emp.id, attendance_date: '2026-12-10' }),
      makeRecord({ id: 's4', employee_id: emp.id, attendance_date: '2026-12-12' }),
      makeRecord({ id: 's5', employee_id: emp.id, attendance_date: '2026-12-14' }),
    ];

    // Before retroactive holiday: Fri Dec 11 looks Absent so currentStreak = 2 (Sat Dec 12 + Mon Dec 14 across Sun Dec 13)
    const beforeHeal = computeEmployeeFailProofStreak({
      employee: emp,
      records,
      holidays: [],
      todayIso: '2026-12-15', // Today Dec 15 hasn't checked in yet -> does not break active streak
    });
    expect(beforeHeal.currentStreak).toBe(2);
    expect(beforeHeal.bestStreak).toBe(3);

    // Three days later Admin declares Dec 11 a Holiday -> streak heals to 5 seamlessly!
    const afterHeal = computeEmployeeFailProofStreak({
      employee: emp,
      records,
      holidays: [
        {
          id: 'hol-retro',
          holiday_date: '2026-12-11',
          name: 'Local Holiday Declared Retroactively',
          created_at: '2026-12-14T10:00:00.000Z',
        },
      ],
      todayIso: '2026-12-15',
    });
    expect(afterHeal.currentStreak).toBe(5);
    expect(afterHeal.bestStreak).toBe(5);
    expect(afterHeal.bridgedHolidaysCount).toBe(2); // Fri holiday + Sun bridged
  });

  it('computes peer leaderboard ranks, designation filters, all-staff calendar map, and all 12 monthly themes', () => {
    const sm1 = makeEmployee({
      id: 'sm-1',
      full_name: 'Arjun',
      designation: 'Scout Master',
      created_at: '2026-12-01T00:00:00.000Z',
    });
    const sm2 = makeEmployee({
      id: 'sm-2',
      full_name: 'Bala',
      designation: 'Scout Master',
      email: 'bala@hsgtelangana.in',
      hsg_id: 'HSG-TG-1002',
      created_at: '2026-12-01T00:00:00.000Z',
    });
    const gc1 = makeEmployee({
      id: 'gc-1',
      full_name: 'Kavya',
      designation: 'Guide Captain',
      email: 'kavya@hsgtelangana.in',
      hsg_id: 'HSG-TG-1003',
      created_at: '2026-12-01T00:00:00.000Z',
    });

    const records: AttendanceRecord[] = [
      makeRecord({ id: 'l1', employee_id: 'sm-1', attendance_date: '2026-12-01', attendance_type: 'full_day' }),
      makeRecord({ id: 'l2', employee_id: 'sm-1', attendance_date: '2026-12-02', attendance_type: 'full_day' }),
      makeRecord({ id: 'l3', employee_id: 'sm-2', attendance_date: '2026-12-01', attendance_type: 'half_day' }),
      makeRecord({ id: 'l4', employee_id: 'gc-1', attendance_date: '2026-12-01', attendance_type: 'full_day' }),
    ];

    const scoutBoard = computeStaffLeaderboard({
      year: 2026,
      month1To12: 12,
      employees: [sm1, sm2, gc1],
      records,
      holidays: [],
      designationFilter: 'Scout Master',
      upToIsoDate: '2026-12-02',
      todayIso: '2026-12-02',
    });

    expect(scoutBoard).toHaveLength(2);
    expect(scoutBoard[0].employee_id).toBe('sm-1');
    expect(scoutBoard[0].rank).toBe(1);
    expect(scoutBoard[1].employee_id).toBe('sm-2');
    expect(scoutBoard[1].rank).toBe(2);

    const teamMap = buildAllStaffCalendarDayMap({
      year: 2026,
      month1To12: 12,
      employees: [sm1, sm2, gc1],
      records,
      holidays: [],
      todayIso: '2026-12-02',
    });
    expect(teamMap['2026-12-01'].teamStatus).toBe('all_present');
    expect(teamMap['2026-12-01'].presentFullEmployees).toHaveLength(2);
    expect(teamMap['2026-12-01'].presentHalfEmployees).toHaveLength(1);
    expect(teamMap['2026-12-02'].teamStatus).toBe('all_partial');
    expect(teamMap['2026-12-02'].absentEmployees).toHaveLength(2);

    const themeIds = new Set<string>();
    for (let m = 1; m <= 12; m += 1) {
      themeIds.add(getMonthlyCalendarTheme(m).id);
    }
    expect(themeIds.size).toBe(12);
    expect(getMonthlyCalendarTheme(1).id).toBe('sankranti');
    expect(getMonthlyCalendarTheme(10).id).toBe('dasara_bathukamma');
    expect(getMonthlyCalendarTheme(12).id).toBe('christmas');
    expect(
      IMPORTANT_DAYS_CATALOG.some(
        (d) => d.title.includes('World Thinking Day') && d.month === 2
      )
    ).toBe(true);
    expect(
      IMPORTANT_DAYS_CATALOG.some(
        (d) => d.title.includes('Telangana Formation Day') && d.month === 6
      )
    ).toBe(true);
  });

  it('computes 30-day window, inclusive holiday ranges, annual fixed holidays, and parses bulk staff roster CSVs', () => {
    expect(computeLastNDaysIso(30, '2026-12-13')).toBe('2026-11-14');
    expect(computeLastNDaysIso(1, '2026-12-13')).toBe('2026-12-13');

    expect(getDateRangeInclusive('2026-10-18', '2026-10-20')).toEqual([
      '2026-10-18',
      '2026-10-19',
      '2026-10-20',
    ]);
    expect(getDateRangeInclusive('2026-10-20', '2026-10-18')).toEqual([]);

    const fixed2027 = getFixedHolidaysForYear(2027);
    expect(fixed2027.length).toBeGreaterThanOrEqual(6);
    expect(fixed2027.some((h) => h.holiday_date === '2027-06-02')).toBe(true);
    expect(fixed2027.some((h) => h.holiday_date === '2027-12-25')).toBe(true);

    const schools: School[] = [
      {
        id: 'sch-hq',
        name: 'HSG Telangana State Headquarters',
        district: 'Hyderabad',
        place_id: null,
        address: 'State HQ, Hyderabad',
        latitude: 17.4036,
        longitude: 78.5144,
        radius_meters: 200,
        geofence_mode: 'strict',
        is_active: true,
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ];

    const parsed = parseStaffRosterCsv(
      [
        'full_name,email,hsg_id,designation,school',
        '"Arjun, Rao",ARJUN.RAO@GMAIL.COM,HSG-TG-1101,Scout Master,State Headquarters',
        'Invalid Row,not-an-email,HSG-TG-1102,Scout Master,State Headquarters',
        'Bad Role,kiran@gmail.com,HSG-TG-1103,Captain Marvel,State Headquarters',
      ].join('\n'),
      schools
    );

    expect(parsed.validRows).toHaveLength(1);
    expect(parsed.validRows[0]).toMatchObject({
      full_name: 'Arjun, Rao',
      email: 'arjun.rao@gmail.com',
      hsg_id: 'HSG-TG-1101',
      designation: 'Scout Master',
      assigned_school_id: 'sch-hq',
    });
    expect(parsed.errors).toHaveLength(2);
  });

  it('marks check-in without check-out as pending_checkout and only credits Full/Half Day after check-out or DOC approval', () => {
    const emp = makeEmployee({
      id: 'emp-pending',
      full_name: 'Daud Sushmita',
      created_at: '2026-12-01T00:00:00.000Z',
    });

    const checkinOnlyRecord: AttendanceRecord = {
      ...makeRecord({
        id: 'att-only-in',
        employee_id: emp.id,
        attendance_date: '2026-12-14',
        attendance_type: 'full_day',
      }),
      checkout_at: null,
      checkout_lat: null,
      checkout_lng: null,
      checkout_accuracy: null,
      checkout_distance_m: null,
      checkout_photo_path: null,
      checkout_geofence_status: null,
      doc_closure_status: null,
    };

    expect(isAttendanceCompleted(checkinOnlyRecord)).toBe(false);
    expect(isAttendancePendingCheckout(checkinOnlyRecord)).toBe(true);

    // 1. Before Check-Out or DOC approval -> calendar is pending_checkout (NEVER present_full)
    const calBefore = buildMonthCalendarDays({
      year: 2026,
      month1To12: 12,
      records: [checkinOnlyRecord],
      holidays: [],
      todayIso: '2026-12-14',
    });
    expect(calBefore.find((c) => c.isoDate === '2026-12-14')?.status).toBe(
      'pending_checkout'
    );

    const progressBefore = computeEmployeeMonthlyProgress({
      year: 2026,
      month1To12: 12,
      employee: emp,
      records: [checkinOnlyRecord],
      holidays: [],
      todayIso: '2026-12-14',
    });
    expect(progressBefore.daysWorked).toBe(0);
    expect(progressBefore.fullDays).toBe(0);
    expect(progressBefore.streak.currentStreak).toBe(0);

    const reportBefore = computeMonthlyStaffReport({
      year: 2026,
      month1To12: 12,
      employees: [emp],
      records: [checkinOnlyRecord],
      holidays: [],
      upToIsoDate: '2026-12-14',
    });
    expect(reportBefore[0].days_worked).toBe(0);
    expect(reportBefore[0].pending_checkout_days).toBe(1);

    const teamMapBefore = buildAllStaffCalendarDayMap({
      year: 2026,
      month1To12: 12,
      employees: [emp],
      records: [checkinOnlyRecord],
      holidays: [],
      todayIso: '2026-12-14',
    });
    expect(teamMapBefore['2026-12-14'].presentFullEmployees).toHaveLength(0);
    expect(teamMapBefore['2026-12-14'].pendingCheckoutEmployees).toHaveLength(1);
    expect(teamMapBefore['2026-12-14'].teamStatus).toBe('all_partial');

    // 2. DOC Submitted ('pending') -> STILL pending_checkout until Admin explicitly approves
    const docRequested: AttendanceRecord = {
      ...checkinOnlyRecord,
      doc_closure_status: 'pending',
      doc_request_reason: 'Network drop at rural gate',
      doc_requested_attendance_type: 'full_day',
    };
    expect(isAttendanceCompleted(docRequested)).toBe(false);
    expect(
      buildMonthCalendarDays({
        year: 2026,
        month1To12: 12,
        records: [docRequested],
        holidays: [],
        todayIso: '2026-12-14',
      }).find((c) => c.isoDate === '2026-12-14')?.status
    ).toBe('pending_checkout');

    // 3. State HQ Admin approves DOC -> flips cleanly to present_full and credits totals + streak
    const docApproved: AttendanceRecord = {
      ...docRequested,
      doc_closure_status: 'approved',
      doc_reviewed_by: 'hindustanscoutsandguidestg@gmail.com',
      doc_reviewed_at: '2026-12-14T16:30:00.000Z',
    };
    expect(isAttendanceCompleted(docApproved)).toBe(true);
    expect(isAttendancePendingCheckout(docApproved)).toBe(false);
    expect(
      buildMonthCalendarDays({
        year: 2026,
        month1To12: 12,
        records: [docApproved],
        holidays: [],
        todayIso: '2026-12-14',
      }).find((c) => c.isoDate === '2026-12-14')?.status
    ).toBe('present_full');

    const progressAfter = computeEmployeeMonthlyProgress({
      year: 2026,
      month1To12: 12,
      employee: emp,
      records: [docApproved],
      holidays: [],
      todayIso: '2026-12-14',
    });
    expect(progressAfter.daysWorked).toBe(1);
    expect(progressAfter.fullDays).toBe(1);
    expect(progressAfter.streak.currentStreak).toBe(1);
  });

  it('exempts approved leave from working-day denominator, marks on_leave tiles, and preserves streak', () => {
    const emp = makeEmployee();
    // Worked Mon 2026-12-14 & Wed 2026-12-16; approved leave on Tue 2026-12-15
    const records: AttendanceRecord[] = [
      makeRecord({ id: 'l-1', attendance_date: '2026-12-14' }),
      makeRecord({ id: 'l-2', attendance_date: '2026-12-16' }),
    ];
    const leaves: LeaveRequest[] = [
      {
        id: 'leave-1',
        employee_id: emp.id,
        leave_type: 'casual',
        start_date: '2026-12-15',
        end_date: '2026-12-15',
        reason: 'Approved personal leave',
        status: 'approved',
        reviewed_by: 'admin@telangana.gov.in',
        reviewed_at: '2026-12-14T12:00:00.000Z',
        review_notes: null,
        created_at: '2026-12-14T10:00:00.000Z',
      },
      {
        id: 'leave-pending',
        employee_id: emp.id,
        leave_type: 'sick',
        start_date: '2026-12-17',
        end_date: '2026-12-17',
        reason: 'Pending must NOT grant leave tile',
        status: 'pending',
        reviewed_by: null,
        reviewed_at: null,
        review_notes: null,
        created_at: '2026-12-16T10:00:00.000Z',
      },
    ];

    const days = buildMonthCalendarDays({
      year: 2026,
      month1To12: 12,
      records,
      holidays: [],
      leaveRequests: leaves,
      todayIso: '2026-12-17',
    });
    expect(days.find((d) => d.isoDate === '2026-12-15')?.status).toBe('on_leave');
    expect(days.find((d) => d.isoDate === '2026-12-17')?.status).toBe('absent');

    const progress = computeEmployeeMonthlyProgress({
      year: 2026,
      month1To12: 12,
      employee: emp,
      records,
      holidays: [],
      leaveRequests: leaves,
      todayIso: '2026-12-16',
    });
    // Working days in Dec 1..16 (14 Mon-Sat days minus 1 approved leave = 13)
    expect(progress.workingDaysInScope).toBe(13);
    expect(progress.daysWorked).toBe(2);
    // Streak across Mon -> (Tue approved leave bridged!) -> Wed = 2 continuous worked days
    expect(progress.streak.currentStreak).toBe(2);

    const report = computeMonthlyStaffReport({
      year: 2026,
      month1To12: 12,
      employees: [emp],
      records,
      holidays: [],
      leaveRequests: leaves,
      upToIsoDate: '2026-12-16',
    });
    expect(report[0].working_days_in_scope).toBe(13);
    expect(report[0].missing_dates).not.toContain('2026-12-15');

    const teamMap = buildAllStaffCalendarDayMap({
      year: 2026,
      month1To12: 12,
      employees: [emp],
      records,
      holidays: [],
      leaveRequests: leaves,
      todayIso: '2026-12-16',
    });
    expect(teamMap['2026-12-15'].onLeaveEmployees).toHaveLength(1);
  });

  it('runs on-device AI liveness quality heuristic and builds institutional appreciation banner', async () => {
    const fakeCanvas = {
      width: 160,
      height: 120,
      getContext: () => ({
        getImageData: () => {
          const arr = new Uint8ClampedArray(160 * 120 * 4);
          for (let i = 0; i < arr.length; i += 4) {
            const band = ((i / 4) % 16) * 14;
            arr[i] = 40 + band;
            arr[i + 1] = 60 + band;
            arr[i + 2] = 80 + band;
            arr[i + 3] = 255;
          }
          return { data: arr };
        },
      }),
    } as unknown as HTMLCanvasElement;

    const okRes = await verifyOnDeviceSelfieLiveness({
      canvas: fakeCanvas,
      forceHeuristicFallback: true,
    });
    expect(okRes.status).toBe('passed');
    expect(okRes.modelSource).toBe('heuristic_fallback');

    const blankCanvas = {
      width: 160,
      height: 120,
      getContext: () => ({
        getImageData: () => ({
          data: new Uint8ClampedArray(160 * 120 * 4).fill(5),
        }),
      }),
    } as unknown as HTMLCanvasElement;

    const darkRes = await verifyOnDeviceSelfieLiveness({
      canvas: blankCanvas,
      forceHeuristicFallback: true,
    });
    expect(darkRes.status).toBe('flagged');
    expect(darkRes.flags).toContain('covered_or_uniform_lens');

    const banner = buildAttendanceAppreciation({
      fullName: 'Arjun Rao',
      designation: 'Scout Master',
      schoolName: 'Sage School Medipalli',
      action: 'checkout',
      attendanceType: 'full_day',
      timestampIso: '2026-12-15T11:30:00.000Z',
      currentStreak: 5,
      aiLivenessStatus: 'passed',
      isOfflineQueued: true,
    });
    expect(banner.headline).toContain('Arjun');
    expect(banner.badges.join(' ')).toContain('5-Day Active Streak');
    expect(banner.badges.join(' ')).toContain('On-Device AI Liveness Passed');
    expect(banner.badges.join(' ')).toContain('Sealed in Offline Keystore Vault');
  });
});

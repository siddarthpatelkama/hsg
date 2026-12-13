import {
  mirrorRecordToExternalStore,
  type ExternalAuditRecord,
} from './externalAuditSink.js';
import { getServerTimePayload } from './geofenceValidator.js';
import {
  defaultSmtpSender,
  resolveSmtpConfig,
  type SmtpSender,
} from './webhookHandlers.js';

export interface SupabaseAdminServiceConfig {
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  fetchImpl?: typeof fetch;
  smtpSender?: SmtpSender;
}

export type AdminAuthResult =
  | { ok: true; email: string; userId: string }
  | { ok: false; statusCode: number; error: string };

export interface TelemetryRollupSummary {
  success: boolean;
  retention_days: number;
  cutoff_date: string;
  target_month: string;
  daily_rows_upserted: number;
  monthly_rows_upserted: number;
  deleted_telemetry_rows: number;
  remaining_telemetry_rows: number;
}

export interface MonthlyAdminEmployeeRow {
  employee_id: string;
  full_name: string;
  hsg_id: string;
  email: string;
  designation: string;
  working_days_in_scope: number;
  days_worked: number;
  full_days: number;
  half_days: number;
  missing_checkins_count: number;
  missing_dates: string[];
  geofence_violations_count: number;
  total_app_opens: number;
}

export interface MonthlyAdminReportPayload {
  month: string;
  workingDaysMode: 'mon_sat' | 'mon_fri';
  workingDaysInScope: number;
  generatedAtIso: string;
  employees: MonthlyAdminEmployeeRow[];
}

export interface SelfieCleanupResult {
  ok: boolean;
  retention_days: number;
  cutoff_date: string;
  records_cleaned: number;
  objects_deleted: number;
}

export interface NightlyDigestResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  ist_date: string;
  recipients: string[];
  approved_staff: number;
  present_full: number;
  present_half: number;
  absent_count: number;
  unresolved_alerts: number;
}

export interface AuditMirrorResult {
  ok: boolean;
  scanned: number;
  mirrored: number;
  failed: number;
  skipped: number;
  provider: 'firestore' | 'webhook' | 'none';
}

export interface SupabaseAdminClient {
  verifyAuthenticatedJwt: (
    authorizationHeader: string | undefined
  ) => Promise<AdminAuthResult>;
  verifyAdminJwt: (authorizationHeader: string | undefined) => Promise<AdminAuthResult>;
  runTelemetryRollup: (input?: {
    retentionDays?: number;
    targetMonth?: string;
  }) => Promise<TelemetryRollupSummary>;
  cleanupExpiredSelfies: (
    retentionDays?: number
  ) => Promise<SelfieCleanupResult>;
  sendNightlyHqDigest: (input?: {
    force?: boolean;
  }) => Promise<NightlyDigestResult>;
  mirrorPendingAuditLogs: (limit?: number) => Promise<AuditMirrorResult>;
  fetchMonthlyAdminReport: (month: string) => Promise<MonthlyAdminReportPayload>;
}

interface RawEmployee {
  id: string;
  full_name: string;
  hsg_id: string;
  email: string;
  designation: string;
  approval_status: string;
}

interface RawAttendanceRecord {
  employee_id: string;
  attendance_date: string;
  attendance_type: string;
  checkin_at: string | null;
  checkin_geofence_status: string | null;
  checkout_geofence_status: string | null;
}

interface RawHoliday {
  holiday_date: string;
}

interface RawWorkingOverride {
  override_date: string;
}

interface RawDailySummary {
  employee_id: string;
  summary_date: string;
  app_opens: number;
  geofence_blocks: number;
}

interface RawMonthlySummary {
  employee_id: string;
  app_opens: number;
  geofence_blocks: number;
}

interface RawTelemetryEvent {
  employee_id: string | null;
  email: string;
  event_type: string;
  event_date: string;
}

function getMonthDateRange(monthPrefix: string): {
  year: number;
  month: number;
  start: string;
  end: string;
} {
  const [yStr, mStr] = monthPrefix.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    year,
    month,
    start: `${yStr}-${mStr}-01`,
    end: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function computeWorkingDays(
  year: number,
  month1To12: number,
  holidays: RawHoliday[],
  todayIst: string,
  workingDaysMode: 'mon_sat' | 'mon_fri',
  overrides: RawWorkingOverride[] = []
): string[] {
  const [curY, curM] = todayIst.split('-').map(Number);
  if (year > curY || (year === curY && month1To12 > curM)) {
    return [];
  }
  const effectiveCap =
    year === curY && month1To12 === curM ? todayIst : null;

  const holidaySet = new Set(holidays.map((h) => h.holiday_date));
  const overrideSet = new Set(overrides.map((o) => o.override_date));
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const monthStr = String(month1To12).padStart(2, '0');
  const result: string[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(Date.UTC(year, month1To12 - 1, day));
    const dow = dt.getUTCDay();
    const iso = `${year}-${monthStr}-${String(day).padStart(2, '0')}`;
    if (effectiveCap && iso > effectiveCap) continue;
    if (overrideSet.has(iso)) {
      result.push(iso);
      continue;
    }
    if (dow === 0 || (workingDaysMode === 'mon_fri' && dow === 6)) {
      continue;
    }
    if (holidaySet.has(iso)) continue;
    result.push(iso);
  }
  return result;
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const sanitized = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function formatMonthlyAdminReportCsv(
  report: MonthlyAdminReportPayload
): string {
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

  const rows = report.employees.map((row) =>
    [
      report.month,
      row.hsg_id,
      row.full_name,
      row.email,
      row.designation,
      row.working_days_in_scope,
      row.days_worked,
      row.full_days,
      row.half_days,
      row.missing_checkins_count,
      row.missing_dates.join('; '),
      row.geofence_violations_count,
      row.total_app_opens,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function createSupabaseAdminClient(
  config: SupabaseAdminServiceConfig = {}
): SupabaseAdminClient {
  const getCreds = () => {
    const url = (config.supabaseUrl ?? process.env.SUPABASE_URL ?? '')
      .trim()
      .replace(/\/+$/, '');
    const key = (
      config.supabaseServiceRoleKey ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      ''
    ).trim();
    return { url, key };
  };

  const fetchImpl = config.fetchImpl ?? fetch;

  const restGet = async <T>(pathAndQuery: string): Promise<T> => {
    const { url, key } = getCreds();
    const resp = await fetchImpl(`${url}/rest/v1/${pathAndQuery}`, {
      method: 'GET',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(txt || `Supabase REST GET failed (${resp.status}).`);
    }
    return (await resp.json()) as T;
  };

  const verifyAuthenticatedJwt = async (
    authorizationHeader: string | undefined
  ): Promise<AdminAuthResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      return {
        ok: false,
        statusCode: 503,
        error:
          'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.',
      };
    }

    const header = String(authorizationHeader ?? '').trim();
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) {
      return {
        ok: false,
        statusCode: 401,
        error: 'Authorization Bearer token is required.',
      };
    }

    const token = match[1].trim();
    const userResp = await fetchImpl(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
      },
    });

    if (!userResp.ok) {
      return {
        ok: false,
        statusCode: 401,
        error: 'Invalid or expired Supabase session token.',
      };
    }

    const userJson = (await userResp.json()) as {
      id?: string;
      email?: string;
    };
    const email = (userJson.email ?? '').trim().toLowerCase();
    if (!email) {
      return {
        ok: false,
        statusCode: 401,
        error: 'Verified user token does not include an email address.',
      };
    }

    return {
      ok: true,
      email,
      userId: String(userJson.id ?? ''),
    };
  };

  const verifyAdminJwt = async (
    authorizationHeader: string | undefined
  ): Promise<AdminAuthResult> => {
    const authUser = await verifyAuthenticatedJwt(authorizationHeader);
    if (!authUser.ok) {
      return authUser;
    }

    const adminRows = await restGet<Array<{ email: string }>>(
      `admin_emails?select=email&email=ilike.${encodeURIComponent(authUser.email)}&limit=1`
    );

    if (!Array.isArray(adminRows) || adminRows.length === 0) {
      return {
        ok: false,
        statusCode: 403,
        error: `Account ${authUser.email} is not authorized as State HQ Admin.`,
      };
    }

    return authUser;
  };

  const runTelemetryRollup = async (input?: {
    retentionDays?: number;
    targetMonth?: string;
  }): Promise<TelemetryRollupSummary> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const resp = await fetchImpl(
      `${url}/rest/v1/rpc/rollup_and_prune_telemetry`,
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_retention_days: input?.retentionDays ?? null,
          p_target_month: input?.targetMonth ?? null,
        }),
      }
    );

    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(
        txt || `Failed to run rollup_and_prune_telemetry (${resp.status}).`
      );
    }

    return (await resp.json()) as TelemetryRollupSummary;
  };

  const fetchMonthlyAdminReport = async (
    month: string
  ): Promise<MonthlyAdminReportPayload> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const { year, month: month1To12, start, end } = getMonthDateRange(month);
    const todayIst = getServerTimePayload().istDate;

    const [
      configRows,
      employees,
      records,
      holidays,
      workingOverrides,
      dailySummaries,
      monthlySummaries,
      liveTelemetry,
    ] = await Promise.all([
      restGet<Array<{ working_days_mode?: string }>>(
        'app_config?select=working_days_mode&order=updated_at.desc&limit=1'
      ),
      restGet<RawEmployee[]>(
        'employees?select=id,full_name,hsg_id,email,designation,approval_status&approval_status=eq.approved&order=full_name.asc'
      ),
      restGet<RawAttendanceRecord[]>(
        `attendance_records?select=employee_id,attendance_date,attendance_type,checkin_at,checkin_geofence_status,checkout_geofence_status&attendance_date=gte.${start}&attendance_date=lte.${end}`
      ),
      restGet<RawHoliday[]>(
        `holidays?select=holiday_date&holiday_date=gte.${start}&holiday_date=lte.${end}`
      ),
      restGet<RawWorkingOverride[]>(
        `working_day_overrides?select=override_date&override_date=gte.${start}&override_date=lte.${end}`
      ).catch(() => [] as RawWorkingOverride[]),
      restGet<RawDailySummary[]>(
        `daily_telemetry_summaries?select=employee_id,summary_date,app_opens,geofence_blocks&summary_date=gte.${start}&summary_date=lte.${end}`
      ).catch(() => [] as RawDailySummary[]),
      restGet<RawMonthlySummary[]>(
        `monthly_employee_summaries?select=employee_id,app_opens,geofence_blocks&summary_month=eq.${encodeURIComponent(month)}`
      ).catch(() => [] as RawMonthlySummary[]),
      restGet<RawTelemetryEvent[]>(
        `telemetry_events?select=employee_id,email,event_type,event_date&event_date=gte.${start}&event_date=lte.${end}`
      ).catch(() => [] as RawTelemetryEvent[]),
    ]);

    const workingDaysMode: 'mon_sat' | 'mon_fri' =
      configRows[0]?.working_days_mode === 'mon_fri' ? 'mon_fri' : 'mon_sat';
    const workingDays = computeWorkingDays(
      year,
      month1To12,
      holidays,
      todayIst,
      workingDaysMode,
      workingOverrides
    );

    const rows: MonthlyAdminEmployeeRow[] = employees.map((emp) => {
      const empRecords = records.filter((r) => r.employee_id === emp.id);
      const checkedIn = empRecords.filter((r) => r.checkin_at !== null);
      const workedDates = new Set(checkedIn.map((r) => r.attendance_date));
      const missingDates = workingDays.filter((d) => !workedDates.has(d));

      const exceptionCount = empRecords.filter(
        (r) =>
          r.checkin_geofence_status === 'outside_exception' ||
          r.checkout_geofence_status === 'outside_exception'
      ).length;

      // Merge live telemetry dates + compacted daily summary dates without double-counting
      const empDaily = dailySummaries.filter((d) => d.employee_id === emp.id);
      const empDailyByDate = new Map(empDaily.map((d) => [d.summary_date, d]));
      const empLive = liveTelemetry.filter(
        (ev) =>
          ev.employee_id === emp.id ||
          ev.email.trim().toLowerCase() === emp.email.trim().toLowerCase()
      );
      const empLiveByDate = new Map<
        string,
        { opens: number; blocks: number }
      >();
      empLive.forEach((ev) => {
        const cur = empLiveByDate.get(ev.event_date) ?? { opens: 0, blocks: 0 };
        if (ev.event_type === 'app_open') cur.opens += 1;
        if (ev.event_type === 'geofence_blocked') cur.blocks += 1;
        empLiveByDate.set(ev.event_date, cur);
      });

      const allDates = new Set([
        ...empDailyByDate.keys(),
        ...empLiveByDate.keys(),
      ]);

      let totalAppOpens = 0;
      let totalBlocks = 0;
      allDates.forEach((dateKey) => {
        const dSum = empDailyByDate.get(dateKey);
        const lSum = empLiveByDate.get(dateKey);
        totalAppOpens += Math.max(dSum?.app_opens ?? 0, lSum?.opens ?? 0);
        totalBlocks += Math.max(dSum?.geofence_blocks ?? 0, lSum?.blocks ?? 0);
      });

      if (allDates.size === 0) {
        const mSum = monthlySummaries.find((m) => m.employee_id === emp.id);
        if (mSum) {
          totalAppOpens = mSum.app_opens;
          totalBlocks = mSum.geofence_blocks;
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
        full_days: checkedIn.filter((r) => r.attendance_type === 'full_day')
          .length,
        half_days: checkedIn.filter((r) => r.attendance_type === 'half_day')
          .length,
        missing_checkins_count: missingDates.length,
        missing_dates: missingDates,
        geofence_violations_count: exceptionCount + totalBlocks,
        total_app_opens: totalAppOpens,
      };
    });

    return {
      month,
      workingDaysMode,
      workingDaysInScope: workingDays.length,
      generatedAtIso: new Date().toISOString(),
      employees: rows,
    };
  };

  const smtpSender = config.smtpSender ?? defaultSmtpSender;

  const cleanupExpiredSelfies = async (
    retentionDaysOverride?: number
  ): Promise<SelfieCleanupResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const cfgRows = await restGet<Array<{ selfie_retention_days?: number }>>(
      'app_config?select=selfie_retention_days&order=updated_at.desc&limit=1'
    ).catch(() => []);
    const configuredDays = Number(cfgRows[0]?.selfie_retention_days ?? 180);
    const retentionDays = Math.max(
      30,
      Math.min(
        3650,
        Math.round(retentionDaysOverride ?? (Number.isFinite(configuredDays) ? configuredDays : 180))
      )
    );

    const todayIst = getServerTimePayload().istDate;
    const cutoffDt = new Date(`${todayIst}T00:00:00.000Z`);
    cutoffDt.setUTCDate(cutoffDt.getUTCDate() - retentionDays);
    const cutoffDate = cutoffDt.toISOString().slice(0, 10);

    const expiredRows = await restGet<
      Array<{
        id: string;
        checkin_photo_path: string | null;
        checkout_photo_path: string | null;
      }>
    >(
      `attendance_records?select=id,checkin_photo_path,checkout_photo_path&attendance_date=lt.${cutoffDate}&or=(checkin_photo_path.not.is.null,checkout_photo_path.not.is.null)&limit=500`
    );

    const paths = expiredRows
      .flatMap((r) => [r.checkin_photo_path, r.checkout_photo_path])
      .filter((p): p is string => Boolean(p && p.trim()));

    if (paths.length > 0) {
      const storageResp = await fetchImpl(
        `${url}/storage/v1/object/attendance-selfies`,
        {
          method: 'DELETE',
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ prefixes: paths }),
        }
      );
      if (!storageResp.ok) {
        const txt = await storageResp.text().catch(() => '');
        throw new Error(
          txt || `Failed to delete expired selfies (${storageResp.status}).`
        );
      }

      const ids = expiredRows.map((r) => r.id);
      const patchResp = await fetchImpl(
        `${url}/rest/v1/attendance_records?id=in.(${ids.map((id) => encodeURIComponent(id)).join(',')})`,
        {
          method: 'PATCH',
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            checkin_photo_path: null,
            checkout_photo_path: null,
          }),
        }
      );
      if (!patchResp.ok) {
        const txt = await patchResp.text().catch(() => '');
        throw new Error(
          txt || `Failed to clear photo paths (${patchResp.status}).`
        );
      }
    }

    return {
      ok: true,
      retention_days: retentionDays,
      cutoff_date: cutoffDate,
      records_cleaned: expiredRows.length,
      objects_deleted: paths.length,
    };
  };

  const sendNightlyHqDigest = async (input?: {
    force?: boolean;
  }): Promise<NightlyDigestResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const todayIst = getServerTimePayload().istDate;
    const [
      cfgRows,
      adminRows,
      employees,
      todayRecords,
      todayHolidays,
      todayOverrides,
      unresolvedAlerts,
    ] = await Promise.all([
      restGet<Array<{ nightly_digest_enabled?: boolean }>>(
        'app_config?select=nightly_digest_enabled&order=updated_at.desc&limit=1'
      ).catch(() => []),
      restGet<Array<{ email: string }>>('admin_emails?select=email'),
      restGet<RawEmployee[]>(
        'employees?select=id,full_name,hsg_id,email,designation,approval_status&approval_status=eq.approved&order=full_name.asc'
      ),
      restGet<RawAttendanceRecord[]>(
        `attendance_records?select=employee_id,attendance_date,attendance_type,checkin_at,checkin_geofence_status,checkout_geofence_status&attendance_date=eq.${todayIst}`
      ),
      restGet<Array<{ name: string }>>(
        `holidays?select=name&holiday_date=eq.${todayIst}`
      ),
      restGet<Array<{ reason: string }>>(
        `working_day_overrides?select=reason&override_date=eq.${todayIst}`
      ).catch(() => []),
      restGet<Array<{ id: string }>>(
        'cheat_alerts?select=id&resolved=eq.false'
      ).catch(() => []),
    ]);

    const enabled = Boolean(cfgRows[0]?.nightly_digest_enabled);
    if (!input?.force && !enabled) {
      return {
        ok: true,
        skipped: true,
        reason: 'nightly_digest_enabled is disabled in Admin Settings.',
        ist_date: todayIst,
        recipients: [],
        approved_staff: employees.length,
        present_full: 0,
        present_half: 0,
        absent_count: 0,
        unresolved_alerts: unresolvedAlerts.length,
      };
    }

    const smtp = resolveSmtpConfig();
    const recipients = Array.from(
      new Set([
        ...adminRows.map((a) => a.email.trim().toLowerCase()).filter(Boolean),
        ...(process.env.ADMIN_ALERT_EMAIL
          ? [process.env.ADMIN_ALERT_EMAIL.trim().toLowerCase()]
          : []),
      ])
    );

    const checkedInIds = new Set(
      todayRecords.filter((r) => r.checkin_at).map((r) => r.employee_id)
    );
    const presentFull = todayRecords.filter(
      (r) => r.checkin_at && r.attendance_type === 'full_day'
    ).length;
    const presentHalf = todayRecords.filter(
      (r) => r.checkin_at && r.attendance_type === 'half_day'
    ).length;
    const absentEmployees = employees.filter((e) => !checkedInIds.has(e.id));

    if (!smtp.configured || recipients.length === 0) {
      return {
        ok: true,
        skipped: true,
        reason:
          'SMTP credentials or authorized admin recipients are not configured.',
        ist_date: todayIst,
        recipients,
        approved_staff: employees.length,
        present_full: presentFull,
        present_half: presentHalf,
        absent_count: absentEmployees.length,
        unresolved_alerts: unresolvedAlerts.length,
      };
    }

    const holidayLabel =
      todayOverrides[0]?.reason
        ? `Override Working Day (${todayOverrides[0].reason})`
        : todayHolidays[0]?.name
          ? `Holiday (${todayHolidays[0].name})`
          : 'Regular Schedule';

    const subject = `[HSG Telangana HQ Digest · ${todayIst}] ${presentFull + presentHalf}/${employees.length} Present`;
    const bodyText = [
      'Hindustan Scouts & Guides — Telangana State Headquarters',
      `Daily Attendance Digest for ${todayIst} (IST)`,
      `Schedule Status: ${holidayLabel}`,
      '------------------------------------------------------',
      `Approved Staff: ${employees.length}`,
      `Present Full Day: ${presentFull}`,
      `Present Half Day: ${presentHalf}`,
      `No Check-In Recorded: ${absentEmployees.length}`,
      `Open Security Alerts: ${unresolvedAlerts.length}`,
      '',
      absentEmployees.length > 0
        ? `Missing Staff:\n${absentEmployees
            .slice(0, 30)
            .map((e) => `- ${e.full_name} (${e.hsg_id}, ${e.designation})`)
            .join('\n')}`
        : 'All approved staff completed check-in today.',
    ].join('\n');

    await smtpSender({
      host: smtp.smtpHost,
      port: smtp.smtpPort,
      secure: smtp.smtpSecure,
      user: smtp.smtpUser,
      pass: smtp.smtpPass,
      from: smtp.alertFromEmail,
      to: recipients.join(', '),
      subject,
      text: bodyText,
    });

    return {
      ok: true,
      ist_date: todayIst,
      recipients,
      approved_staff: employees.length,
      present_full: presentFull,
      present_half: presentHalf,
      absent_count: absentEmployees.length,
      unresolved_alerts: unresolvedAlerts.length,
    };
  };

  const mirrorPendingAuditLogs = async (
    limit = 100
  ): Promise<AuditMirrorResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const batchSize = Math.max(1, Math.min(200, Math.round(limit)));
    const [logs, receipts] = await Promise.all([
      restGet<ExternalAuditRecord[]>(
        `admin_audit_logs?select=id,created_at,actor_email,action_type,target_table,target_id,target_label,summary,before_state,after_state,metadata&order=created_at.desc&limit=${batchSize}`
      ),
      restGet<Array<{ audit_log_id: string; status: string }>>(
        `external_audit_mirror_receipts?select=audit_log_id,status&status=eq.mirrored&limit=1000`
      ).catch(() => []),
    ]);

    const doneIds = new Set(receipts.map((r) => r.audit_log_id));
    const pending = logs.filter((l) => !doneIds.has(l.id));

    let mirrored = 0;
    let failed = 0;
    let skipped = 0;
    let provider: AuditMirrorResult['provider'] = 'none';

    for (const row of pending) {
      const outcome = await mirrorRecordToExternalStore(row, { fetchImpl });
      if (outcome.provider !== 'none') {
        provider = outcome.provider;
      }

      if (outcome.status === 'skipped') {
        skipped += 1;
        continue;
      }

      if (outcome.status === 'mirrored') {
        mirrored += 1;
      } else {
        failed += 1;
      }

      await fetchImpl(`${url}/rest/v1/external_audit_mirror_receipts`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          audit_log_id: row.id,
          provider: outcome.provider,
          remote_ref: outcome.remoteRef ?? null,
          status: outcome.status,
          last_error: outcome.error ?? null,
          mirrored_at: new Date().toISOString(),
        }),
      }).catch(() => undefined);
    }

    return {
      ok: true,
      scanned: pending.length,
      mirrored,
      failed,
      skipped,
      provider,
    };
  };

  return {
    verifyAuthenticatedJwt,
    verifyAdminJwt,
    runTelemetryRollup,
    cleanupExpiredSelfies,
    sendNightlyHqDigest,
    mirrorPendingAuditLogs,
    fetchMonthlyAdminReport,
  };
}

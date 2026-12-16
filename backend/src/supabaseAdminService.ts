import { getServerTimePayload } from './geofenceValidator.js';
import {
  createFirebaseClient,
  type FcmSendResult,
  type FirebaseServiceConfig,
  type FirebaseStatusResult,
} from './firebaseService.js';
import {
  defaultSmtpSender,
  resolveSmtpConfig,
  type SmtpSender,
} from './webhookHandlers.js';
import {
  attachWeekOverWeekComparison,
  buildWeeklyAttendanceReport,
  computeWeeklyWindowIst,
  DEFAULT_HQ_WEEKLY_ADMIN_EMAILS,
  DEFAULT_TEST_EMAIL_RECIPIENTS,
  formatTimestampIst,
  GeminiKeyPool,
  generateStaffWeeklyAiMotivation,
  getIsoDayOfWeek,
  renderTestEmailPayload,
  renderWeeklyAdminEmail,
  renderWeeklyStaffEmail,
  shiftIsoDate,
  type WeeklyAttendanceReport,
  type WeeklyAttendanceRow,
  type WeeklyEmployeeRow,
  type WeeklyHolidayRow,
  type WeeklyLeaveRow,
  type WeeklyOverrideRow,
  type WeeklySchoolRow,
  type WeeklyStaffMetric,
} from './weeklyReportService.js';

export interface SupabaseAdminServiceConfig {
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  fetchImpl?: typeof fetch;
  smtpSender?: SmtpSender;
  firebaseConfig?: FirebaseServiceConfig;
  geminiApiKey?: string;
  geminiApiKeys?: string[];
  nowFn?: () => number;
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

export interface FirebaseArchiveRunResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  cutoff_date: string;
  dry_run: boolean;
  archived: {
    daily_summaries: number;
    monthly_summaries: number;
    telemetry_events: number;
    audit_logs: number;
  };
}

export interface PushDispatchSummary {
  ok: boolean;
  configured: boolean;
  target_role: 'admin' | 'staff';
  target_tokens: number;
  fcm: FcmSendResult;
}

export type EmailChannelUsed =
  | 'smtp'
  | 'gmail_webhook'
  | 'brevo_api'
  | 'resend_api'
  | 'none';

export interface TestEmailDispatchResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  channel: EmailChannelUsed;
  recipients: string[];
  sent_count: number;
  failed_recipients: Array<{ email: string; error: string }>;
  sent_at_ist: string;
  subject: string;
}

export interface WeeklyReportsRunResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  dry_run: boolean;
  week_start_ist: string;
  week_end_ist: string;
  approved_staff: number;
  properly_attending_count: number;
  needs_attention_count: number;
  missed_checkouts_count: number;
  average_compliance_pct: number;
  admin_recipients: string[];
  admin_email_sent: boolean;
  staff_emails_sent: number;
  staff_emails_failed: number;
  ai_gemini_count: number;
  ai_template_fallback_count: number;
  gemini_keys_configured?: number;
  gemini_keys_in_cooldown?: number;
  missed_checkouts_preview: Array<{
    full_name: string;
    hsg_id: string;
    date_ist: string;
    school_name: string;
  }>;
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
  sendTestEmails: (input?: {
    recipients?: string[];
    triggeredBy?: string;
    backendUrl?: string;
  }) => Promise<TestEmailDispatchResult>;
  sendWeeklyReports: (input?: {
    weekEndIst?: string;
    dryRun?: boolean;
    sendAdmin?: boolean;
    sendStaffAi?: boolean;
    force?: boolean;
  }) => Promise<WeeklyReportsRunResult>;
  sendThreeSampleAiPreviews?: (
    targetEmail: string
  ) => Promise<{
    ok: boolean;
    recipient: string;
    sent: number;
    engines: string[];
    errors: string[];
  }>;
  fetchMonthlyAdminReport: (month: string) => Promise<MonthlyAdminReportPayload>;
  getFirebaseStatus?: () => FirebaseStatusResult;
  archiveToFirebase?: (input?: {
    retentionDays?: number;
    includeAuditLogs?: boolean;
    dryRun?: boolean;
  }) => Promise<FirebaseArchiveRunResult>;
  dispatchPushReminder?: (input: {
    targetRole: 'admin' | 'staff';
    title?: string;
    body?: string;
    route?: string;
  }) => Promise<PushDispatchSummary>;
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
  checkout_at?: string | null;
  doc_closure_status?: string | null;
  checkin_geofence_status: string | null;
  checkout_geofence_status: string | null;
}

function isCompletedRecord(rec: RawAttendanceRecord): boolean {
  return (
    rec.checkin_at !== null &&
    (Boolean(rec.checkout_at) || rec.doc_closure_status === 'approved')
  );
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
  const firebaseClient = createFirebaseClient({
    fetchImpl,
    ...config.firebaseConfig,
  });
  let geminiPool: GeminiKeyPool | null = null;
  let lastSentDigestIstDate = '';
  let lastSentWeeklyIstDate = '';

  const getGeminiPool = (): GeminiKeyPool => {
    if (!geminiPool) {
      const explicitList =
        config.geminiApiKeys !== undefined
          ? config.geminiApiKeys
          : config.geminiApiKey !== undefined
            ? [config.geminiApiKey]
            : undefined;
      geminiPool = new GeminiKeyPool(explicitList, config.nowFn);
    }
    return geminiPool;
  };

  const translatePermissionError = (rawMessage: string): string => {
    if (/42501|permission denied/i.test(rawMessage)) {
      return 'Database permission denied (42501): verify Render SUPABASE_SERVICE_ROLE_KEY uses your Supabase service_role Secret key (not anon/publishable) and run migration 018_fix_grants_and_weekly_digest.sql.';
    }
    return rawMessage;
  };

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
      throw new Error(
        translatePermissionError(txt || `Supabase REST GET failed (${resp.status}).`)
      );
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
    let userResp: Response;
    try {
      userResp = await fetchImpl(`${url}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: key,
          Authorization: `Bearer ${token}`,
        },
      });
    } catch (err) {
      return {
        ok: false,
        statusCode: 502,
        error: `Failed to verify session against Supabase Auth: ${
          err instanceof Error ? err.message : 'Network error'
        }`,
      };
    }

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

    try {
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
    } catch (err) {
      // Fallback: if Render's SUPABASE_SERVICE_ROLE_KEY is misconfigured as an anon/publishable key
      // (raising 42501 on admin_emails), verify via authenticated caller's RPC public.is_admin()
      // so the Node server never crashes and still cleanly validates real HQ admins.
      const errMessage =
        err instanceof Error ? err.message : 'Failed to inspect admin allowlist.';
      const header = String(authorizationHeader ?? '').trim();
      const match = header.match(/^Bearer\s+(.+)$/i);
      const token = match?.[1]?.trim() ?? '';
      const { url, key } = getCreds();

      if (token && url && key) {
        try {
          const rpcResp = await fetchImpl(`${url}/rest/v1/rpc/is_admin`, {
            method: 'POST',
            headers: {
              apikey: key,
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: '{}',
          });
          if (rpcResp.ok) {
            const isAdminFlag = (await rpcResp.json()) as boolean;
            if (isAdminFlag === true) {
              return authUser;
            }
            return {
              ok: false,
              statusCode: 403,
              error: `Account ${authUser.email} is not authorized as State HQ Admin.`,
            };
          }
        } catch {
          // Ignore fallback transport error and return explicit diagnostic below.
        }
      }

      return {
        ok: false,
        statusCode: 500,
        error: translatePermissionError(errMessage),
      };
    }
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
        translatePermissionError(
          txt || `Failed to run rollup_and_prune_telemetry (${resp.status}).`
        )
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
        `attendance_records?select=employee_id,attendance_date,attendance_type,checkin_at,checkout_at,doc_closure_status,checkin_geofence_status,checkout_geofence_status&attendance_date=gte.${start}&attendance_date=lte.${end}`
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
      const completed = empRecords.filter(isCompletedRecord);
      const workedDates = new Set(completed.map((r) => r.attendance_date));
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
        full_days: completed.filter((r) => r.attendance_type === 'full_day')
          .length,
        half_days: completed.filter((r) => r.attendance_type === 'half_day')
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
    if (!input?.force && lastSentDigestIstDate === todayIst) {
      return {
        ok: true,
        skipped: true,
        reason: `Nightly HQ digest was already dispatched today (${todayIst} IST).`,
        ist_date: todayIst,
        recipients: [],
        approved_staff: 0,
        present_full: 0,
        present_half: 0,
        absent_count: 0,
        unresolved_alerts: 0,
      };
    }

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
        `attendance_records?select=employee_id,attendance_date,attendance_type,checkin_at,checkout_at,doc_closure_status,checkin_geofence_status,checkout_geofence_status&attendance_date=eq.${todayIst}`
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

    const envDigestEmails = (process.env.ADMIN_ALERT_EMAIL ?? '')
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const recipients = Array.from(
      new Set([
        ...adminRows.map((a) => a.email.trim().toLowerCase()).filter(Boolean),
        ...envDigestEmails,
      ])
    );

    const completedRecords = todayRecords.filter(isCompletedRecord);
    const checkedInIds = new Set(
      completedRecords.map((r) => r.employee_id)
    );
    const presentFull = completedRecords.filter(
      (r) => r.attendance_type === 'full_day'
    ).length;
    const presentHalf = completedRecords.filter(
      (r) => r.attendance_type === 'half_day'
    ).length;
    const absentEmployees = employees.filter((e) => !checkedInIds.has(e.id));

    if (!hasEmailChannelConfigured() || recipients.length === 0) {
      return {
        ok: true,
        skipped: true,
        reason:
          'No email channel configured (set GMAIL_ALERT_WEBHOOK_URL, BREVO_API_KEY, RESEND_API_KEY, or SMTP credentials).',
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

    const digestMail = await sendViaSmtpOrWebhook({
      to: recipients.join(', '),
      subject,
      text: bodyText,
    });
    if (!digestMail.ok) {
      throw new Error(digestMail.reason);
    }
    lastSentDigestIstDate = todayIst;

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

  const archiveToFirebase = async (input?: {
    retentionDays?: number;
    includeAuditLogs?: boolean;
    dryRun?: boolean;
  }): Promise<FirebaseArchiveRunResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const status = firebaseClient.getStatus();
    const todayIst = getServerTimePayload().istDate;
    const days = Math.max(7, Math.min(365, Math.round(input?.retentionDays ?? 30)));
    const cutoffDt = new Date(`${todayIst}T00:00:00.000Z`);
    cutoffDt.setUTCDate(cutoffDt.getUTCDate() - days);
    const cutoffDate = cutoffDt.toISOString().slice(0, 10);
    const dryRun = Boolean(input?.dryRun);

    const [dailyRows, monthlyRows, telemetryRows, auditRows] = await Promise.all([
      restGet<Array<Record<string, unknown>>>(
        `daily_telemetry_summaries?select=*&summary_date=lte.${todayIst}&order=summary_date.desc&limit=500`
      ).catch(() => []),
      restGet<Array<Record<string, unknown>>>(
        `monthly_employee_summaries?select=*&order=summary_month.desc&limit=300`
      ).catch(() => []),
      restGet<Array<Record<string, unknown>>>(
        `telemetry_events?select=*&event_date=lt.${cutoffDate}&order=server_timestamp.desc&limit=500`
      ).catch(() => []),
      input?.includeAuditLogs !== false
        ? restGet<Array<Record<string, unknown>>>(
            `admin_audit_logs?select=*&order=created_at.desc&limit=300`
          ).catch(() => [])
        : Promise.resolve([]),
    ]);

    if (!status.firestoreReady) {
      return {
        ok: true,
        skipped: true,
        reason: status.reason ?? 'Firebase Firestore archival is not configured.',
        cutoff_date: cutoffDate,
        dry_run: dryRun,
        archived: {
          daily_summaries: 0,
          monthly_summaries: 0,
          telemetry_events: 0,
          audit_logs: 0,
        },
      };
    }

    if (dryRun) {
      return {
        ok: true,
        dry_run: true,
        cutoff_date: cutoffDate,
        archived: {
          daily_summaries: dailyRows.length,
          monthly_summaries: monthlyRows.length,
          telemetry_events: telemetryRows.length,
          audit_logs: auditRows.length,
        },
      };
    }

    const dailyRes = await firebaseClient.archiveDocumentsToFirestore({
      collection: 'hsg_telemetry_daily_archive',
      documents: dailyRows.map((row, idx) => ({
        docId: `${String(row.employee_id ?? 'emp')}_${String(row.summary_date ?? idx)}`,
        payload: row,
      })),
    });

    const monthlyRes = await firebaseClient.archiveDocumentsToFirestore({
      collection: 'hsg_monthly_summaries_archive',
      documents: monthlyRows.map((row, idx) => ({
        docId: `${String(row.employee_id ?? 'emp')}_${String(row.summary_month ?? idx)}`,
        payload: row,
      })),
    });

    const rawRes = await firebaseClient.archiveDocumentsToFirestore({
      collection: 'hsg_telemetry_raw_archive',
      documents: telemetryRows.map((row, idx) => ({
        docId: String(row.id ?? `${cutoffDate}_${idx}`),
        payload: row,
      })),
    });

    const auditRes = await firebaseClient.archiveDocumentsToFirestore({
      collection: 'hsg_admin_audit_archive',
      documents: auditRows.map((row, idx) => ({
        docId: String(row.id ?? `aud_${idx}`),
        payload: row,
      })),
    });

    const totalWritten =
      dailyRes.writtenCount +
      monthlyRes.writtenCount +
      rawRes.writtenCount +
      auditRes.writtenCount;

    if (totalWritten > 0) {
      await fetchImpl(`${url}/rest/v1/admin_audit_logs`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          actor_email: 'backend_firebase_archiver',
          action_type: 'firebase_archive_run',
          target_table: 'firestore_cold_archive',
          target_label: `Snapshot up to ${todayIst} (raw cutoff < ${cutoffDate})`,
          summary: `Archived ${totalWritten} records to Firestore without altering Supabase operational attendance.`,
          metadata: {
            daily_summaries: dailyRes.writtenCount,
            monthly_summaries: monthlyRes.writtenCount,
            telemetry_events: rawRes.writtenCount,
            audit_logs: auditRes.writtenCount,
          },
        }),
      }).catch(() => undefined);
    }

    return {
      ok: true,
      dry_run: false,
      cutoff_date: cutoffDate,
      archived: {
        daily_summaries: dailyRes.writtenCount,
        monthly_summaries: monthlyRes.writtenCount,
        telemetry_events: rawRes.writtenCount,
        audit_logs: auditRes.writtenCount,
      },
    };
  };

  const dispatchPushReminder = async (input: {
    targetRole: 'admin' | 'staff';
    title?: string;
    body?: string;
    route?: string;
  }): Promise<PushDispatchSummary> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const todayIst = getServerTimePayload().istDate;
    const [tokenRows, adminRows, employees, todayRecords, leaveRows] =
      await Promise.all([
        restGet<Array<{ email: string; fcm_token: string; platform: string }>>(
          'device_push_tokens?select=email,fcm_token,platform'
        ).catch(() => []),
        restGet<Array<{ email: string }>>('admin_emails?select=email').catch(
          () => []
        ),
        restGet<RawEmployee[]>(
          'employees?select=id,full_name,hsg_id,email,designation,approval_status&approval_status=eq.approved'
        ).catch(() => []),
        restGet<RawAttendanceRecord[]>(
          `attendance_records?select=employee_id,checkin_at,checkout_at,doc_closure_status,attendance_type&attendance_date=eq.${todayIst}`
        ).catch(() => []),
        restGet<Array<{ employee_id: string }>>(
          `leave_requests?select=employee_id&status=eq.approved&start_date=lte.${todayIst}&end_date=gte.${todayIst}`
        ).catch(() => []),
      ]);

    const adminSet = new Set(
      adminRows.map((a) => a.email.trim().toLowerCase()).filter(Boolean)
    );
    const matchingTokens = tokenRows
      .filter((t) =>
        input.targetRole === 'admin'
          ? adminSet.has(t.email.trim().toLowerCase())
          : !adminSet.has(t.email.trim().toLowerCase())
      )
      .map((t) => t.fcm_token);

    const onLeaveIds = new Set(leaveRows.map((l) => l.employee_id));
    const expectedCount = Math.max(
      0,
      employees.filter((e) => !onLeaveIds.has(e.id)).length
    );
    const checkedInIds = new Set(
      todayRecords
        .filter((r) => Boolean(r.checkin_at))
        .map((r) => r.employee_id)
    );
    const checkedInCount = employees.filter((e) =>
      checkedInIds.has(e.id)
    ).length;

    const title =
      input.title?.trim() ||
      (input.targetRole === 'admin'
        ? `HSG State HQ: ${checkedInCount}/${expectedCount} Staff Checked In`
        : 'HSG Telangana Attendance Reminder');
    const body =
      input.body?.trim() ||
      (input.targetRole === 'admin'
        ? `${checkedInCount} of ${expectedCount} expected staff checked in today (${onLeaveIds.size} on approved leave). Open Command Portal to review DOC & Leave items.`
        : 'Please verify your GPS + AI liveness Check-In / Check-Out or submit a Leave / DOC request in the portal.');

    const fcm = await firebaseClient.sendFcmNotifications({
      tokens: matchingTokens,
      title,
      body,
      data: {
        route: input.route ?? '/',
        target_role: input.targetRole,
        checked_in: String(checkedInCount),
        expected_staff: String(expectedCount),
      },
    });

    return {
      ok: fcm.ok,
      configured: fcm.configured,
      target_role: input.targetRole,
      target_tokens: matchingTokens.length,
      fcm,
    };
  };

  const parseFromAddress = (rawFrom: string): { name: string; email: string } => {
    const match = rawFrom.match(/^\s*([^<]+?)\s*<\s*([^>\s]+)\s*>\s*$/);
    if (match?.[1] && match?.[2]) {
      return { name: match[1].trim(), email: match[2].trim() };
    }
    const clean = rawFrom.replace(/[<>]/g, '').trim();
    return {
      name: 'HSG Telangana HQ',
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)
        ? clean
        : 'alerts@hsgtelangana.in',
    };
  };

  const getEmailRelayEnv = () => ({
    gmailWebhookUrl: (process.env.GMAIL_ALERT_WEBHOOK_URL ?? '').trim(),
    brevoApiKey: (process.env.BREVO_API_KEY ?? '').trim(),
    resendApiKey: (process.env.RESEND_API_KEY ?? '').trim(),
    webhookSecret: (process.env.WEBHOOK_SHARED_SECRET ?? '').trim(),
  });

  const hasEmailChannelConfigured = (): boolean => {
    const smtp = resolveSmtpConfig();
    const relay = getEmailRelayEnv();
    return Boolean(
      relay.gmailWebhookUrl ||
        relay.brevoApiKey ||
        relay.resendApiKey ||
        smtp.configured
    );
  };

  const isSmtpNetworkBlockError = (message: string): boolean =>
    /ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ECONNRESET|connection timeout|timed out/i.test(
      message
    );

  const sendViaSmtpOrWebhook = async (mail: {
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<
    | { ok: true; channel: Exclude<EmailChannelUsed, 'none'> }
    | {
        ok: false;
        reason: string;
        channel: EmailChannelUsed;
        connectionBlocked?: boolean;
      }
  > => {
    const smtp = resolveSmtpConfig();
    const relay = getEmailRelayEnv();
    const fromParsed = parseFromAddress(smtp.alertFromEmail);

    // 1. Prefer HTTPS port 443 transports first (never blocked on Render Free Tier)
    if (relay.gmailWebhookUrl) {
      try {
        const resp = await fetchImpl(relay.gmailWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'follow',
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify({
            to: mail.to,
            subject: mail.subject,
            text: mail.text,
            ...(mail.html ? { html: mail.html } : {}),
            ...(relay.webhookSecret ? { secret: relay.webhookSecret } : {}),
          }),
        });
        const respText = await resp.text().catch(() => '');
        if (!resp.ok) {
          return {
            ok: false,
            channel: 'gmail_webhook',
            reason: respText || `Gmail webhook returned HTTP ${resp.status}.`,
          };
        }
        try {
          const parsed = JSON.parse(respText) as { ok?: boolean; error?: string };
          if (parsed.ok === false) {
            return {
              ok: false,
              channel: 'gmail_webhook',
              reason: parsed.error || 'Gmail Apps Script relay returned ok=false.',
            };
          }
        } catch {
          // Non-JSON 200 OK (some Apps Script deployments return text)
        }
        return { ok: true, channel: 'gmail_webhook' };
      } catch (err) {
        return {
          ok: false,
          channel: 'gmail_webhook',
          reason:
            err instanceof Error
              ? err.message
              : 'Gmail Apps Script HTTPS request failed.',
        };
      }
    }

    if (relay.brevoApiKey) {
      const toList = mail.to
        .split(/[\s,;]+/)
        .map((e) => e.trim())
        .filter(Boolean)
        .map((email) => ({ email }));
      const resp = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': relay.brevoApiKey,
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          sender: fromParsed,
          to: toList,
          subject: mail.subject,
          textContent: mail.text,
          ...(mail.html ? { htmlContent: mail.html } : {}),
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        return {
          ok: false,
          channel: 'brevo_api',
          reason: errText || `Brevo API returned HTTP ${resp.status}.`,
        };
      }
      return { ok: true, channel: 'brevo_api' };
    }

    if (relay.resendApiKey) {
      const toList = mail.to
        .split(/[\s,;]+/)
        .map((e) => e.trim())
        .filter(Boolean);
      const resp = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${relay.resendApiKey}`,
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          from: smtp.alertFromEmail,
          to: toList,
          subject: mail.subject,
          text: mail.text,
          ...(mail.html ? { html: mail.html } : {}),
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        return {
          ok: false,
          channel: 'resend_api',
          reason: errText || `Resend API returned HTTP ${resp.status}.`,
        };
      }
      return { ok: true, channel: 'resend_api' };
    }

    // 2. Classic SMTP fallback (works on local dev / VPS / paid Render; blocked on Render Free Tier)
    if (smtp.configured) {
      try {
        await smtpSender({
          host: smtp.smtpHost,
          port: smtp.smtpPort,
          secure: smtp.smtpSecure,
          user: smtp.smtpUser,
          pass: smtp.smtpPass,
          from: smtp.alertFromEmail,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          ...(mail.html ? { html: mail.html } : {}),
        });
        return { ok: true, channel: 'smtp' };
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'SMTP delivery failed.';
        const blocked = isSmtpNetworkBlockError(raw);
        return {
          ok: false,
          channel: 'smtp',
          connectionBlocked: blocked,
          reason: blocked
            ? `SMTP port ${smtp.smtpPort} timed out (${raw}). Render Free Tier blocks outbound SMTP ports 465 & 587. Fix: deploy backend/scripts/gmail_apps_script_relay.gs on Google Apps Script and set GMAIL_ALERT_WEBHOOK_URL (or BREVO_API_KEY / RESEND_API_KEY) on Render for instant HTTPS port 443 delivery.`
            : raw,
        };
      }
    }

    return {
      ok: false,
      channel: 'none',
      reason:
        'No email channel configured (set GMAIL_ALERT_WEBHOOK_URL, BREVO_API_KEY, RESEND_API_KEY, or SMTP credentials).',
    };
  };

  const sendTestEmails = async (input?: {
    recipients?: string[];
    triggeredBy?: string;
    backendUrl?: string;
  }): Promise<TestEmailDispatchResult> => {
    const requested = (input?.recipients ?? [...DEFAULT_TEST_EMAIL_RECIPIENTS])
      .flatMap((entry) => String(entry).split(/[\s,;]+/))
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry));

    const recipients = Array.from(new Set(requested));
    const finalRecipients =
      recipients.length > 0 ? recipients : [...DEFAULT_TEST_EMAIL_RECIPIENTS];
    const sentAtIst = `${formatTimestampIst(new Date())} IST`;
    const triggeredBy = input?.triggeredBy?.trim() || 'State HQ Admin Portal';

    const samplePayload = renderTestEmailPayload({
      recipientEmail: finalRecipients[0],
      triggeredBy,
      sentAtIst,
      backendUrl: input?.backendUrl,
    });

    if (!hasEmailChannelConfigured()) {
      return {
        ok: true,
        skipped: true,
        reason:
          'No email channel configured on Render. Add GMAIL_ALERT_WEBHOOK_URL (free HTTPS Google Apps Script relay in backend/scripts/gmail_apps_script_relay.gs) or BREVO_API_KEY / RESEND_API_KEY in Render Environment Variables.',
        channel: 'none',
        recipients: finalRecipients,
        sent_count: 0,
        failed_recipients: [],
        sent_at_ist: sentAtIst,
        subject: samplePayload.subject,
      };
    }

    let sentCount = 0;
    let usedChannel: EmailChannelUsed = 'none';
    const failedRecipients: Array<{ email: string; error: string }> = [];

    for (const email of finalRecipients) {
      const payload = renderTestEmailPayload({
        recipientEmail: email,
        triggeredBy,
        sentAtIst,
        backendUrl: input?.backendUrl,
      });
      try {
        const res = await sendViaSmtpOrWebhook({
          to: email,
          subject: payload.subject,
          text: payload.text,
          html: payload.html,
        });
        if (res.ok) {
          sentCount += 1;
          usedChannel = res.channel;
        } else {
          usedChannel = res.channel;
          failedRecipients.push({ email, error: res.reason });
          if (res.connectionBlocked) {
            break;
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Mail delivery error.';
        failedRecipients.push({ email, error: msg });
        if (isSmtpNetworkBlockError(msg)) {
          break;
        }
      }
    }

    return {
      ok: sentCount > 0 || failedRecipients.length === 0,
      channel: usedChannel,
      recipients: finalRecipients,
      sent_count: sentCount,
      failed_recipients: failedRecipients,
      sent_at_ist: sentAtIst,
      subject: samplePayload.subject,
      ...(failedRecipients.length > 0 && sentCount === 0
        ? {
            reason:
              failedRecipients.length === 1 &&
              failedRecipients[0].error.includes('Render Free Tier')
                ? failedRecipients[0].error
                : `All test emails failed: ${failedRecipients
                    .map((f) => `${f.email} (${f.error})`)
                    .join('; ')}`,
          }
        : {}),
    };
  };

  const computeEmployeeStreaksForReport = (
    employees: WeeklyEmployeeRow[],
    attendance: WeeklyAttendanceRow[],
    holidays: WeeklyHolidayRow[],
    overrides: WeeklyOverrideRow[],
    workingDaysMode: string,
    endIst: string
  ): Record<string, number> => {
    const holidaySet = new Set(holidays.map((h) => h.holiday_date));
    const overrideSet = new Set(overrides.map((o) => o.override_date));
    const mode = workingDaysMode === 'mon_fri' ? 'mon_fri' : 'mon_sat';

    const byEmp = new Map<string, Set<string>>();
    for (const row of attendance) {
      if (
        row.checkin_at &&
        (Boolean(row.checkout_at) || row.doc_closure_status === 'approved')
      ) {
        const set = byEmp.get(row.employee_id) ?? new Set<string>();
        set.add(row.attendance_date);
        byEmp.set(row.employee_id, set);
      }
    }

    const out: Record<string, number> = {};
    for (const emp of employees) {
      const attendedSet = byEmp.get(emp.id) ?? new Set<string>();
      let streak = 0;
      for (let i = 0; i < 45; i += 1) {
        const d = shiftIsoDate(endIst, -i);
        if (attendedSet.has(d)) {
          streak += 1;
          continue;
        }
        const dow = getIsoDayOfWeek(d);
        const isWorking =
          overrideSet.has(d) ||
          (!(dow === 0 || (mode === 'mon_fri' && dow === 6)) && !holidaySet.has(d));
        if (!isWorking) {
          continue;
        }
        if (i === 0) {
          // Today still open does not break yesterday's active streak
          continue;
        }
        break;
      }
      out[emp.id] = streak;
    }
    return out;
  };

  const sendWeeklyReports = async (input?: {
    weekEndIst?: string;
    dryRun?: boolean;
    sendAdmin?: boolean;
    sendStaffAi?: boolean;
    force?: boolean;
  }): Promise<WeeklyReportsRunResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const { weekStartIst, weekEndIst } = computeWeeklyWindowIst(input?.weekEndIst);
    const prevWeekEndIst = shiftIsoDate(weekStartIst, -1);
    const prevWeekStartIst = shiftIsoDate(prevWeekEndIst, -6);
    const lookbackStartIst = shiftIsoDate(weekEndIst, -45);
    const dryRun = Boolean(input?.dryRun);
    const todayIst = getServerTimePayload().istDate;

    if (!input?.force && !dryRun && lastSentWeeklyIstDate === todayIst) {
      const poolSummary = getGeminiPool().getSummary();
      return {
        ok: true,
        skipped: true,
        reason: `Weekly HQ & AI staff report was already dispatched today (${todayIst} IST).`,
        dry_run: false,
        week_start_ist: weekStartIst,
        week_end_ist: weekEndIst,
        approved_staff: 0,
        properly_attending_count: 0,
        needs_attention_count: 0,
        missed_checkouts_count: 0,
        average_compliance_pct: 0,
        admin_recipients: [],
        admin_email_sent: false,
        staff_emails_sent: 0,
        staff_emails_failed: 0,
        ai_gemini_count: 0,
        ai_template_fallback_count: 0,
        gemini_keys_configured: poolSummary.configuredCount,
        gemini_keys_in_cooldown: poolSummary.cooldownCount,
        missed_checkouts_preview: [],
      };
    }

    const [
      cfgRows,
      adminRows,
      employees,
      schools,
      attendanceRows,
      holidays,
      overrides,
      leaves,
    ] = await Promise.all([
      restGet<
        Array<{
          working_days_mode?: string;
          weekly_admin_email_enabled?: boolean;
          weekly_staff_ai_email_enabled?: boolean;
        }>
      >('app_config?select=working_days_mode,weekly_admin_email_enabled,weekly_staff_ai_email_enabled&order=updated_at.desc&limit=1').catch(
        () => []
      ),
      restGet<Array<{ email: string }>>('admin_emails?select=email').catch(() => []),
      restGet<WeeklyEmployeeRow[]>(
        'employees?select=id,email,full_name,hsg_id,designation,assigned_school_id,approval_status&approval_status=eq.approved&order=full_name.asc'
      ),
      restGet<WeeklySchoolRow[]>('schools?select=id,name,district').catch(() => []),
      restGet<WeeklyAttendanceRow[]>(
        `attendance_records?select=employee_id,attendance_date,attendance_type,checkin_at,checkout_at,doc_closure_status,school_id&attendance_date=gte.${lookbackStartIst}&attendance_date=lte.${weekEndIst}`
      ),
      restGet<WeeklyHolidayRow[]>(
        `holidays?select=holiday_date,name&holiday_date=gte.${lookbackStartIst}&holiday_date=lte.${weekEndIst}`
      ).catch(() => []),
      restGet<WeeklyOverrideRow[]>(
        `working_day_overrides?select=override_date,reason&override_date=gte.${lookbackStartIst}&override_date=lte.${weekEndIst}`
      ).catch(() => []),
      restGet<WeeklyLeaveRow[]>(
        `leave_requests?select=employee_id,start_date,end_date,status&status=eq.approved&end_date=gte.${prevWeekStartIst}&start_date=lte.${weekEndIst}`
      ).catch(() => []),
    ]);

    const cfg = cfgRows[0] ?? {};
    const workingDaysMode = cfg.working_days_mode ?? 'mon_sat';
    const allowAdminConfig = cfg.weekly_admin_email_enabled ?? true;
    const allowStaffConfig = cfg.weekly_staff_ai_email_enabled ?? true;

    const shouldSendAdmin =
      input?.sendAdmin !== undefined
        ? input.sendAdmin
        : Boolean(input?.force || allowAdminConfig);
    const shouldSendStaffAi =
      input?.sendStaffAi !== undefined
        ? input.sendStaffAi
        : Boolean(input?.force || allowStaffConfig);

    const streakByEmployeeId = computeEmployeeStreaksForReport(
      employees,
      attendanceRows,
      holidays,
      overrides,
      workingDaysMode,
      weekEndIst
    );

    const currentReportRaw = buildWeeklyAttendanceReport({
      employees,
      schools,
      attendance: attendanceRows,
      holidays,
      overrides,
      leaves,
      weekStartIst,
      weekEndIst,
      workingDaysMode,
      streakByEmployeeId,
    });

    const previousReport = buildWeeklyAttendanceReport({
      employees,
      schools,
      attendance: attendanceRows,
      holidays,
      overrides,
      leaves,
      weekStartIst: prevWeekStartIst,
      weekEndIst: prevWeekEndIst,
      workingDaysMode,
      streakByEmployeeId,
    });

    const report: WeeklyAttendanceReport = attachWeekOverWeekComparison(
      currentReportRaw,
      previousReport
    );

    const envAlertEmails = (process.env.ADMIN_ALERT_EMAIL ?? '')
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const adminRecipients = Array.from(
      new Set([
        ...DEFAULT_HQ_WEEKLY_ADMIN_EMAILS,
        ...adminRows.map((a) => a.email.trim().toLowerCase()).filter(Boolean),
        ...envAlertEmails,
      ])
    );

    const pool = getGeminiPool();

    const missedPreview = report.missedCheckoutEntries.slice(0, 20).map((m) => ({
      full_name: m.fullName,
      hsg_id: m.hsgId,
      date_ist: m.dateIst,
      school_name: m.schoolName,
    }));

    if (!dryRun && !hasEmailChannelConfigured()) {
      return {
        ok: true,
        skipped: true,
        reason:
          'No email channel configured (set GMAIL_ALERT_WEBHOOK_URL, BREVO_API_KEY, RESEND_API_KEY, or SMTP credentials).',
        dry_run: false,
        week_start_ist: weekStartIst,
        week_end_ist: weekEndIst,
        approved_staff: report.totalApprovedStaff,
        properly_attending_count: report.properlyAttendingCount,
        needs_attention_count: report.needsAttentionCount,
        missed_checkouts_count: report.totalMissedCheckouts,
        average_compliance_pct: report.averageCompliancePct,
        admin_recipients: adminRecipients,
        admin_email_sent: false,
        staff_emails_sent: 0,
        staff_emails_failed: 0,
        ai_gemini_count: 0,
        ai_template_fallback_count: 0,
        missed_checkouts_preview: missedPreview,
      };
    }

    let adminEmailSent = false;
    let firstBlockedError: string | null = null;
    if (!dryRun && shouldSendAdmin && adminRecipients.length > 0) {
      const adminPayload = renderWeeklyAdminEmail(report);
      for (const adminEmail of adminRecipients) {
        const res = await sendViaSmtpOrWebhook({
          to: adminEmail,
          subject: adminPayload.subject,
          text: adminPayload.text,
          html: adminPayload.html,
        });
        if (res.ok) {
          adminEmailSent = true;
        } else if (res.connectionBlocked) {
          firstBlockedError = res.reason;
          break;
        }
      }
    }

    if (firstBlockedError) {
      const poolSummary = pool.getSummary();
      return {
        ok: false,
        reason: firstBlockedError,
        dry_run: false,
        week_start_ist: weekStartIst,
        week_end_ist: weekEndIst,
        approved_staff: report.totalApprovedStaff,
        properly_attending_count: report.properlyAttendingCount,
        needs_attention_count: report.needsAttentionCount,
        missed_checkouts_count: report.totalMissedCheckouts,
        average_compliance_pct: report.averageCompliancePct,
        admin_recipients: adminRecipients,
        admin_email_sent: false,
        staff_emails_sent: 0,
        staff_emails_failed: report.totalApprovedStaff,
        ai_gemini_count: 0,
        ai_template_fallback_count: 0,
        gemini_keys_configured: poolSummary.configuredCount,
        gemini_keys_in_cooldown: poolSummary.cooldownCount,
        missed_checkouts_preview: missedPreview,
      };
    }

    let staffEmailsSent = 0;
    let staffEmailsFailed = 0;
    let aiGeminiCount = 0;
    let aiTemplateFallbackCount = 0;

    if (shouldSendStaffAi) {
      for (const staff of report.staffMetrics) {
        const aiSummary = await generateStaffWeeklyAiMotivation({
          staff,
          weekStartIst,
          weekEndIst,
          geminiKeyPool: pool,
          fetchImpl,
        });
        if (aiSummary.engine === 'gemini-2.5-flash') {
          aiGeminiCount += 1;
        } else {
          aiTemplateFallbackCount += 1;
        }

        if (!dryRun && staff.email) {
          const staffMail = renderWeeklyStaffEmail(
            staff,
            {
              weekStartIst: report.weekStartIst,
              weekEndIst: report.weekEndIst,
              generatedAtIst: report.generatedAtIst,
            },
            aiSummary
          );
          try {
            const res = await sendViaSmtpOrWebhook({
              to: staff.email,
              subject: staffMail.subject,
              text: staffMail.text,
              html: staffMail.html,
            });
            if (res.ok) {
              staffEmailsSent += 1;
            } else {
              staffEmailsFailed += 1;
            }
          } catch {
            staffEmailsFailed += 1;
          }
        }
      }
    }

    if (!dryRun && (adminEmailSent || staffEmailsSent > 0)) {
      lastSentWeeklyIstDate = todayIst;
    }

    const poolSummary = pool.getSummary();
    return {
      ok: true,
      dry_run: dryRun,
      week_start_ist: weekStartIst,
      week_end_ist: weekEndIst,
      approved_staff: report.totalApprovedStaff,
      properly_attending_count: report.properlyAttendingCount,
      needs_attention_count: report.needsAttentionCount,
      missed_checkouts_count: report.totalMissedCheckouts,
      average_compliance_pct: report.averageCompliancePct,
      admin_recipients: adminRecipients,
      admin_email_sent: adminEmailSent,
      staff_emails_sent: staffEmailsSent,
      staff_emails_failed: staffEmailsFailed,
      ai_gemini_count: aiGeminiCount,
      ai_template_fallback_count: aiTemplateFallbackCount,
      gemini_keys_configured: poolSummary.configuredCount,
      gemini_keys_in_cooldown: poolSummary.cooldownCount,
      missed_checkouts_preview: missedPreview,
    };
  };

  const sendThreeSampleAiPreviews = async (
    targetEmail: string
  ): Promise<{
    ok: boolean;
    recipient: string;
    sent: number;
    engines: string[];
    errors: string[];
  }> => {
    const cleanTarget = targetEmail.trim().toLowerCase();
    const { weekStartIst, weekEndIst } = computeWeeklyWindowIst('2026-12-16');
    const generatedAtIst = `${formatTimestampIst(new Date())} IST`;
    const pool = getGeminiPool();

    const samples: WeeklyStaffMetric[] = [
      {
        employeeId: 'sample-best',
        email: cleanTarget,
        fullName: 'Ananya Sharma (Sample: Top Performer)',
        hsgId: 'HSG/TS/0101/2026',
        designation: 'Guide Captain',
        schoolName: 'Sage School Medipalli',
        orgWorkingDays: 6,
        approvedLeaveDays: 0,
        effectiveWorkingDays: 6,
        attendedFullDays: 6,
        attendedHalfDays: 0,
        completedDays: 6,
        docApprovedDays: 0,
        missedCheckoutDates: [],
        absentDates: [],
        compliancePct: 100,
        currentStreak: 18,
        attendingProperly: true,
        performanceTier: 'Exemplary',
        previousCompliancePct: 91.7,
        previousCompletedDays: 5,
        previousEffectiveWorkingDays: 6,
        previousMissedCheckouts: 0,
        complianceDeltaPct: 8.3,
      },
      {
        employeeId: 'sample-average',
        email: cleanTarget,
        fullName: 'Ramesh Naik (Sample: Average Performer)',
        hsgId: 'HSG/TS/0204/2026',
        designation: 'Scout Master',
        schoolName: 'St Pauls High School - Narapally',
        orgWorkingDays: 6,
        approvedLeaveDays: 1,
        effectiveWorkingDays: 5,
        attendedFullDays: 3,
        attendedHalfDays: 1,
        completedDays: 4,
        docApprovedDays: 0,
        missedCheckoutDates: [],
        absentDates: ['2026-12-15'],
        compliancePct: 70,
        currentStreak: 2,
        attendingProperly: false,
        performanceTier: 'Steady',
        previousCompliancePct: 60,
        previousCompletedDays: 3,
        previousEffectiveWorkingDays: 5,
        previousMissedCheckouts: 0,
        complianceDeltaPct: 10,
      },
      {
        employeeId: 'sample-support',
        email: cleanTarget,
        fullName: 'Kiran Kumar (Sample: Needs Encouragement)',
        hsgId: 'HSG/TS/0318/2026',
        designation: 'Scout Master',
        schoolName: 'Sri Vani High School Atmakur',
        orgWorkingDays: 6,
        approvedLeaveDays: 0,
        effectiveWorkingDays: 6,
        attendedFullDays: 2,
        attendedHalfDays: 0,
        completedDays: 2,
        docApprovedDays: 0,
        missedCheckoutDates: ['2026-12-16'],
        absentDates: ['2026-12-11', '2026-12-12', '2026-12-14'],
        compliancePct: 33.3,
        currentStreak: 0,
        attendingProperly: false,
        performanceTier: 'Action Needed',
        previousCompliancePct: 16.7,
        previousCompletedDays: 1,
        previousEffectiveWorkingDays: 6,
        previousMissedCheckouts: 1,
        complianceDeltaPct: 16.6,
      },
    ];

    let sent = 0;
    const engines: string[] = [];
    const errors: string[] = [];

    for (const staffSample of samples) {
      const aiSummary = await generateStaffWeeklyAiMotivation({
        staff: staffSample,
        weekStartIst,
        weekEndIst,
        geminiKeyPool: pool,
        fetchImpl,
      });
      engines.push(aiSummary.engine);
      const rendered = renderWeeklyStaffEmail(
        staffSample,
        { weekStartIst, weekEndIst, generatedAtIst },
        aiSummary
      );
      const delivery = await sendViaSmtpOrWebhook({
        to: cleanTarget,
        subject: `[PREVIEW: ${staffSample.performanceTier}] ${rendered.subject}`,
        text: rendered.text,
        html: rendered.html,
      });
      if (delivery.ok) {
        sent += 1;
      } else {
        errors.push(delivery.reason);
      }
    }

    return {
      ok: sent === samples.length,
      recipient: cleanTarget,
      sent,
      engines,
      errors,
    };
  };

  return {
    verifyAuthenticatedJwt,
    verifyAdminJwt,
    runTelemetryRollup,
    cleanupExpiredSelfies,
    sendNightlyHqDigest,
    sendTestEmails,
    sendWeeklyReports,
    sendThreeSampleAiPreviews,
    fetchMonthlyAdminReport,
    getFirebaseStatus: firebaseClient.getStatus,
    archiveToFirebase,
    dispatchPushReminder,
  };
}

import { getServerTimePayload } from './geofenceValidator.js';
import {
  createFirebaseClient,
  type ArchivedTelemetryDoc,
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
} from './weeklyReportService.js';

export interface PublicAnalyticsPayload {
  available: boolean;
  privacy_mode: 'aggregated_zero_pii';
  month: string;
  generated_at_ist: string;
  working_days_mode: 'mon_sat' | 'mon_fri';
  checkin_cutoff_ist: string;
  full_day_checkout_after_ist: string;
  telemetry_retention_days: number;
  kpis: {
    approved_staff: number;
    active_schools: number;
    districts_covered: number;
    working_days_elapsed: number;
    total_checkins: number;
    completed_shifts: number;
    full_day_shifts: number;
    half_day_shifts: number;
    pending_checkout_count: number;
    approved_doc_count: number;
    on_time_checkins: number;
    on_time_rate_pct: number;
    shift_completion_rate_pct: number;
    inside_geofence_punches: number;
    outside_exception_punches: number;
    geofence_compliance_pct: number;
    offline_sealed_punches: number;
    ai_liveness_verified: number;
    median_gps_accuracy_m: number | null;
    push_enabled_devices: number;
    telemetry_hot_events: number;
    daily_summary_rows: number;
    monthly_summary_rows: number;
    open_security_alerts: number;
    resolved_security_alerts: number;
    app_opens_month: number;
    app_resumes_month: number;
    app_closes_bg_month: number;
    exit_capture_rate_pct: number;
    camera_opens_month: number;
    camera_cancels_month: number;
    camera_completion_rate_pct: number;
  };
  daily_pulse: Array<{
    date: string;
    checkins: number;
    completed_shifts: number;
    on_time: number;
    pending_checkout: number;
  }>;
  district_summary: Array<{
    district: string;
    campuses: number;
    total_punches: number;
    completed_shifts: number;
    inside_punches: number;
    compliance_pct: number | null;
  }>;
  hourly_cadence: Array<{
    hour_ist: number;
    checkins: number;
    checkouts: number;
  }>;
}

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
  transferred_to_firebase_rows?: number;
  transfer_skipped_reason?: string;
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
  disabled?: boolean;
  message?: string;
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
  removed_from_supabase_hot?: number;
  summaries_in_supabase?: {
    daily_rows_upserted: number;
    monthly_rows_upserted: number;
  };
}

export type PushReminderSlot =
  | 'auto'
  | 'checkin_830'
  | 'checkin_900'
  | 'checkin_915'
  | 'checkin_928'
  | 'checkout_1530'
  | 'checkout_1630'
  | 'admin_progress';

export interface PushDispatchSummary {
  ok: boolean;
  configured: boolean;
  skipped?: boolean;
  reason?: string;
  slot?: PushReminderSlot | string;
  target_role: 'admin' | 'staff';
  target_tokens: number;
  eligible_staff_count?: number;
  fcm: FcmSendResult;
}

export interface CheckoutProximityAlertResult {
  ok: boolean;
  configured: boolean;
  skipped?: boolean;
  reason?: string;
  target_tokens: number;
  distance_meters: number;
  fcm?: FcmSendResult;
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
    nowOverride?: Date;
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
  fetchMonthlyAdminReport: (month: string) => Promise<MonthlyAdminReportPayload>;
  fetchPublicAnalyticsSummary?: (month?: string) => Promise<PublicAnalyticsPayload>;
  getFirebaseStatus?: () => FirebaseStatusResult;
  checkLiveFirebaseStatus?: () => Promise<FirebaseStatusResult>;
  listArchivedTelemetry?: (filters?: {
    employeeId?: string;
    email?: string;
    monthPrefix?: string;
    eventDate?: string;
    limit?: number;
  }) => Promise<ArchivedTelemetryDoc[]>;
  listLeaveRequests?: (filters?: {
    employeeId?: string;
    status?: string;
    limit?: number;
  }) => Promise<Array<Record<string, unknown>>>;
  archiveToFirebase?: (input?: {
    retentionDays?: number;
    includeAuditLogs?: boolean;
    dryRun?: boolean;
  }) => Promise<FirebaseArchiveRunResult>;
  dispatchPushReminder?: (input: {
    targetRole: 'admin' | 'staff';
    slot?: PushReminderSlot;
    title?: string;
    body?: string;
    route?: string;
    force?: boolean;
    nowOverride?: Date;
  }) => Promise<PushDispatchSummary>;
  dispatchCheckoutProximityAlert?: (input: {
    email: string;
    userId?: string;
    distanceMeters: number;
    schoolName?: string;
    bypassWindowForTest?: boolean;
    nowOverride?: Date;
  }) => Promise<CheckoutProximityAlertResult>;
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

    const summary = (await resp.json()) as TelemetryRollupSummary;

    // Transfer older detailed traces (> retention_days) safely to Firebase Firestore
    // before removing them from Supabase hot storage. Summaries stay permanently in Supabase.
    const fbLive = await firebaseClient.checkLiveStatus();
    if (!fbLive.firestoreReady) {
      return {
        ...summary,
        transferred_to_firebase_rows: 0,
        transfer_skipped_reason:
          fbLive.reason ?? 'Firebase Firestore is not ready yet.',
      };
    }

    try {
      const archiveRes = await archiveToFirebase({
        retentionDays: summary.retention_days,
        dryRun: false,
      });
      if (archiveRes.skipped) {
        return {
          ...summary,
          transferred_to_firebase_rows: 0,
          transfer_skipped_reason: archiveRes.reason,
        };
      }
      const moved = archiveRes.removed_from_supabase_hot ?? 0;
      return {
        ...summary,
        transferred_to_firebase_rows: archiveRes.archived.telemetry_events,
        deleted_telemetry_rows: moved,
        remaining_telemetry_rows: Math.max(
          0,
          summary.remaining_telemetry_rows - moved
        ),
      };
    } catch (transferErr) {
      // Never lose Supabase telemetry if Firebase transfer fails; return summaries intact.
      return {
        ...summary,
        transferred_to_firebase_rows: 0,
        transfer_skipped_reason:
          transferErr instanceof Error
            ? transferErr.message
            : 'Firebase transfer failed; hot telemetry preserved in Supabase.',
      };
    }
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
    _retentionDaysOverride?: number
  ): Promise<SelfieCleanupResult> => {
    const todayIst = getServerTimePayload().istDate;
    return {
      ok: true,
      disabled: true,
      retention_days: 0,
      cutoff_date: todayIst,
      records_cleaned: 0,
      objects_deleted: 0,
      message:
        'Permanent verification selfie preservation is enabled; selfies never expire or auto-delete.',
    };
  };

  const sendNightlyHqDigest = async (input?: {
    force?: boolean;
    nowOverride?: Date;
  }): Promise<NightlyDigestResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const timePayload = getServerTimePayload(input?.nowOverride);
    const todayIst = timePayload.istDate;
    if (!input?.force && timePayload.istTime < '19:30:00') {
      return {
        ok: true,
        skipped: true,
        reason: `Nightly HQ digest only runs after end-of-day (>= 19:30 IST; current time is ${timePayload.istTime} IST). Set your cron-job.org timezone to Asia/Kolkata.`,
        ist_date: todayIst,
        recipients: [],
        approved_staff: 0,
        present_full: 0,
        present_half: 0,
        absent_count: 0,
        unresolved_alerts: 0,
      };
    }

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

    const cfgRows = await restGet<Array<{ telemetry_retention_days?: number }>>(
      'app_config?select=telemetry_retention_days&order=updated_at.desc&limit=1'
    ).catch(() => []);
    const configuredDays = Number(cfgRows[0]?.telemetry_retention_days ?? 30);
    const days = Math.max(
      7,
      Math.min(
        365,
        Math.round(
          input?.retentionDays ?? (Number.isFinite(configuredDays) ? configuredDays : 30)
        )
      )
    );
    const cutoffDt = new Date(`${todayIst}T00:00:00.000Z`);
    cutoffDt.setUTCDate(cutoffDt.getUTCDate() - days);
    const cutoffDate = cutoffDt.toISOString().slice(0, 10);
    const dryRun = Boolean(input?.dryRun);

    // 1. Always keep/refresh compact daily & monthly summaries inside Supabase itself.
    let summaryCounts = { daily_rows_upserted: 0, monthly_rows_upserted: 0 };
    if (!dryRun) {
      const rollupResp = await fetchImpl(
        `${url}/rest/v1/rpc/rollup_and_prune_telemetry`,
        {
          method: 'POST',
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            p_retention_days: days,
            p_target_month: todayIst.slice(0, 7),
          }),
        }
      ).catch(() => null);
      if (rollupResp && rollupResp.ok) {
        const rollupData = (await rollupResp.json().catch(() => null)) as
          | Partial<TelemetryRollupSummary>
          | null;
        if (rollupData) {
          summaryCounts = {
            daily_rows_upserted: Number(rollupData.daily_rows_upserted ?? 0),
            monthly_rows_upserted: Number(rollupData.monthly_rows_upserted ?? 0),
          };
        }
      }
    }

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
        removed_from_supabase_hot: 0,
        summaries_in_supabase: summaryCounts,
      };
    }

    if (dryRun) {
      const previewRows = await restGet<Array<Record<string, unknown>>>(
        `telemetry_events?select=id&event_date=lt.${cutoffDate}&order=server_timestamp.asc&limit=2000`
      ).catch(() => []);
      return {
        ok: true,
        dry_run: true,
        cutoff_date: cutoffDate,
        archived: {
          daily_summaries: 0,
          monthly_summaries: 0,
          telemetry_events: previewRows.length,
          audit_logs: 0,
        },
        removed_from_supabase_hot: 0,
        summaries_in_supabase: summaryCounts,
      };
    }

    // 2. Transfer ONLY detailed telemetry traces older than retention window to Firebase Firestore.
    // Summaries remain in Supabase; verified archived traces are cleaned from hot Supabase table AFTER Firestore write confirms.
    let transferredTotal = 0;
    let removedHotTotal = 0;
    const seenIds = new Set<string>();

    for (let batchIdx = 0; batchIdx < 4; batchIdx += 1) {
      const batchRows = await restGet<Array<Record<string, unknown>>>(
        `telemetry_events?select=*&event_date=lt.${cutoffDate}&order=server_timestamp.asc&limit=500`
      ).catch(() => []);

      const freshRows = batchRows.filter((row) => {
        const id = String(row.id ?? '').trim();
        if (!id || seenIds.has(id)) return false;
        seenIds.add(id);
        return true;
      });
      if (freshRows.length === 0) break;

      const rawRes = await firebaseClient.archiveDocumentsToFirestore({
        collection: 'hsg_telemetry_raw_archive',
        documents: freshRows.map((row, idx) => ({
          docId: String(row.id ?? `${cutoffDate}_${batchIdx}_${idx}`),
          payload: row,
        })),
      });
      transferredTotal += rawRes.writtenCount;

      if (rawRes.ok && rawRes.writtenCount === freshRows.length) {
        const verifiedIds = freshRows
          .map((r) => String(r.id ?? '').trim())
          .filter(Boolean);
        if (verifiedIds.length > 0) {
          const delResp = await fetchImpl(
            `${url}/rest/v1/telemetry_events?id=in.(${verifiedIds.map((id) => encodeURIComponent(id)).join(',')})`,
            {
              method: 'DELETE',
              headers: {
                apikey: key,
                Authorization: `Bearer ${key}`,
                Prefer: 'return=minimal',
              },
            }
          ).catch(() => null);
          if (delResp && delResp.ok) {
            removedHotTotal += verifiedIds.length;
          }
        }
      }

      if (batchRows.length < 500) break;
    }

    if (transferredTotal > 0) {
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
          target_label: `Detailed trace transfer (< ${cutoffDate})`,
          summary: `Transferred ${transferredTotal} detailed telemetry trace(s) to Firebase Firestore (summaries preserved in Supabase).`,
          metadata: {
            telemetry_events_transferred: transferredTotal,
            removed_from_supabase_hot: removedHotTotal,
            summaries_in_supabase: summaryCounts,
          },
        }),
      }).catch(() => undefined);
    }

    return {
      ok: true,
      dry_run: false,
      cutoff_date: cutoffDate,
      archived: {
        daily_summaries: 0,
        monthly_summaries: 0,
        telemetry_events: transferredTotal,
        audit_logs: 0,
      },
      removed_from_supabase_hot: removedHotTotal,
      summaries_in_supabase: summaryCounts,
    };
  };

  const recentProximityAlertsMs = new Map<string, number>();

  const checkWorkingDayIst = async (dateIst: string): Promise<{
    isWorkingDay: boolean;
    reason?: string;
  }> => {
    const [cfgRows, holidays, overrides] = await Promise.all([
      restGet<Array<{ working_days_mode?: string }>>(
        'app_config?select=working_days_mode&order=updated_at.desc&limit=1'
      ).catch(() => []),
      restGet<Array<{ holiday_date: string; name?: string }>>(
        `holidays?select=holiday_date,name&holiday_date=eq.${dateIst}`
      ).catch(() => []),
      restGet<Array<{ override_date: string; reason?: string }>>(
        `working_day_overrides?select=override_date,reason&override_date=eq.${dateIst}`
      ).catch(() => []),
    ]);

    const workingDaysMode = cfgRows[0]?.working_days_mode === 'mon_fri' ? 'mon_fri' : 'mon_sat';
    const isDeclaredWorkingOverride = overrides.some((o) => o.override_date === dateIst);
    if (isDeclaredWorkingOverride) {
      return { isWorkingDay: true };
    }
    const holidayRow = holidays.find((h) => h.holiday_date === dateIst);
    if (holidayRow) {
      return {
        isWorkingDay: false,
        reason: `Declared Holiday (${holidayRow.name || dateIst}).`,
      };
    }

    const [y, m, d] = dateIst.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 0) {
      return { isWorkingDay: false, reason: 'Sunday non-working day.' };
    }
    if (workingDaysMode === 'mon_fri' && dow === 6) {
      return { isWorkingDay: false, reason: 'Saturday non-working day (Mon-Fri mode).' };
    }
    return { isWorkingDay: true };
  };

  const listLeaveRequests = async (filters?: {
    employeeId?: string;
    status?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>> => {
    const capped = Math.min(500, Math.max(1, Math.round(filters?.limit ?? 150)));
    const params: string[] = [
      'select=*',
      'order=created_at.desc',
      `limit=${capped}`,
    ];
    if (filters?.employeeId) {
      params.push(`employee_id=eq.${encodeURIComponent(filters.employeeId)}`);
    }
    if (filters?.status) {
      params.push(`status=eq.${encodeURIComponent(filters.status)}`);
    }
    return restGet<Array<Record<string, unknown>>>(
      `leave_requests?${params.join('&')}`
    );
  };

  const PUSH_SLOT_ALLOWED_WINDOWS: Record<
    string,
    { start: string; end: string }
  > = {
    checkin_830: { start: '08:25:00', end: '08:59:59' },
    checkin_900: { start: '08:55:00', end: '09:14:59' },
    checkin_915: { start: '09:10:00', end: '09:27:59' },
    checkin_928: { start: '09:23:00', end: '09:40:00' },
    checkout_1530: { start: '15:25:00', end: '16:25:00' },
    checkout_1630: { start: '16:25:00', end: '17:15:00' },
  };

  const dispatchPushReminder = async (input: {
    targetRole: 'admin' | 'staff';
    slot?: PushReminderSlot;
    title?: string;
    body?: string;
    route?: string;
    force?: boolean;
    nowOverride?: Date;
  }): Promise<PushDispatchSummary> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const timePayload = getServerTimePayload(input.nowOverride);
    const todayIst = timePayload.istDate;
    const istTime = timePayload.istTime;

    let resolvedSlot: PushReminderSlot | undefined = input.slot;
    if (resolvedSlot === 'auto') {
      if (input.targetRole === 'admin') {
        resolvedSlot = 'admin_progress';
      } else if (istTime >= '08:30:00' && istTime < '08:45:00') {
        resolvedSlot = 'checkin_830';
      } else if (istTime >= '09:00:00' && istTime < '09:15:00') {
        resolvedSlot = 'checkin_900';
      } else if (istTime >= '09:15:00' && istTime < '09:28:00') {
        resolvedSlot = 'checkin_915';
      } else if (istTime >= '09:28:00' && istTime < '09:31:00') {
        resolvedSlot = 'checkin_928';
      } else if (istTime >= '15:30:00' && istTime < '15:50:00') {
        resolvedSlot = 'checkout_1530';
      } else if (istTime >= '16:30:00' && istTime < '16:45:00') {
        resolvedSlot = 'checkout_1630';
      } else {
        resolvedSlot = undefined;
      }
    }

    if (
      !input.force &&
      resolvedSlot &&
      PUSH_SLOT_ALLOWED_WINDOWS[resolvedSlot]
    ) {
      const win = PUSH_SLOT_ALLOWED_WINDOWS[resolvedSlot];
      if (istTime < win.start || istTime > win.end) {
        const fbStatusEarly = firebaseClient.getStatus();
        return {
          ok: true,
          configured: fbStatusEarly.configured,
          skipped: true,
          reason: `Push slot ${resolvedSlot} skipped at ${istTime} IST (allowed ${win.start}-${win.end} IST). Set cron-job.org timezone to Asia/Kolkata.`,
          slot: resolvedSlot,
          target_role: input.targetRole,
          target_tokens: 0,
          eligible_staff_count: 0,
          fcm: {
            ok: true,
            configured: fbStatusEarly.configured,
            sentCount: 0,
            failedCount: 0,
            skippedReason: 'Outside IST reminder window.',
          },
        };
      }
    }

    const [tokenRows, adminRows, employees, todayRecords, leaveRows, dayStatus] =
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
        input.targetRole === 'staff' && resolvedSlot
          ? checkWorkingDayIst(todayIst)
          : Promise.resolve({ isWorkingDay: true } as {
              isWorkingDay: boolean;
              reason?: string;
            }),
      ]);

    const fbStatus = firebaseClient.getStatus();
    if (
      input.targetRole === 'staff' &&
      resolvedSlot &&
      !dayStatus.isWorkingDay
    ) {
      return {
        ok: true,
        configured: fbStatus.configured,
        skipped: true,
        reason: dayStatus.reason ?? 'Non-working day or declared holiday.',
        slot: resolvedSlot,
        target_role: 'staff',
        target_tokens: 0,
        eligible_staff_count: 0,
        fcm: {
          ok: true,
          configured: fbStatus.configured,
          sentCount: 0,
          failedCount: 0,
          skippedReason: dayStatus.reason,
        },
      };
    }

    const adminSet = new Set(
      adminRows.map((a) => a.email.trim().toLowerCase()).filter(Boolean)
    );
    const onLeaveIds = new Set(leaveRows.map((l) => l.employee_id));
    const expectedStaff = employees.filter((e) => !onLeaveIds.has(e.id));
    const expectedCount = expectedStaff.length;
    const checkedInIds = new Set(
      todayRecords
        .filter((r) => Boolean(r.checkin_at))
        .map((r) => r.employee_id)
    );
    const checkedOutOrDocIds = new Set(
      todayRecords
        .filter(
          (r) =>
            Boolean(r.checkin_at) &&
            (Boolean(r.checkout_at) || r.doc_closure_status === 'approved')
        )
        .map((r) => r.employee_id)
    );
    const checkedInCount = employees.filter((e) =>
      checkedInIds.has(e.id)
    ).length;

    const isCheckinReminderSlot =
      resolvedSlot === 'checkin_830' ||
      resolvedSlot === 'checkin_900' ||
      resolvedSlot === 'checkin_915' ||
      resolvedSlot === 'checkin_928';
    const isCheckoutReminderSlot =
      resolvedSlot === 'checkout_1530' || resolvedSlot === 'checkout_1630';

    let eligibleStaffList = expectedStaff;
    if (isCheckinReminderSlot) {
      // Already checked-in staff receive ZERO check-in reminders
      eligibleStaffList = expectedStaff.filter((e) => !checkedInIds.has(e.id));
    } else if (isCheckoutReminderSlot) {
      // Only staff who checked in today and haven't checked out / DOC-closed receive checkout reminders
      eligibleStaffList = expectedStaff.filter(
        (e) => checkedInIds.has(e.id) && !checkedOutOrDocIds.has(e.id)
      );
    }

    const eligibleEmailSet = new Set(
      eligibleStaffList.map((e) => e.email.trim().toLowerCase()).filter(Boolean)
    );

    const matchingTokens = tokenRows
      .filter((t) => {
        const cleanEmail = t.email.trim().toLowerCase();
        if (input.targetRole === 'admin') {
          return adminSet.has(cleanEmail);
        }
        if (adminSet.has(cleanEmail)) {
          return false;
        }
        if (isCheckinReminderSlot || isCheckoutReminderSlot) {
          return eligibleEmailSet.has(cleanEmail);
        }
        return true;
      })
      .map((t) => t.fcm_token);

    if (
      input.targetRole === 'staff' &&
      (isCheckinReminderSlot || isCheckoutReminderSlot) &&
      eligibleStaffList.length === 0
    ) {
      return {
        ok: true,
        configured: fbStatus.configured,
        skipped: true,
        reason: isCheckinReminderSlot
          ? 'All working staff have already checked in today.'
          : 'No open check-ins pending check-out.',
        slot: resolvedSlot,
        target_role: 'staff',
        target_tokens: 0,
        eligible_staff_count: 0,
        fcm: {
          ok: true,
          configured: fbStatus.configured,
          sentCount: 0,
          failedCount: 0,
          skippedReason: 'No eligible pending staff.',
        },
      };
    }

    const slotCopy: Record<string, { title: string; body: string }> = {
      checkin_830: {
        title: 'Morning Check-In Reminder (8:30 AM)',
        body: 'Good morning! Please remember to check in before 9:30 AM.',
      },
      checkin_900: {
        title: 'Check-In Reminder (9:00 AM)',
        body: 'This is a reminder to check in.',
      },
      checkin_915: {
        title: 'Check-In Reminder (9:15 AM)',
        body: '15 minutes left before 9:30 AM. Please check in.',
      },
      checkin_928: {
        title: 'Final Check-In Reminder (9:28 AM)',
        body: 'You have 2 minutes left for checking in. This is the last minute for you to check in.',
      },
      checkout_1530: {
        title: 'Check-Out Reminder',
        body: 'Please check out.',
      },
      checkout_1630: {
        title: 'Check-Out Reminder (4:30 PM)',
        body: "Don't forget to check out and leave.",
      },
    };

    const resolvedSlotCopy = resolvedSlot ? slotCopy[resolvedSlot] : undefined;
    const title =
      input.title?.trim() ||
      resolvedSlotCopy?.title ||
      (input.targetRole === 'admin'
        ? `HSG State HQ: ${checkedInCount}/${expectedCount} Staff Checked In`
        : 'HSG Telangana Attendance Reminder');
    const body =
      input.body?.trim() ||
      resolvedSlotCopy?.body ||
      (input.targetRole === 'admin'
        ? `${checkedInCount} of ${expectedCount} expected staff checked in today (${onLeaveIds.size} on approved leave). Open Command Portal to review DOC & Leave items.`
        : 'Please verify your Check-In / Check-Out or submit a Leave / DOC request in the portal.');

    const fcm = await firebaseClient.sendFcmNotifications({
      tokens: matchingTokens,
      title,
      body,
      data: {
        route: input.route ?? '/',
        target_role: input.targetRole,
        slot: String(resolvedSlot ?? 'custom'),
        checked_in: String(checkedInCount),
        expected_staff: String(expectedCount),
      },
    });

    return {
      ok: fcm.ok,
      configured: fcm.configured,
      slot: resolvedSlot,
      target_role: input.targetRole,
      target_tokens: matchingTokens.length,
      eligible_staff_count:
        input.targetRole === 'staff' ? eligibleStaffList.length : expectedCount,
      fcm,
    };
  };

  const dispatchCheckoutProximityAlert = async (input: {
    email: string;
    userId?: string;
    distanceMeters: number;
    schoolName?: string;
    bypassWindowForTest?: boolean;
    nowOverride?: Date;
  }): Promise<CheckoutProximityAlertResult> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const cleanEmail = input.email.trim().toLowerCase();
    const dist = Math.max(0, Math.round(input.distanceMeters));
    const timePayload = getServerTimePayload(input.nowOverride);
    const todayIst = timePayload.istDate;
    const istTime = timePayload.istTime;
    const fbStatus = firebaseClient.getStatus();

    // Active afternoon proximity alert window: 3:30 PM to ~4:40 PM IST
    if (
      !input.bypassWindowForTest &&
      (istTime < '15:30:00' || istTime > '16:40:00')
    ) {
      return {
        ok: true,
        configured: fbStatus.configured,
        skipped: true,
        reason: 'Outside afternoon checkout departure window (15:30–16:40 IST).',
        target_tokens: 0,
        distance_meters: dist,
      };
    }

    const dayStatus = await checkWorkingDayIst(todayIst);
    if (!dayStatus.isWorkingDay) {
      return {
        ok: true,
        configured: fbStatus.configured,
        skipped: true,
        reason: dayStatus.reason ?? 'Non-working day or declared holiday.',
        target_tokens: 0,
        distance_meters: dist,
      };
    }

    const [empRows, tokenRows] = await Promise.all([
      restGet<Array<{ id: string; email: string }>>(
        `employees?select=id,email&email=eq.${encodeURIComponent(cleanEmail)}&limit=1`
      ).catch(() => []),
      restGet<Array<{ email: string; fcm_token: string }>>(
        `device_push_tokens?select=email,fcm_token&email=eq.${encodeURIComponent(cleanEmail)}`
      ).catch(() => []),
    ]);

    const empId = empRows[0]?.id;
    if (empId) {
      const todayAtt = await restGet<RawAttendanceRecord[]>(
        `attendance_records?select=employee_id,checkin_at,checkout_at,doc_closure_status&employee_id=eq.${encodeURIComponent(empId)}&attendance_date=eq.${todayIst}&limit=1`
      ).catch(() => []);
      const rec = todayAtt[0];
      const hasOpenShift = Boolean(
        rec?.checkin_at && !rec.checkout_at && rec.doc_closure_status !== 'approved'
      );
      if (!hasOpenShift) {
        return {
          ok: true,
          configured: fbStatus.configured,
          skipped: true,
          reason: 'No open shift awaiting Check-Out today.',
          target_tokens: 0,
          distance_meters: dist,
        };
      }
    }

    const dedupeKey = `${cleanEmail}:${todayIst}`;
    const prevSentAt = recentProximityAlertsMs.get(dedupeKey) ?? 0;
    const nowMs = (input.nowOverride ?? new Date()).getTime();
    if (!input.bypassWindowForTest && nowMs - prevSentAt < 10 * 60_000) {
      return {
        ok: true,
        configured: fbStatus.configured,
        skipped: true,
        reason: 'Checkout boundary alert already dispatched recently via Firebase.',
        target_tokens: 0,
        distance_meters: dist,
      };
    }

    const schoolLabel = input.schoolName?.trim() || 'your assigned school';
    const tokens = tokenRows.map((t) => t.fcm_token);
    const fcm = await firebaseClient.sendFcmNotifications({
      tokens,
      title: 'Please Check Out Before Leaving',
      body: `You are ~${dist} m from ${schoolLabel}. Please check out before moving more than 200 m away.`,
      data: {
        route: '/',
        type: 'checkout_proximity_alert',
        distance_meters: String(dist),
      },
    });
    if (fcm.sentCount > 0) {
      recentProximityAlertsMs.set(dedupeKey, nowMs);
    }

    return {
      ok: fcm.ok,
      configured: fcm.configured,
      target_tokens: tokens.length,
      distance_meters: dist,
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

  const fetchPublicAnalyticsSummary = async (
    rawMonth?: string
  ): Promise<PublicAnalyticsPayload> => {
    const { url, key } = getCreds();
    if (!url || !key) {
      throw new Error(
        'Backend is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY configuration.'
      );
    }

    const todayIst = getServerTimePayload().istDate;
    const targetMonth =
      rawMonth && /^\d{4}-\d{2}$/.test(rawMonth.trim())
        ? rawMonth.trim()
        : todayIst.slice(0, 7);
    const { year, month: month1To12, start, end } = getMonthDateRange(targetMonth);

    const toIstHHMM = (iso: string | null | undefined): string | null => {
      if (!iso) return null;
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return null;
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(dt);
    };

    const [
      configRows,
      employeesRows,
      schoolsRows,
      attRows,
      holidaysRows,
      overrideRows,
      dailySumRows,
      monthlySumRows,
      telemetryRows,
      allTelemetryMetaRows,
      alertRows,
      pushRows,
    ] = await Promise.all([
      restGet<
        Array<{
          working_days_mode?: string;
          checkin_cutoff_ist?: string;
          full_day_checkout_after_ist?: string;
          telemetry_retention_days?: number;
        }>
      >(
        'app_config?select=working_days_mode,checkin_cutoff_ist,full_day_checkout_after_ist,telemetry_retention_days&order=updated_at.desc&limit=1'
      ).catch(() => []),
      restGet<Array<{ id: string }>>(
        'employees?select=id&approval_status=eq.approved'
      ).catch(() => []),
      restGet<Array<{ id: string; district: string | null; is_active: boolean }>>(
        'schools?select=id,district,is_active&is_active=eq.true'
      ).catch(() => []),
      restGet<
        Array<{
          school_id: string;
          attendance_date: string;
          attendance_type: string;
          checkin_at: string | null;
          checkout_at: string | null;
          doc_closure_status?: string | null;
          checkin_geofence_status: string | null;
          checkout_geofence_status: string | null;
          checkin_accuracy?: number | null;
          is_offline_queued?: boolean;
          ai_liveness_status?: string | null;
        }>
      >(
        `attendance_records?select=school_id,attendance_date,attendance_type,checkin_at,checkout_at,doc_closure_status,checkin_geofence_status,checkout_geofence_status,checkin_accuracy,is_offline_queued,ai_liveness_status&attendance_date=gte.${start}&attendance_date=lte.${end}`
      ).catch(() => []),
      restGet<RawHoliday[]>(
        `holidays?select=holiday_date&holiday_date=gte.${start}&holiday_date=lte.${end}`
      ).catch(() => []),
      restGet<RawWorkingOverride[]>(
        `working_day_overrides?select=override_date&override_date=gte.${start}&override_date=lte.${end}`
      ).catch(() => []),
      restGet<
        Array<{
          employee_id: string;
          summary_date: string;
          app_opens: number;
          app_resumes?: number;
          app_closes: number;
          app_backgrounds?: number;
          camera_opens: number;
          camera_cancels: number;
          photo_captures?: number;
        }>
      >(
        `daily_telemetry_summaries?select=employee_id,summary_date,app_opens,app_resumes,app_closes,app_backgrounds,camera_opens,camera_cancels,photo_captures&summary_date=gte.${start}&summary_date=lte.${end}`
      ).catch(() => []),
      restGet<Array<{ employee_id: string }>>(
        'monthly_employee_summaries?select=employee_id'
      ).catch(() => []),
      restGet<RawTelemetryEvent[]>(
        `telemetry_events?select=employee_id,email,event_type,event_date&event_date=gte.${start}&event_date=lte.${end}&limit=5000`
      ).catch(() => []),
      restGet<Array<{ id: string }>>('telemetry_events?select=id&limit=5000').catch(
        () => []
      ),
      restGet<Array<{ resolved: boolean; created_at: string }>>(
        'cheat_alerts?select=resolved,created_at'
      ).catch(() => []),
      restGet<Array<{ employee_id: string | null; user_id: string | null }>>(
        'device_push_tokens?select=employee_id,user_id'
      ).catch(() => []),
    ]);

    const cfg = configRows[0];
    const workingDaysMode: 'mon_sat' | 'mon_fri' =
      cfg?.working_days_mode === 'mon_fri' ? 'mon_fri' : 'mon_sat';
    const checkinCutoff = cfg?.checkin_cutoff_ist ?? '09:30';
    const checkoutAfter = cfg?.full_day_checkout_after_ist ?? '15:30';
    const retentionDays = Number(cfg?.telemetry_retention_days ?? 30);

    const workingDaysElapsed = computeWorkingDays(
      year,
      month1To12,
      holidaysRows,
      todayIst,
      workingDaysMode,
      overrideRows
    ).length;

    const districtsSet = new Set(
      schoolsRows.map((s) => (s.district ?? '').trim()).filter(Boolean)
    );

    let totalCheckins = 0;
    let completedShifts = 0;
    let fullDayShifts = 0;
    let halfDayShifts = 0;
    let pendingCheckoutCount = 0;
    let approvedDocCount = 0;
    let onTimeCheckins = 0;
    let insidePunches = 0;
    let outsideExceptionPunches = 0;
    let offlineSealedPunches = 0;
    let aiLivenessVerified = 0;
    const accuracies: number[] = [];

    const byDate = new Map<
      string,
      {
        checkins: number;
        completed_shifts: number;
        on_time: number;
        pending_checkout: number;
      }
    >();
    const hourlyMap = new Map<
      number,
      { hour_ist: number; checkins: number; checkouts: number }
    >();
    for (let h = 7; h <= 19; h += 1) {
      hourlyMap.set(h, { hour_ist: h, checkins: 0, checkouts: 0 });
    }

    const schoolDistrictMap = new Map(
      schoolsRows.map((s) => [
        s.id,
        (s.district ?? '').trim() || 'Telangana State Region',
      ])
    );
    const districtMap = new Map<
      string,
      {
        district: string;
        campuses: number;
        total_punches: number;
        completed_shifts: number;
        inside_punches: number;
      }
    >();
    schoolsRows.forEach((s) => {
      const dist = (s.district ?? '').trim() || 'Telangana State Region';
      const entry = districtMap.get(dist) ?? {
        district: dist,
        campuses: 0,
        total_punches: 0,
        completed_shifts: 0,
        inside_punches: 0,
      };
      entry.campuses += 1;
      districtMap.set(dist, entry);
    });

    attRows.forEach((r) => {
      if (r.is_offline_queued) offlineSealedPunches += 1;
      if (r.ai_liveness_status === 'passed') aiLivenessVerified += 1;
      if (typeof r.checkin_accuracy === 'number' && r.checkin_accuracy > 0) {
        accuracies.push(r.checkin_accuracy);
      }
      if (r.checkin_geofence_status === 'inside') insidePunches += 1;
      else if (r.checkin_geofence_status === 'outside_exception') {
        outsideExceptionPunches += 1;
      }
      if (r.checkout_geofence_status === 'inside') insidePunches += 1;
      else if (r.checkout_geofence_status === 'outside_exception') {
        outsideExceptionPunches += 1;
      }

      if (!r.checkin_at) return;
      totalCheckins += 1;
      const isComplete = Boolean(r.checkout_at) || r.doc_closure_status === 'approved';
      if (isComplete) {
        completedShifts += 1;
        if (r.attendance_type === 'half_day') halfDayShifts += 1;
        else fullDayShifts += 1;
      } else {
        pendingCheckoutCount += 1;
      }
      if (r.doc_closure_status === 'approved') approvedDocCount += 1;

      const inHHMM = toIstHHMM(r.checkin_at);
      const isOnTime = Boolean(inHHMM && inHHMM <= checkinCutoff);
      if (isOnTime) onTimeCheckins += 1;

      const dEntry = byDate.get(r.attendance_date) ?? {
        checkins: 0,
        completed_shifts: 0,
        on_time: 0,
        pending_checkout: 0,
      };
      dEntry.checkins += 1;
      if (isComplete) dEntry.completed_shifts += 1;
      else dEntry.pending_checkout += 1;
      if (isOnTime) dEntry.on_time += 1;
      byDate.set(r.attendance_date, dEntry);

      if (inHHMM) {
        const hr = Math.max(7, Math.min(19, Number(inHHMM.slice(0, 2))));
        const hSlot = hourlyMap.get(hr);
        if (hSlot) hSlot.checkins += 1;
      }
      const outHHMM = toIstHHMM(r.checkout_at);
      if (outHHMM) {
        const hr = Math.max(7, Math.min(19, Number(outHHMM.slice(0, 2))));
        const hSlot = hourlyMap.get(hr);
        if (hSlot) hSlot.checkouts += 1;
      }

      const dist = schoolDistrictMap.get(r.school_id) ?? 'Telangana State Region';
      const distEntry = districtMap.get(dist) ?? {
        district: dist,
        campuses: 0,
        total_punches: 0,
        completed_shifts: 0,
        inside_punches: 0,
      };
      distEntry.total_punches += 1;
      if (isComplete) distEntry.completed_shifts += 1;
      if (r.checkin_geofence_status === 'inside') distEntry.inside_punches += 1;
      districtMap.set(dist, distEntry);
    });

    accuracies.sort((a, b) => a - b);
    const medianGpsAccuracyM =
      accuracies.length > 0
        ? Math.round(accuracies[Math.floor(accuracies.length / 2)])
        : null;

    // Combine daily summaries and hot telemetry per (employee/email, date) via max without duplication
    const rawDaily = new Map<
      string,
      {
        opens: number;
        resumes: number;
        closesBg: number;
        camOpens: number;
        camCancels: number;
        photoCaptures: number;
      }
    >();
    telemetryRows.forEach((ev) => {
      const k = `${ev.employee_id || ev.email.trim().toLowerCase()}:${ev.event_date}`;
      const b = rawDaily.get(k) ?? {
        opens: 0,
        resumes: 0,
        closesBg: 0,
        camOpens: 0,
        camCancels: 0,
        photoCaptures: 0,
      };
      if (ev.event_type === 'app_open') b.opens += 1;
      else if (ev.event_type === 'app_resume') b.resumes += 1;
      else if (
        ev.event_type === 'app_close' ||
        ev.event_type === 'app_background'
      ) {
        b.closesBg += 1;
      } else if (ev.event_type === 'camera_open') b.camOpens += 1;
      else if (ev.event_type === 'camera_cancel') b.camCancels += 1;
      else if (ev.event_type === 'photo_capture') b.photoCaptures += 1;
      rawDaily.set(k, b);
    });

    const sumDaily = new Map<
      string,
      {
        opens: number;
        resumes: number;
        closesBg: number;
        camOpens: number;
        camCancels: number;
        photoCaptures: number;
      }
    >();
    dailySumRows.forEach((ds) => {
      const k = `${ds.employee_id}:${ds.summary_date}`;
      sumDaily.set(k, {
        opens: ds.app_opens ?? 0,
        resumes: ds.app_resumes ?? 0,
        closesBg: (ds.app_closes ?? 0) + (ds.app_backgrounds ?? 0),
        camOpens: ds.camera_opens ?? 0,
        camCancels: ds.camera_cancels ?? 0,
        photoCaptures: ds.photo_captures ?? 0,
      });
    });

    const allTelKeys = new Set([...rawDaily.keys(), ...sumDaily.keys()]);
    let appOpensMonth = 0;
    let appResumesMonth = 0;
    let appClosesBgMonth = 0;
    let camOpensMonth = 0;
    let camCancelsMonth = 0;
    let photoCapturesMonth = 0;

    allTelKeys.forEach((k) => {
      const r = rawDaily.get(k);
      const s = sumDaily.get(k);
      appOpensMonth += Math.max(r?.opens ?? 0, s?.opens ?? 0);
      appResumesMonth += Math.max(r?.resumes ?? 0, s?.resumes ?? 0);
      appClosesBgMonth += Math.max(r?.closesBg ?? 0, s?.closesBg ?? 0);
      camOpensMonth += Math.max(r?.camOpens ?? 0, s?.camOpens ?? 0);
      camCancelsMonth += Math.max(r?.camCancels ?? 0, s?.camCancels ?? 0);
      photoCapturesMonth += Math.max(
        r?.photoCaptures ?? 0,
        s?.photoCaptures ?? 0
      );
    });

    let openAlerts = 0;
    let resolvedAlerts = 0;
    alertRows.forEach((a) => {
      const istDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(a.created_at));
      if (istDate < start || istDate > end) return;
      if (a.resolved) resolvedAlerts += 1;
      else openAlerts += 1;
    });

    const pushIds = new Set(
      pushRows
        .map((p) => p.employee_id || p.user_id || '')
        .filter(Boolean)
    );

    const round1 = (num: number) => Math.round(num * 10) / 10;
    const onTimeRatePct =
      totalCheckins > 0 ? round1((onTimeCheckins / totalCheckins) * 100) : 0;
    const shiftCompletionRatePct =
      totalCheckins > 0 ? round1((completedShifts / totalCheckins) * 100) : 0;
    const geofenceCompliancePct =
      insidePunches + outsideExceptionPunches > 0
        ? round1(
            (insidePunches / (insidePunches + outsideExceptionPunches)) * 100
          )
        : 0;
    const exitCaptureRatePct =
      appOpensMonth + appResumesMonth > 0
        ? Math.min(
            100,
            round1(
              (appClosesBgMonth / (appOpensMonth + appResumesMonth)) * 100
            )
          )
        : 0;
    const cameraCompletionRatePct =
      camOpensMonth > 0
        ? Math.min(
            100,
            round1(
              (Math.max(photoCapturesMonth, camOpensMonth - camCancelsMonth) /
                camOpensMonth) *
                100
            )
          )
        : 0;

    const dailyPulse = Array.from(byDate.entries())
      .sort(([dA], [dB]) => dA.localeCompare(dB))
      .slice(-14)
      .map(([date, stats]) => ({ date, ...stats }));

    const districtSummary = Array.from(districtMap.values())
      .sort(
        (a, b) => b.total_punches - a.total_punches || b.campuses - a.campuses
      )
      .slice(0, 12)
      .map((d) => ({
        ...d,
        compliance_pct:
          d.total_punches > 0
            ? round1((d.inside_punches / d.total_punches) * 100)
            : null,
      }));

    return {
      available: true,
      privacy_mode: 'aggregated_zero_pii',
      month: targetMonth,
      generated_at_ist: formatTimestampIst(new Date()),
      working_days_mode: workingDaysMode,
      checkin_cutoff_ist: checkinCutoff,
      full_day_checkout_after_ist: checkoutAfter,
      telemetry_retention_days: retentionDays,
      kpis: {
        approved_staff: employeesRows.length,
        active_schools: schoolsRows.length,
        districts_covered: districtsSet.size,
        working_days_elapsed: workingDaysElapsed,
        total_checkins: totalCheckins,
        completed_shifts: completedShifts,
        full_day_shifts: fullDayShifts,
        half_day_shifts: halfDayShifts,
        pending_checkout_count: pendingCheckoutCount,
        approved_doc_count: approvedDocCount,
        on_time_checkins: onTimeCheckins,
        on_time_rate_pct: onTimeRatePct,
        shift_completion_rate_pct: shiftCompletionRatePct,
        inside_geofence_punches: insidePunches,
        outside_exception_punches: outsideExceptionPunches,
        geofence_compliance_pct: geofenceCompliancePct,
        offline_sealed_punches: offlineSealedPunches,
        ai_liveness_verified: aiLivenessVerified,
        median_gps_accuracy_m: medianGpsAccuracyM,
        push_enabled_devices: pushIds.size,
        telemetry_hot_events: allTelemetryMetaRows.length,
        daily_summary_rows: dailySumRows.length,
        monthly_summary_rows: monthlySumRows.length,
        open_security_alerts: openAlerts,
        resolved_security_alerts: resolvedAlerts,
        app_opens_month: appOpensMonth,
        app_resumes_month: appResumesMonth,
        app_closes_bg_month: appClosesBgMonth,
        exit_capture_rate_pct: exitCaptureRatePct,
        camera_opens_month: camOpensMonth,
        camera_cancels_month: camCancelsMonth,
        camera_completion_rate_pct: cameraCompletionRatePct,
      },
      daily_pulse: dailyPulse,
      district_summary: districtSummary,
      hourly_cadence: Array.from(hourlyMap.values()),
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
    fetchMonthlyAdminReport,
    fetchPublicAnalyticsSummary,
    getFirebaseStatus: firebaseClient.getStatus,
    checkLiveFirebaseStatus: firebaseClient.checkLiveStatus,
    listArchivedTelemetry: firebaseClient.queryArchivedTelemetryFromFirestore,
    listLeaveRequests,
    archiveToFirebase,
    dispatchPushReminder,
    dispatchCheckoutProximityAlert,
  };
}

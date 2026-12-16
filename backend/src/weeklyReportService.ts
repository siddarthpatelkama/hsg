export const DEFAULT_HQ_WEEKLY_ADMIN_EMAILS = [
  'snehith.hindhustanscouts@gmail.com',
  'www.hindustanscoutsandguidestg@gmail.com',
  'hindustanscoutsandguidestg@gmail.com',
] as const;

export const DEFAULT_TEST_EMAIL_RECIPIENTS = [
  'snehith.hindhustanscouts@gmail.com',
  'www.hindustanscoutsandguidestg@gmail.com',
  'hindustanscoutsandguidestg@gmail.com',
  'siddarthpatelkama9@gmail.com',
] as const;

export interface WeeklyEmployeeRow {
  id: string;
  email: string;
  full_name: string;
  hsg_id: string | null;
  designation: string;
  assigned_school_id: string | null;
  approval_status: string;
  current_streak?: number | null;
}

export interface WeeklySchoolRow {
  id: string;
  name: string;
  district?: string | null;
}

export interface WeeklyAttendanceRow {
  employee_id: string;
  attendance_date: string;
  attendance_type: 'full_day' | 'half_day' | string;
  checkin_at: string | null;
  checkout_at: string | null;
  doc_closure_status?: string | null;
  school_id?: string | null;
}

export interface WeeklyHolidayRow {
  holiday_date: string;
  name?: string | null;
  title?: string | null;
}

export interface WeeklyOverrideRow {
  override_date: string;
  reason?: string | null;
  title?: string | null;
}

export interface WeeklyLeaveRow {
  employee_id: string;
  start_date: string;
  end_date: string;
  status: string;
}

export interface MissedCheckoutEntry {
  employeeId: string;
  fullName: string;
  hsgId: string;
  email: string;
  designation: string;
  schoolName: string;
  dateIst: string;
  checkinAtIst: string;
  attendanceType: string;
  docClosureStatus: string;
}

export interface WeeklyStaffMetric {
  employeeId: string;
  email: string;
  fullName: string;
  hsgId: string;
  designation: string;
  schoolName: string;
  orgWorkingDays: number;
  approvedLeaveDays: number;
  effectiveWorkingDays: number;
  attendedFullDays: number;
  attendedHalfDays: number;
  completedDays: number;
  docApprovedDays: number;
  missedCheckoutDates: string[];
  absentDates: string[];
  compliancePct: number;
  currentStreak: number;
  attendingProperly: boolean;
  performanceTier: 'Exemplary' | 'Steady' | 'Action Needed';
}

export interface WeeklyAttendanceReport {
  weekStartIst: string;
  weekEndIst: string;
  generatedAtIst: string;
  workingDaysMode: string;
  orgWorkingDayDates: string[];
  holidayDates: string[];
  totalApprovedStaff: number;
  properlyAttendingCount: number;
  needsAttentionCount: number;
  totalCompletedFullDays: number;
  totalCompletedHalfDays: number;
  totalMissedCheckouts: number;
  averageCompliancePct: number;
  missedCheckoutEntries: MissedCheckoutEntry[];
  staffMetrics: WeeklyStaffMetric[];
}

export interface StaffWeeklyAiSummary {
  engine: 'gemini-2.5-flash' | 'coaching_template';
  headline: string;
  summaryText: string;
  actionTip: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getCurrentIstDateString(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatTimestampIst(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function enumerateIsoDates(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  if (startIso > endIso) return out;
  let cursor = startIso;
  let guard = 0;
  while (cursor <= endIso && guard < 366) {
    out.push(cursor);
    cursor = shiftIsoDate(cursor, 1);
    guard += 1;
  }
  return out;
}

export function getIsoDayOfWeek(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function computeWeeklyWindowIst(
  requestedWeekEndIst?: string,
  now: Date = new Date()
): { weekStartIst: string; weekEndIst: string } {
  let weekEndIst: string;
  if (requestedWeekEndIst && /^\d{4}-\d{2}-\d{2}$/.test(requestedWeekEndIst.trim())) {
    weekEndIst = requestedWeekEndIst.trim();
  } else {
    const todayIst = getCurrentIstDateString(now);
    const dow = getIsoDayOfWeek(todayIst);
    // On scheduled Monday runs, report the just-finished Mon..Sun week cleanly;
    // when triggered manually mid-week, report the trailing 7 days ending today.
    weekEndIst = dow === 1 ? shiftIsoDate(todayIst, -1) : todayIst;
  }
  const weekStartIst = shiftIsoDate(weekEndIst, -6);
  return { weekStartIst, weekEndIst };
}

export function buildWeeklyAttendanceReport(input: {
  employees: WeeklyEmployeeRow[];
  schools: WeeklySchoolRow[];
  attendance: WeeklyAttendanceRow[];
  holidays: WeeklyHolidayRow[];
  overrides: WeeklyOverrideRow[];
  leaves: WeeklyLeaveRow[];
  weekStartIst: string;
  weekEndIst: string;
  workingDaysMode?: string;
  streakByEmployeeId?: Record<string, number>;
  now?: Date;
}): WeeklyAttendanceReport {
  const workingDaysMode = input.workingDaysMode === 'mon_fri' ? 'mon_fri' : 'mon_sat';
  const schoolById = new Map<string, WeeklySchoolRow>();
  for (const s of input.schools) {
    schoolById.set(s.id, s);
  }

  const holidaySet = new Set(input.holidays.map((h) => h.holiday_date));
  const overrideSet = new Set(input.overrides.map((o) => o.override_date));

  const windowDates = enumerateIsoDates(input.weekStartIst, input.weekEndIst);
  const orgWorkingDayDates: string[] = [];
  const holidayDates: string[] = [];

  for (const d of windowDates) {
    const dow = getIsoDayOfWeek(d);
    const isOverride = overrideSet.has(d);
    const isStandardWeekend =
      dow === 0 || (workingDaysMode === 'mon_fri' && dow === 6);
    const isWorking = isOverride || (!isStandardWeekend && !holidaySet.has(d));
    if (isWorking) {
      orgWorkingDayDates.push(d);
    } else {
      holidayDates.push(d);
    }
  }
  const orgWorkingSet = new Set(orgWorkingDayDates);

  const attendanceByEmpAndDate = new Map<string, WeeklyAttendanceRow>();
  for (const row of input.attendance) {
    if (row.attendance_date >= input.weekStartIst && row.attendance_date <= input.weekEndIst) {
      attendanceByEmpAndDate.set(`${row.employee_id}:${row.attendance_date}`, row);
    }
  }

  const approvedLeavesByEmp = new Map<string, WeeklyLeaveRow[]>();
  for (const leave of input.leaves) {
    if (leave.status !== 'approved') continue;
    const list = approvedLeavesByEmp.get(leave.employee_id) ?? [];
    list.push(leave);
    approvedLeavesByEmp.set(leave.employee_id, list);
  }

  const approvedEmployees = input.employees.filter(
    (emp) => emp.approval_status === 'approved'
  );

  const missedCheckoutEntries: MissedCheckoutEntry[] = [];
  const staffMetrics: WeeklyStaffMetric[] = [];
  let totalCompletedFullDays = 0;
  let totalCompletedHalfDays = 0;

  for (const emp of approvedEmployees) {
    const empLeaves = approvedLeavesByEmp.get(emp.id) ?? [];
    const schoolName =
      (emp.assigned_school_id ? schoolById.get(emp.assigned_school_id)?.name : undefined) ??
      'Assigned Campus';
    const hsgId = emp.hsg_id?.trim() || 'PENDING';

    let approvedLeaveDays = 0;
    let attendedFullDays = 0;
    let attendedHalfDays = 0;
    let docApprovedDays = 0;
    const missedCheckoutDates: string[] = [];
    const absentDates: string[] = [];

    for (const d of windowDates) {
      const ar = attendanceByEmpAndDate.get(`${emp.id}:${d}`);
      const isLeave = empLeaves.some((lr) => d >= lr.start_date && d <= lr.end_date);
      const isWorking = orgWorkingSet.has(d);

      if (ar && ar.checkin_at) {
        const isClosed = Boolean(ar.checkout_at) || ar.doc_closure_status === 'approved';
        if (isClosed) {
          if (ar.attendance_type === 'half_day') {
            attendedHalfDays += 1;
          } else {
            attendedFullDays += 1;
          }
          if (!ar.checkout_at && ar.doc_closure_status === 'approved') {
            docApprovedDays += 1;
          }
        } else {
          missedCheckoutDates.push(d);
          const punchSchoolName =
            (ar.school_id ? schoolById.get(ar.school_id)?.name : undefined) ?? schoolName;
          missedCheckoutEntries.push({
            employeeId: emp.id,
            fullName: emp.full_name,
            hsgId,
            email: emp.email,
            designation: emp.designation,
            schoolName: punchSchoolName,
            dateIst: d,
            checkinAtIst: `${formatTimestampIst(ar.checkin_at)} IST`,
            attendanceType: ar.attendance_type === 'half_day' ? 'Half Day' : 'Full Day',
            docClosureStatus: ar.doc_closure_status ?? 'none',
          });
        }
      } else if (isWorking) {
        if (isLeave) {
          approvedLeaveDays += 1;
        } else {
          absentDates.push(d);
        }
      }
    }

    totalCompletedFullDays += attendedFullDays;
    totalCompletedHalfDays += attendedHalfDays;

    const completedDays = attendedFullDays + attendedHalfDays;
    const effectiveWorkingDays = Math.max(0, orgWorkingDayDates.length - approvedLeaveDays);
    const weightedCredit = attendedFullDays + attendedHalfDays * 0.5;
    const compliancePct =
      effectiveWorkingDays === 0
        ? 100
        : Math.min(100, Math.round((weightedCredit / effectiveWorkingDays) * 1000) / 10);

    const attendingProperly =
      missedCheckoutDates.length === 0 &&
      (effectiveWorkingDays === 0 || compliancePct >= 80);

    const performanceTier: WeeklyStaffMetric['performanceTier'] =
      attendingProperly && compliancePct >= 95
        ? 'Exemplary'
        : attendingProperly
          ? 'Steady'
          : 'Action Needed';

    const fallbackStreak =
      input.streakByEmployeeId?.[emp.id] ??
      (typeof emp.current_streak === 'number' ? emp.current_streak : completedDays);

    staffMetrics.push({
      employeeId: emp.id,
      email: emp.email,
      fullName: emp.full_name,
      hsgId,
      designation: emp.designation,
      schoolName,
      orgWorkingDays: orgWorkingDayDates.length,
      approvedLeaveDays,
      effectiveWorkingDays,
      attendedFullDays,
      attendedHalfDays,
      completedDays,
      docApprovedDays,
      missedCheckoutDates,
      absentDates,
      compliancePct,
      currentStreak: fallbackStreak,
      attendingProperly,
      performanceTier,
    });
  }

  staffMetrics.sort((a, b) => {
    if (b.missedCheckoutDates.length !== a.missedCheckoutDates.length) {
      return b.missedCheckoutDates.length - a.missedCheckoutDates.length;
    }
    if (a.compliancePct !== b.compliancePct) {
      return a.compliancePct - b.compliancePct;
    }
    return a.fullName.localeCompare(b.fullName);
  });

  const properlyAttendingCount = staffMetrics.filter((m) => m.attendingProperly).length;
  const needsAttentionCount = staffMetrics.length - properlyAttendingCount;
  const averageCompliancePct =
    staffMetrics.length === 0
      ? 0
      : Math.round(
          (staffMetrics.reduce((acc, m) => acc + m.compliancePct, 0) / staffMetrics.length) * 10
        ) / 10;

  return {
    weekStartIst: input.weekStartIst,
    weekEndIst: input.weekEndIst,
    generatedAtIst: `${formatTimestampIst(input.now ?? new Date())} IST`,
    workingDaysMode,
    orgWorkingDayDates,
    holidayDates,
    totalApprovedStaff: staffMetrics.length,
    properlyAttendingCount,
    needsAttentionCount,
    totalCompletedFullDays,
    totalCompletedHalfDays,
    totalMissedCheckouts: missedCheckoutEntries.length,
    averageCompliancePct,
    missedCheckoutEntries,
    staffMetrics,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildCoachingTemplateSummary(
  staff: WeeklyStaffMetric,
  weekStartIst: string,
  weekEndIst: string
): StaffWeeklyAiSummary {
  const firstName = staff.fullName.split(/\s+/)[0] || staff.fullName;

  if (staff.missedCheckoutDates.length > 0) {
    return {
      engine: 'coaching_template',
      headline: `Close Your Pending Check-Out to Lock Weekly Credit`,
      summaryText:
        `Namaste ${firstName}, during ${weekStartIst} to ${weekEndIst} at ${staff.schoolName} you completed ${staff.completedDays} of ${staff.effectiveWorkingDays} working days (${staff.compliancePct}% compliance, ${staff.currentStreak}-day active streak). We noticed ${staff.missedCheckoutDates.length} day(s) with an open Check-In (${staff.missedCheckoutDates.join(', ')}) where Check-Out was missed.\n\n` +
        `Remember: days without Check-Out remain flagged as Pending Check-Out in the HQ register and do not earn full attendance credit. Your on-campus presence matters — please submit a Check-Out selfie before leaving campus or tap "Request DOC" in the portal to regularize genuine field delays.`,
      actionTip: `Action for next week: set a 16:30 IST reminder on your phone to capture your Check-Out selfie or raise a DOC closure request the same day.`,
    };
  }

  if (staff.compliancePct >= 95 && staff.effectiveWorkingDays > 0) {
    return {
      engine: 'coaching_template',
      headline: `Outstanding Punctuality & Consistency — Exemplary Week`,
      summaryText:
        `Warm congratulations ${firstName}! Across ${weekStartIst} to ${weekEndIst} at ${staff.schoolName}, you achieved ${staff.compliancePct}% attendance compliance (${staff.attendedFullDays} Full Day, ${staff.attendedHalfDays} Half Day out of ${staff.effectiveWorkingDays} working days) with zero missed Check-Outs and a ${staff.currentStreak}-day streak.\n\n` +
        `Your disciplined check-in and check-out routine sets a benchmark for Hindustan Scouts & Guides Telangana across ${staff.designation} peers. Thank you for keeping your campus duties transparent and verifiable.`,
      actionTip: `Keep guarding your ${staff.currentStreak}-day streak next week and mentor colleague Scout Masters on closing their Check-Out before departure.`,
    };
  }

  if (staff.compliancePct >= 75) {
    return {
      engine: 'coaching_template',
      headline: `Steady Progress This Week — Aim for 95%+ Next Week`,
      summaryText:
        `Namaste ${firstName}, you completed ${staff.completedDays} of ${staff.effectiveWorkingDays} working days (${staff.compliancePct}% compliance, ${staff.currentStreak}-day streak) during ${weekStartIst} to ${weekEndIst} at ${staff.schoolName}, with zero missed Check-Outs.` +
        (staff.absentDates.length > 0
          ? ` There were ${staff.absentDates.length} uncovered absence day(s) (${staff.absentDates.join(', ')}).\n\n`
          : `\n\n`) +
        `You are maintaining clean check-in and check-out hygiene. Raising pre-planned absences via the in-app Leave Request tab protects your monthly compliance percentage automatically.`,
      actionTip: `Submit leave requests in advance whenever scheduled away from ${staff.schoolName}, and keep closing both Check-In and Check-Out cleanly every duty day.`,
    };
  }

  return {
    engine: 'coaching_template',
    headline: `Weekly Attendance Check-In — Let Us Rebuild Momentum`,
    summaryText:
      `Namaste ${firstName}, for ${weekStartIst} to ${weekEndIst} at ${staff.schoolName}, your verified attendance stood at ${staff.completedDays} of ${staff.effectiveWorkingDays} working days (${staff.compliancePct}% compliance` +
      (staff.absentDates.length > 0
        ? `, ${staff.absentDates.length} missed working day(s)`
        : '') +
      `).\n\n` +
      `We value your service as ${staff.designation} with Hindustan Scouts & Guides Telangana. If field camps, network dead-zones, or planned duties prevented check-ins, please use the Offline Encrypted Vault inside the official Android app or apply for Leave directly in the portal so your HQ record stays fair and accurate.`,
    actionTip: `Start Monday with an on-time geofenced Check-In at ${staff.schoolName} to spark a fresh multi-day streak.`,
  };
}

export const GEMINI_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const GEMINI_TRANSIENT_BACKOFF_MS = 15 * 60 * 1000;

export interface GeminiKeySlotInput {
  slotName: string;
  apiKey: string;
}

export interface GeminiKeySlotStatus {
  slotName: string;
  active: boolean;
  cooldownUntilMs: number;
  cooldownUntilIso: string | null;
  cooldownRemainingMinutes: number;
  successCount: number;
  errorCount: number;
  lastError: string | null;
}

export function resolveGeminiApiKeySlots(
  candidates?: Array<string | undefined | null>
): GeminiKeySlotInput[] {
  const seen = new Set<string>();
  const out: GeminiKeySlotInput[] = [];
  const list = candidates ?? [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    ...(process.env.GEMINI_API_KEYS ?? '').split(/[\s,;]+/),
  ];

  const defaultLabels = ['GEMINI_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3'];
  let idx = 0;
  for (const raw of list) {
    for (const part of String(raw ?? '').split(/[\s,;]+/)) {
      const cleaned = part.trim();
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      const slotName =
        idx < defaultLabels.length ? defaultLabels[idx] : `GEMINI_API_KEY_${idx + 1}`;
      out.push({ slotName, apiKey: cleaned });
      idx += 1;
    }
  }
  return out;
}

export function isGeminiQuotaOrFatalStatus(
  statusCode: number | undefined,
  detailText: string
): boolean {
  if (
    statusCode === 429 ||
    statusCode === 401 ||
    statusCode === 403 ||
    statusCode === 400
  ) {
    return true;
  }
  return /RESOURCE_EXHAUSTED|quota|rate.?limit|exceeded|billing|API_KEY_INVALID|expired|permission/i.test(
    detailText
  );
}

export class GeminiKeyPool {
  private readonly nowFn: () => number;
  private readonly slots: Array<{
    slotName: string;
    apiKey: string;
    cooldownUntilMs: number;
    successCount: number;
    errorCount: number;
    lastError: string | null;
  }>;

  constructor(
    candidates?: Array<string | undefined | null>,
    nowFn: () => number = () => Date.now()
  ) {
    this.nowFn = nowFn;
    this.slots = resolveGeminiApiKeySlots(candidates).map((s) => ({
      slotName: s.slotName,
      apiKey: s.apiKey,
      cooldownUntilMs: 0,
      successCount: 0,
      errorCount: 0,
      lastError: null,
    }));
  }

  hasAnyKeys(): boolean {
    return this.slots.length > 0;
  }

  getAvailableSlots(): Array<{ slotName: string; apiKey: string }> {
    const now = this.nowFn();
    return this.slots
      .filter((s) => s.cooldownUntilMs <= now)
      .map((s) => ({ slotName: s.slotName, apiKey: s.apiKey }));
  }

  markSuccess(apiKey: string): void {
    const slot = this.slots.find((s) => s.apiKey === apiKey);
    if (!slot) return;
    slot.successCount += 1;
    slot.cooldownUntilMs = 0;
    slot.lastError = null;
  }

  markError(apiKey: string, reason: string, statusCode?: number): void {
    const slot = this.slots.find((s) => s.apiKey === apiKey);
    if (!slot) return;
    const now = this.nowFn();
    const is24h = isGeminiQuotaOrFatalStatus(statusCode, reason);
    const durationMs = is24h ? GEMINI_COOLDOWN_MS : GEMINI_TRANSIENT_BACKOFF_MS;
    slot.errorCount += 1;
    slot.lastError = reason.slice(0, 240);
    slot.cooldownUntilMs = now + durationMs;
  }

  getSummary(): {
    configuredCount: number;
    activeCount: number;
    cooldownCount: number;
    slots: GeminiKeySlotStatus[];
  } {
    const now = this.nowFn();
    const statuses: GeminiKeySlotStatus[] = this.slots.map((s) => {
      const active = s.cooldownUntilMs <= now;
      const remainingMs = active ? 0 : s.cooldownUntilMs - now;
      return {
        slotName: s.slotName,
        active,
        cooldownUntilMs: active ? 0 : s.cooldownUntilMs,
        cooldownUntilIso: active ? null : new Date(s.cooldownUntilMs).toISOString(),
        cooldownRemainingMinutes: Math.ceil(remainingMs / 60_000),
        successCount: s.successCount,
        errorCount: s.errorCount,
        lastError: s.lastError,
      };
    });
    const activeCount = statuses.filter((s) => s.active).length;
    return {
      configuredCount: statuses.length,
      activeCount,
      cooldownCount: statuses.length - activeCount,
      slots: statuses,
    };
  }
}

export async function generateStaffWeeklyAiMotivation(params: {
  staff: WeeklyStaffMetric;
  weekStartIst: string;
  weekEndIst: string;
  geminiApiKey?: string;
  geminiApiKeys?: string[];
  geminiKeyPool?: GeminiKeyPool;
  fetchImpl?: typeof fetch;
}): Promise<StaffWeeklyAiSummary> {
  const fallback = buildCoachingTemplateSummary(
    params.staff,
    params.weekStartIst,
    params.weekEndIst
  );

  const pool =
    params.geminiKeyPool ??
    new GeminiKeyPool([
      ...(params.geminiApiKeys ?? []),
      ...(params.geminiApiKey ? [params.geminiApiKey] : []),
    ]);

  const availableSlots = pool.getAvailableSlots();
  if (availableSlots.length === 0) {
    return fallback;
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const promptText = [
    'You are an encouraging HR & Youth Leadership Coach writing a short personal weekly attendance summary email for a staff member of Hindustan Scouts & Guides (Telangana).',
    'STRICT RULES:',
    '- Only cite numbers present in the Verified Metrics JSON below. Never invent dates, ranks, or school names.',
    '- Tone: respectful, clear, institutional, genuinely motivating (non-generic). Address them by first name.',
    '- Write strictly plain JSON with keys: "headline" (max 10 words), "summaryText" (2 concise paragraphs totaling 75-125 words), "actionTip" (1 practical sentence for next week). Do not use markdown code fences.',
    'Verified Metrics JSON:',
    JSON.stringify({
      fullName: params.staff.fullName,
      hsgId: params.staff.hsgId,
      designation: params.staff.designation,
      schoolName: params.staff.schoolName,
      weekStartIst: params.weekStartIst,
      weekEndIst: params.weekEndIst,
      effectiveWorkingDays: params.staff.effectiveWorkingDays,
      attendedFullDays: params.staff.attendedFullDays,
      attendedHalfDays: params.staff.attendedHalfDays,
      approvedLeaveDays: params.staff.approvedLeaveDays,
      missedCheckouts: params.staff.missedCheckoutDates,
      absentDates: params.staff.absentDates,
      compliancePct: params.staff.compliancePct,
      currentStreakDays: params.staff.currentStreak,
    }),
  ].join('\n');

  for (const slot of availableSlots) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(slot.apiKey)}`;
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.45,
            maxOutputTokens: 350,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        pool.markError(
          slot.apiKey,
          `HTTP ${response.status}: ${errBody || 'Gemini API error'}`,
          response.status
        );
        continue;
      }

      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
      if (!raw) {
        pool.markError(slot.apiKey, 'Empty candidate output from Gemini.');
        continue;
      }

      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as Partial<{
        headline: string;
        summaryText: string;
        actionTip: string;
      }>;

      if (
        typeof parsed.headline === 'string' &&
        typeof parsed.summaryText === 'string' &&
        parsed.summaryText.trim().length >= 30
      ) {
        pool.markSuccess(slot.apiKey);
        return {
          engine: 'gemini-2.5-flash',
          headline: parsed.headline.trim().slice(0, 120),
          summaryText: parsed.summaryText.trim().slice(0, 1500),
          actionTip:
            typeof parsed.actionTip === 'string' && parsed.actionTip.trim().length > 0
              ? parsed.actionTip.trim().slice(0, 300)
              : fallback.actionTip,
        };
      }

      pool.markError(slot.apiKey, 'Invalid JSON schema returned by Gemini.');
    } catch (err) {
      pool.markError(
        slot.apiKey,
        err instanceof Error ? err.message : 'Network/timeout error calling Gemini.'
      );
    }
  }

  return fallback;
}

export function renderWeeklyAdminEmail(report: WeeklyAttendanceReport): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `[HSG Telangana Weekly HQ Report] ${report.weekStartIst} to ${report.weekEndIst} — ${report.totalMissedCheckouts} Missed Check-Outs | ${report.properlyAttendingCount}/${report.totalApprovedStaff} Proper`;

  const missedLines =
    report.missedCheckoutEntries.length === 0
      ? ['  • None — all staff check-ins have verified Check-Outs or approved DOC closure.']
      : report.missedCheckoutEntries.map(
          (m) =>
            `  • ${m.fullName} (${m.hsgId}, ${m.designation}) | ${m.schoolName} | ${m.dateIst} Check-In: ${m.checkinAtIst} | DOC: ${m.docClosureStatus}`
        );

  const staffLines = report.staffMetrics.map(
    (s) =>
      `  • ${s.fullName} (${s.hsgId}) — ${s.compliancePct}% (${s.completedDays}/${s.effectiveWorkingDays} days; Full ${s.attendedFullDays}, Half ${s.attendedHalfDays}, Leave ${s.approvedLeaveDays}, Missed Out ${s.missedCheckoutDates.length}, Absent ${s.absentDates.length}, Streak ${s.currentStreak}d) [${s.performanceTier}]`
  );

  const text = [
    'HINDUSTAN SCOUTS & GUIDES — TELANGANA STATE HEADQUARTERS',
    `Weekly Attendance & Performance Digest (${report.weekStartIst} to ${report.weekEndIst} IST)`,
    `Generated: ${report.generatedAtIst}`,
    '',
    'EXECUTIVE SUMMARY:',
    `  • Active Approved Staff: ${report.totalApprovedStaff}`,
    `  • Attending Properly (>=80% compliance & 0 missed check-outs): ${report.properlyAttendingCount} / ${report.totalApprovedStaff}`,
    `  • Needing HQ Attention (<80% compliance or missed check-out): ${report.needsAttentionCount}`,
    `  • Average Weekly Compliance: ${report.averageCompliancePct}%`,
    `  • Completed Check-In + Check-Out Days: ${report.totalCompletedFullDays} Full Day, ${report.totalCompletedHalfDays} Half Day`,
    `  • Unclosed / Missed Check-Outs: ${report.totalMissedCheckouts}`,
    '',
    'WHO MISSED CHECK-OUT THIS WEEK:',
    ...missedLines,
    '',
    'INDIVIDUAL STAFF WEEKLY PERFORMANCE:',
    ...(staffLines.length > 0 ? staffLines : ['  • No approved active staff found.']),
    '',
    'Note: Review Pending Check-Out DOC closure requests in the State HQ Admin Portal -> Pending Alerts & DOC Requests.',
  ].join('\n');

  const missedRowsHtml =
    report.missedCheckoutEntries.length === 0
      ? `<tr><td colspan="5" style="padding:10px 12px;border-top:1px solid #e2e8f0;color:#15803d;font-weight:600;">Zero missed check-outs during this weekly window.</td></tr>`
      : report.missedCheckoutEntries
          .map(
            (m) => `
            <tr>
              <td style="padding:9px 10px;border-top:1px solid #e2e8f0;"><strong>${escapeHtml(m.fullName)}</strong><br><span style="color:#64748b;font-size:12px;">${escapeHtml(m.hsgId)} · ${escapeHtml(m.designation)}</span></td>
              <td style="padding:9px 10px;border-top:1px solid #e2e8f0;">${escapeHtml(m.schoolName)}</td>
              <td style="padding:9px 10px;border-top:1px solid #e2e8f0;white-space:nowrap;">${escapeHtml(m.dateIst)}</td>
              <td style="padding:9px 10px;border-top:1px solid #e2e8f0;">${escapeHtml(m.checkinAtIst)} (${escapeHtml(m.attendanceType)})</td>
              <td style="padding:9px 10px;border-top:1px solid #e2e8f0;color:#b45309;font-weight:600;">${escapeHtml(m.docClosureStatus === 'pending' ? 'DOC Requested (Pending HQ)' : 'No Check-Out / No DOC')}</td>
            </tr>`
          )
          .join('');

  const staffRowsHtml =
    report.staffMetrics.length === 0
      ? `<tr><td colspan="6" style="padding:10px 12px;border-top:1px solid #e2e8f0;color:#64748b;">No approved staff records found.</td></tr>`
      : report.staffMetrics
          .map((s) => {
            const badgeColor =
              s.performanceTier === 'Exemplary'
                ? '#15803d'
                : s.performanceTier === 'Steady'
                  ? '#0b2545'
                  : '#b91c1c';
            return `
            <tr>
              <td style="padding:8px 10px;border-top:1px solid #e2e8f0;"><strong>${escapeHtml(s.fullName)}</strong><br><span style="color:#64748b;font-size:12px;">${escapeHtml(s.hsgId)} · ${escapeHtml(s.schoolName)}</span></td>
              <td style="padding:8px 10px;border-top:1px solid #e2e8f0;text-align:center;">${s.completedDays} / ${s.effectiveWorkingDays}</td>
              <td style="padding:8px 10px;border-top:1px solid #e2e8f0;text-align:center;">${s.attendedFullDays}F / ${s.attendedHalfDays}H</td>
              <td style="padding:8px 10px;border-top:1px solid #e2e8f0;text-align:center;color:${s.missedCheckoutDates.length > 0 ? '#b91c1c' : '#334155'};font-weight:${s.missedCheckoutDates.length > 0 ? '700' : '400'};">${s.missedCheckoutDates.length}</td>
              <td style="padding:8px 10px;border-top:1px solid #e2e8f0;text-align:center;font-weight:700;">${s.compliancePct}%</td>
              <td style="padding:8px 10px;border-top:1px solid #e2e8f0;color:${badgeColor};font-weight:700;">${escapeHtml(s.performanceTier)}</td>
            </tr>`;
          })
          .join('');

  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:20px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:720px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="background:#0b2545;color:#ffffff;padding:18px 22px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#cbd5e1;">Hindustan Scouts &amp; Guides — Telangana State HQ</div>
      <h1 style="margin:4px 0 0;font-size:18px;font-weight:700;">Weekly Attendance &amp; Staff Performance Summary</h1>
      <div style="margin-top:4px;font-size:12px;color:#e2e8f0;">Window: ${escapeHtml(report.weekStartIst)} to ${escapeHtml(report.weekEndIst)} · Generated ${escapeHtml(report.generatedAtIst)}</div>
    </div>

    <div style="padding:18px 22px;">
      <table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 16px;">
        <tr>
          <td style="width:25%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Attending Properly</div>
            <div style="font-size:20px;font-weight:700;color:#15803d;margin-top:2px;">${report.properlyAttendingCount}/${report.totalApprovedStaff}</div>
          </td>
          <td style="width:25%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Missed Check-Outs</div>
            <div style="font-size:20px;font-weight:700;color:${report.totalMissedCheckouts > 0 ? '#b91c1c' : '#0b2545'};margin-top:2px;">${report.totalMissedCheckouts}</div>
          </td>
          <td style="width:25%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Avg Compliance</div>
            <div style="font-size:20px;font-weight:700;color:#0b2545;margin-top:2px;">${report.averageCompliancePct}%</div>
          </td>
          <td style="width:25%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Need Attention</div>
            <div style="font-size:20px;font-weight:700;color:#b45309;margin-top:2px;">${report.needsAttentionCount}</div>
          </td>
        </tr>
      </table>

      <h2 style="margin:18px 0 8px;font-size:14px;color:#0b2545;border-bottom:1px solid #e2e8f0;padding-bottom:6px;">Missed Check-Outs &amp; Pending DOC Closures</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #e2e8f0;">
        <thead>
          <tr style="background:#f8fafc;text-align:left;color:#475569;font-size:11px;text-transform:uppercase;">
            <th style="padding:8px 10px;">Staff</th>
            <th style="padding:8px 10px;">Campus</th>
            <th style="padding:8px 10px;">Date</th>
            <th style="padding:8px 10px;">Check-In</th>
            <th style="padding:8px 10px;">Status</th>
          </tr>
        </thead>
        <tbody>${missedRowsHtml}</tbody>
      </table>

      <h2 style="margin:20px 0 8px;font-size:14px;color:#0b2545;border-bottom:1px solid #e2e8f0;padding-bottom:6px;">All Active Staff Weekly Performance</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #e2e8f0;">
        <thead>
          <tr style="background:#f8fafc;text-align:left;color:#475569;font-size:11px;text-transform:uppercase;">
            <th style="padding:8px 10px;">Staff &amp; Campus</th>
            <th style="padding:8px 10px;text-align:center;">Worked</th>
            <th style="padding:8px 10px;text-align:center;">Full/Half</th>
            <th style="padding:8px 10px;text-align:center;">Missed Out</th>
            <th style="padding:8px 10px;text-align:center;">Score</th>
            <th style="padding:8px 10px;">Standing</th>
          </tr>
        </thead>
        <tbody>${staffRowsHtml}</tbody>
      </table>

      <p style="margin:16px 0 0;font-size:12px;color:#64748b;">
        Open the HSG Telangana State HQ Admin Portal to review pending DOC closures, leave requests, and telemetry rollups.
      </p>
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

export function renderWeeklyStaffEmail(
  staff: WeeklyStaffMetric,
  window: { weekStartIst: string; weekEndIst: string; generatedAtIst: string },
  aiSummary: StaffWeeklyAiSummary
): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `[HSG Telangana] Your Weekly Attendance Summary (${window.weekStartIst} – ${window.weekEndIst}) · ${staff.compliancePct}%`;
  const engineLabel =
    aiSummary.engine === 'gemini-2.5-flash'
      ? 'AI Performance Coach (Gemini)'
      : 'HSG Telangana Coaching Coach';

  const text = [
    `HINDUSTAN SCOUTS & GUIDES — TELANGANA`,
    `Weekly Attendance & Performance Summary for ${staff.fullName} (${staff.hsgId})`,
    `Designation: ${staff.designation} | Campus: ${staff.schoolName}`,
    `Period: ${window.weekStartIst} to ${window.weekEndIst} IST`,
    '',
    `${aiSummary.headline}`,
    '',
    aiSummary.summaryText,
    '',
    'YOUR WEEK AT A GLANCE:',
    `  • Completed Duty Days: ${staff.completedDays} / ${staff.effectiveWorkingDays} working days`,
    `  • Full Day / Half Day: ${staff.attendedFullDays} Full Day, ${staff.attendedHalfDays} Half Day`,
    `  • Missed Check-Outs: ${staff.missedCheckoutDates.length}${staff.missedCheckoutDates.length > 0 ? ` (${staff.missedCheckoutDates.join(', ')})` : ''}`,
    `  • Approved Leaves: ${staff.approvedLeaveDays}`,
    `  • Weekly Compliance Score: ${staff.compliancePct}%`,
    `  • Active Attendance Streak: ${staff.currentStreak} day(s)`,
    '',
    `NEXT WEEK FOCUS: ${aiSummary.actionTip}`,
    '',
    `Prepared by ${engineLabel} · Generated ${window.generatedAtIst}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:20px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="background:#0b2545;color:#ffffff;padding:18px 22px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#cbd5e1;">Hindustan Scouts &amp; Guides — Telangana</div>
      <h1 style="margin:4px 0 0;font-size:17px;font-weight:700;">Weekly Performance &amp; Encouragement Report</h1>
      <div style="margin-top:4px;font-size:12px;color:#e2e8f0;">${escapeHtml(staff.fullName)} · ${escapeHtml(staff.hsgId)} · ${escapeHtml(staff.designation)}</div>
    </div>

    <div style="padding:18px 22px;">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #0b2545;border-radius:6px;padding:14px 16px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#475569;font-weight:600;">${escapeHtml(engineLabel)}</div>
        <h2 style="margin:4px 0 8px;font-size:15px;color:#0b2545;">${escapeHtml(aiSummary.headline)}</h2>
        <p style="margin:0;font-size:13.5px;line-height:1.55;color:#1e293b;white-space:pre-line;">${escapeHtml(aiSummary.summaryText)}</p>
      </div>

      <table style="width:100%;border-collapse:separate;border-spacing:6px;margin:16px -6px 12px;">
        <tr>
          <td style="width:33%;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Completed</div>
            <div style="font-size:18px;font-weight:700;color:#0b2545;margin-top:2px;">${staff.completedDays}/${staff.effectiveWorkingDays}</div>
          </td>
          <td style="width:33%;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Compliance</div>
            <div style="font-size:18px;font-weight:700;color:${staff.compliancePct >= 80 ? '#15803d' : '#b45309'};margin-top:2px;">${staff.compliancePct}%</div>
          </td>
          <td style="width:33%;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Missed Check-Out</div>
            <div style="font-size:18px;font-weight:700;color:${staff.missedCheckoutDates.length > 0 ? '#b91c1c' : '#15803d'};margin-top:2px;">${staff.missedCheckoutDates.length}</div>
          </td>
        </tr>
      </table>

      <div style="font-size:12.5px;color:#334155;border-top:1px solid #e2e8f0;padding-top:12px;">
        <strong>Next Week Action Focus:</strong> ${escapeHtml(aiSummary.actionTip)}
      </div>
      <div style="margin-top:10px;font-size:11.5px;color:#64748b;">
        Campus: ${escapeHtml(staff.schoolName)} · Period: ${escapeHtml(window.weekStartIst)} to ${escapeHtml(window.weekEndIst)} · Generated ${escapeHtml(window.generatedAtIst)}
      </div>
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

export function renderTestEmailPayload(params: {
  recipientEmail: string;
  triggeredBy: string;
  sentAtIst: string;
  backendUrl?: string;
}): { subject: string; text: string; html: string } {
  const subject = `[HSG Telangana Attendance] SMTP & Automated Email Verification Test`;
  const text = [
    'HINDUSTAN SCOUTS & GUIDES — TELANGANA STATE HEADQUARTERS',
    'Email Pipeline & Weekly Report Diagnostics Test',
    '',
    `Recipient: ${params.recipientEmail}`,
    `Triggered By: ${params.triggeredBy}`,
    `Timestamp (IST): ${params.sentAtIst}`,
    ...(params.backendUrl ? [`Backend Origin: ${params.backendUrl}`] : []),
    '',
    'This test confirms your HSG Telangana backend SMTP configuration is working properly for:',
    '  1. Immediate Security & Anti-Cheat Alerts',
    '  2. Nightly HQ Attendance Digest (20:00 IST)',
    '  3. Weekly Admin Summary Reports (missed check-outs & team compliance)',
    '  4. Weekly Individual Staff AI Motivational & Performance Summaries',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:20px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="background:#0b2545;color:#ffffff;padding:16px 20px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#cbd5e1;">Hindustan Scouts &amp; Guides — Telangana</div>
      <h1 style="margin:4px 0 0;font-size:17px;font-weight:700;">SMTP Email Pipeline Verification Passed</h1>
    </div>
    <div style="padding:18px 20px;font-size:13.5px;line-height:1.55;color:#1e293b;">
      <p style="margin:0 0 12px;">Your backend email transport is live and verified for <strong>${escapeHtml(params.recipientEmail)}</strong>.</p>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;background:#f8fafc;border:1px solid #e2e8f0;">
        <tr><td style="padding:7px 10px;color:#64748b;">Triggered By</td><td style="padding:7px 10px;font-weight:600;">${escapeHtml(params.triggeredBy)}</td></tr>
        <tr><td style="padding:7px 10px;border-top:1px solid #e2e8f0;color:#64748b;">Timestamp (IST)</td><td style="padding:7px 10px;border-top:1px solid #e2e8f0;font-weight:600;">${escapeHtml(params.sentAtIst)}</td></tr>
      </table>
      <p style="margin:14px 0 0;font-size:12.5px;color:#475569;">Enabled dispatches: Security Alerts, Nightly HQ Digest, Weekly Admin Missed-Check-Out Summary, and Weekly Individual Staff AI Motivational Summaries.</p>
    </div>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

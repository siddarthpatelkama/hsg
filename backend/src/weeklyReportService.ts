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
  performanceTier: 'Good' | 'Average' | 'Below Average';
  weeklyRank?: number;
  totalRankedStaff?: number;
  previousCompliancePct?: number | null;
  previousCompletedDays?: number | null;
  previousEffectiveWorkingDays?: number | null;
  previousMissedCheckouts?: number | null;
  complianceDeltaPct?: number | null;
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
  previousWeekStartIst?: string;
  previousWeekEndIst?: string;
  previousAverageCompliancePct?: number;
  averageComplianceDeltaPct?: number;
  previousProperlyAttendingCount?: number;
  previousTotalMissedCheckouts?: number;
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
      (effectiveWorkingDays === 0 || compliancePct > 70);

    const performanceTier: WeeklyStaffMetric['performanceTier'] =
      missedCheckoutDates.length > 0
        ? 'Below Average'
        : effectiveWorkingDays === 0 || compliancePct >= 85
          ? 'Good'
          : compliancePct > 70
            ? 'Average'
            : 'Below Average';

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

  // Assign individual weekly performance ranks (#1 = best) across approved staff
  const rankedOrder = [...staffMetrics].sort((a, b) => {
    const aHasMissed = a.missedCheckoutDates.length > 0 ? 1 : 0;
    const bHasMissed = b.missedCheckoutDates.length > 0 ? 1 : 0;
    if (aHasMissed !== bHasMissed) {
      return aHasMissed - bHasMissed;
    }
    if (b.compliancePct !== a.compliancePct) {
      return b.compliancePct - a.compliancePct;
    }
    if (b.completedDays !== a.completedDays) {
      return b.completedDays - a.completedDays;
    }
    if (b.currentStreak !== a.currentStreak) {
      return b.currentStreak - a.currentStreak;
    }
    return a.fullName.localeCompare(b.fullName);
  });
  const rankMap = new Map<string, number>();
  rankedOrder.forEach((m, idx) => {
    rankMap.set(m.employeeId, idx + 1);
  });
  for (const m of staffMetrics) {
    m.weeklyRank = rankMap.get(m.employeeId) ?? 1;
    m.totalRankedStaff = staffMetrics.length;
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

export function attachWeekOverWeekComparison(
  current: WeeklyAttendanceReport,
  previous: WeeklyAttendanceReport
): WeeklyAttendanceReport {
  const prevByEmp = new Map<string, WeeklyStaffMetric>();
  for (const row of previous.staffMetrics) {
    prevByEmp.set(row.employeeId, row);
  }

  const enrichedStaff = current.staffMetrics.map((curr) => {
    const prev = prevByEmp.get(curr.employeeId);
    const prevPct = prev ? prev.compliancePct : null;
    const deltaPct =
      prevPct === null
        ? null
        : Math.round((curr.compliancePct - prevPct) * 10) / 10;
    return {
      ...curr,
      previousCompliancePct: prevPct,
      previousCompletedDays: prev ? prev.completedDays : null,
      previousEffectiveWorkingDays: prev ? prev.effectiveWorkingDays : null,
      previousMissedCheckouts: prev ? prev.missedCheckoutDates.length : null,
      complianceDeltaPct: deltaPct,
    };
  });

  const avgDelta =
    Math.round((current.averageCompliancePct - previous.averageCompliancePct) * 10) /
    10;

  return {
    ...current,
    previousWeekStartIst: previous.weekStartIst,
    previousWeekEndIst: previous.weekEndIst,
    previousAverageCompliancePct: previous.averageCompliancePct,
    averageComplianceDeltaPct: avgDelta,
    previousProperlyAttendingCount: previous.properlyAttendingCount,
    previousTotalMissedCheckouts: previous.totalMissedCheckouts,
    staffMetrics: enrichedStaff,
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
  const hasPrev =
    staff.previousCompliancePct !== undefined && staff.previousCompliancePct !== null;
  const deltaStr =
    staff.complianceDeltaPct !== undefined && staff.complianceDeltaPct !== null
      ? staff.complianceDeltaPct > 0
        ? ` (up +${staff.complianceDeltaPct}% from last week's ${staff.previousCompliancePct}%)`
        : staff.complianceDeltaPct < 0
          ? ` (last week was ${staff.previousCompliancePct}%)`
          : ` (same as last week's ${staff.previousCompliancePct}%)`
      : '';
  const rankSentence =
    typeof staff.weeklyRank === 'number' &&
    typeof staff.totalRankedStaff === 'number' &&
    staff.totalRankedStaff > 0
      ? ` Your weekly rank is ${staff.weeklyRank} out of ${staff.totalRankedStaff}.`
      : '';

  if (staff.missedCheckoutDates.length > 0) {
    return {
      engine: 'coaching_template',
      headline: `Please Remember to Check Out Before Leaving`,
      summaryText:
        `Hello ${firstName}, thank you for your work at ${staff.schoolName} from ${weekStartIst} to ${weekEndIst}. You finished ${staff.completedDays} full day(s)${hasPrev ? deltaStr : ''}. Check-Out was missed on ${staff.missedCheckoutDates.length} day(s): ${staff.missedCheckoutDates.join(', ')}.${rankSentence}\n\n` +
        `Closing Check-Out helps State HQ count your day properly. If you left quickly for field work, please tap "Request DOC" in the app so HQ can close it for you.`,
      actionTip: `Please take your Check-Out selfie or tap "Request DOC" before leaving school next week.`,
    };
  }

  if (staff.performanceTier === 'Good') {
    return {
      engine: 'coaching_template',
      headline: `Great Job This Week — Keep It Up`,
      summaryText:
        `Hello ${firstName}, great job at ${staff.schoolName} from ${weekStartIst} to ${weekEndIst}. You scored ${staff.compliancePct}% (${staff.attendedFullDays} Full Day, ${staff.attendedHalfDays} Half Day out of ${staff.effectiveWorkingDays} working days)${hasPrev ? deltaStr : ''} with zero missed Check-Outs and a ${staff.currentStreak}-day streak.${rankSentence}\n\n` +
        `Thank you for coming on time every day and helping our Scouts & Guides students learn and grow.`,
      actionTip: `Keep following this same simple Check-In and Check-Out habit next week at ${staff.schoolName}.`,
    };
  }

  if (staff.performanceTier === 'Average') {
    return {
      engine: 'coaching_template',
      headline: `Good Effort This Week — Almost at 85%`,
      summaryText:
        `Hello ${firstName}, thank you for your work at ${staff.schoolName} from ${weekStartIst} to ${weekEndIst}. You finished ${staff.completedDays} out of ${staff.effectiveWorkingDays} working days (${staff.compliancePct}% score)${hasPrev ? deltaStr : ''} with clean Check-Ins and Check-Outs.${rankSentence}\n\n` +
        `Just one extra working day next week will take you to 85%+. If you need a planned day off, applying for Leave inside the app keeps your weekly record clear.`,
      actionTip: `Aim for one more full day next week and apply inside the app before taking leave.`,
    };
  }

  return {
    engine: 'coaching_template',
    headline: `We Are With You — Let Us Build Next Week`,
    summaryText:
      `Hello ${firstName}, thank you for being part of Hindustan Scouts & Guides Telangana at ${staff.schoolName}. From ${weekStartIst} to ${weekEndIst}, your attendance was ${staff.completedDays} out of ${staff.effectiveWorkingDays} working days (${staff.compliancePct}% score)${hasPrev ? deltaStr : ''}.${rankSentence}\n\n` +
      `We know travel, school work, or poor signal can make Check-In tough. If there is no internet at school, you can still use Check-In and Check-Out offline in the app, or apply for Leave whenever you need to.`,
    actionTip: `Start Monday fresh with an on-time Check-In and Check-Out at ${staff.schoolName}.`,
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
    'You are a kind HSG Telangana coordinator writing a personal weekly performance email for one staff member.',
    'STRICT RULES:',
    '- Use VERY SIMPLE, everyday English (easy short sentences, Class 6 level). Avoid big or fancy words.',
    '- Only mention this one employee and their own numbers from the JSON below. NEVER mention any other person, colleague name, or colleague score.',
    '- If weeklyRank and totalRankedStaff are present in JSON, naturally include the sentence: "Your weekly rank is <weeklyRank> out of <totalRankedStaff>."',
    '- Tone: friendly, warm, and encouraging. NEVER scold or complain — even when attendance is below average (70% or under), kindly appreciate their role and encourage them for next week.',
    '- FORBIDDEN WORDS: NEVER include the words "Gemini", "AI", "Mentor Note", "Exemplary", or "Exemplary Consistency" anywhere in your output.',
    '- Score categories: 85%+ = Good, 71%-84% = Average, 70% and below = Below Average.',
    '- If previousWeekCompliancePct and weekOverWeekDeltaPct exist in JSON, briefly mention whether they improved compared to last week.',
    '- Write strictly plain JSON with keys: "headline" (max 8 simple words), "summaryText" (2 short simple paragraphs totaling 55-105 words), "actionTip" (1 simple helpful sentence for next week). Do not use markdown code fences.',
    'Verified Metrics JSON:',
    JSON.stringify({
      fullName: params.staff.fullName,
      hsgId: params.staff.hsgId,
      designation: params.staff.designation,
      schoolName: params.staff.schoolName,
      performanceTier: params.staff.performanceTier,
      weeklyRank: params.staff.weeklyRank ?? null,
      totalRankedStaff: params.staff.totalRankedStaff ?? null,
      weekStartIst: params.weekStartIst,
      weekEndIst: params.weekEndIst,
      effectiveWorkingDays: params.staff.effectiveWorkingDays,
      attendedFullDays: params.staff.attendedFullDays,
      attendedHalfDays: params.staff.attendedHalfDays,
      approvedLeaveDays: params.staff.approvedLeaveDays,
      missedCheckouts: params.staff.missedCheckoutDates,
      absentDates: params.staff.absentDates,
      compliancePct: params.staff.compliancePct,
      previousWeekCompliancePct: params.staff.previousCompliancePct ?? null,
      weekOverWeekDeltaPct: params.staff.complianceDeltaPct ?? null,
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
            maxOutputTokens: 900,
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
        const scrubDisallowedWords = (s: string) =>
          s
            .replace(/\bExemplary Consistency\b/gi, 'Strong Week')
            .replace(/\bExemplary\b/gi, 'Good')
            .replace(/\bAI Mentor Note\s*(\(Gemini\))?\b/gi, 'Weekly Note')
            .replace(/\bMentor Note\b/gi, 'Note')
            .replace(/\bGemini\b/gi, 'HSG')
            .trim();
        pool.markSuccess(slot.apiKey);
        return {
          engine: 'gemini-2.5-flash',
          headline: scrubDisallowedWords(parsed.headline).slice(0, 120),
          summaryText: scrubDisallowedWords(parsed.summaryText).slice(0, 1500),
          actionTip:
            typeof parsed.actionTip === 'string' && parsed.actionTip.trim().length > 0
              ? scrubDisallowedWords(parsed.actionTip).slice(0, 300)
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

function formatDeltaLabel(delta: number | null | undefined): string {
  if (delta === null || delta === undefined || Number.isNaN(delta)) {
    return 'First week baseline';
  }
  if (delta > 0) return `+${delta}% vs last wk`;
  if (delta < 0) return `${delta}% vs last wk`;
  return 'Same as last wk (0%)';
}

export function renderWeeklyAdminEmail(report: WeeklyAttendanceReport): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `[HSG Telangana Weekly HQ Report] ${report.weekStartIst} to ${report.weekEndIst} — ${report.totalMissedCheckouts} Missed Check-Outs | ${report.properlyAttendingCount}/${report.totalApprovedStaff} Proper`;

  const hasPrevReport = typeof report.previousAverageCompliancePct === 'number';
  const teamDeltaText = hasPrevReport
    ? ` (Last week: ${report.previousAverageCompliancePct}%, Change: ${
        (report.averageComplianceDeltaPct ?? 0) > 0 ? '+' : ''
      }${report.averageComplianceDeltaPct ?? 0}%)`
    : '';

  const missedLines =
    report.missedCheckoutEntries.length === 0
      ? ['  • None — all staff check-ins have verified Check-Outs or approved DOC closure.']
      : report.missedCheckoutEntries.map(
          (m) =>
            `  • ${m.fullName} (${m.hsgId}, ${m.designation}) | ${m.schoolName} | ${m.dateIst} Check-In: ${m.checkinAtIst} | DOC: ${m.docClosureStatus}`
        );

  const staffLines = report.staffMetrics.map((s) => {
    const prevPart =
      typeof s.previousCompliancePct === 'number'
        ? ` | Prev Wk: ${s.previousCompliancePct}% (${formatDeltaLabel(s.complianceDeltaPct)})`
        : '';
    const rankPart =
      typeof s.weeklyRank === 'number' && typeof s.totalRankedStaff === 'number'
        ? ` · Rank #${s.weeklyRank}/${s.totalRankedStaff}`
        : '';
    return `  • ${s.fullName} (${s.hsgId}${rankPart}) — Now: ${s.compliancePct}% (${s.completedDays}/${s.effectiveWorkingDays} days; ${s.attendedFullDays}F/${s.attendedHalfDays}H, Missed Out ${s.missedCheckoutDates.length}, Leave ${s.approvedLeaveDays}, Streak ${s.currentStreak}d)${prevPart} [${s.performanceTier}]`;
  });

  const text = [
    'HINDUSTAN SCOUTS & GUIDES — TELANGANA STATE HEADQUARTERS',
    `Weekly Attendance & Week-over-Week Comparison (${report.weekStartIst} to ${report.weekEndIst} IST)`,
    ...(report.previousWeekStartIst && report.previousWeekEndIst
      ? [`Compared Against Previous Week: ${report.previousWeekStartIst} to ${report.previousWeekEndIst} IST`]
      : []),
    `Generated: ${report.generatedAtIst}`,
    '',
    'EXECUTIVE SUMMARY:',
    `  • Active Approved Staff: ${report.totalApprovedStaff}`,
    `  • Attending Properly (>70% & 0 missed check-outs): ${report.properlyAttendingCount} / ${report.totalApprovedStaff}${
      typeof report.previousProperlyAttendingCount === 'number'
        ? ` (Last week: ${report.previousProperlyAttendingCount}/${report.totalApprovedStaff})`
        : ''
    }`,
    `  • Average Weekly Compliance: ${report.averageCompliancePct}%${teamDeltaText}`,
    `  • Unclosed / Missed Check-Outs: ${report.totalMissedCheckouts}${
      typeof report.previousTotalMissedCheckouts === 'number'
        ? ` (Last week: ${report.previousTotalMissedCheckouts})`
        : ''
    }`,
    `  • Completed Full / Half Days: ${report.totalCompletedFullDays} Full Day, ${report.totalCompletedHalfDays} Half Day`,
    '',
    'WHO MISSED CHECK-OUT THIS WEEK:',
    ...missedLines,
    '',
    'STAFF PERFORMANCE (PREVIOUS WEEK VS CURRENT WEEK):',
    ...(staffLines.length > 0 ? staffLines : ['  • No approved active staff found.']),
    '',
    'Open the HSG Telangana State HQ Admin Portal to review pending DOC closures, leave requests, and telemetry rollups.',
  ].join('\n');

  const missedCardsHtml =
    report.missedCheckoutEntries.length === 0
      ? `<tr><td style="padding:12px 14px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;color:#065f46;font-size:13px;font-weight:600;">Zero missed check-outs during this weekly window.</td></tr>`
      : report.missedCheckoutEntries
          .map((m) => {
            const docStatusText =
              m.docClosureStatus === 'pending'
                ? 'DOC Pending HQ'
                : 'No Check-Out / No DOC';
            const docBg = m.docClosureStatus === 'pending' ? '#fef3c7' : '#fee2e2';
            const docColor = m.docClosureStatus === 'pending' ? '#92400e' : '#991b1b';
            return `
            <tr>
              <td style="padding:0 0 8px 0;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;border:1px solid #e2e8f0;border-left:4px solid #d97706;border-radius:8px;">
                  <tr>
                    <td style="padding:10px 12px;vertical-align:top;">
                      <div style="font-size:13.5px;font-weight:700;color:#0f172a;word-break:break-word;">${escapeHtml(m.fullName)}</div>
                      <div style="margin-top:2px;font-size:11.5px;color:#475569;word-break:break-word;">${escapeHtml(m.hsgId)} · ${escapeHtml(m.designation)}</div>
                      <div style="margin-top:3px;font-size:11.5px;color:#0f766e;font-weight:600;word-break:break-word;">${escapeHtml(m.schoolName)}</div>
                      <div style="margin-top:6px;font-size:11.5px;color:#334155;">
                        <strong>${escapeHtml(m.dateIst)}</strong> · In: ${escapeHtml(m.checkinAtIst)} (${escapeHtml(m.attendanceType)})
                      </div>
                      <div style="margin-top:6px;">
                        <span style="display:inline-block;padding:3px 8px;border-radius:999px;background-color:${docBg};color:${docColor};font-size:11px;font-weight:700;">${escapeHtml(docStatusText)}</span>
                      </div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>`;
          })
          .join('');

  const staffCardsHtml =
    report.staffMetrics.length === 0
      ? `<tr><td style="padding:12px 14px;border:1px solid #e2e8f0;border-radius:8px;color:#64748b;font-size:13px;">No approved staff records found.</td></tr>`
      : report.staffMetrics
          .map((s) => {
            const tierStyles =
              s.performanceTier === 'Good'
                ? { border: '#0f766e', bg: '#ecfdf5', text: '#065f46' }
                : s.performanceTier === 'Average'
                  ? { border: '#1d4ed8', bg: '#eff6ff', text: '#1e40af' }
                  : { border: '#d97706', bg: '#fffbeb', text: '#92400e' };

            const hasPrev = typeof s.previousCompliancePct === 'number';
            const deltaVal = s.complianceDeltaPct ?? 0;
            const deltaColor =
              !hasPrev
                ? '#64748b'
                : deltaVal > 0
                  ? '#047857'
                  : deltaVal < 0
                    ? '#b45309'
                    : '#475569';
            const comparisonHtml = hasPrev
              ? `Last Wk: <strong>${s.previousCompliancePct}%</strong> &rarr; Now: <strong>${s.compliancePct}%</strong> <span style="color:${deltaColor};font-weight:700;">(${deltaVal > 0 ? `+${deltaVal}` : deltaVal}%)</span>`
              : `This Wk: <strong>${s.compliancePct}%</strong> <span style="color:#64748b;">(No prior week logs)</span>`;

            return `
            <tr>
              <td style="padding:0 0 8px 0;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#ffffff;border:1px solid #e2e8f0;border-left:4px solid ${tierStyles.border};border-radius:8px;">
                  <tr>
                    <td width="64%" style="padding:10px 10px 10px 12px;vertical-align:top;">
                      <div style="font-size:13.5px;font-weight:700;color:#0f172a;word-break:break-word;">${escapeHtml(s.fullName)}</div>
                      <div style="margin-top:2px;font-size:11px;color:#475569;word-break:break-word;">${escapeHtml(s.hsgId)} · ${escapeHtml(s.schoolName)}${typeof s.weeklyRank === 'number' && typeof s.totalRankedStaff === 'number' ? ` · Rank #${s.weeklyRank}/${s.totalRankedStaff}` : ''}</div>
                      <div style="margin-top:5px;font-size:11.5px;color:#1e293b;">${comparisonHtml}</div>
                    </td>
                    <td width="36%" style="padding:10px 12px 10px 6px;vertical-align:top;text-align:right;">
                      <div style="font-size:16px;font-weight:800;color:#0f172a;line-height:1.1;">${s.compliancePct}%</div>
                      <div style="margin-top:3px;font-size:11px;color:#475569;">${s.completedDays}/${s.effectiveWorkingDays}d · ${s.attendedFullDays}F/${s.attendedHalfDays}H</div>
                      ${
                        s.missedCheckoutDates.length > 0
                          ? `<div style="margin-top:2px;font-size:11px;color:#b91c1c;font-weight:700;">Missed Out: ${s.missedCheckoutDates.length}</div>`
                          : ''
                      }
                      <div style="margin-top:5px;">
                        <span style="display:inline-block;padding:2px 7px;border-radius:999px;background-color:${tierStyles.bg};color:${tierStyles.text};font-size:10.5px;font-weight:700;">${escapeHtml(s.performanceTier)}</span>
                      </div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>`;
          })
          .join('');

  const avgDeltaVal = report.averageComplianceDeltaPct ?? 0;
  const avgSubText = hasPrevReport
    ? `Prev Wk: ${report.previousAverageCompliancePct}% (${avgDeltaVal > 0 ? `+${avgDeltaVal}` : avgDeltaVal}%)`
    : 'Current 7-day average';
  const properSubText =
    typeof report.previousProperlyAttendingCount === 'number'
      ? `Prev Wk: ${report.previousProperlyAttendingCount}/${report.totalApprovedStaff}`
      : '>70% & 0 missed out';
  const missedSubText =
    typeof report.previousTotalMissedCheckouts === 'number'
      ? `Prev Wk: ${report.previousTotalMissedCheckouts}`
      : 'Open Check-Ins';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:12px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:620px;width:100%;margin:0 auto;background-color:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="height:5px;background-color:#d97706;font-size:0;line-height:0;">&nbsp;</td>
    </tr>
    <tr>
      <td style="background-color:#0f766e;color:#ffffff;padding:16px 18px;">
        <div style="font-size:10.5px;letter-spacing:0.08em;text-transform:uppercase;color:#ccfbf1;font-weight:700;">Hindustan Scouts &amp; Guides — Telangana State HQ</div>
        <h1 style="margin:4px 0 0;font-size:18px;line-height:1.25;font-weight:800;color:#ffffff;">Weekly Attendance &amp; Comparison Report</h1>
        <div style="margin-top:6px;font-size:12px;color:#ecfdf5;line-height:1.4;">
          This Week: <strong>${escapeHtml(report.weekStartIst)}</strong> to <strong>${escapeHtml(report.weekEndIst)}</strong>
          ${
            report.previousWeekStartIst && report.previousWeekEndIst
              ? `<br />Compared vs Last Week: ${escapeHtml(report.previousWeekStartIst)} to ${escapeHtml(report.previousWeekEndIst)}`
              : ''
          }
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 14px 18px;background-color:#f8fafc;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:6px;margin:0 -6px 10px;">
          <tr>
            <td width="50%" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;vertical-align:top;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Attending Properly</div>
              <div style="font-size:20px;font-weight:800;color:#047857;margin-top:2px;">${report.properlyAttendingCount}/${report.totalApprovedStaff}</div>
              <div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(properSubText)}</div>
            </td>
            <td width="50%" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;vertical-align:top;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Missed Check-Outs</div>
              <div style="font-size:20px;font-weight:800;color:${report.totalMissedCheckouts > 0 ? '#b91c1c' : '#0f766e'};margin-top:2px;">${report.totalMissedCheckouts}</div>
              <div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(missedSubText)}</div>
            </td>
          </tr>
          <tr>
            <td width="50%" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;vertical-align:top;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Avg Compliance</div>
              <div style="font-size:20px;font-weight:800;color:#0f172a;margin-top:2px;">${report.averageCompliancePct}%</div>
              <div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(avgSubText)}</div>
            </td>
            <td width="50%" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;vertical-align:top;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Need Attention</div>
              <div style="font-size:20px;font-weight:800;color:#b45309;margin-top:2px;">${report.needsAttentionCount}</div>
              <div style="font-size:11px;color:#475569;margin-top:2px;">Full ${report.totalCompletedFullDays} · Half ${report.totalCompletedHalfDays}</div>
            </td>
          </tr>
        </table>

        <div style="margin:12px 0 8px;font-size:13.5px;font-weight:800;color:#0f172a;">Missed Check-Outs &amp; Pending DOC Closures</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
          ${missedCardsHtml}
        </table>

        <div style="margin:16px 0 8px;font-size:13.5px;font-weight:800;color:#0f172a;">Staff Performance (Last Week vs Current Week)</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
          ${staffCardsHtml}
        </table>

        <div style="margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;line-height:1.45;">
          Generated ${escapeHtml(report.generatedAtIst)} · Review DOC requests and leave applications inside the HSG Telangana State HQ Portal.
        </div>
      </td>
    </tr>
  </table>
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
  const subject = `Your Weekly Performance (${window.weekStartIst} – ${window.weekEndIst}) · HSG Telangana`;

  const palette =
    staff.performanceTier === 'Good'
      ? {
          topBar: '#d97706',
          headerBg: '#0f766e',
          headerSub: '#ccfbf1',
          cardBg: '#ecfdf5',
          cardBorder: '#0f766e',
          badgeBg: '#d1fae5',
          badgeText: '#065f46',
          badgeLabel: 'Good Standing',
        }
      : staff.performanceTier === 'Average'
        ? {
            topBar: '#d97706',
            headerBg: '#1e40af',
            headerSub: '#dbeafe',
            cardBg: '#eff6ff',
            cardBorder: '#1d4ed8',
            badgeBg: '#dbeafe',
            badgeText: '#1e3a8a',
            badgeLabel: 'Average',
          }
        : {
            topBar: '#0f766e',
            headerBg: '#b45309',
            headerSub: '#fef3c7',
            cardBg: '#fffbeb',
            cardBorder: '#d97706',
            badgeBg: '#fef3c7',
            badgeText: '#92400e',
            badgeLabel: 'Below Average',
          };

  const hasRank =
    typeof staff.weeklyRank === 'number' &&
    typeof staff.totalRankedStaff === 'number' &&
    staff.totalRankedStaff > 0;
  const rankDisplayText = hasRank
    ? `Your weekly rank is ${staff.weeklyRank} out of ${staff.totalRankedStaff}.`
    : 'Your individual weekly report.';

  const hasPrev = typeof staff.previousCompliancePct === 'number';
  const prevSummaryLine = hasPrev
    ? `  • Last Week vs This Week: ${staff.previousCompliancePct}% last week -> ${staff.compliancePct}% this week (${
        (staff.complianceDeltaPct ?? 0) > 0 ? '+' : ''
      }${staff.complianceDeltaPct ?? 0}%)`
    : `  • This Week Score: ${staff.compliancePct}%`;

  const text = [
    `HINDUSTAN SCOUTS & GUIDES — TELANGANA`,
    `Your Weekly Performance (${staff.fullName} · ${staff.hsgId})`,
    `Role: ${staff.designation} | School: ${staff.schoolName}`,
    `Week: ${window.weekStartIst} to ${window.weekEndIst} IST`,
    ...(hasRank ? [rankDisplayText] : []),
    '',
    `${aiSummary.headline}`,
    '',
    aiSummary.summaryText,
    '',
    'YOUR WEEK SUMMARY:',
    `  • Completed Days: ${staff.completedDays} / ${staff.effectiveWorkingDays} working days`,
    `  • Full Day / Half Day: ${staff.attendedFullDays} Full Day, ${staff.attendedHalfDays} Half Day`,
    `  • Missed Check-Outs: ${staff.missedCheckoutDates.length}${staff.missedCheckoutDates.length > 0 ? ` (${staff.missedCheckoutDates.join(', ')})` : ''}`,
    `  • Approved Leaves: ${staff.approvedLeaveDays}`,
    `  • Weekly Score: ${staff.compliancePct}% (${staff.performanceTier})`,
    ...(hasRank ? [`  • Weekly Rank: ${staff.weeklyRank} out of ${staff.totalRankedStaff}`] : []),
    prevSummaryLine,
    `  • Active Streak: ${staff.currentStreak} day(s)`,
    '',
    `NEXT WEEK TIP: ${aiSummary.actionTip}`,
    '',
    `Hindustan Scouts & Guides — Telangana · Generated ${window.generatedAtIst}`,
  ].join('\n');

  const deltaVal = staff.complianceDeltaPct ?? 0;
  const wowBlockHtml = hasPrev
    ? `<div style="margin-top:8px;padding:8px 12px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;color:#334155;">
         Last Week: <strong>${staff.previousCompliancePct}%</strong> &nbsp;&rarr;&nbsp; This Week: <strong>${staff.compliancePct}%</strong>
         <span style="margin-left:6px;font-weight:700;color:${deltaVal >= 0 ? '#047857' : '#b45309'};">(${deltaVal > 0 ? `+${deltaVal}` : deltaVal}%)</span>
       </div>`
    : '';

  const rankBannerHtml = hasRank
    ? `<div style="margin-top:10px;padding:9px 12px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;font-weight:700;color:#0f172a;text-align:center;">
         Your weekly rank is <span style="color:#0f766e;">${staff.weeklyRank}</span> out of <span>${staff.totalRankedStaff}</span>
       </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:12px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;width:100%;margin:0 auto;background-color:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="height:5px;background-color:${palette.topBar};font-size:0;line-height:0;">&nbsp;</td>
    </tr>
    <tr>
      <td style="background-color:${palette.headerBg};color:#ffffff;padding:16px 18px;">
        <div style="font-size:10.5px;letter-spacing:0.08em;text-transform:uppercase;color:${palette.headerSub};font-weight:700;">Hindustan Scouts &amp; Guides — Telangana</div>
        <h1 style="margin:4px 0 0;font-size:18px;line-height:1.25;font-weight:800;color:#ffffff;">Weekly Performance</h1>
        <div style="margin-top:5px;font-size:12px;color:#ffffff;opacity:0.95;">${escapeHtml(staff.fullName)} · ${escapeHtml(staff.hsgId)} · ${escapeHtml(staff.designation)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 16px 18px;background-color:#ffffff;">
        <div style="background-color:${palette.cardBg};border:1px solid #e2e8f0;border-left:4px solid ${palette.cardBorder};border-radius:8px;padding:13px 15px;">
          <div style="margin-bottom:6px;">
            <span style="display:inline-block;padding:2px 8px;border-radius:999px;background-color:${palette.badgeBg};color:${palette.badgeText};font-size:10.5px;font-weight:700;text-transform:uppercase;">${escapeHtml(palette.badgeLabel)}</span>
          </div>
          <h2 style="margin:4px 0 8px;font-size:15px;color:#0f172a;line-height:1.3;">${escapeHtml(aiSummary.headline)}</h2>
          <p style="margin:0;font-size:13.5px;line-height:1.6;color:#1e293b;white-space:pre-line;">${escapeHtml(aiSummary.summaryText)}</p>
        </div>

        ${rankBannerHtml}

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:6px;margin:12px -6px 0;">
          <tr>
            <td width="50%" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Completed</div>
              <div style="font-size:18px;font-weight:800;color:#0f172a;margin-top:2px;">${staff.completedDays}/${staff.effectiveWorkingDays}</div>
            </td>
            <td width="50%" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Score</div>
              <div style="font-size:18px;font-weight:800;color:${staff.compliancePct >= 85 ? '#047857' : staff.compliancePct > 70 ? '#1d4ed8' : '#b45309'};margin-top:2px;">${staff.compliancePct}%</div>
            </td>
          </tr>
          <tr>
            <td width="50%" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Missed Check-Out</div>
              <div style="font-size:18px;font-weight:800;color:${staff.missedCheckoutDates.length > 0 ? '#b91c1c' : '#047857'};margin-top:2px;">${staff.missedCheckoutDates.length}</div>
            </td>
            <td width="50%" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
              <div style="font-size:10.5px;color:#64748b;text-transform:uppercase;font-weight:700;">Active Streak</div>
              <div style="font-size:18px;font-weight:800;color:#0f766e;margin-top:2px;">${staff.currentStreak}d</div>
            </td>
          </tr>
        </table>

        ${wowBlockHtml}

        <div style="margin-top:12px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:12.5px;color:#1e293b;line-height:1.5;">
          <strong>Next Week Tip:</strong> ${escapeHtml(aiSummary.actionTip)}
        </div>
        <div style="margin-top:8px;font-size:11.5px;color:#64748b;line-height:1.4;">
          Campus: ${escapeHtml(staff.schoolName)} · Week: ${escapeHtml(window.weekStartIst)} to ${escapeHtml(window.weekEndIst)} · ${escapeHtml(window.generatedAtIst)}
        </div>
      </td>
    </tr>
  </table>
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

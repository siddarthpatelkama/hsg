import React, { useMemo, useState } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  MapPin,
  RotateCcw,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CalendarInspectMode,
  Employee,
  Holiday,
  LeaveRequest,
  School,
  WorkingDayOverride,
  WorkingDaysMode,
} from '../../types/domain';
import {
  getImportantDaysForMonth,
  getMonthlyCalendarTheme,
} from '../../services/calendarThemes';
import {
  buildAllStaffCalendarDayMap,
  buildMonthCalendarDays,
  computeEmployeeFailProofStreak,
  formatIstDateTime,
  getIstDateString,
  getTodayHolidayLockStatus,
  type CalendarDayCellModel,
} from '../../services/monthlyReport';
import { CalendarThemeArtwork } from './CalendarThemeArtwork';
import { StatusBadge } from './StatusBadge';

export interface AttendanceCalendarProps {
  employee: Employee | null;
  employees?: Employee[];
  inspectMode?: CalendarInspectMode;
  onInspectModeChange?: (mode: CalendarInspectMode) => void;
  onSelectEmployeeId?: (employeeId: string) => void;
  inspectorSelectId?: string;
  records: AttendanceRecord[];
  schools: School[];
  holidays: Holiday[];
  workingDayOverrides: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  workingDaysMode?: WorkingDaysMode;
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
  canManageCalendar?: boolean;
  onDeclareHoliday?: (input: {
    holiday_date: string;
    name: string;
  }) => Promise<void>;
  onDeclareHolidayRange?: (input: {
    start_date: string;
    end_date?: string;
    name: string;
  }) => Promise<unknown>;
  onSeedAnnualHolidays?: (year: number) => Promise<unknown>;
  onRemoveHoliday?: (id: string) => Promise<void>;
  onDeclareWorkingDay?: (input: {
    override_date: string;
    reason: string;
  }) => Promise<void>;
  onRemoveWorkingOverride?: (id: string) => Promise<void>;
  onRequestDocClosure?: (record: AttendanceRecord) => void;
  onClose?: () => void;
}

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function shiftMonth(monthStr: string, deltaMonths: number): string {
  const [yStr, mStr] = monthStr.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const AttendanceCalendar: React.FC<AttendanceCalendarProps> = ({
  employee,
  employees,
  inspectMode: controlledInspectMode,
  onInspectModeChange,
  onSelectEmployeeId,
  inspectorSelectId = 'calendar-employee-select',
  records,
  schools,
  holidays,
  workingDayOverrides,
  leaveRequests = [],
  workingDaysMode = 'mon_sat',
  selectedMonth: controlledMonth,
  onMonthChange,
  canManageCalendar = false,
  onDeclareHoliday,
  onDeclareHolidayRange,
  onSeedAnnualHolidays,
  onRemoveHoliday,
  onDeclareWorkingDay,
  onRemoveWorkingOverride,
  onRequestDocClosure,
  onClose,
}) => {
  const todayIst = getIstDateString();
  const [internalMonth, setInternalMonth] = useState<string>(
    todayIst.slice(0, 7)
  );
  const activeMonth = controlledMonth ?? internalMonth;
  const setActiveMonth = onMonthChange ?? setInternalMonth;

  const [internalInspectMode, setInternalInspectMode] =
    useState<CalendarInspectMode>('single');
  const effectiveInspectMode: CalendarInspectMode =
    controlledInspectMode ?? internalInspectMode;
  const setInspectMode = (mode: CalendarInspectMode) => {
    if (onInspectModeChange) {
      onInspectModeChange(mode);
    } else {
      setInternalInspectMode(mode);
    }
  };

  const [selectedIsoDate, setSelectedIsoDate] = useState<string>(todayIst);
  const [holidayNameInput, setHolidayNameInput] = useState<string>('');
  const [holidayEndDateInput, setHolidayEndDateInput] = useState<string>('');
  const [workingReasonInput, setWorkingReasonInput] = useState<string>('');
  const [busyAction, setBusyAction] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [yearNum, monthNum] = useMemo(() => {
    const [yStr, mStr] = activeMonth.split('-');
    return [Number(yStr) || new Date().getFullYear(), Number(mStr) || 1];
  }, [activeMonth]);

  const monthTheme = useMemo(
    () => getMonthlyCalendarTheme(monthNum),
    [monthNum]
  );

  const monthImportantDays = useMemo(
    () => getImportantDaysForMonth(monthNum),
    [monthNum]
  );

  const approvedEmployees = useMemo(
    () =>
      (employees ?? []).filter((emp) => emp.approval_status === 'approved'),
    [employees]
  );

  const hasMultiStaffInspector = Boolean(
    canManageCalendar && employees && employees.length > 0
  );

  const employeeRecords = useMemo(() => {
    if (effectiveInspectMode !== 'single') return [];
    return employee
      ? records.filter((r) => r.employee_id === employee.id)
      : records;
  }, [effectiveInspectMode, employee, records]);

  const employeeLeaves = useMemo(() => {
    if (effectiveInspectMode !== 'single' || !employee) return [];
    return leaveRequests.filter(
      (lr) => lr.employee_id === employee.id && lr.status === 'approved'
    );
  }, [effectiveInspectMode, employee, leaveRequests]);

  const cells = useMemo(
    () =>
      buildMonthCalendarDays({
        year: yearNum,
        month1To12: monthNum,
        records: employeeRecords,
        holidays,
        workingDayOverrides,
        leaveRequests: employeeLeaves,
        workingDaysMode,
        todayIso: todayIst,
      }),
    [
      yearNum,
      monthNum,
      employeeRecords,
      holidays,
      workingDayOverrides,
      employeeLeaves,
      workingDaysMode,
      todayIst,
    ]
  );

  const allStaffDayMap = useMemo(() => {
    if (effectiveInspectMode !== 'all') return {};
    return buildAllStaffCalendarDayMap({
      year: yearNum,
      month1To12: monthNum,
      employees: employees ?? [],
      records,
      holidays,
      workingDayOverrides,
      leaveRequests,
      workingDaysMode,
      todayIso: todayIst,
    });
  }, [
    effectiveInspectMode,
    yearNum,
    monthNum,
    employees,
    records,
    holidays,
    workingDayOverrides,
    leaveRequests,
    workingDaysMode,
    todayIst,
  ]);

  const singleEmployeeStreak = useMemo(() => {
    if (effectiveInspectMode !== 'single' || !employee) return null;
    return computeEmployeeFailProofStreak({
      employee,
      records,
      holidays,
      workingDayOverrides,
      leaveRequests,
      workingDaysMode,
      todayIso: todayIst,
    });
  }, [
    effectiveInspectMode,
    employee,
    records,
    holidays,
    workingDayOverrides,
    leaveRequests,
    workingDaysMode,
    todayIst,
  ]);

  const schoolsById = useMemo(
    () => Object.fromEntries(schools.map((s) => [s.id, s])),
    [schools]
  );

  const selectedCell: CalendarDayCellModel | null = useMemo(() => {
    const match = cells.find((c) => c.isoDate === selectedIsoDate);
    if (match) return match;
    const todayCell = cells.find((c) => c.isoDate === todayIst);
    return todayCell ?? cells[0] ?? null;
  }, [cells, selectedIsoDate, todayIst]);

  const leadingEmptySlots = cells[0]?.dayOfWeek ?? 0;

  const monthHeading = useMemo(() => {
    const dt = new Date(Date.UTC(yearNum, monthNum - 1, 1));
    return new Intl.DateTimeFormat('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  }, [yearNum, monthNum]);

  const todayLockStatus = useMemo(
    () => getTodayHolidayLockStatus(todayIst, holidays, workingDayOverrides),
    [todayIst, holidays, workingDayOverrides]
  );

  const handleDeclareHolidayForDate = async (dateIso: string, name: string) => {
    if (!onDeclareHoliday && !onDeclareHolidayRange) return;
    const clean = name.trim() || 'State HQ Holiday';
    const endIso =
      holidayEndDateInput && holidayEndDateInput > dateIso
        ? holidayEndDateInput
        : '';
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      if (endIso && onDeclareHolidayRange) {
        await onDeclareHolidayRange({
          start_date: dateIso,
          end_date: endIso,
          name: clean,
        });
        setActionSuccess(
          `Declared ${dateIso} to ${endIso} as Holiday (${clean}).`
        );
      } else if (onDeclareHoliday) {
        await onDeclareHoliday({ holiday_date: dateIso, name: clean });
        setActionSuccess(`Declared ${dateIso} as Holiday (${clean}).`);
      }
      setHolidayNameInput('');
      setHolidayEndDateInput('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to declare holiday.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleSeedAnnualHolidaysClick = async () => {
    if (!onSeedAnnualHolidays || busyAction) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await onSeedAnnualHolidays(yearNum);
      setActionSuccess(
        `Seeded Telangana & National fixed holidays for ${yearNum}.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to seed annual holidays.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeclareWorkingForDate = async (
    dateIso: string,
    reason: string
  ) => {
    if (!onDeclareWorkingDay) return;
    const clean = reason.trim() || 'State HQ Declared Working Day';
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await onDeclareWorkingDay({ override_date: dateIso, reason: clean });
      setWorkingReasonInput('');
      setActionSuccess(`Set ${dateIso} as Working Day (${clean}).`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to declare working day.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetDayToDefault = async (cell: CalendarDayCellModel) => {
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      if (cell.holiday && onRemoveHoliday) {
        await onRemoveHoliday(cell.holiday.id);
      }
      if (cell.workingOverride && onRemoveWorkingOverride) {
        await onRemoveWorkingOverride(cell.workingOverride.id);
      }
      setActionSuccess(
        `Reset ${cell.isoDate} to default ${workingDaysMode === 'mon_fri' ? 'Mon–Fri' : 'Mon–Sat'} schedule.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to reset date override.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  type VisualTileState =
    | CalendarDayCellModel['status']
    | 'all_present'
    | 'all_partial'
    | 'all_absent'
    | 'schedule_working'
    | 'schedule_override';

  const getVisualStateForCell = (
    cell: CalendarDayCellModel
  ): VisualTileState => {
    if (effectiveInspectMode === 'none') {
      if (cell.status === 'holiday' || cell.status === 'sunday') {
        return cell.status;
      }
      return cell.workingOverride ? 'schedule_override' : 'schedule_working';
    }
    if (effectiveInspectMode === 'all') {
      const teamDay = allStaffDayMap[cell.isoDate];
      return teamDay ? teamDay.teamStatus : cell.status;
    }
    return cell.status;
  };

  const tileClassesForState = (
    state: VisualTileState,
    isSelected: boolean
  ): string => {
    const ring = isSelected ? 'ring-2 ring-[#0B2545] ring-offset-1' : '';
    switch (state) {
      case 'present_full':
      case 'all_present':
        // Darker rich green for Full Day / 100% present team days
        return `border-[#15803D] bg-[#BBF7D0]/90 text-[#14532D] hover:bg-[#86EFAC]/85 ${ring}`;
      case 'present_half':
      case 'all_partial':
        // Distinct lighter soft green for Half Day / partial team attendance
        return `border-emerald-300 bg-emerald-50 text-[#059669] hover:bg-emerald-100/75 ${ring}`;
      case 'pending_checkout':
        // Warm amber for Check-In without Check-Out (not yet Full Day)
        return `border-amber-400 bg-amber-50 text-[#B45309] hover:bg-amber-100/80 ${ring}`;
      case 'on_leave':
        // Calm slate-blue for Approved Leave / Official Duty Exception
        return `border-sky-300 bg-sky-50 text-[#1D4ED8] hover:bg-sky-100/80 ${ring}`;
      case 'absent':
      case 'all_absent':
        return `border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100/70 ${ring}`;
      case 'holiday':
      case 'sunday':
        return `border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200/70 ${ring}`;
      case 'schedule_override':
        return `border-sky-300 bg-sky-50 text-[#0B2545] hover:bg-sky-100/75 ${ring}`;
      case 'schedule_working':
      default:
        return `border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F8FAFC] ${ring}`;
    }
  };

  const summaryStats = useMemo(() => {
    let full = 0;
    let half = 0;
    let pendingCheckout = 0;
    let onLeave = 0;
    let absent = 0;
    let holidaysCount = 0;
    let overridesCount = 0;
    let workingScheduledCount = 0;

    cells.forEach((c) => {
      if (c.workingOverride) overridesCount += 1;
      if (c.status === 'holiday' || c.status === 'sunday') {
        holidaysCount += 1;
        return;
      }
      workingScheduledCount += 1;

      if (effectiveInspectMode === 'all') {
        const team = allStaffDayMap[c.isoDate];
        if (!team || team.teamStatus === 'upcoming') return;
        const pCount =
          team.presentFullEmployees.length + team.presentHalfEmployees.length;
        if (team.pendingCheckoutEmployees.length > 0 && pCount === 0) {
          pendingCheckout += 1;
        } else if (pCount > 0) {
          full += 1;
        } else if (team.onLeaveEmployees.length > 0) {
          onLeave += 1;
        } else {
          absent += 1;
        }
      } else if (effectiveInspectMode === 'single') {
        if (c.status === 'present_full') full += 1;
        else if (c.status === 'present_half') half += 1;
        else if (c.status === 'pending_checkout') pendingCheckout += 1;
        else if (c.status === 'on_leave') onLeave += 1;
        else if (c.status === 'absent') absent += 1;
      }
    });

    return {
      present: full + half,
      full,
      half,
      pendingCheckout,
      onLeave,
      absent,
      holidaysCount,
      overridesCount,
      workingScheduledCount,
    };
  }, [cells, effectiveInspectMode, allStaffDayMap]);

  const contextLabel =
    effectiveInspectMode === 'all'
      ? `All Approved Staff (${approvedEmployees.length})`
      : effectiveInspectMode === 'none'
        ? 'Master Holidays & Working-Day Schedule Only'
        : employee
          ? employee.full_name
          : 'Staff Schedule';

  const inspectorDropdownValue =
    effectiveInspectMode === 'all'
      ? '__all__'
      : effectiveInspectMode === 'none'
        ? '__none__'
        : employee?.id ?? approvedEmployees[0]?.id ?? '';

  return (
    <section
      data-testid="attendance-calendar-panel"
      style={{ borderTop: `3px solid ${monthTheme.accentBarColor}` }}
      className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm"
    >
      {/* Top Banner with Corner Theme Artwork & Bold Red Close Button */}
      <div className="relative flex items-start justify-between gap-2.5 border-b border-[#E2E8F0] px-3.5 pb-3.5 pt-3.5 sm:px-5 sm:pt-4">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0B2545] sm:h-10 sm:w-10">
            <CalendarDays className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold leading-snug text-[#0B2545] sm:text-base">
                Attendance &amp; Holiday Calendar — {contextLabel}
              </h3>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              {monthHeading} ·{' '}
              {effectiveInspectMode === 'none'
                ? `Working Days: ${summaryStats.workingScheduledCount} · Overrides: ${summaryStats.overridesCount} · Holidays/Sundays: ${summaryStats.holidaysCount}`
                : effectiveInspectMode === 'all'
                  ? `Active Team Days: ${summaryStats.present}${summaryStats.pendingCheckout > 0 ? ` · Pending Out Only: ${summaryStats.pendingCheckout}` : ''} · Full-Absent Days: ${summaryStats.absent} · Holidays/Sundays: ${summaryStats.holidaysCount}`
                  : `Full: ${summaryStats.full} · Half: ${summaryStats.half}${summaryStats.pendingCheckout > 0 ? ` · Pending Check-Out: ${summaryStats.pendingCheckout}` : ''} · Absent: ${summaryStats.absent} · Holidays/Sundays: ${summaryStats.holidaysCount}`}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span
                data-testid="calendar-month-theme-badge"
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${monthTheme.badgeClass}`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                {monthTheme.title}
              </span>

              {singleEmployeeStreak && (
                <span
                  data-testid="calendar-streak-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#14532D]"
                  title="Retroactive holidays automatically bridge this streak without breaking"
                >
                  <Flame className="h-2.5 w-2.5 text-[#15803D]" />
                  Streak: {singleEmployeeStreak.currentStreak}d (Best:{' '}
                  {singleEmployeeStreak.bestStreak}d)
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Crisp corner artwork & Highlighted Red Top-Right Close Button */}
        <div className="flex shrink-0 items-start gap-2.5">
          <div
            className={`hidden rounded-xl border border-[#E2E8F0] px-2 py-1 sm:block ${monthTheme.cornerBgClass}`}
          >
            <CalendarThemeArtwork theme={monthTheme} />
          </div>
          {onClose && (
            <button
              type="button"
              data-testid="calendar-close-btn"
              onClick={onClose}
              aria-label="Close Calendar"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-700 bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-red-500 sm:px-3"
            >
              <X className="h-4 w-4 shrink-0" />
              Close
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3.5 p-3.5 sm:space-y-4 sm:p-5">
        {/* Inspector Employee Controls (All / None / Individual + Admin Quick Toggle) */}
        {hasMultiStaffInspector && (
          <div
            data-testid="calendar-inspector-controls"
            className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#0B2545]">
                <Users className="h-3.5 w-3.5" />
                Inspect Employee:
              </span>

              <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5">
                <button
                  type="button"
                  data-testid="calendar-inspect-all-btn"
                  onClick={() => setInspectMode('all')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveInspectMode === 'all'
                      ? 'bg-[#0B2545] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  data-testid="calendar-inspect-none-btn"
                  onClick={() => setInspectMode('none')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveInspectMode === 'none'
                      ? 'bg-[#0B2545] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  None
                </button>
              </div>
            </div>

            <select
              id={inspectorSelectId}
              aria-label="Inspect Employee Calendar View"
              value={inspectorDropdownValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__all__') {
                  setInspectMode('all');
                } else if (val === '__none__') {
                  setInspectMode('none');
                } else {
                  setInspectMode('single');
                  onSelectEmployeeId?.(val);
                }
              }}
              className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] sm:max-w-xs"
            >
              <option value="__all__">
                All Staff ({approvedEmployees.length} Active)
              </option>
              <option value="__none__">
                None (Holidays &amp; Working Days Only)
              </option>
              {employees?.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({emp.hsg_id})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Month Stepper + Today Button + Compact Summary Stat Pills */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start">
            <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => {
                  const next = shiftMonth(activeMonth, -1);
                  setActiveMonth(next);
                  setSelectedIsoDate(`${next}-01`);
                }}
                className="rounded-md p-1.5 text-slate-600 hover:bg-white hover:text-[#0B2545]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="month"
                aria-label="Calendar month"
                value={activeMonth}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setActiveMonth(e.target.value);
                  setSelectedIsoDate(`${e.target.value}-01`);
                }}
                className="bg-transparent px-1.5 text-xs font-semibold text-[#0B2545] focus:outline-none sm:px-2"
              />
              <button
                type="button"
                aria-label="Next month"
                onClick={() => {
                  const next = shiftMonth(activeMonth, 1);
                  setActiveMonth(next);
                  setSelectedIsoDate(`${next}-01`);
                }}
                className="rounded-md p-1.5 text-slate-600 hover:bg-white hover:text-[#0B2545]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              data-testid="calendar-today-btn"
              onClick={() => {
                setActiveMonth(todayIst.slice(0, 7));
                setSelectedIsoDate(todayIst);
              }}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC]"
            >
              Today
            </button>

            {canManageCalendar && onDeclareWorkingDay && (
              <button
                type="button"
                data-testid="declare-today-working-btn"
                disabled={busyAction}
                onClick={() =>
                  void handleDeclareWorkingForDate(
                    todayIst,
                    'State HQ Declared Working Day'
                  )
                }
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 sm:w-auto ${
                  todayLockStatus.isWorkingOverride
                    ? 'border border-emerald-300 bg-emerald-50 text-[#15803D]'
                    : 'bg-[#0B2545] text-white hover:bg-[#133560]'
                }`}
              >
                <CalendarCheck className="h-3.5 w-3.5" />
                {todayLockStatus.isWorkingOverride
                  ? 'Today Is Working Day'
                  : 'Declare Today Working Day'}
              </button>
            )}
          </div>

          {/* Symmetric Summary Stat Grid on Mobile / Flex Pills on Desktop */}
          <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            {effectiveInspectMode === 'none' ? (
              <>
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs">
                  <CalendarCheck className="h-3.5 w-3.5 text-[#0B2545]" />
                  <span className="font-bold tabular-nums text-[#0B2545]">
                    {summaryStats.workingScheduledCount}
                  </span>
                  <span className="text-slate-500">Working Days</span>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs">
                  <span className="font-bold tabular-nums text-[#0B2545]">
                    {summaryStats.overridesCount}
                  </span>
                  <span className="text-slate-600">Overrides</span>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs">
                  <CalendarX2 className="h-3.5 w-3.5 text-slate-600" />
                  <span className="font-bold tabular-nums text-slate-800">
                    {summaryStats.holidaysCount}
                  </span>
                  <span className="text-slate-600">Holidays</span>
                </div>
              </>
            ) : (
              <>
                <div
                  data-testid="calendar-summary-present"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                  <span className="font-bold tabular-nums text-[#14532D]">
                    {summaryStats.present}
                  </span>
                  <span className="text-slate-600">Present</span>
                </div>
                {summaryStats.pendingCheckout > 0 && (
                  <div
                    data-testid="calendar-summary-pending-checkout"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs"
                  >
                    <Clock className="h-3.5 w-3.5 text-[#B45309]" />
                    <span className="font-bold tabular-nums text-[#92400E]">
                      {summaryStats.pendingCheckout}
                    </span>
                    <span className="text-[#92400E]">Pending Out</span>
                  </div>
                )}
                {summaryStats.onLeave > 0 && (
                  <div
                    data-testid="calendar-summary-on-leave"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-bold tabular-nums text-[#1D4ED8]">
                      {summaryStats.onLeave}
                    </span>
                    <span className="text-[#1D4ED8]">On Leave</span>
                  </div>
                )}
                <div
                  data-testid="calendar-summary-absent"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-xs"
                >
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                  <span className="font-bold tabular-nums text-rose-800">
                    {summaryStats.absent}
                  </span>
                  <span className="text-slate-600">Absent</span>
                </div>
                <div
                  data-testid="calendar-summary-holidays"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs"
                >
                  <CalendarDays className="h-3.5 w-3.5 text-slate-600" />
                  <span className="font-bold tabular-nums text-slate-800">
                    {summaryStats.holidaysCount}
                  </span>
                  <span className="text-slate-600">Holidays</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Distinct Color Legend */}
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-slate-600">
          {effectiveInspectMode === 'none' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-[#E2E8F0] bg-white" />
                Scheduled Working Day
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-sky-300 bg-sky-100" />
                Working-Day Override
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-slate-300 bg-slate-200" />
                Holiday / Sunday (Blank)
              </span>
            </>
          ) : effectiveInspectMode === 'all' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-[#15803D] bg-[#BBF7D0]" />
                All Staff Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-50" />
                Partial Attendance
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-rose-400 bg-rose-100" />
                All Absent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-slate-300 bg-slate-200" />
                Holiday / Sunday (Blank)
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-[#15803D] bg-[#BBF7D0]" />
                Present · Full Day (Darker Green)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-50" />
                Present · Half Day (Lighter Green)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-amber-400 bg-amber-50" />
                Pending Check-Out
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-sky-300 bg-sky-50" />
                On Leave (Streak Protected)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-rose-400 bg-rose-100" />
                Absent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-slate-300 bg-slate-200" />
                Holiday / Sunday (Blank)
              </span>
            </>
          )}
        </div>

        {actionError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {actionError}
          </div>
        )}
        {actionSuccess && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D]"
          >
            {actionSuccess}
          </div>
        )}

        {/* 7-Column Calendar Grid */}
        <div>
          <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wider text-slate-500 sm:gap-1.5 sm:text-[11px]">
            {WEEKDAY_HEADERS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: leadingEmptySlots }).map((_, idx) => (
              <div
                key={`empty-${idx}`}
                className="h-12 rounded-lg border border-transparent sm:h-14"
              />
            ))}

            {cells.map((cell) => {
              const isSelected = selectedCell?.isoDate === cell.isoDate;
              const isToday = cell.isoDate === todayIst;
              const visualState = getVisualStateForCell(cell);
              const isGrayHoliday =
                visualState === 'holiday' || visualState === 'sunday';
              const teamDay =
                effectiveInspectMode === 'all'
                  ? allStaffDayMap[cell.isoDate]
                  : undefined;

              return (
                <button
                  key={cell.isoDate}
                  type="button"
                  data-testid={`cal-day-${cell.isoDate}`}
                  data-status={visualState}
                  title={
                    visualState === 'pending_checkout'
                      ? 'Pending Check-Out (Check-In recorded without Check-Out)'
                      : undefined
                  }
                  onClick={() => setSelectedIsoDate(cell.isoDate)}
                  className={`flex h-12 flex-col items-center justify-center rounded-lg border px-0.5 text-[11px] font-bold transition sm:h-14 sm:text-xs ${tileClassesForState(
                    visualState,
                    isSelected
                  )}`}
                >
                  <span className="tabular-nums leading-tight">
                    {cell.dayNumber}
                    {isToday ? '·' : ''}
                  </span>

                  {/* Holidays & Sundays remain strictly gray & blank of status text */}
                  {!isGrayHoliday && visualState === 'present_full' && (
                    <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-bold uppercase leading-none tracking-tight sm:text-[9px] sm:tracking-wide">
                      Full
                    </span>
                  )}
                  {!isGrayHoliday && visualState === 'present_half' && (
                    <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-semibold uppercase leading-none tracking-tight sm:text-[9px] sm:tracking-wide">
                      Half
                    </span>
                  )}
                  {!isGrayHoliday && visualState === 'pending_checkout' && (
                    <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-bold uppercase leading-none tracking-tight sm:text-[9px]">
                      {cell.record?.doc_closure_status === 'pending'
                        ? 'DOC Req'
                        : 'Pending'}
                    </span>
                  )}
                  {!isGrayHoliday && visualState === 'on_leave' && (
                    <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-bold uppercase leading-none tracking-tight sm:text-[9px] sm:tracking-wide">
                      Leave
                    </span>
                  )}
                  {!isGrayHoliday && visualState === 'absent' && (
                    <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-semibold uppercase leading-none tracking-tight sm:text-[9px] sm:tracking-wide">
                      Absent
                    </span>
                  )}
                  {!isGrayHoliday &&
                    effectiveInspectMode === 'all' &&
                    teamDay &&
                    visualState !== 'upcoming' && (
                      <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-bold tabular-nums leading-none sm:text-[9px]">
                        {teamDay.presentFullEmployees.length +
                          teamDay.presentHalfEmployees.length}
                        /{teamDay.totalApproved}
                      </span>
                    )}
                  {!isGrayHoliday &&
                    effectiveInspectMode === 'none' &&
                    visualState === 'schedule_override' && (
                      <span className="mt-0.5 max-w-full truncate px-0.5 text-[8px] font-bold uppercase leading-none tracking-tight sm:text-[9px] sm:tracking-wide">
                        Work
                      </span>
                    )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Date Detailed Inspector & All Admin Schedule Buttons */}
        {selectedCell && (
          <div
            data-testid="calendar-day-detail"
            className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-bold text-[#0B2545]">
                  {selectedCell.isoDate} ·{' '}
                  {WEEKDAY_HEADERS[selectedCell.dayOfWeek]}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {effectiveInspectMode === 'single' &&
                    selectedCell.status === 'present_full' && (
                      <>
                        <StatusBadge variant="success">
                          Present · Full Day
                        </StatusBadge>
                        {selectedCell.record?.doc_closure_status ===
                          'approved' && (
                          <StatusBadge variant="info">DOC Approved</StatusBadge>
                        )}
                      </>
                    )}
                  {effectiveInspectMode === 'single' &&
                    selectedCell.status === 'present_half' && (
                      <>
                        <StatusBadge variant="success">
                          Present · Half Day
                        </StatusBadge>
                        {selectedCell.record?.doc_closure_status ===
                          'approved' && (
                          <StatusBadge variant="info">DOC Approved</StatusBadge>
                        )}
                      </>
                    )}
                  {effectiveInspectMode === 'single' &&
                    selectedCell.status === 'pending_checkout' && (
                      <>
                        <StatusBadge variant="warning">
                          Pending Check-Out
                        </StatusBadge>
                        {selectedCell.record?.doc_closure_status ===
                          'pending' && (
                          <StatusBadge variant="warning">
                            Request DOC Pending
                          </StatusBadge>
                        )}
                        {selectedCell.record?.doc_closure_status ===
                          'rejected' && (
                          <StatusBadge variant="danger">
                            DOC Rejected
                          </StatusBadge>
                        )}
                      </>
                    )}
                  {effectiveInspectMode === 'single' &&
                    selectedCell.status === 'on_leave' && (
                      <StatusBadge variant="info">
                        Approved Leave · Exempt
                      </StatusBadge>
                    )}
                  {effectiveInspectMode === 'single' &&
                    selectedCell.status === 'absent' && (
                      <StatusBadge variant="danger">Absent</StatusBadge>
                    )}
                  {(selectedCell.status === 'holiday' ||
                    selectedCell.holiday) && (
                    <StatusBadge variant="neutral">
                      Holiday
                      {selectedCell.holiday
                        ? ` · ${selectedCell.holiday.name}`
                        : ''}
                    </StatusBadge>
                  )}
                  {selectedCell.status === 'sunday' && (
                    <StatusBadge variant="neutral">Sunday Holiday</StatusBadge>
                  )}
                  {selectedCell.workingOverride && (
                    <StatusBadge variant="info">
                      Override: {selectedCell.workingOverride.reason}
                    </StatusBadge>
                  )}
                  {!selectedCell.holiday &&
                    selectedCell.status !== 'sunday' &&
                    (effectiveInspectMode === 'none' ||
                      selectedCell.status === 'upcoming') && (
                      <StatusBadge variant="info">
                        Scheduled Working Day
                      </StatusBadge>
                    )}
                </div>
              </div>
            </div>

            {effectiveInspectMode === 'all' &&
            allStaffDayMap[selectedCell.isoDate] &&
            selectedCell.status !== 'holiday' &&
            selectedCell.status !== 'sunday' &&
            selectedCell.isoDate <= todayIst ? (
              <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-[#E2E8F0] bg-white p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <span className="text-[11px] font-bold text-[#14532D]">
                    Full Day (
                    {allStaffDayMap[selectedCell.isoDate].presentFullEmployees.length}
                    )
                  </span>
                  <p className="mt-1 text-slate-700">
                    {allStaffDayMap[selectedCell.isoDate].presentFullEmployees
                      .length === 0
                      ? 'None'
                      : allStaffDayMap[selectedCell.isoDate].presentFullEmployees
                          .map((e) => e.full_name)
                          .join(', ')}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-bold text-[#059669]">
                    Half Day (
                    {allStaffDayMap[selectedCell.isoDate].presentHalfEmployees.length}
                    )
                  </span>
                  <p className="mt-1 text-slate-700">
                    {allStaffDayMap[selectedCell.isoDate].presentHalfEmployees
                      .length === 0
                      ? 'None'
                      : allStaffDayMap[selectedCell.isoDate].presentHalfEmployees
                          .map((e) => e.full_name)
                          .join(', ')}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-bold text-[#B45309]">
                    Pending Out (
                    {allStaffDayMap[selectedCell.isoDate].pendingCheckoutEmployees.length}
                    )
                  </span>
                  <p className="mt-1 text-slate-700">
                    {allStaffDayMap[selectedCell.isoDate].pendingCheckoutEmployees
                      .length === 0
                      ? 'None'
                      : allStaffDayMap[selectedCell.isoDate].pendingCheckoutEmployees
                          .map((e) => e.full_name)
                          .join(', ')}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-bold text-rose-700">
                    Absent (
                    {allStaffDayMap[selectedCell.isoDate].absentEmployees.length}
                    )
                  </span>
                  <p className="mt-1 text-slate-700">
                    {allStaffDayMap[selectedCell.isoDate].absentEmployees
                      .length === 0
                      ? 'None'
                      : allStaffDayMap[selectedCell.isoDate].absentEmployees
                          .map((e) => e.full_name)
                          .join(', ')}
                  </p>
                </div>
              </div>
            ) : effectiveInspectMode === 'single' &&
              selectedCell.record &&
              selectedCell.record.checkin_at ? (
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#E2E8F0] bg-white p-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <MapPin className="h-3 w-3" /> School / HQ
                    </span>
                    <p className="mt-0.5 font-semibold text-[#0F172A]">
                      {schoolsById[selectedCell.record.school_id]?.name ??
                        selectedCell.record.school_id}
                    </p>
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Clock className="h-3 w-3" /> Check-In (IST)
                    </span>
                    <p className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                      {formatIstDateTime(selectedCell.record.checkin_at)}
                    </p>
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Clock className="h-3 w-3" /> Check-Out (IST)
                    </span>
                    <p className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                      {selectedCell.record.checkout_at
                        ? formatIstDateTime(selectedCell.record.checkout_at)
                        : selectedCell.record.doc_closure_status === 'approved'
                          ? 'Closed via DOC Approval'
                          : 'Pending check-out'}
                    </p>
                  </div>
                </div>

                {selectedCell.status === 'pending_checkout' && (
                  <div
                    data-testid="calendar-pending-checkout-notice"
                    className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-[#92400E] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#92400E]">
                        Check-In recorded without Check-Out — not counted as Full Day until Check-Out or Admin DOC Approval.
                      </p>
                      {selectedCell.record.doc_closure_status === 'pending' && (
                        <p className="text-[11px] text-[#B45309]">
                          Request DOC submitted
                          {selectedCell.record.doc_request_reason
                            ? `: “${selectedCell.record.doc_request_reason}”`
                            : '.'}{' '}
                          Awaiting State HQ Admin approval.
                        </p>
                      )}
                      {selectedCell.record.doc_closure_status === 'rejected' && (
                        <p className="text-[11px] text-rose-700">
                          Previous DOC Request was not approved
                          {selectedCell.record.doc_review_notes
                            ? ` (${selectedCell.record.doc_review_notes})`
                            : ''}
                          . You may submit Check-Out on campus or request DOC again.
                        </p>
                      )}
                    </div>

                    {onRequestDocClosure &&
                      selectedCell.record.doc_closure_status !== 'pending' && (
                        <button
                          type="button"
                          data-testid="calendar-request-doc-btn"
                          onClick={() => onRequestDocClosure(selectedCell.record!)}
                          className="shrink-0 rounded-lg border border-[#0B2545] bg-[#0B2545] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#133560]"
                        >
                          {selectedCell.record.doc_closure_status === 'rejected'
                            ? 'Request DOC Again'
                            : 'Request DOC'}
                        </button>
                      )}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-600">
                {selectedCell.status === 'holiday' ||
                selectedCell.status === 'sunday'
                  ? 'Attendance check-in and check-out are closed on this holiday.'
                  : selectedCell.status === 'on_leave'
                    ? `Approved Leave (${selectedCell.leave?.leave_type?.replace('_', ' ') ?? 'leave'}${selectedCell.leave?.reason ? `: “${selectedCell.leave.reason}”` : ''}) — exempted from working denominator and streak preserved.`
                    : effectiveInspectMode === 'none'
                      ? 'Master schedule mode — select Declare Holiday or Set as Working Day below.'
                      : selectedCell.status === 'absent'
                        ? 'No attendance record submitted on this scheduled working day.'
                        : 'Upcoming working day.'}
              </p>
            )}

            {/* Admin Schedule Controls — All Action Buttons Always Visible */}
            {canManageCalendar && (
              <div className="mt-3 space-y-2.5 border-t border-[#E2E8F0] pt-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={holidayNameInput}
                    onChange={(e) => setHolidayNameInput(e.target.value)}
                    placeholder="Holiday name (e.g., Sankranti / Local Bandh)"
                    className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
                  />
                  {onDeclareHolidayRange && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500">
                        To:
                      </span>
                      <input
                        type="date"
                        aria-label="Holiday end date"
                        min={selectedCell.isoDate}
                        value={holidayEndDateInput}
                        onChange={(e) => setHolidayEndDateInput(e.target.value)}
                        className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
                      />
                    </div>
                  )}
                  {(onDeclareHoliday || onDeclareHolidayRange) && (
                    <button
                      type="button"
                      data-testid="cal-declare-holiday-btn"
                      disabled={busyAction}
                      onClick={() =>
                        void handleDeclareHolidayForDate(
                          selectedCell.isoDate,
                          holidayNameInput
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-100 disabled:opacity-60"
                    >
                      <CalendarX2 className="h-3.5 w-3.5" />
                      {holidayEndDateInput &&
                      holidayEndDateInput > selectedCell.isoDate
                        ? 'Declare Range'
                        : 'Declare Holiday'}
                    </button>
                  )}
                </div>

                {onSeedAnnualHolidays && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-[11px]">
                    <span className="text-slate-600">
                      One-click populate Republic Day, Independence Day, Gandhi Jayanti, May Day, Telangana Formation Day &amp; Christmas for{' '}
                      <strong className="text-[#0B2545]">{yearNum}</strong>:
                    </span>
                    <button
                      type="button"
                      data-testid="cal-seed-holidays-btn"
                      disabled={busyAction}
                      onClick={() => void handleSeedAnnualHolidaysClick()}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-semibold text-[#0B2545] hover:bg-slate-100 disabled:opacity-60"
                    >
                      <Sparkles className="h-3 w-3" />
                      Seed {yearNum} Fixed Holidays
                    </button>
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={workingReasonInput}
                    onChange={(e) => setWorkingReasonInput(e.target.value)}
                    placeholder="Working-day note (e.g., Special Scout Camp)"
                    className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
                  />
                  {onDeclareWorkingDay && (
                    <button
                      type="button"
                      data-testid="cal-set-working-btn"
                      disabled={busyAction}
                      onClick={() =>
                        void handleDeclareWorkingForDate(
                          selectedCell.isoDate,
                          workingReasonInput
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B2545] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60"
                    >
                      <CalendarCheck className="h-3.5 w-3.5" />
                      Set as Working Day
                    </button>
                  )}
                </div>

                {/* All schedule override removal / reset buttons always displayed */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="cal-remove-holiday-btn"
                    disabled={
                      busyAction || !selectedCell.holiday || !onRemoveHoliday
                    }
                    onClick={() => {
                      if (!selectedCell.holiday || !onRemoveHoliday) return;
                      void onRemoveHoliday(selectedCell.holiday.id);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove Holiday
                    {selectedCell.holiday
                      ? ` (${selectedCell.holiday.name})`
                      : ''}
                  </button>

                  <button
                    type="button"
                    data-testid="cal-clear-working-btn"
                    disabled={
                      busyAction ||
                      !selectedCell.workingOverride ||
                      !onRemoveWorkingOverride
                    }
                    onClick={() => {
                      if (
                        !selectedCell.workingOverride ||
                        !onRemoveWorkingOverride
                      )
                        return;
                      void onRemoveWorkingOverride(
                        selectedCell.workingOverride.id
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear Working Override
                  </button>

                  <button
                    type="button"
                    data-testid="cal-reset-default-btn"
                    disabled={
                      busyAction ||
                      (!selectedCell.holiday && !selectedCell.workingOverride)
                    }
                    onClick={() => void handleResetDayToDefault(selectedCell)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B2545] hover:bg-slate-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset to Default (None)
                  </button>
                </div>
              </div>
            )}

            {/* Month Key Observances (India & Scouts and Guides) */}
            {monthImportantDays.length > 0 && (
              <div className="mt-3 border-t border-[#E2E8F0] pt-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Important Days in {monthHeading.split(' ')[0]} (India &amp;
                  Scouts/Guides)
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {monthImportantDays.map((item) => (
                    <button
                      key={`${item.month}-${item.title}`}
                      type="button"
                      disabled={!canManageCalendar}
                      onClick={() => {
                        if (!canManageCalendar) return;
                        if (item.day) {
                          const targetIso = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(item.day).padStart(2, '0')}`;
                          setSelectedIsoDate(targetIso);
                        }
                        if (item.suggestedHolidayName) {
                          setHolidayNameInput(item.suggestedHolidayName);
                        }
                      }}
                      title={`${item.title} — ${item.startedInfo}`}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-left text-[11px] ${
                        item.category === 'Scouts & Guides'
                          ? 'border-emerald-200 bg-emerald-50/70 text-[#14532D]'
                          : 'border-slate-200 bg-white text-slate-700'
                      } ${canManageCalendar ? 'hover:border-[#0B2545]' : 'cursor-default'}`}
                    >
                      <span className="font-mono font-bold text-[#0B2545]">
                        {item.dateLabel}
                      </span>
                      <span className="font-semibold">{item.title}</span>
                      <span className="text-[10px] text-slate-500">
                        ({item.startedInfo})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {onClose && (
          <div className="sm:hidden">
            <button
              type="button"
              onClick={onClose}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-700 bg-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-red-700 active:scale-[0.99]"
            >
              <X className="h-4 w-4" />
              Close Calendar
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

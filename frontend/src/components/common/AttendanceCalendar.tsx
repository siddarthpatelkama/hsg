import React, { useMemo, useState } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AttendanceRecord,
  Employee,
  Holiday,
  School,
  WorkingDayOverride,
  WorkingDaysMode,
} from '../../types/domain';
import {
  buildMonthCalendarDays,
  formatIstDateTime,
  getIstDateString,
  getTodayHolidayLockStatus,
  type CalendarDayCellModel,
} from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export interface AttendanceCalendarProps {
  employee: Employee | null;
  records: AttendanceRecord[];
  schools: School[];
  holidays: Holiday[];
  workingDayOverrides: WorkingDayOverride[];
  workingDaysMode?: WorkingDaysMode;
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
  canManageCalendar?: boolean;
  onDeclareHoliday?: (input: {
    holiday_date: string;
    name: string;
  }) => Promise<void>;
  onRemoveHoliday?: (id: string) => Promise<void>;
  onDeclareWorkingDay?: (input: {
    override_date: string;
    reason: string;
  }) => Promise<void>;
  onRemoveWorkingOverride?: (id: string) => Promise<void>;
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
  records,
  schools,
  holidays,
  workingDayOverrides,
  workingDaysMode = 'mon_sat',
  selectedMonth: controlledMonth,
  onMonthChange,
  canManageCalendar = false,
  onDeclareHoliday,
  onRemoveHoliday,
  onDeclareWorkingDay,
  onRemoveWorkingOverride,
  onClose,
}) => {
  const todayIst = getIstDateString();
  const [internalMonth, setInternalMonth] = useState<string>(
    todayIst.slice(0, 7)
  );
  const activeMonth = controlledMonth ?? internalMonth;
  const setActiveMonth = onMonthChange ?? setInternalMonth;

  const [selectedIsoDate, setSelectedIsoDate] = useState<string>(todayIst);
  const [holidayNameInput, setHolidayNameInput] = useState<string>('');
  const [workingReasonInput, setWorkingReasonInput] = useState<string>('');
  const [busyAction, setBusyAction] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [yearNum, monthNum] = useMemo(() => {
    const [yStr, mStr] = activeMonth.split('-');
    return [Number(yStr) || new Date().getFullYear(), Number(mStr) || 1];
  }, [activeMonth]);

  const employeeRecords = useMemo(
    () =>
      employee
        ? records.filter((r) => r.employee_id === employee.id)
        : records,
    [employee, records]
  );

  const cells = useMemo(
    () =>
      buildMonthCalendarDays({
        year: yearNum,
        month1To12: monthNum,
        records: employeeRecords,
        holidays,
        workingDayOverrides,
        workingDaysMode,
        todayIso: todayIst,
      }),
    [
      yearNum,
      monthNum,
      employeeRecords,
      holidays,
      workingDayOverrides,
      workingDaysMode,
      todayIst,
    ]
  );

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
    if (!onDeclareHoliday) return;
    const clean = name.trim() || 'State HQ Holiday';
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await onDeclareHoliday({ holiday_date: dateIso, name: clean });
      setHolidayNameInput('');
      setActionSuccess(`Declared ${dateIso} as Holiday (${clean}).`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to declare holiday.'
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

  const tileClassesForStatus = (
    status: CalendarDayCellModel['status'],
    isSelected: boolean
  ): string => {
    const ring = isSelected ? 'ring-2 ring-[#0B2545] ring-offset-1' : '';
    switch (status) {
      case 'present_full':
      case 'present_half':
        return `border-emerald-300 bg-emerald-50 text-[#15803D] hover:bg-emerald-100/80 ${ring}`;
      case 'absent':
        return `border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100/70 ${ring}`;
      case 'holiday':
      case 'sunday':
        return `border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200/70 ${ring}`;
      default:
        return `border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F8FAFC] ${ring}`;
    }
  };

  const summaryCounts = useMemo(() => {
    let green = 0;
    let red = 0;
    let gray = 0;
    cells.forEach((c) => {
      if (c.status === 'present_full' || c.status === 'present_half') green += 1;
      else if (c.status === 'absent') red += 1;
      else if (c.status === 'holiday' || c.status === 'sunday') gray += 1;
    });
    return { green, red, gray };
  }, [cells]);

  return (
    <section
      data-testid="attendance-calendar-panel"
      className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
    >
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
        <div className="flex items-center gap-2.5">
          <CalendarDays className="h-5 w-5 text-[#0B2545]" />
          <div>
            <h3 className="text-sm font-bold text-[#0B2545] sm:text-base">
              Attendance &amp; Holiday Calendar
              {employee ? ` — ${employee.full_name}` : ''}
            </h3>
            <p className="text-[11px] text-slate-500">
              {monthHeading} · Green: {summaryCounts.green} · Absent:{' '}
              {summaryCounts.red} · Holidays/Sundays: {summaryCounts.gray}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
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
              className="bg-transparent px-2 text-xs font-semibold text-[#0B2545] focus:outline-none"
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

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Calendar"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-[#F8FAFC]"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          )}
        </div>
      </div>

      {/* Color Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-emerald-400 bg-emerald-100" />
          Present (Full Day / Half Day)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-rose-400 bg-rose-100" />
          Absent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-slate-300 bg-slate-200" />
          Holiday / Sunday (Blank)
        </span>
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
        <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500">
          {WEEKDAY_HEADERS.map((wd) => (
            <div key={wd} className="py-1">
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: leadingEmptySlots }).map((_, idx) => (
            <div
              key={`empty-${idx}`}
              className="h-12 rounded-lg border border-transparent sm:h-14"
            />
          ))}

          {cells.map((cell) => {
            const isSelected = selectedCell?.isoDate === cell.isoDate;
            const isToday = cell.isoDate === todayIst;
            const isGrayHoliday =
              cell.status === 'holiday' || cell.status === 'sunday';

            return (
              <button
                key={cell.isoDate}
                type="button"
                data-testid={`cal-day-${cell.isoDate}`}
                data-status={cell.status}
                onClick={() => setSelectedIsoDate(cell.isoDate)}
                className={`flex h-12 flex-col items-center justify-center rounded-lg border text-xs font-bold transition sm:h-14 ${tileClassesForStatus(
                  cell.status,
                  isSelected
                )}`}
              >
                <span className="tabular-nums">
                  {cell.dayNumber}
                  {isToday ? '·' : ''}
                </span>
                {/* Holidays & Sundays remain strictly gray & blank; attended/absent show clean compact indicator */}
                {!isGrayHoliday && cell.status === 'present_full' && (
                  <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide">
                    Full
                  </span>
                )}
                {!isGrayHoliday && cell.status === 'present_half' && (
                  <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide">
                    Half
                  </span>
                )}
                {!isGrayHoliday && cell.status === 'absent' && (
                  <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide">
                    Absent
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Date Detailed Inspector & Admin Schedule Controls */}
      {selectedCell && (
        <div
          data-testid="calendar-day-detail"
          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-mono text-xs font-bold text-[#0B2545]">
                {selectedCell.isoDate} ·{' '}
                {WEEKDAY_HEADERS[selectedCell.dayOfWeek]}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {selectedCell.status === 'present_full' && (
                  <StatusBadge variant="success">Present · Full Day</StatusBadge>
                )}
                {selectedCell.status === 'present_half' && (
                  <StatusBadge variant="success">Present · Half Day</StatusBadge>
                )}
                {selectedCell.status === 'absent' && (
                  <StatusBadge variant="danger">Absent</StatusBadge>
                )}
                {selectedCell.status === 'holiday' && (
                  <StatusBadge variant="neutral">
                    Holiday
                    {selectedCell.holiday ? ` · ${selectedCell.holiday.name}` : ''}
                  </StatusBadge>
                )}
                {selectedCell.status === 'sunday' && (
                  <StatusBadge variant="neutral">
                    Sunday Holiday
                  </StatusBadge>
                )}
                {selectedCell.status === 'upcoming' && (
                  <StatusBadge variant="info">Scheduled Working Day</StatusBadge>
                )}
                {selectedCell.workingOverride && (
                  <StatusBadge variant="info">
                    Override: {selectedCell.workingOverride.reason}
                  </StatusBadge>
                )}
              </div>
            </div>
          </div>

          {selectedCell.record && selectedCell.record.checkin_at ? (
            <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-[#E2E8F0] bg-white p-3 text-xs sm:grid-cols-3">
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
                    : 'Not checked out'}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              {selectedCell.status === 'holiday' ||
              selectedCell.status === 'sunday'
                ? 'Attendance check-in and check-out are closed on this holiday.'
                : selectedCell.status === 'absent'
                  ? 'No attendance record submitted on this scheduled working day.'
                  : 'Upcoming working day.'}
            </p>
          )}

          {/* Admin Calendar Management Actions (Declare Holiday / Set Working Day) */}
          {canManageCalendar && (
            <div className="mt-3 space-y-2 border-t border-[#E2E8F0] pt-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={holidayNameInput}
                  onChange={(e) => setHolidayNameInput(e.target.value)}
                  placeholder="Holiday name (e.g., Sankranti / Local Bandh)"
                  className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
                />
                {onDeclareHoliday && (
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
                    Declare Holiday
                  </button>
                )}
              </div>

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

              {(selectedCell.holiday && onRemoveHoliday) ||
              (selectedCell.workingOverride && onRemoveWorkingOverride) ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {selectedCell.holiday && onRemoveHoliday && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        if (!selectedCell.holiday) return;
                        void onRemoveHoliday(selectedCell.holiday.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove Holiday ({selectedCell.holiday.name})
                    </button>
                  )}
                  {selectedCell.workingOverride && onRemoveWorkingOverride && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        if (!selectedCell.workingOverride) return;
                        void onRemoveWorkingOverride(
                          selectedCell.workingOverride.id
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear Working Override
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

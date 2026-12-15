import React, { useMemo, useState } from 'react';
import {
  Award,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Download,
  Flame,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DESIGNATIONS,
  type AttendanceRecord,
  type DailyTelemetrySummary,
  type Designation,
  type Employee,
  type Holiday,
  type LeaveRequest,
  type MonthlyEmployeeSummary,
  type TelemetryEvent,
  type WorkingDayOverride,
  type WorkingDaysMode,
} from '../../types/domain';
import { buildMonthlyReportXlsxBytes } from '../../services/excelExport';
import {
  computeMonthlyWorkingDays,
  computeStaffLeaderboard,
  exportMonthlyReportCsv,
  formatIstDateTime,
  getIstDateString,
} from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export interface MonthlyReportTabProps {
  employees: Employee[];
  records: AttendanceRecord[];
  holidays: Holiday[];
  workingDayOverrides?: WorkingDayOverride[];
  leaveRequests?: LeaveRequest[];
  telemetryEvents: TelemetryEvent[];
  dailyTelemetrySummaries?: DailyTelemetrySummary[];
  monthlyEmployeeSummaries?: MonthlyEmployeeSummary[];
  workingDaysMode?: WorkingDaysMode;
  selectedMonth?: string;
  onSelectedMonthChange?: (month: string) => void;
  embedded?: boolean;
  onAddHoliday: (input: { holiday_date: string; name: string }) => Promise<void>;
  onAddHolidayRange?: (input: {
    start_date: string;
    end_date?: string;
    name: string;
  }) => Promise<unknown>;
  onSeedAnnualHolidays?: (year: number) => Promise<unknown>;
  onRemoveHoliday: (id: string) => Promise<void>;
  adminEmail?: string;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

export const MonthlyReportTab: React.FC<MonthlyReportTabProps> = ({
  employees,
  records,
  holidays,
  workingDayOverrides = [],
  leaveRequests = [],
  telemetryEvents,
  dailyTelemetrySummaries = [],
  monthlyEmployeeSummaries = [],
  workingDaysMode = 'mon_sat',
  selectedMonth: controlledMonth,
  onSelectedMonthChange,
  embedded = false,
  onAddHoliday,
  onAddHolidayRange,
  onSeedAnnualHolidays,
  onRemoveHoliday,
  adminEmail = 'State HQ Admin',
  onRefresh,
  loading = false,
}) => {
  const defaultMonth = getIstDateString().slice(0, 7);
  const [internalMonth, setInternalMonth] = useState(defaultMonth);
  const selectedMonth = controlledMonth ?? internalMonth;
  const setSelectedMonth = onSelectedMonthChange ?? setInternalMonth;
  const [holidayDrawerOpen, setHolidayDrawerOpen] = useState(false);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayEndDate, setHolidayEndDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayBusy, setHolidayBusy] = useState(false);
  const [seedingHolidays, setSeedingHolidays] = useState(false);
  const [holidayError, setHolidayError] = useState<string | null>(null);
  const [holidaySuccess, setHolidaySuccess] = useState<string | null>(null);
  const [expandedEmployeeIds, setExpandedEmployeeIds] = useState<Record<string, boolean>>({});
  const [designationFilter, setDesignationFilter] = useState<
    Designation | 'ALL'
  >('ALL');

  const { year, month1To12 } = useMemo(() => {
    const [yStr, mStr] = selectedMonth.split('-');
    return {
      year: Number(yStr) || new Date().getFullYear(),
      month1To12: Number(mStr) || 1,
    };
  }, [selectedMonth]);

  const workingDays = useMemo(
    () =>
      computeMonthlyWorkingDays(
        year,
        month1To12,
        holidays,
        undefined,
        workingDaysMode,
        workingDayOverrides
      ),
    [year, month1To12, holidays, workingDaysMode, workingDayOverrides]
  );

  const summaries = useMemo(
    () =>
      computeStaffLeaderboard({
        year,
        month1To12,
        employees,
        records,
        holidays,
        workingDayOverrides,
        leaveRequests,
        telemetryEvents,
        dailyTelemetrySummaries,
        monthlyEmployeeSummaries,
        workingDaysMode,
        designationFilter,
      }),
    [
      year,
      month1To12,
      employees,
      records,
      holidays,
      workingDayOverrides,
      leaveRequests,
      telemetryEvents,
      dailyTelemetrySummaries,
      monthlyEmployeeSummaries,
      workingDaysMode,
      designationFilter,
    ]
  );

  const monthHolidays = useMemo(
    () => holidays.filter((h) => h.holiday_date.startsWith(selectedMonth)),
    [holidays, selectedMonth]
  );

  const toggleExpanded = (employeeId: string) => {
    setExpandedEmployeeIds((prev) => ({
      ...prev,
      [employeeId]: !prev[employeeId],
    }));
  };

  const handleAddHolidaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHolidayError(null);
    setHolidaySuccess(null);
    if (!holidayDate || !holidayName.trim()) {
      setHolidayError('Please enter both a start date and holiday name.');
      return;
    }
    if (holidayEndDate && holidayEndDate < holidayDate) {
      setHolidayError('End Date cannot be earlier than Start Date.');
      return;
    }
    setHolidayBusy(true);
    try {
      if (holidayEndDate && holidayEndDate > holidayDate && onAddHolidayRange) {
        await onAddHolidayRange({
          start_date: holidayDate,
          end_date: holidayEndDate,
          name: holidayName.trim(),
        });
        setHolidaySuccess(
          `Added holiday "${holidayName.trim()}" across ${holidayDate} – ${holidayEndDate}.`
        );
      } else {
        await onAddHoliday({ holiday_date: holidayDate, name: holidayName.trim() });
        setHolidaySuccess(`Added holiday "${holidayName.trim()}" for ${holidayDate}.`);
      }
      setHolidayDate('');
      setHolidayEndDate('');
      setHolidayName('');
    } catch (err) {
      setHolidayError(
        err instanceof Error ? err.message : 'Failed to add holiday.'
      );
    } finally {
      setHolidayBusy(false);
    }
  };

  const handleSeedAnnualClick = async () => {
    if (!onSeedAnnualHolidays || seedingHolidays) return;
    setHolidayError(null);
    setHolidaySuccess(null);
    setSeedingHolidays(true);
    try {
      await onSeedAnnualHolidays(year);
      setHolidaySuccess(
        `Seeded official Telangana & National fixed holidays for ${year}.`
      );
    } catch (err) {
      setHolidayError(
        err instanceof Error ? err.message : 'Failed to seed annual holidays.'
      );
    } finally {
      setSeedingHolidays(false);
    }
  };

  const handleExportMonthlyCsv = () => {
    const csv = exportMonthlyReportCsv(summaries, year, month1To12);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hsg-telangana-monthly-report-${selectedMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportMonthlyXlsx = () => {
    const bytes = buildMonthlyReportXlsxBytes({
      summaries,
      holidays,
      workingDayOverrides,
      year,
      month1To12,
      workingDaysMode,
      generatedBy: adminEmail,
    });
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hsg-telangana-monthly-report-${selectedMonth}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            Monthly Working-Day Attendance Report
          </h2>
          <p className="text-sm text-slate-600">
            {workingDaysMode === 'mon_fri' ? 'Mon–Fri' : 'Mon–Sat'} working
            schedule excluding{' '}
            {workingDaysMode === 'mon_fri'
              ? 'weekends and State HQ marked'
              : 'Sundays and State HQ marked'}{' '}
            holidays ({workingDays.length} working days in scope for{' '}
            <span className="font-semibold text-slate-800">{selectedMonth}</span>)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!embedded && (
            <input
              type="month"
              aria-label="Select report month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800"
            />
          )}

          <button
            type="button"
            onClick={() => setHolidayDrawerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hsg-saffron/40 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-100"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Manage Holidays ({holidays.length})
          </button>

          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            data-testid="export-monthly-xlsx-btn"
            onClick={handleExportMonthlyXlsx}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#14532D]"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={handleExportMonthlyCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#15803D] bg-white px-3 py-2 text-xs font-semibold text-[#15803D] hover:bg-emerald-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-navy px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-hsg-navy/90"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF Monthly Report
          </button>
        </div>
      </div>

      {/* Holiday Management Drawer */}
      {holidayDrawerOpen && (
        <div className="no-print rounded-xl border border-orange-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-hsg-navy">
                Telangana Public &amp; School Holidays
              </h3>
              <p className="text-xs text-slate-500">
                Marked dates (single day or range) are excluded from Mon–Sat missing check-in
                calculations. {monthHolidays.length} holiday(s) in{' '}
                {selectedMonth}.
              </p>
            </div>
            {onSeedAnnualHolidays && (
              <button
                type="button"
                data-testid="monthly-seed-holidays-btn"
                onClick={() => void handleSeedAnnualClick()}
                disabled={seedingHolidays || holidayBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-100 disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {seedingHolidays
                  ? 'Seeding...'
                  : `Seed ${year} Fixed Holidays`}
              </button>
            )}
          </div>

          <form
            onSubmit={(e) => void handleAddHolidaySubmit(e)}
            className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Start Date *
              </label>
              <input
                type="date"
                aria-label="Holiday start date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                required
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            {onAddHolidayRange && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  End Date (Optional Range)
                </label>
                <input
                  type="date"
                  aria-label="Holiday end date"
                  min={holidayDate || undefined}
                  value={holidayEndDate}
                  onChange={(e) => setHolidayEndDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            )}
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Holiday Name *
              </label>
              <input
                type="text"
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                placeholder="e.g., Bathukamma / Sankranti Vacation"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={holidayBusy}
              className="rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
            >
              {holidayBusy
                ? 'Saving...'
                : holidayEndDate && holidayEndDate > holidayDate
                  ? 'Add Holiday Range'
                  : 'Add Holiday'}
            </button>
          </form>

          {holidaySuccess && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {holidaySuccess}
            </div>
          )}

          {holidayError && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {holidayError}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {holidays.length === 0 ? (
              <span className="text-xs text-slate-400">
                No holidays configured yet.
              </span>
            ) : (
              holidays.map((h) => (
                <div
                  key={h.id}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${
                    h.holiday_date.startsWith(selectedMonth)
                      ? 'border-orange-300 bg-orange-50 text-orange-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="font-mono font-semibold">{h.holiday_date}</span>
                  <span>{h.name}</span>
                  <button
                    type="button"
                    onClick={() => void onRemoveHoliday(h.id)}
                    aria-label={`Remove holiday ${h.name}`}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-red-100 hover:text-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Print-only Institutional Header */}
      <div className="print-only mb-4 border-b-2 border-slate-800 pb-2">
        <h1 className="text-lg font-bold">
          HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA STATE HEADQUARTERS
        </h1>
        <p className="text-xs">
          Monthly Staff Attendance Summary ({selectedMonth}) • Working Days in
          Scope ({workingDaysMode === 'mon_fri' ? 'Mon–Fri' : 'Mon–Sat'} excl.
          holidays): {workingDays.length}
        </p>
      </div>

      {/* Designation Peer Rank Filter Bar */}
      <div className="no-print flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
        <span className="inline-flex items-center gap-1 px-2 text-[11px] font-bold uppercase tracking-wide text-[#0B2545]">
          <Award className="h-3.5 w-3.5" />
          Rank Scope:
        </span>
        <button
          type="button"
          onClick={() => setDesignationFilter('ALL')}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            designationFilter === 'ALL'
              ? 'bg-[#0B2545] text-white'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          All Designations
        </button>
        {DESIGNATIONS.map((desig) => (
          <button
            key={desig}
            type="button"
            onClick={() => setDesignationFilter(desig)}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              designationFilter === desig
                ? 'bg-[#0B2545] text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {desig}
          </button>
        ))}
      </div>

      {/* Monthly Report Table */}
      <div className="print-container overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-3 text-center">Rank</th>
                <th className="px-3 py-3">Full Name</th>
                <th className="px-3 py-3">HSG ID</th>
                <th className="px-3 py-3">Designation</th>
                <th className="px-3 py-3 text-center">Score %</th>
                <th className="px-3 py-3 text-center">Streak</th>
                <th className="px-3 py-3 text-center">Working Days</th>
                <th className="px-3 py-3 text-center">Days Worked</th>
                <th className="px-3 py-3 text-center">Full Days</th>
                <th className="px-3 py-3 text-center">Half Days</th>
                <th className="px-3 py-3">Missing Check-Ins</th>
                <th className="px-3 py-3 text-center">Geofence Violations</th>
                <th className="px-3 py-3 text-center">App Opens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summaries.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-8 text-center text-slate-500">
                    No approved staff members available for {selectedMonth}.
                  </td>
                </tr>
              ) : (
                summaries.map((row) => {
                  const isExpanded = Boolean(expandedEmployeeIds[row.employee_id]);
                  return (
                    <React.Fragment key={row.employee_id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-3 py-3 text-center">
                          <span className="inline-flex min-w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-xs font-bold text-[#0B2545]">
                            #{row.rank}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-900">
                            {row.full_name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {row.email}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-medium text-slate-700">
                          {row.hsg_id}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                          {row.designation}
                        </td>
                        <td className="px-3 py-3 text-center font-bold tabular-nums text-[#0B2545]">
                          {row.attendance_pct.toFixed(1)}%
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-center">
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#14532D]">
                            <Flame className="h-3 w-3 text-[#15803D]" />
                            {row.current_streak}d / {row.best_streak}d
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-slate-700">
                          {row.working_days_in_scope}
                        </td>
                        <td className="px-3 py-3 text-center font-bold text-hsg-green">
                          {row.days_worked}
                        </td>
                        <td className="px-3 py-3 text-center font-medium text-slate-800">
                          {row.full_days}
                        </td>
                        <td className="px-3 py-3 text-center font-medium text-slate-800">
                          {row.half_days}
                        </td>
                        <td className="px-3 py-3">
                          {row.missing_checkins_count === 0 ? (
                            <StatusBadge variant="success">0 Missed</StatusBadge>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge variant="danger">
                                {row.missing_checkins_count} Missed
                              </StatusBadge>
                              <button
                                type="button"
                                onClick={() => toggleExpanded(row.employee_id)}
                                className="no-print inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                {isExpanded ? (
                                  <>
                                    Hide Dates <ChevronUp className="h-3 w-3" />
                                  </>
                                ) : (
                                  <>
                                    View Dates <ChevronDown className="h-3 w-3" />
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <StatusBadge
                            variant={
                              row.geofence_violations_count > 0
                                ? 'warning'
                                : 'neutral'
                            }
                          >
                            {row.geofence_violations_count}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-hsg-navy">
                          {row.total_app_opens}
                        </td>
                      </tr>

                      {isExpanded && row.missing_dates.length > 0 && (
                        <tr className="bg-red-50/40">
                          <td colSpan={13} className="px-4 py-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-red-800">
                              Exact Missed Working Dates (Mon–Sat excl. holidays):
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {row.missing_dates.map((dateStr) => (
                                <span
                                  key={dateStr}
                                  className="rounded-md border border-red-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-red-700"
                                >
                                  {dateStr}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Print-only Institutional Signatory Block */}
      <div className="print-only mt-8 space-y-4 border-t border-slate-300 pt-4 text-xs text-slate-700">
        <p className="text-[11px] font-semibold text-slate-600">
          Generated at {formatIstDateTime(new Date().toISOString())} IST · Signed by{' '}
          {adminEmail}
        </p>
        <div className="grid grid-cols-2 gap-8 pt-2">
          <div>
            <p className="font-semibold text-slate-900">
              Prepared By: District / State HQ Attendance Coordinator
            </p>
            <p className="mt-8 border-t border-slate-400 pt-1 text-[11px] text-slate-500">
              Signature &amp; Date (IST)
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">
              Approved By: State Organizing Commissioner / State Secretary
            </p>
            <p className="mt-8 border-t border-slate-400 pt-1 text-[11px] text-slate-500">
              Official Seal &amp; Signature — HSG Telangana
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  DESIGNATIONS,
  type AttendanceRecord,
  type AttendanceType,
  type Designation,
  type Employee,
  type GeofenceStatus,
  type School,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import {
  computeLastNDaysIso,
  exportDailyRegisterCsv,
  formatIstDateTime,
  getIstDateString,
  isCheckinAfterCutoff,
  isFullDayCheckoutBeforeTiming,
} from '../../services/monthlyReport';
import { TableRowsSkeleton } from '../common/SkeletonLoaders';
import { StatusBadge } from '../common/StatusBadge';

export interface AttendanceRegisterTabProps {
  records: AttendanceRecord[];
  employees: Employee[];
  schools: School[];
  checkinCutoffIst?: string;
  fullDayCheckoutAfterIst?: string;
  adminEmail?: string;
  onLoadDateRange?: (opts: {
    fromDate?: string;
    toDate?: string;
  }) => Promise<AttendanceRecord[]>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

function geofenceBadgeVariant(
  status: GeofenceStatus | null
): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'inside') return 'success';
  if (status === 'outside_exception') return 'warning';
  if (status === 'blocked') return 'danger';
  return 'neutral';
}

function riskBadgeVariant(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 40) return 'danger';
  if (score > 0) return 'warning';
  return 'success';
}

interface SelfieModalState {
  record: AttendanceRecord;
  employeeName: string;
  schoolName: string;
  checkinUrl: string | null;
  checkoutUrl: string | null;
  checkinError: string | null;
  checkoutError: string | null;
  loading: boolean;
  error: string | null;
}

interface ExpandedSelfieState {
  label: 'Check-In Selfie' | 'Check-Out Selfie';
  url: string;
  employeeName: string;
  schoolName: string;
  attendanceDate: string;
  timestampIst: string;
  geofenceStatus: GeofenceStatus | null;
  distanceM: number | null;
  accuracy: number | null;
}

function revokeIfBlobUrl(url: string | null | undefined) {
  if (url && url.startsWith('blob:') && typeof URL !== 'undefined') {
    URL.revokeObjectURL(url);
  }
}

export const AttendanceRegisterTab: React.FC<AttendanceRegisterTabProps> = ({
  records,
  employees,
  schools,
  checkinCutoffIst = '09:30',
  fullDayCheckoutAfterIst = '15:30',
  adminEmail = 'State HQ Admin',
  onLoadDateRange,
  onRefresh,
  loading = false,
}) => {
  const todayIst = getIstDateString();
  const [search, setSearch] = useState('');
  const [windowMode, setWindowMode] = useState<
    'today' | 'last7' | 'last30' | 'all'
  >('today');
  const [fromDate, setFromDate] = useState(() => todayIst);
  const [toDate, setToDate] = useState(() => todayIst);
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [schoolId, setSchoolId] = useState('all');
  const [designation, setDesignation] = useState<'all' | Designation>('all');
  const [attendanceType, setAttendanceType] = useState<'all' | AttendanceType>('all');
  const [geofenceFilter, setGeofenceFilter] = useState<'all' | GeofenceStatus>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50>(25);
  const [selfieModal, setSelfieModal] = useState<SelfieModalState | null>(null);

  const employeesById = useMemo(
    () => Object.fromEntries(employees.map((e) => [e.id, e])),
    [employees]
  );

  const schoolsById = useMemo(
    () => Object.fromEntries(schools.map((s) => [s.id, s])),
    [schools]
  );

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      const emp = employeesById[rec.employee_id];
      if (q) {
        const hay = `${emp?.full_name ?? ''} ${emp?.hsg_id ?? ''} ${emp?.email ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (fromDate && rec.attendance_date < fromDate) return false;
      if (toDate && rec.attendance_date > toDate) return false;
      if (schoolId !== 'all' && rec.school_id !== schoolId) return false;
      if (designation !== 'all' && emp?.designation !== designation) return false;
      if (attendanceType !== 'all' && rec.attendance_type !== attendanceType) {
        return false;
      }
      if (geofenceFilter !== 'all') {
        const matchesCheckin = rec.checkin_geofence_status === geofenceFilter;
        const matchesCheckout = rec.checkout_geofence_status === geofenceFilter;
        if (!matchesCheckin && !matchesCheckout) return false;
      }
      return true;
    });
  }, [
    records,
    employeesById,
    search,
    fromDate,
    toDate,
    schoolId,
    designation,
    attendanceType,
    geofenceFilter,
  ]);

  useEffect(() => {
    setPage(1);
  }, [
    search,
    fromDate,
    toDate,
    schoolId,
    designation,
    attendanceType,
    geofenceFilter,
    pageSize,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRecords = useMemo(
    () =>
      filteredRecords.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRecords, safePage, pageSize]
  );

  const handleSelectToday = () => {
    const today = getIstDateString();
    setWindowMode('today');
    setFromDate(today);
    setToDate(today);
    setPage(1);
  };

  const handleSelectLast7 = () => {
    setWindowMode('last7');
    setFromDate(computeLastNDaysIso(7, getIstDateString()));
    setToDate('');
    setPage(1);
  };

  const handleSelectLast30 = () => {
    setWindowMode('last30');
    setFromDate(computeLastNDaysIso(30, getIstDateString()));
    setToDate('');
    setPage(1);
  };

  const handleSelectAllTime = async () => {
    setWindowMode('all');
    setFromDate('');
    setToDate('');
    setPage(1);
    if (onLoadDateRange) {
      setLoadingArchive(true);
      try {
        await onLoadDateRange({});
      } finally {
        setLoadingArchive(false);
      }
    }
  };

  const handleExportCsv = () => {
    const csv = exportDailyRegisterCsv(filteredRecords, employeesById, schoolsById);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hsg-telangana-attendance-register-${fromDate || 'all'}-to-${toDate || 'latest'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [expandedSelfie, setExpandedSelfie] =
    useState<ExpandedSelfieState | null>(null);

  const closeSelfieModal = () => {
    setExpandedSelfie(null);
    setSelfieModal((prev) => {
      if (prev) {
        revokeIfBlobUrl(prev.checkinUrl);
        revokeIfBlobUrl(prev.checkoutUrl);
      }
      return null;
    });
  };

  const handleOpenSelfieModal = async (rec: AttendanceRecord) => {
    const emp = employeesById[rec.employee_id];
    const sch = schoolsById[rec.school_id];

    setSelfieModal((prev) => {
      if (prev) {
        revokeIfBlobUrl(prev.checkinUrl);
        revokeIfBlobUrl(prev.checkoutUrl);
      }
      return {
        record: rec,
        employeeName: emp ? `${emp.full_name} (${emp.hsg_id})` : rec.employee_id,
        schoolName: sch?.name ?? rec.school_id,
        checkinUrl: null,
        checkoutUrl: null,
        checkinError: null,
        checkoutError: null,
        loading: true,
        error: null,
      };
    });

    const [checkinRes, checkoutRes] = await Promise.allSettled([
      rec.checkin_photo_path
        ? dataClient.resolveSelfieDisplayUrl(rec.checkin_photo_path)
        : Promise.resolve(null),
      rec.checkout_photo_path
        ? dataClient.resolveSelfieDisplayUrl(rec.checkout_photo_path)
        : Promise.resolve(null),
    ]);

    const checkinUrl =
      checkinRes.status === 'fulfilled' ? checkinRes.value : null;
    const checkoutUrl =
      checkoutRes.status === 'fulfilled' ? checkoutRes.value : null;
    const checkinError =
      checkinRes.status === 'rejected'
        ? checkinRes.reason instanceof Error
          ? checkinRes.reason.message
          : 'Unable to load check-in photo.'
        : null;
    const checkoutError =
      checkoutRes.status === 'rejected'
        ? checkoutRes.reason instanceof Error
          ? checkoutRes.reason.message
          : 'Unable to load check-out photo.'
        : null;

    setSelfieModal((prev) =>
      prev
        ? {
            ...prev,
            checkinUrl,
            checkoutUrl,
            checkinError,
            checkoutError,
            loading: false,
            error:
              checkinError && checkoutError
                ? `${checkinError}`
                : null,
          }
        : null
    );
  };

  const handleSelfieImgFallback = async (
    slot: 'checkin' | 'checkout',
    photoPath: string | null
  ) => {
    if (!photoPath) return;
    try {
      const blobUrl = await dataClient.downloadSelfieObjectUrl(photoPath);
      setSelfieModal((prev) => {
        if (!prev) {
          revokeIfBlobUrl(blobUrl);
          return null;
        }
        if (slot === 'checkin') {
          if (prev.checkinUrl?.startsWith('blob:')) {
            revokeIfBlobUrl(blobUrl);
            return prev;
          }
          return { ...prev, checkinUrl: blobUrl, checkinError: null };
        }
        if (prev.checkoutUrl?.startsWith('blob:')) {
          revokeIfBlobUrl(blobUrl);
          return prev;
        }
        return { ...prev, checkoutUrl: blobUrl, checkoutError: null };
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Selfie image could not be loaded (check Supabase Storage policy).';
      setSelfieModal((prev) =>
        prev
          ? slot === 'checkin'
            ? { ...prev, checkinUrl: null, checkinError: msg }
            : { ...prev, checkoutUrl: null, checkoutError: msg }
          : null
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            Daily Attendance Register
          </h2>
          <p className="text-sm text-slate-600">
            Verified IST check-in/check-out log, geofence distances, risk scores,
            and live selfie evidence
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-green px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-hsg-green/90"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-navy px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-hsg-navy/90"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF View
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Name, HSG ID, or Email..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-hsg-navy focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            From Date (IST)
          </label>
          <input
            type="date"
            aria-label="From Date (IST)"
            value={fromDate}
            onChange={(e) => {
              setWindowMode('all');
              setFromDate(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            To Date (IST)
          </label>
          <input
            type="date"
            aria-label="To Date (IST)"
            value={toDate}
            onChange={(e) => {
              setWindowMode('all');
              setToDate(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            School
          </label>
          <select
            value={schoolId}
            onChange={(e) => setSchoolId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="all">All Schools</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            Designation
          </label>
          <select
            value={designation}
            onChange={(e) =>
              setDesignation(e.target.value as 'all' | Designation)
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="all">All Designations</option>
            {DESIGNATIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            Attendance Type
          </label>
          <select
            value={attendanceType}
            onChange={(e) =>
              setAttendanceType(e.target.value as 'all' | AttendanceType)
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="all">All Types</option>
            <option value="full_day">Full Day</option>
            <option value="half_day">Half Day</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            Geofence
          </label>
          <select
            value={geofenceFilter}
            onChange={(e) =>
              setGeofenceFilter(e.target.value as 'all' | GeofenceStatus)
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          >
            <option value="all">All</option>
            <option value="inside">Inside</option>
            <option value="outside_exception">Outside Exception</option>
            <option value="blocked">Blocked</option>
          </select>
        </div>
      </div>

      {/* Print-only Institutional Letterhead Header */}
      <div className="print-only mb-4 border-b-2 border-slate-800 pb-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="HSG Telangana Crest"
              className="h-12 w-12 object-contain"
            />
            <img
              src="/logos/wfis-emblem.png"
              alt="WFIS Emblem"
              className="h-11 w-11 object-contain"
            />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA STATE HEADQUARTERS
              </h1>
              <p className="text-xs font-semibold text-slate-700">
                Official Daily Staff Attendance Register
              </p>
            </div>
          </div>
          <div className="text-right text-[11px] text-slate-600">
            <p>
              <strong>Records:</strong> {filteredRecords.length}
            </p>
            <p>
              <strong>Date Range:</strong> {fromDate || 'All'} to{' '}
              {toDate || 'Latest'}
            </p>
            <p>
              <strong>Generated at:</strong> {formatIstDateTime(new Date().toISOString())} IST
            </p>
          </div>
        </div>
      </div>

      {/* Register Table */}
      {(loading || loadingArchive) && records.length === 0 ? (
        <TableRowsSkeleton rows={6} />
      ) : (
      <div className="print-container overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{filteredRecords.length}</strong>{' '}
            of {records.length} attendance records
            {windowMode === 'today'
              ? ' (Today IST)'
              : windowMode === 'last7'
                ? ' (Last 7 Days)'
                : windowMode === 'last30'
                  ? ' (Last 30 Days)'
                  : ''}
          </span>

          <div
            data-testid="register-window-toggle"
            className="flex flex-wrap items-center gap-2"
          >
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                data-testid="register-window-today"
                onClick={handleSelectToday}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  windowMode === 'today'
                    ? 'bg-hsg-navy text-white'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                Today (IST)
              </button>
              <button
                type="button"
                data-testid="register-window-last7"
                onClick={handleSelectLast7}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  windowMode === 'last7'
                    ? 'bg-hsg-navy text-white'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                data-testid="register-window-last30"
                onClick={handleSelectLast30}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  windowMode === 'last30'
                    ? 'bg-hsg-navy text-white'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                Last 30 Days
              </button>
              <button
                type="button"
                data-testid="register-window-all"
                onClick={() => void handleSelectAllTime()}
                disabled={loadingArchive}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                  windowMode === 'all'
                    ? 'bg-hsg-navy text-white'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                {loadingArchive ? 'Loading...' : 'All Archive'}
              </button>
            </div>

            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) =>
                setPageSize(Number(e.target.value) === 50 ? 50 : 25)
              }
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-3">Date (IST)</th>
                <th className="px-3 py-3">Staff Member</th>
                <th className="px-3 py-3">School</th>
                <th className="px-3 py-3">Type</th>
                <th className="px-3 py-3">Check-In (IST)</th>
                <th className="px-3 py-3">Check-Out (IST)</th>
                <th className="px-3 py-3">Risk</th>
                <th className="no-print px-3 py-3 text-right">Live Selfies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No attendance records match the selected filters.
                  </td>
                </tr>
              ) : (
                paginatedRecords.map((rec) => {
                  const emp = employeesById[rec.employee_id];
                  const school = schoolsById[rec.school_id];

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-800">
                        <div>{rec.attendance_date}</div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-900">
                          {emp?.full_name ?? 'Unknown Staff'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {emp?.hsg_id ?? '—'} • {emp?.designation ?? '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {emp?.email ?? rec.employee_id}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-800">
                          {school?.name ?? rec.school_id}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {school?.district ?? ''}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge
                            variant={
                              rec.attendance_type === 'full_day' ? 'info' : 'warning'
                            }
                          >
                            {rec.attendance_type === 'full_day'
                              ? 'Full Day'
                              : 'Half Day'}
                          </StatusBadge>
                          {rec.doc_closure_status === 'approved' && (
                            <StatusBadge variant="success">
                              DOC Approved
                            </StatusBadge>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        {rec.checkin_at ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
                              <span>{formatIstDateTime(rec.checkin_at)}</span>
                              {isCheckinAfterCutoff(
                                rec.checkin_at,
                                checkinCutoffIst
                              ) && (
                                <StatusBadge variant="warning">Late</StatusBadge>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-slate-600">
                                {rec.checkin_distance_m !== null
                                  ? `${Math.round(rec.checkin_distance_m)} m`
                                  : '—'}
                              </span>
                              <StatusBadge
                                variant={geofenceBadgeVariant(
                                  rec.checkin_geofence_status
                                )}
                              >
                                {rec.checkin_geofence_status ?? 'unknown'}
                              </StatusBadge>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Not checked in</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {rec.checkout_at ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
                              <span>{formatIstDateTime(rec.checkout_at)}</span>
                              {isFullDayCheckoutBeforeTiming(
                                rec.checkout_at,
                                fullDayCheckoutAfterIst,
                                rec.attendance_type
                              ) && (
                                <StatusBadge variant="warning">Early</StatusBadge>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-slate-600">
                                {rec.checkout_distance_m !== null
                                  ? `${Math.round(rec.checkout_distance_m)} m`
                                  : '—'}
                              </span>
                              <StatusBadge
                                variant={geofenceBadgeVariant(
                                  rec.checkout_geofence_status
                                )}
                              >
                                {rec.checkout_geofence_status ?? 'unknown'}
                              </StatusBadge>
                            </div>
                          </div>
                        ) : rec.doc_closure_status === 'approved' ? (
                          <div className="space-y-1">
                            <StatusBadge variant="success">
                              Closed via DOC
                            </StatusBadge>
                            {rec.doc_reviewed_at && (
                              <div className="text-[11px] text-slate-500">
                                {formatIstDateTime(rec.doc_reviewed_at)}
                              </div>
                            )}
                          </div>
                        ) : rec.doc_closure_status === 'pending' ? (
                          <StatusBadge variant="warning">
                            Pending Out · DOC Requested
                          </StatusBadge>
                        ) : rec.doc_closure_status === 'rejected' ? (
                          <StatusBadge variant="danger">
                            Pending Out · DOC Rejected
                          </StatusBadge>
                        ) : (
                          <StatusBadge variant="warning">
                            Pending check-out
                          </StatusBadge>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge variant={riskBadgeVariant(rec.risk_score)}>
                          Risk {rec.risk_score}
                        </StatusBadge>
                      </td>

                      <td className="no-print whitespace-nowrap px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleOpenSelfieModal(rec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-hsg-navy/20 bg-hsg-navy/5 px-2.5 py-1.5 text-xs font-semibold text-hsg-navy hover:bg-hsg-navy/10"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          View Selfies
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredRecords.length > 0 && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Rows {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredRecords.length)} of{' '}
              {filteredRecords.length} · Page {safePage} of {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="register-prev-page"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                data-testid="register-next-page"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
      )}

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

      {/* Live Selfie Evidence Modal */}
      {selfieModal && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Live Selfie Verification Evidence"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-hsg-navy">
                  Live Camera Selfie Evidence
                </h3>
                <p className="text-xs text-slate-600">
                  {selfieModal.employeeName} • {selfieModal.schoolName} •{' '}
                  {selfieModal.record.attendance_date}
                </p>
              </div>
              <button
                type="button"
                onClick={closeSelfieModal}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close selfie modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5">
              {selfieModal.loading && (
                <p className="py-8 text-center text-sm text-slate-500">
                  Fetching signed selfie verification URLs...
                </p>
              )}

              {selfieModal.error && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {selfieModal.error}
                </div>
              )}

              {!selfieModal.loading && (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {/* Check-In Selfie */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase text-hsg-navy">
                        Check-In Selfie
                      </span>
                      <StatusBadge
                        variant={geofenceBadgeVariant(
                          selfieModal.record.checkin_geofence_status
                        )}
                      >
                        {selfieModal.record.checkin_geofence_status ?? 'none'}
                      </StatusBadge>
                    </div>
                    {selfieModal.checkinUrl ? (
                      <div className="group relative">
                        <button
                          type="button"
                          data-testid="selfie-checkin-expand-trigger"
                          onClick={() =>
                            setExpandedSelfie({
                              label: 'Check-In Selfie',
                              url: selfieModal.checkinUrl!,
                              employeeName: selfieModal.employeeName,
                              schoolName: selfieModal.schoolName,
                              attendanceDate: selfieModal.record.attendance_date,
                              timestampIst:
                                formatIstDateTime(selfieModal.record.checkin_at) ||
                                '—',
                              geofenceStatus:
                                selfieModal.record.checkin_geofence_status,
                              distanceM: selfieModal.record.checkin_distance_m,
                              accuracy: selfieModal.record.checkin_accuracy,
                            })
                          }
                          aria-label="Open Check-In selfie full page"
                          className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-slate-200 bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
                        >
                          <img
                            src={selfieModal.checkinUrl}
                            alt="Check-in live selfie"
                            onError={() =>
                              void handleSelfieImgFallback(
                                'checkin',
                                selfieModal.record.checkin_photo_path
                              )
                            }
                            className="aspect-[4/3] w-full object-contain transition duration-200 group-hover:scale-[1.02]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSelfie({
                              label: 'Check-In Selfie',
                              url: selfieModal.checkinUrl!,
                              employeeName: selfieModal.employeeName,
                              schoolName: selfieModal.schoolName,
                              attendanceDate: selfieModal.record.attendance_date,
                              timestampIst:
                                formatIstDateTime(selfieModal.record.checkin_at) ||
                                '—',
                              geofenceStatus:
                                selfieModal.record.checkin_geofence_status,
                              distanceM: selfieModal.record.checkin_distance_m,
                              accuracy: selfieModal.record.checkin_accuracy,
                            })
                          }
                          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#0B2545]/20 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B2545] transition hover:bg-slate-100"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                          View Full Page
                        </button>
                      </div>
                    ) : selfieModal.checkinError ? (
                      <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-center text-xs text-red-700">
                        <span>{selfieModal.checkinError}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleOpenSelfieModal(selfieModal.record)
                          }
                          className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50"
                        >
                          Retry Photo
                        </button>
                      </div>
                    ) : (
                      <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-400">
                        No Check-In photo recorded
                      </div>
                    )}
                    <div className="mt-2 space-y-0.5 text-[11px] text-slate-600">
                      <div>
                        IST:{' '}
                        {formatIstDateTime(selfieModal.record.checkin_at) || '—'}
                      </div>
                      <div>
                        Distance:{' '}
                        {selfieModal.record.checkin_distance_m !== null
                          ? `${Math.round(selfieModal.record.checkin_distance_m)} m`
                          : '—'}{' '}
                        | Accuracy: ±
                        {selfieModal.record.checkin_accuracy ?? '—'} m
                      </div>
                    </div>
                  </div>

                  {/* Check-Out Selfie */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase text-hsg-navy">
                        Check-Out Selfie
                      </span>
                      <StatusBadge
                        variant={geofenceBadgeVariant(
                          selfieModal.record.checkout_geofence_status
                        )}
                      >
                        {selfieModal.record.checkout_geofence_status ?? 'pending'}
                      </StatusBadge>
                    </div>
                    {selfieModal.checkoutUrl ? (
                      <div className="group relative">
                        <button
                          type="button"
                          data-testid="selfie-checkout-expand-trigger"
                          onClick={() =>
                            setExpandedSelfie({
                              label: 'Check-Out Selfie',
                              url: selfieModal.checkoutUrl!,
                              employeeName: selfieModal.employeeName,
                              schoolName: selfieModal.schoolName,
                              attendanceDate: selfieModal.record.attendance_date,
                              timestampIst:
                                formatIstDateTime(selfieModal.record.checkout_at) ||
                                '—',
                              geofenceStatus:
                                selfieModal.record.checkout_geofence_status,
                              distanceM: selfieModal.record.checkout_distance_m,
                              accuracy: selfieModal.record.checkout_accuracy,
                            })
                          }
                          aria-label="Open Check-Out selfie full page"
                          className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-slate-200 bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
                        >
                          <img
                            src={selfieModal.checkoutUrl}
                            alt="Check-out live selfie"
                            onError={() =>
                              void handleSelfieImgFallback(
                                'checkout',
                                selfieModal.record.checkout_photo_path
                              )
                            }
                            className="aspect-[4/3] w-full object-contain transition duration-200 group-hover:scale-[1.02]"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSelfie({
                              label: 'Check-Out Selfie',
                              url: selfieModal.checkoutUrl!,
                              employeeName: selfieModal.employeeName,
                              schoolName: selfieModal.schoolName,
                              attendanceDate: selfieModal.record.attendance_date,
                              timestampIst:
                                formatIstDateTime(selfieModal.record.checkout_at) ||
                                '—',
                              geofenceStatus:
                                selfieModal.record.checkout_geofence_status,
                              distanceM: selfieModal.record.checkout_distance_m,
                              accuracy: selfieModal.record.checkout_accuracy,
                            })
                          }
                          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#0B2545]/20 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B2545] transition hover:bg-slate-100"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                          View Full Page
                        </button>
                      </div>
                    ) : selfieModal.checkoutError ? (
                      <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-center text-xs text-red-700">
                        <span>{selfieModal.checkoutError}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleOpenSelfieModal(selfieModal.record)
                          }
                          className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50"
                        >
                          Retry Photo
                        </button>
                      </div>
                    ) : (
                      <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 text-center text-xs text-slate-500">
                        {selfieModal.record.doc_closure_status === 'approved'
                          ? 'Check-Out closed via State HQ DOC Approval (no exit selfie captured).'
                          : selfieModal.record.doc_closure_status === 'pending'
                            ? 'Pending Check-Out · Request DOC submitted and awaiting Admin review.'
                            : 'No Check-Out photo recorded yet'}
                      </div>
                    )}
                    <div className="mt-2 space-y-0.5 text-[11px] text-slate-600">
                      <div>
                        IST:{' '}
                        {formatIstDateTime(selfieModal.record.checkout_at) || '—'}
                      </div>
                      <div>
                        Distance:{' '}
                        {selfieModal.record.checkout_distance_m !== null
                          ? `${Math.round(selfieModal.record.checkout_distance_m)} m`
                          : '—'}{' '}
                        | Accuracy: ±
                        {selfieModal.record.checkout_accuracy ?? '—'} m
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {expandedSelfie && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-Page Selfie Viewer"
          data-testid="selfie-fullscreen-modal"
          className="no-print fixed inset-0 z-[70] flex flex-col bg-slate-950/95 text-white backdrop-blur-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-950/80 px-4 py-3 sm:px-6">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
                  {expandedSelfie.label}
                </span>
                <StatusBadge
                  variant={geofenceBadgeVariant(expandedSelfie.geofenceStatus)}
                >
                  {expandedSelfie.geofenceStatus ?? 'none'}
                </StatusBadge>
              </div>
              <p className="truncate text-sm font-bold text-white">
                {expandedSelfie.employeeName} · {expandedSelfie.schoolName}
              </p>
              <p className="text-[11px] text-slate-300 tabular-nums">
                {expandedSelfie.attendanceDate} · IST {expandedSelfie.timestampIst}{' '}
                · Distance:{' '}
                {expandedSelfie.distanceM !== null
                  ? `${Math.round(expandedSelfie.distanceM)} m`
                  : '—'}{' '}
                (±{expandedSelfie.accuracy ?? '—'} m)
              </p>
            </div>
            <button
              type="button"
              data-testid="selfie-fullscreen-close-btn"
              onClick={() => setExpandedSelfie(null)}
              aria-label="Close full-page selfie viewer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-red-400/50 bg-red-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-400"
            >
              <X className="h-4 w-4" />
              Close
            </button>
          </div>

          <div
            onClick={() => setExpandedSelfie(null)}
            className="flex min-h-0 flex-1 cursor-pointer items-center justify-center p-3 sm:p-8"
          >
            <img
              src={expandedSelfie.url}
              alt={`${expandedSelfie.label} full page`}
              data-testid="selfie-fullscreen-img"
              onClick={(e) => e.stopPropagation()}
              className="max-h-full max-w-full cursor-default rounded-2xl border border-white/15 bg-black object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};

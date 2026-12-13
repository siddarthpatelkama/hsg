import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  History,
  Lock,
  LogIn,
  LogOut,
} from 'lucide-react';
import { InstitutionalHeader } from '../../components/common/InstitutionalHeader';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AttendanceCalendar } from '../../components/common/AttendanceCalendar';
import { PortalCardSkeleton } from '../../components/common/SkeletonLoaders';
import { useToast } from '../../components/common/ToastProvider';
import {
  AttendanceActionCard,
  OfficialPunchReceiptCard,
  type AttendanceActionDraft,
} from '../../components/employee/AttendanceActionCard';
import { ProfileSetupCard } from '../../components/employee/ProfileSetupCard';
import { EmployeeStandingCard } from '../../components/employee/EmployeeStandingCard';
import {
  StaffHistoryPanel,
  type StaffHistoryMode,
} from '../../components/employee/StaffHistoryPanel';
import { useAppTelemetry } from '../../hooks/useAppTelemetry';
import { dataClient } from '../../services/dataClient';
import {
  computeEmployeeMonthlyProgress,
  formatIstDateTime,
  getIstDateString,
  getTodayHolidayLockStatus,
} from '../../services/monthlyReport';
import type {
  AppConfig,
  AttendanceActionType,
  AttendanceRecord,
  AuthSession,
  Employee,
  EmployeeAttendanceStanding,
  Holiday,
  School,
  WorkingDayOverride,
} from '../../types/domain';
import { AccessPendingPage } from '../AccessPendingPage';

export interface EmployeePortalProps {
  session: AuthSession;
  employee: Employee | null;
  appConfig: AppConfig;
  onRefreshProfile: () => Promise<void>;
  onSignOut: () => void;
}

interface EmployeeSessionDraftState {
  activeAction: AttendanceActionType | null;
  drafts: Partial<Record<AttendanceActionType, AttendanceActionDraft>>;
}

function readEmployeeSessionDraft(
  storageKey: string
): EmployeeSessionDraftState {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return { activeAction: null, drafts: {} };
    }
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return { activeAction: null, drafts: {} };
    const parsed = JSON.parse(raw) as Partial<EmployeeSessionDraftState>;
    const validAction =
      parsed.activeAction === 'checkin' || parsed.activeAction === 'checkout'
        ? parsed.activeAction
        : null;
    return {
      activeAction: validAction,
      drafts: parsed.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : {},
    };
  } catch {
    return { activeAction: null, drafts: {} };
  }
}

function writeEmployeeSessionDraft(
  storageKey: string,
  state: EmployeeSessionDraftState
): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!state.activeAction && Object.keys(state.drafts).length === 0) {
      window.sessionStorage.removeItem(storageKey);
      return;
    }
    window.sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode failures gracefully.
  }
}

export const EmployeePortal: React.FC<EmployeePortalProps> = ({
  session,
  employee,
  appConfig,
  onRefreshProfile,
  onSignOut,
}) => {
  const { trackEvent } = useAppTelemetry(session);
  const { showToast } = useToast();
  const calendarSectionRef = useRef<HTMLDivElement | null>(null);
  const historySectionRef = useRef<HTMLDivElement | null>(null);
  const actionSectionRef = useRef<HTMLDivElement | null>(null);
  const draftStorageKey = `hsg_employee_draft:${session.userId}:${getIstDateString()}`;
  const [initialDraftState] = useState<EmployeeSessionDraftState>(() =>
    readEmployeeSessionDraft(draftStorageKey)
  );
  const [schools, setSchools] = useState<School[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [workingDayOverrides, setWorkingDayOverrides] = useState<
    WorkingDayOverride[]
  >([]);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [historyRecords, setHistoryRecords] = useState<AttendanceRecord[]>([]);
  const [standing, setStanding] = useState<EmployeeAttendanceStanding | null>(
    null
  );
  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editDrawerOpen, setEditDrawerOpen] = useState<boolean>(false);

  const [activeAction, setActiveAction] = useState<AttendanceActionType | null>(
    initialDraftState.activeAction
  );
  const [drafts, setDrafts] = useState<
    Partial<Record<AttendanceActionType, AttendanceActionDraft>>
  >(initialDraftState.drafts);
  const [activeHistory, setActiveHistory] = useState<StaffHistoryMode | null>(
    null
  );
  const [calendarOpen, setCalendarOpen] = useState<boolean>(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    writeEmployeeSessionDraft(draftStorageKey, { activeAction, drafts });
  }, [activeAction, draftStorageKey, drafts]);

  const handleDraftChange = useCallback(
    (action: AttendanceActionType, nextDraft: AttendanceActionDraft) => {
      setDrafts((prev) => {
        const current = prev[action];
        if (
          current &&
          current.schoolId === nextDraft.schoolId &&
          current.attendanceType === nextDraft.attendanceType &&
          current.photoDataUrl === nextDraft.photoDataUrl &&
          (current.gpsSnapshot?.acquiredAtIso ?? null) ===
            (nextDraft.gpsSnapshot?.acquiredAtIso ?? null)
        ) {
          return prev;
        }
        return { ...prev, [action]: nextDraft };
      });
    },
    []
  );

  const handleSignOutWithDraftClear = useCallback(() => {
    try {
      window.sessionStorage?.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors on sign-out.
    }
    onSignOut();
  }, [draftStorageKey, onSignOut]);

  const loadPortalData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const currentMonthIst = getIstDateString().slice(0, 7);
      const [
        activeSchools,
        today,
        allMine,
        holidayList,
        overrideList,
        myStanding,
      ] = await Promise.all([
        dataClient.listSchools(false),
        employee
          ? dataClient.getTodayAttendance(employee.id)
          : Promise.resolve(null),
        employee
          ? dataClient.listAttendanceRecords({ employeeId: employee.id })
          : Promise.resolve([]),
        dataClient.listHolidays().catch(() => [] as Holiday[]),
        dataClient
          .listWorkingDayOverrides()
          .catch(() => [] as WorkingDayOverride[]),
        employee && employee.approval_status === 'approved'
          ? dataClient
              .getMyAttendanceStanding(currentMonthIst)
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      setSchools(activeSchools);
      setTodayRecord(today);
      setHistoryRecords(allMine);
      setHolidays(holidayList);
      setWorkingDayOverrides(overrideList);
      setStanding(myStanding);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load school and attendance data.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [employee]);

  const refreshHistoryOnly = useCallback(async () => {
    if (!employee) return;
    setLoadingHistory(true);
    try {
      const allMine = await dataClient.listAttendanceRecords({
        employeeId: employee.id,
      });
      setHistoryRecords(allMine);
    } finally {
      setLoadingHistory(false);
    }
  }, [employee]);

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  if (
    (!employee && appConfig.onboarding_mode === 'pre_registered_only') ||
    employee?.approval_status === 'pending' ||
    employee?.approval_status === 'suspended'
  ) {
    return (
      <AccessPendingPage
        session={session}
        employee={employee}
        onboardingMode={appConfig.onboarding_mode}
        onSignOut={onSignOut}
        onRetry={onRefreshProfile}
      />
    );
  }

  const assignedSchool = schools.find(
    (s) => s.id === employee?.assigned_school_id
  );
  const hasCheckedInToday = Boolean(todayRecord?.checkin_at);
  const hasCheckedOutToday = Boolean(todayRecord?.checkout_at);
  const todayHolidayStatus = getTodayHolidayLockStatus(
    getIstDateString(),
    holidays,
    workingDayOverrides
  );
  const isHolidayLocked = todayHolidayStatus.isHolidayClosed;

  const todayIso = getIstDateString();
  const [curYearNum, curMonthNum] = todayIso.split('-').map(Number);
  const monthlyProgress = employee
    ? computeEmployeeMonthlyProgress({
        year: curYearNum || new Date().getFullYear(),
        month1To12: curMonthNum || 1,
        employee,
        records: historyRecords,
        holidays,
        workingDayOverrides,
        workingDaysMode: appConfig.working_days_mode ?? 'mon_sat',
        todayIso,
      })
    : null;

  const handlePressCheckin = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveHistory(null);
    setCalendarOpen(false);
    if (isHolidayLocked) {
      setActiveAction(null);
      setActionNotice(
        `Complete Holiday (${todayHolidayStatus.holidayName ?? 'Holiday'}): Attendance is closed today.`
      );
      return;
    }
    if (hasCheckedInToday) {
      setActiveAction(null);
      setActionNotice(
        `Today's Check-In was already recorded at ${formatIstDateTime(todayRecord?.checkin_at)} IST.`
      );
      return;
    }
    setActiveAction('checkin');
  };

  const handlePressCheckout = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveHistory(null);
    setCalendarOpen(false);
    if (isHolidayLocked) {
      setActiveAction(null);
      setActionNotice(
        `Complete Holiday (${todayHolidayStatus.holidayName ?? 'Holiday'}): Attendance is closed today.`
      );
      return;
    }
    if (!hasCheckedInToday) {
      setActiveAction(null);
      setActionNotice(
        'Please complete today\'s Check-In first before starting Check-Out.'
      );
      return;
    }
    if (hasCheckedOutToday) {
      setActiveAction(null);
      setActionNotice(
        `Today's Check-Out was already recorded at ${formatIstDateTime(todayRecord?.checkout_at)} IST.`
      );
      return;
    }
    setActiveAction('checkout');
  };

  const scrollRefIntoView = (ref: React.RefObject<HTMLDivElement | null>) => {
    setTimeout(() => {
      ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const handlePressHistory = (mode: StaffHistoryMode) => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setCalendarOpen(false);
    setActiveHistory((prev) => (prev === mode ? null : mode));
    void refreshHistoryOnly();
  };

  const handlePressCalendar = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setActiveHistory(null);
    setCalendarOpen((prev) => !prev);
  };

  const handleOpenCalendarFromStanding = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setActiveHistory(null);
    setCalendarOpen(true);
    scrollRefIntoView(calendarSectionRef);
  };

  const quickMenuItems = employee
    ? [
        {
          id: 'quick-action',
          label: 'Check-In / Check-Out',
          onClick: () => {
            if (isHolidayLocked) {
              setActionNotice(
                `Complete Holiday (${todayHolidayStatus.holidayName ?? 'Holiday'}): Attendance is closed today.`
              );
              return;
            }
            if (!hasCheckedInToday) {
              handlePressCheckin();
              scrollRefIntoView(actionSectionRef);
            } else if (!hasCheckedOutToday) {
              handlePressCheckout();
              scrollRefIntoView(actionSectionRef);
            } else {
              setActiveAction(null);
              setActiveHistory(null);
              setCalendarOpen(false);
              scrollRefIntoView(actionSectionRef);
            }
          },
        },
        {
          id: 'quick-history',
          label: 'Check-In & Out History',
          onClick: () => {
            setActionNotice(null);
            setActionSuccess(null);
            setActiveAction(null);
            setCalendarOpen(false);
            setActiveHistory('full');
            void refreshHistoryOnly();
            scrollRefIntoView(historySectionRef);
          },
        },
        {
          id: 'quick-calendar',
          label: 'Attendance & Holiday Calendar',
          onClick: handleOpenCalendarFromStanding,
        },
      ]
    : undefined;

  const todaySchoolName =
    schools.find((s) => s.id === todayRecord?.school_id)?.name ??
    assignedSchool?.name ??
    'Selected School';

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-[env(safe-area-inset-bottom,0px)] text-[#0F172A]">
      <InstitutionalHeader
        session={session}
        subtitle="STATE HEADQUARTERS · FIELD STAFF"
        badgeText={employee?.hsg_id ?? 'ONBOARDING'}
        onSignOut={handleSignOutWithDraftClear}
        quickMenuItems={quickMenuItems}
      />

      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-5 sm:px-6 sm:py-6">
        {loadError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
          >
            {loadError}
          </div>
        )}

        {loadingData ? (
          <PortalCardSkeleton />
        ) : !employee ? (
          <ProfileSetupCard
            session={session}
            employee={null}
            schools={schools}
            onboardingMode={appConfig.onboarding_mode}
            onSaved={async () => {
              await onRefreshProfile();
            }}
          />
        ) : (
          <>
            {/* 1. Employee Profile Box */}
            <section
              data-testid="scoutmaster-profile-box"
              className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#0B2545]">
                      {employee.full_name}
                    </h2>
                    <StatusBadge variant="success">Approved</StatusBadge>
                    <StatusBadge variant="neutral">Logged In</StatusBadge>
                    {employee.profile_locked && (
                      <StatusBadge variant="neutral">
                        <Lock className="h-3 w-3" />
                        Locked
                      </StatusBadge>
                    )}
                  </div>

                  <p className="text-xs text-slate-600">
                    HSG ID:{' '}
                    <span className="font-semibold tabular-nums text-[#0F172A]">
                      {employee.hsg_id}
                    </span>{' '}
                    · Role:{' '}
                    <span className="font-semibold text-[#0F172A]">
                      {employee.designation}
                    </span>
                    {assignedSchool ? ` · ${assignedSchool.name}` : ''}
                  </p>
                </div>

                {appConfig.allow_field_profile_edit && (
                  <button
                    type="button"
                    onClick={() => setEditDrawerOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {editDrawerOpen ? 'Close Editor' : 'Edit Profile'}
                  </button>
                )}
              </div>
            </section>

            {appConfig.allow_field_profile_edit && editDrawerOpen && (
              <ProfileSetupCard
                session={session}
                employee={employee}
                schools={schools}
                onboardingMode={appConfig.onboarding_mode}
                isEditMode
                onSaved={async () => {
                  setEditDrawerOpen(false);
                  await onRefreshProfile();
                }}
                onCancel={() => setEditDrawerOpen(false)}
              />
            )}

                {/* 2. Check-In / Check-Out Box + 4 Options Below */}
                <section
                  data-testid="scoutmaster-action-box"
                  className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
                >
                  {isHolidayLocked ? (
                    <div
                      data-testid="holiday-lock-banner"
                      role="status"
                      className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-3.5 text-xs text-slate-700"
                    >
                      <p className="font-bold text-[#0B2545]">
                        Complete Holiday Today —{' '}
                        {todayHolidayStatus.holidayName ?? 'Holiday'}
                      </p>
                      <p className="mt-1 text-slate-600">
                        Check-In, Check-Out, live camera, and GPS verification are closed today. Your Calendar and attendance history remain available below.
                      </p>
                    </div>
                  ) : todayHolidayStatus.isWorkingOverride ? (
                    <div
                      role="status"
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#15803D]"
                    >
                      Declared Working Day: {todayHolidayStatus.overrideReason}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      data-testid="staff-checkin-btn"
                      disabled={isHolidayLocked}
                      onClick={handlePressCheckin}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        isHolidayLocked
                          ? 'border-slate-200 bg-slate-100 text-slate-500'
                          : activeAction === 'checkin'
                            ? 'border-[#0B2545] bg-[#0B2545] text-white'
                            : hasCheckedInToday
                              ? 'border-emerald-200 bg-emerald-50 text-[#0F172A] hover:bg-emerald-100/70'
                              : 'border-[#0B2545] bg-[#0B2545] text-white hover:bg-[#133560]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <LogIn className="h-5 w-5 shrink-0" />
                        <div>
                          <div className="text-sm font-bold">Check-In</div>
                          <div
                            className={`text-[11px] ${
                              isHolidayLocked
                                ? 'text-slate-500'
                                : activeAction === 'checkin' || !hasCheckedInToday
                                  ? 'text-slate-200'
                                  : 'text-[#15803D]'
                            }`}
                          >
                            {isHolidayLocked
                              ? 'Closed — Holiday'
                              : hasCheckedInToday
                                ? `Recorded ${formatIstDateTime(todayRecord?.checkin_at)} IST`
                                : drafts.checkin?.photoDataUrl
                                  ? 'Saved selfie draft ready · tap to resume'
                                  : 'Start camera + GPS check-in'}
                          </div>
                        </div>
                      </div>
                      {hasCheckedInToday && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid="staff-checkout-btn"
                      disabled={isHolidayLocked}
                      onClick={handlePressCheckout}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        isHolidayLocked
                          ? 'border-slate-200 bg-slate-100 text-slate-500'
                          : activeAction === 'checkout'
                            ? 'border-[#0B2545] bg-[#0B2545] text-white'
                            : hasCheckedOutToday
                              ? 'border-emerald-200 bg-emerald-50 text-[#0F172A] hover:bg-emerald-100/70'
                              : hasCheckedInToday
                                ? 'border-[#0B2545] bg-[#0B2545] text-white hover:bg-[#133560]'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <LogOut className="h-5 w-5 shrink-0" />
                        <div>
                          <div className="text-sm font-bold">Check-Out</div>
                          <div
                            className={`text-[11px] ${
                              isHolidayLocked
                                ? 'text-slate-500'
                                : activeAction === 'checkout' ||
                                    (hasCheckedInToday && !hasCheckedOutToday)
                                  ? 'text-slate-200'
                                  : hasCheckedOutToday
                                    ? 'text-[#15803D]'
                                    : 'text-slate-500'
                            }`}
                          >
                            {isHolidayLocked
                              ? 'Closed — Holiday'
                              : hasCheckedOutToday
                                ? `Recorded ${formatIstDateTime(todayRecord?.checkout_at)} IST`
                                : hasCheckedInToday
                                  ? drafts.checkout?.photoDataUrl
                                    ? 'Saved selfie draft ready · tap to resume'
                                    : 'Start camera + GPS check-out'
                                  : 'Complete Check-In first'}
                          </div>
                        </div>
                      </div>
                      {hasCheckedOutToday && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                    </button>
                  </div>

                  {/* Three History Buttons + Calendar Option */}
                  <div className="grid grid-cols-1 gap-2 border-t border-[#E2E8F0] pt-3 sm:grid-cols-4">
                    <button
                      type="button"
                      data-testid="staff-checkin-history-btn"
                      onClick={() => handlePressHistory('checkin')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        activeHistory === 'checkin'
                          ? 'border-[#0B2545] bg-[#0B2545] text-white'
                          : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <History className="h-3.5 w-3.5" />
                      Check-In History
                    </button>

                    <button
                      type="button"
                      data-testid="staff-checkout-history-btn"
                      onClick={() => handlePressHistory('checkout')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        activeHistory === 'checkout'
                          ? 'border-[#0B2545] bg-[#0B2545] text-white'
                          : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <History className="h-3.5 w-3.5" />
                      Check-Out History
                    </button>

                    <button
                      type="button"
                      data-testid="staff-full-history-btn"
                      onClick={() => handlePressHistory('full')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        activeHistory === 'full'
                          ? 'border-[#0B2545] bg-[#0B2545] text-white'
                          : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      Full History
                    </button>

                    <button
                      type="button"
                      data-testid="staff-calendar-btn"
                      onClick={handlePressCalendar}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                        calendarOpen
                          ? 'border-[#0B2545] bg-[#0B2545] text-white'
                          : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      Calendar
                    </button>
                  </div>

                  {actionNotice && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
                    >
                      {actionNotice}
                    </div>
                  )}

                  {actionSuccess && (
                    <div
                      data-testid="attendance-coordination-success"
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#15803D]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{actionSuccess}</span>
                    </div>
                  )}
                </section>

                {/* Active Check-In / Check-Out Process */}
                {!isHolidayLocked && activeAction !== null && (
                  <div ref={actionSectionRef}>
                    <AttendanceActionCard
                      key={activeAction}
                      session={session}
                      employee={employee}
                      schools={schools}
                      todayRecord={todayRecord}
                      maxAccuracyMeters={appConfig.max_gps_accuracy_meters ?? 150}
                      fullDayCheckoutAfterIst={
                        appConfig.full_day_checkout_after_ist ?? '15:30'
                      }
                      enforceAssignedSchool={
                        appConfig.enforce_assigned_school ?? false
                      }
                      requestedAction={activeAction}
                      draft={drafts[activeAction] ?? null}
                      onDraftChange={(nextDraft) =>
                        handleDraftChange(activeAction, nextDraft)
                      }
                      onClose={() => setActiveAction(null)}
                      onAttendanceUpdated={async (record) => {
                        const completedAction = activeAction;
                        setTodayRecord(record);
                        setActiveAction(null);
                        if (completedAction) {
                          setDrafts((prev) => {
                            const next = { ...prev };
                            delete next[completedAction];
                            return next;
                          });
                        }
                        if (completedAction === 'checkin' && record?.checkin_at) {
                          const msg = `Check-In recorded at ${formatIstDateTime(record.checkin_at)} IST. Live selfie uploaded — thank you for your coordination.`;
                          setActionSuccess(msg);
                          showToast({
                            variant: 'success',
                            title: 'Check-In Recorded',
                            description: msg,
                          });
                        } else if (
                          completedAction === 'checkout' &&
                          record?.checkout_at
                        ) {
                          const msg = `Check-Out recorded at ${formatIstDateTime(record.checkout_at)} IST. Live selfie uploaded — thank you for your coordination.`;
                          setActionSuccess(msg);
                          showToast({
                            variant: 'success',
                            title: 'Check-Out Completed',
                            description: msg,
                          });
                        }
                        await loadPortalData();
                      }}
                      onTrackEvent={trackEvent}
                    />
                  </div>
                )}

                {activeHistory !== null && (
                  <div ref={historySectionRef}>
                    <StaffHistoryPanel
                      mode={activeHistory}
                      records={historyRecords}
                      schools={schools}
                      loading={loadingHistory}
                      onRefresh={refreshHistoryOnly}
                      onClose={() => setActiveHistory(null)}
                    />
                  </div>
                )}

                {calendarOpen && (
                  <div ref={calendarSectionRef}>
                    <AttendanceCalendar
                      employee={employee}
                      records={historyRecords}
                      schools={schools}
                      holidays={holidays}
                      workingDayOverrides={workingDayOverrides}
                      workingDaysMode={appConfig.working_days_mode ?? 'mon_sat'}
                      onClose={() => setCalendarOpen(false)}
                    />
                  </div>
                )}

                {/* 3. Today's Attendance Box (Completed or Pending) */}
                <section
                  ref={actionSectionRef}
                  data-testid="todays-attendance-box"
                >
                  {hasCheckedInToday && hasCheckedOutToday && todayRecord ? (
                    <OfficialPunchReceiptCard
                      employee={employee}
                      todayRecord={todayRecord}
                      schoolName={todaySchoolName}
                    />
                  ) : (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-[#0B2545]" />
                          <h3 className="text-sm font-bold text-[#0B2545]">
                            Today&apos;s Attendance
                          </h3>
                        </div>
                        <StatusBadge
                          variant={
                            isHolidayLocked
                              ? 'neutral'
                              : hasCheckedInToday
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {isHolidayLocked
                            ? 'Holiday Closed'
                            : hasCheckedInToday
                              ? 'Check-Out Pending'
                              : 'Pending'}
                        </StatusBadge>
                      </div>

                      {isHolidayLocked ? (
                        <p className="mt-3 text-xs text-slate-600">
                          Today ({todayIso}) is declared a complete holiday (
                          {todayHolidayStatus.holidayName ?? 'Holiday'}). No check-in or check-out is required.
                        </p>
                      ) : hasCheckedInToday && todayRecord ? (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="space-y-1 text-slate-600">
                            <p>
                              Check-In recorded at{' '}
                              <span className="font-semibold tabular-nums text-[#0F172A]">
                                {formatIstDateTime(todayRecord.checkin_at)} IST
                              </span>{' '}
                              · {todaySchoolName} (
                              {todayRecord.attendance_type === 'full_day'
                                ? 'Full Day'
                                : 'Half Day'}
                              )
                            </p>
                            <p className="text-[11px] text-amber-700">
                              Check-Out is still pending for today ({todayIso}).
                            </p>
                          </div>
                          {activeAction !== 'checkout' && (
                            <button
                              type="button"
                              onClick={handlePressCheckout}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#133560]"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              Complete Check-Out
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <p className="text-slate-600">
                            Attendance for{' '}
                            <span className="font-semibold tabular-nums text-[#0F172A]">
                              {todayIso}
                            </span>{' '}
                            is currently{' '}
                            <span className="font-semibold text-[#0F172A]">
                              Pending
                            </span>
                            . Tap Check-In above to verify GPS &amp; live selfie.
                          </p>
                          {activeAction !== 'checkin' && (
                            <button
                              type="button"
                              onClick={handlePressCheckin}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#133560]"
                            >
                              <LogIn className="h-3.5 w-3.5" />
                              Start Check-In
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 4. Monthly Progress · Streak · Rank */}
                {monthlyProgress && (
                  <EmployeeStandingCard
                    designation={employee.designation}
                    workingDaysInScope={monthlyProgress.workingDaysInScope}
                    daysWorked={monthlyProgress.daysWorked}
                    fullDays={monthlyProgress.fullDays}
                    halfDays={monthlyProgress.halfDays}
                    missedDays={monthlyProgress.missedDays}
                    attendancePct={monthlyProgress.attendancePct}
                    streak={monthlyProgress.streak}
                    standing={standing}
                    onOpenCalendar={handleOpenCalendarFromStanding}
                  />
                )}
          </>
        )}
      </main>
    </div>
  );
};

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
  ShieldCheck,
  User,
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
import { RequestDocModal } from '../../components/employee/RequestDocModal';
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
  const [docModalRecord, setDocModalRecord] =
    useState<AttendanceRecord | null>(null);
  const [docSubmitting, setDocSubmitting] = useState<boolean>(false);
  const [docError, setDocError] = useState<string | null>(null);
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

  const [dpdpConsentBusy, setDpdpConsentBusy] = useState(false);
  const [dpdpConsentError, setDpdpConsentError] = useState<string | null>(null);
  const profileSectionRef = useRef<HTMLElement | null>(null);

  const handleAcceptDpdpConsent = async () => {
    setDpdpConsentBusy(true);
    setDpdpConsentError(null);
    try {
      await dataClient.recordMyDpdpConsent('2026-12-v1');
      await onRefreshProfile();
      showToast({
        variant: 'success',
        title: 'Privacy Notice Recorded',
        description: 'DPDP Act 2023 attendance verification consent saved.',
      });
    } catch (err) {
      setDpdpConsentError(
        err instanceof Error
          ? err.message
          : 'Failed to record privacy consent.'
      );
    } finally {
      setDpdpConsentBusy(false);
    }
  };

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
  const hasCompletedToday = Boolean(
    todayRecord?.checkin_at &&
      (todayRecord?.checkout_at || todayRecord?.doc_closure_status === 'approved')
  );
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
    setCalendarOpen(false);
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
              ref={profileSectionRef}
              data-testid="scoutmaster-profile-box"
              className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-bold uppercase text-[#0B2545] sm:h-11 sm:w-11 sm:text-sm"
                  >
                    {employee.full_name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part.charAt(0))
                      .join('') || 'SG'}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                      <h2
                        data-testid="scoutmaster-profile-name"
                        className="min-w-0 break-words text-[15px] font-bold leading-snug text-[#0B2545] sm:text-base"
                      >
                        {employee.full_name}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge variant="success">Approved</StatusBadge>
                        <StatusBadge variant="neutral">Logged In</StatusBadge>
                        {employee.profile_locked && (
                          <StatusBadge variant="neutral">
                            <Lock className="h-3 w-3" />
                            Locked
                          </StatusBadge>
                        )}
                      </div>
                    </div>

                    <p className="break-words text-xs leading-relaxed text-slate-600">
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
                </div>

                {appConfig.allow_field_profile_edit && (
                  <button
                    type="button"
                    onClick={() => setEditDrawerOpen((prev) => !prev)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] sm:px-3"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {editDrawerOpen ? 'Close Editor' : 'Edit Profile'}
                    </span>
                    <span className="sm:hidden">
                      {editDrawerOpen ? 'Close' : 'Edit'}
                    </span>
                  </button>
                )}
              </div>
            </section>

            {/* First-Login DPDP Act 2023 Purpose & Selfie Retention Notice (when explicitly unset) */}
            {employee.dpdp_consent_at === null && (
              <section
                data-testid="dpdp-first-login-banner"
                role="region"
                aria-label="DPDP Act 2023 Data Notice"
                className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-slate-800 shadow-sm sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0B2545]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <h3 className="text-sm font-bold text-[#0B2545]">
                      First-Login Data &amp; Privacy Notice (DPDP Act 2023)
                    </h3>
                    <p className="leading-relaxed text-slate-700">
                      Your Google account identity, GPS verification coordinates,
                      and live check-in/check-out selfies are collected strictly
                      for{' '}
                      <strong>
                        employment/volunteer duty verification for HSG Telangana
                      </strong>{' '}
                      (not analytics or third-party sharing). Live selfie photos
                      expire automatically after{' '}
                      <strong>{appConfig.selfie_retention_days ?? 90} days</strong>
                      , separately from your operational attendance register.
                      Grievance Officer:{' '}
                      <a
                        href="mailto:hindustanscoutsandguidestg@gmail.com"
                        className="font-semibold text-[#0B2545] underline"
                      >
                        hindustanscoutsandguidestg@gmail.com
                      </a>{' '}
                      ·{' '}
                      <a
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#0B2545] underline"
                      >
                        Privacy Policy
                      </a>
                      .
                    </p>
                    {dpdpConsentError && (
                      <p className="font-semibold text-red-700">
                        {dpdpConsentError}
                      </p>
                    )}
                    <button
                      type="button"
                      data-testid="dpdp-consent-accept-btn"
                      disabled={dpdpConsentBusy}
                      onClick={() => void handleAcceptDpdpConsent()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
                    >
                      {dpdpConsentBusy
                        ? 'Recording Consent...'
                        : 'I Agree & Continue'}
                    </button>
                  </div>
                </div>
              </section>
            )}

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

                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      data-testid="staff-checkin-btn"
                      disabled={isHolidayLocked}
                      onClick={handlePressCheckin}
                      className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:py-3.5 ${
                        isHolidayLocked
                          ? 'border-slate-200 bg-slate-100 text-slate-500'
                          : activeAction === 'checkin'
                            ? 'border-[#0B2545] bg-[#0B2545] text-white'
                            : hasCheckedInToday
                              ? 'border-emerald-200 bg-emerald-50 text-[#0F172A] hover:bg-emerald-100/70'
                              : 'border-[#0B2545] bg-[#0B2545] text-white hover:bg-[#133560]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <LogIn className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold sm:text-sm">Check-In</div>
                          <div
                            className={`text-[10px] leading-tight sm:text-[11px] ${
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
                                  : 'Camera + GPS check-in'}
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
                      className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:py-3.5 ${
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
                      onRequestDocClosure={(rec) => {
                        setDocError(null);
                        setDocModalRecord(rec);
                      }}
                      onClose={() => setCalendarOpen(false)}
                    />
                  </div>
                )}

                {/* 3. Today's Attendance Box (Completed or Pending) */}
                <section
                  ref={actionSectionRef}
                  data-testid="todays-attendance-box"
                >
                  {hasCompletedToday && todayRecord ? (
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
                              ? todayRecord?.doc_closure_status === 'pending'
                                ? 'Pending Check-Out · DOC Requested'
                                : 'Pending Check-Out'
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
                            <p className="text-[11px] font-medium text-[#B45309]">
                              Calendar status is{' '}
                              <span className="font-bold">Pending Check-Out</span>{' '}
                              (not Full Day) until you complete Check-Out or State HQ Admin approves a DOC closure request.
                            </p>
                            {todayRecord.doc_closure_status === 'pending' && (
                              <p
                                data-testid="todays-doc-pending-note"
                                className="text-[11px] font-semibold text-[#92400E]"
                              >
                                Request DOC submitted · Awaiting State HQ Admin review.
                              </p>
                            )}
                            {todayRecord.doc_closure_status === 'rejected' && (
                              <p className="text-[11px] font-semibold text-rose-700">
                                Previous Request DOC was rejected
                                {todayRecord.doc_review_notes
                                  ? `: ${todayRecord.doc_review_notes}`
                                  : '.'}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {todayRecord.doc_closure_status !== 'pending' && (
                              <button
                                type="button"
                                data-testid="todays-request-doc-btn"
                                onClick={() => {
                                  setDocError(null);
                                  setDocModalRecord(todayRecord);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E] hover:bg-amber-100"
                              >
                                <ClipboardList className="h-3.5 w-3.5" />
                                {todayRecord.doc_closure_status === 'rejected'
                                  ? 'Request DOC Again'
                                  : 'Request DOC'}
                              </button>
                            )}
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

      {/* Mobile Concept A: Fixed Pure-White 4-Tab Bottom Navigation Bar (<640px) */}
      {employee && (
        <nav
          aria-label="Mobile staff navigation"
          data-testid="scoutmaster-mobile-bottom-nav"
          className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[#E2E8F0] bg-white pb-[env(safe-area-inset-bottom,0px)] sm:hidden"
        >
          <div className="grid grid-cols-4">
            <button
              type="button"
              data-testid="scoutmaster-mobile-tab-punch"
              onClick={() => {
                if (!isHolidayLocked && !hasCheckedInToday) {
                  handlePressCheckin();
                } else if (!isHolidayLocked && !hasCheckedOutToday) {
                  handlePressCheckout();
                } else {
                  setCalendarOpen(false);
                  setActiveHistory(null);
                }
                scrollRefIntoView(actionSectionRef);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[10px] font-semibold transition ${
                !calendarOpen && activeHistory === null
                  ? 'border-[#0B2545] text-[#0B2545]'
                  : 'border-transparent text-slate-500 hover:text-[#0B2545]'
              }`}
            >
              <LogIn className="h-4 w-4" />
              <span>Punch</span>
            </button>

            <button
              type="button"
              data-testid="scoutmaster-mobile-tab-history"
              onClick={() => {
                setActionNotice(null);
                setActionSuccess(null);
                setActiveAction(null);
                setCalendarOpen(false);
                setActiveHistory('full');
                void refreshHistoryOnly();
                scrollRefIntoView(historySectionRef);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[10px] font-semibold transition ${
                !calendarOpen && activeHistory !== null
                  ? 'border-[#0B2545] text-[#0B2545]'
                  : 'border-transparent text-slate-500 hover:text-[#0B2545]'
              }`}
            >
              <History className="h-4 w-4" />
              <span>History</span>
            </button>

            <button
              type="button"
              data-testid="scoutmaster-mobile-tab-calendar"
              onClick={handleOpenCalendarFromStanding}
              className={`flex flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[10px] font-semibold transition ${
                calendarOpen
                  ? 'border-[#0B2545] text-[#0B2545]'
                  : 'border-transparent text-slate-500 hover:text-[#0B2545]'
              }`}
            >
              <CalendarDays className="h-4 w-4" />
              <span>Calendar</span>
            </button>

            <button
              type="button"
              data-testid="scoutmaster-mobile-tab-profile"
              onClick={() => {
                setCalendarOpen(false);
                setActiveHistory(null);
                setActiveAction(null);
                profileSectionRef.current?.scrollIntoView?.({
                  behavior: 'smooth',
                  block: 'start',
                });
              }}
              className="flex flex-col items-center justify-center gap-0.5 border-t-2 border-transparent py-2 text-[10px] font-semibold text-slate-500 transition hover:text-[#0B2545]"
            >
              <User className="h-4 w-4" />
              <span>Profile</span>
            </button>
          </div>
        </nav>
      )}
      {docModalRecord && (
        <RequestDocModal
          record={docModalRecord}
          schoolName={
            schools.find((s) => s.id === docModalRecord.school_id)?.name ??
            docModalRecord.school_id
          }
          submitting={docSubmitting}
          error={docError}
          onClose={() => {
            if (!docSubmitting) {
              setDocModalRecord(null);
              setDocError(null);
            }
          }}
          onSubmit={async ({ attendanceId, reason, requestedType }) => {
            setDocSubmitting(true);
            setDocError(null);
            try {
              const res = await dataClient.requestDocCheckoutClosure({
                attendanceId,
                reason,
                requestedType,
              });
              if (!res.success) {
                setDocError(res.error ?? 'Unable to submit Request DOC.');
                return;
              }
              if (res.record) {
                if (todayRecord?.id === res.record.id) {
                  setTodayRecord(res.record);
                }
                setHistoryRecords((prev) =>
                  prev.map((item) =>
                    item.id === res.record!.id ? res.record! : item
                  )
                );
              }
              setDocModalRecord(null);
              showToast({
                variant: 'success',
                title: 'Request DOC Submitted',
                description:
                  'Your pending check-out closure request was sent to State HQ Admin for verification.',
              });
              await loadPortalData();
            } catch (err) {
              setDocError(
                err instanceof Error
                  ? err.message
                  : 'Unable to submit Request DOC.'
              );
            } finally {
              setDocSubmitting(false);
            }
          }}
        />
      )}
    </div>
  );
};

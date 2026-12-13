import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Edit3,
  History,
  Lock,
  LogIn,
  LogOut,
} from 'lucide-react';
import { InstitutionalHeader } from '../../components/common/InstitutionalHeader';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AttendanceActionCard } from '../../components/employee/AttendanceActionCard';
import { ProfileSetupCard } from '../../components/employee/ProfileSetupCard';
import {
  StaffHistoryPanel,
  type StaffHistoryMode,
} from '../../components/employee/StaffHistoryPanel';
import { useAppTelemetry } from '../../hooks/useAppTelemetry';
import { dataClient } from '../../services/dataClient';
import { formatIstDateTime } from '../../services/monthlyReport';
import type {
  AppConfig,
  AttendanceActionType,
  AttendanceRecord,
  AuthSession,
  Employee,
  School,
} from '../../types/domain';
import { AccessPendingPage } from '../AccessPendingPage';

export interface EmployeePortalProps {
  session: AuthSession;
  employee: Employee | null;
  appConfig: AppConfig;
  onRefreshProfile: () => Promise<void>;
  onSignOut: () => void;
}

export const EmployeePortal: React.FC<EmployeePortalProps> = ({
  session,
  employee,
  appConfig,
  onRefreshProfile,
  onSignOut,
}) => {
  const { trackEvent } = useAppTelemetry(session);
  const [schools, setSchools] = useState<School[]>([]);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [historyRecords, setHistoryRecords] = useState<AttendanceRecord[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editDrawerOpen, setEditDrawerOpen] = useState<boolean>(false);

  const [activeAction, setActiveAction] = useState<AttendanceActionType | null>(
    null
  );
  const [activeHistory, setActiveHistory] = useState<StaffHistoryMode | null>(
    null
  );
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const loadPortalData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const [activeSchools, today, allMine] = await Promise.all([
        dataClient.listSchools(false),
        employee
          ? dataClient.getTodayAttendance(employee.id)
          : Promise.resolve(null),
        employee
          ? dataClient.listAttendanceRecords({ employeeId: employee.id })
          : Promise.resolve([]),
      ]);
      setSchools(activeSchools);
      setTodayRecord(today);
      setHistoryRecords(allMine);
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

  const handlePressCheckin = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveHistory(null);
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

  const handlePressHistory = (mode: StaffHistoryMode) => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setActiveHistory((prev) => (prev === mode ? null : mode));
    void refreshHistoryOnly();
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <InstitutionalHeader
        session={session}
        subtitle="STATE HEADQUARTERS · FIELD STAFF"
        badgeText={employee?.hsg_id ?? 'ONBOARDING'}
        onSignOut={onSignOut}
      />

      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6">
        {loadError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
          >
            {loadError}
          </div>
        )}

        {!employee ? (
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
            <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#0B2545]">
                      {employee.full_name}
                    </h2>
                    <StatusBadge variant="success">Approved</StatusBadge>
                    {employee.profile_locked && (
                      <StatusBadge variant="neutral">
                        <Lock className="h-3 w-3" />
                        Locked
                      </StatusBadge>
                    )}
                  </div>

                  <p className="text-xs text-slate-600">
                    <span className="font-semibold tabular-nums text-[#0F172A]">
                      {employee.hsg_id}
                    </span>{' '}
                    · {employee.designation}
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

            {loadingData ? (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-xs font-medium text-slate-500 shadow-sm">
                Loading assigned school and attendance status...
              </div>
            ) : (
              <>
                {/* Primary Scoutmaster Actions + 3 History Buttons */}
                <section className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      data-testid="staff-checkin-btn"
                      onClick={handlePressCheckin}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left transition ${
                        activeAction === 'checkin'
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
                              activeAction === 'checkin' || !hasCheckedInToday
                                ? 'text-slate-200'
                                : 'text-[#15803D]'
                            }`}
                          >
                            {hasCheckedInToday
                              ? `Recorded ${formatIstDateTime(todayRecord?.checkin_at)} IST`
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
                      onClick={handlePressCheckout}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3.5 text-left transition ${
                        activeAction === 'checkout'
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
                              activeAction === 'checkout' ||
                              (hasCheckedInToday && !hasCheckedOutToday)
                                ? 'text-slate-200'
                                : hasCheckedOutToday
                                  ? 'text-[#15803D]'
                                  : 'text-slate-500'
                            }`}
                          >
                            {hasCheckedOutToday
                              ? `Recorded ${formatIstDateTime(todayRecord?.checkout_at)} IST`
                              : hasCheckedInToday
                                ? 'Start camera + GPS check-out'
                                : 'Complete Check-In first'}
                          </div>
                        </div>
                      </div>
                      {hasCheckedOutToday && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                    </button>
                  </div>

                  {/* Three History Buttons Below Check-In / Check-Out */}
                  <div className="grid grid-cols-1 gap-2 border-t border-[#E2E8F0] pt-3 sm:grid-cols-3">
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
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#15803D]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{actionSuccess}</span>
                    </div>
                  )}
                </section>

                {/* Active Check-In / Check-Out Process or Completed Summary */}
                {(activeAction !== null ||
                  (hasCheckedInToday && hasCheckedOutToday && !activeHistory)) && (
                  <AttendanceActionCard
                    key={activeAction ?? 'completed-today'}
                    session={session}
                    employee={employee}
                    schools={schools}
                    todayRecord={todayRecord}
                    requestedAction={activeAction ?? undefined}
                    onClose={
                      activeAction !== null
                        ? () => setActiveAction(null)
                        : undefined
                    }
                    onAttendanceUpdated={async (record) => {
                      const completedAction = activeAction;
                      setTodayRecord(record);
                      setActiveAction(null);
                      if (completedAction === 'checkin' && record?.checkin_at) {
                        setActionSuccess(
                          `Check-In recorded at ${formatIstDateTime(record.checkin_at)} IST.`
                        );
                      } else if (
                        completedAction === 'checkout' &&
                        record?.checkout_at
                      ) {
                        setActionSuccess(
                          `Check-Out recorded at ${formatIstDateTime(record.checkout_at)} IST.`
                        );
                      }
                      await loadPortalData();
                    }}
                    onTrackEvent={trackEvent}
                  />
                )}

                {activeHistory !== null && (
                  <StaffHistoryPanel
                    mode={activeHistory}
                    records={historyRecords}
                    schools={schools}
                    loading={loadingHistory}
                    onRefresh={refreshHistoryOnly}
                    onClose={() => setActiveHistory(null)}
                  />
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
};

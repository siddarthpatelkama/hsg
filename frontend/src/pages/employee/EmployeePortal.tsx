import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Lock } from 'lucide-react';
import { DevPreviewBanner } from '../../components/common/DevPreviewBanner';
import { InstitutionalHeader } from '../../components/common/InstitutionalHeader';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AttendanceActionCard } from '../../components/employee/AttendanceActionCard';
import { ProfileSetupCard } from '../../components/employee/ProfileSetupCard';
import { useAppTelemetry } from '../../hooks/useAppTelemetry';
import { dataClient } from '../../services/dataClient';
import type {
  AppConfig,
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
  onSwitchDevAccount?: (email: string, name?: string) => Promise<void>;
}

export const EmployeePortal: React.FC<EmployeePortalProps> = ({
  session,
  employee,
  appConfig,
  onRefreshProfile,
  onSignOut,
  onSwitchDevAccount,
}) => {
  const { trackEvent } = useAppTelemetry(session);
  const [schools, setSchools] = useState<School[]>([]);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editDrawerOpen, setEditDrawerOpen] = useState<boolean>(false);

  const loadPortalData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const [activeSchools, today] = await Promise.all([
        dataClient.listSchools(false),
        employee
          ? dataClient.getTodayAttendance(employee.id)
          : Promise.resolve(null),
      ]);
      setSchools(activeSchools);
      setTodayRecord(today);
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

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  if (
    (!employee && appConfig.onboarding_mode === 'pre_registered_only') ||
    employee?.approval_status === 'pending' ||
    employee?.approval_status === 'suspended'
  ) {
    return (
      <>
        <DevPreviewBanner
          session={session}
          onSwitchAccount={onSwitchDevAccount}
        />
        <AccessPendingPage
          session={session}
          employee={employee}
          onboardingMode={appConfig.onboarding_mode}
          onSignOut={onSignOut}
          onRetry={onRefreshProfile}
        />
      </>
    );
  }

  const assignedSchool = schools.find(
    (s) => s.id === employee?.assigned_school_id
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <DevPreviewBanner
        session={session}
        onSwitchAccount={onSwitchDevAccount}
      />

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
              <AttendanceActionCard
                session={session}
                employee={employee}
                schools={schools}
                todayRecord={todayRecord}
                onAttendanceUpdated={async (record) => {
                  setTodayRecord(record);
                  await loadPortalData();
                }}
                onTrackEvent={trackEvent}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
};

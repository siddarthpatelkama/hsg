import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { InstitutionalHeader } from '../components/common/InstitutionalHeader';
import { StatusBadge } from '../components/common/StatusBadge';
import type { AuthSession, Employee, OnboardingMode } from '../types/domain';

export interface AccessPendingPageProps {
  session: AuthSession;
  employee: Employee | null;
  onboardingMode: OnboardingMode;
  onSignOut: () => void;
  onRetry: () => Promise<void>;
}

export const AccessPendingPage: React.FC<AccessPendingPageProps> = ({
  session,
  employee,
  onboardingMode,
  onSignOut,
  onRetry,
}) => {
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  const isSuspended = employee?.approval_status === 'suspended';
  const isPendingApproval = employee?.approval_status === 'pending';
  const isPreRegRequired =
    !employee && onboardingMode === 'pre_registered_only';

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-[env(safe-area-inset-bottom,0px)] text-[#0F172A]">
      <InstitutionalHeader
        session={session}
        badgeText={
          isSuspended
            ? 'ACCOUNT SUSPENDED'
            : isPendingApproval
              ? 'APPROVAL PENDING'
              : 'PRE-REGISTRATION REQUIRED'
        }
        onSignOut={onSignOut}
      />

      <main className="mx-auto max-w-xl px-3 py-5 sm:px-6 sm:py-10">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-4">
            <h2 className="text-base font-bold text-[#0B2545]">
              {isSuspended
                ? 'Staff Access Suspended'
                : isPreRegRequired
                  ? 'HQ Pre-Registration Required'
                  : 'Profile Awaiting State HQ Approval'}
            </h2>
            <StatusBadge variant={isSuspended ? 'danger' : 'warning'}>
              {isSuspended
                ? 'Suspended'
                : isPreRegRequired
                  ? 'Not Registered'
                  : 'Pending Admin Review'}
            </StatusBadge>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            {isSuspended &&
              'Your staff attendance access has been temporarily suspended by HSG Telangana State Headquarters. Contact the State HQ Admin for reinstatement.'}
            {isPendingApproval &&
              'Your staff profile has been submitted and locked for review. Once the State HQ Admin approves your account in the Staff Directory, check-in and check-out will unlock.'}
            {isPreRegRequired &&
              `The portal is configured in Pre-Registered Staff Only mode. Your Gmail ID (${session.email}) is not yet listed in the HQ Staff Directory.`}
            {!isSuspended &&
              !isPendingApproval &&
              !isPreRegRequired &&
              'Your account is currently awaiting authorization from HSG Telangana State Headquarters.'}
          </p>

          <div className="mt-5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <span className="font-medium text-slate-500">
                  Signed-In Gmail
                </span>
                <p className="mt-0.5 font-semibold text-[#0F172A]">
                  {session.email}
                </p>
              </div>
              {employee && (
                <>
                  <div>
                    <span className="font-medium text-slate-500">
                      Staff Name &amp; HSG ID
                    </span>
                    <p className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                      {employee.full_name} ({employee.hsg_id})
                    </p>
                  </div>
                  <div>
                    <span className="font-medium text-slate-500">
                      Designation
                    </span>
                    <p className="mt-0.5 font-medium text-[#0F172A]">
                      {employee.designation}
                    </p>
                  </div>
                  <div>
                    <span className="font-medium text-slate-500">Status</span>
                    <p className="mt-0.5 font-semibold uppercase text-amber-700">
                      {employee.approval_status}
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-[#F8FAFC]"
            >
              Sign Out / Switch Account
            </button>
            <button
              type="button"
              disabled={retrying}
              onClick={() => void handleRetry()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`}
              />
              {retrying ? 'Checking...' : 'Refresh Approval Status'}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};

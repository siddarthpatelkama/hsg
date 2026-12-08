import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isDevPreviewMode } from '../../services/devPreviewStore';
import { getConfiguredAdminEmail } from '../../services/supabaseClient';
import type { AuthSession } from '../../types/domain';
import { StatusBadge } from './StatusBadge';

export interface DevPreviewBannerProps {
  session: AuthSession | null;
  onSwitchAccount?: (email: string, name?: string) => Promise<void>;
}

const SAMPLE_ACCOUNTS = [
  { label: 'Ramesh (HQ)', email: 'ramesh.scout@gmail.com', name: 'Ramesh Kumar' },
  {
    label: 'Lakshmi (Amberpet)',
    email: 'lakshmi.guide@gmail.com',
    name: 'Lakshmi Devi',
  },
  {
    label: 'Srinivas (Kazipet)',
    email: 'srinivas.doc@gmail.com',
    name: 'Srinivas Rao',
  },
  {
    label: 'Anitha (Pending)',
    email: 'anitha.pending@gmail.com',
    name: 'Anitha Reddy',
  },
];

export const DevPreviewBanner: React.FC<DevPreviewBannerProps> = ({
  session,
  onSwitchAccount,
}) => {
  const [switching, setSwitching] = useState(false);

  if (!isDevPreviewMode()) {
    return null;
  }

  const adminEmail = getConfiguredAdminEmail() || 'admin@hsgtelangana.in';

  const handleSwitch = async (email: string, name?: string) => {
    if (!onSwitchAccount || switching) return;
    setSwitching(true);
    try {
      await onSwitchAccount(email, name);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div
      data-testid="dev-preview-banner"
      className="no-print border-b border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-slate-700"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge variant="warning">Localhost Dev Preview Mode</StatusBadge>
          {session && (
            <span className="font-medium text-[#0F172A]">
              {session.email} ({session.isAdmin ? 'Admin' : 'Staff'})
            </span>
          )}
        </div>

        {onSwitchAccount && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">
              Switch Account:
            </span>
            <button
              type="button"
              disabled={switching}
              onClick={() => void handleSwitch(adminEmail, 'HSG State HQ Admin')}
              className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                session?.email === adminEmail
                  ? 'border-[#0B2545] bg-[#0B2545] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-slate-100'
              }`}
            >
              Admin
            </button>
            {SAMPLE_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={switching}
                onClick={() => void handleSwitch(acct.email, acct.name)}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  session?.email === acct.email
                    ? 'border-[#15803D] bg-[#15803D] text-white'
                    : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {acct.label}
              </button>
            ))}
            {switching && (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-500" />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

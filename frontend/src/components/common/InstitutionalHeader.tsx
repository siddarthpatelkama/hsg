import React from 'react';
import { LogOut } from 'lucide-react';
import type { AuthSession } from '../../types/domain';
import { StatusBadge } from './StatusBadge';

export interface InstitutionalHeaderProps {
  session: AuthSession;
  subtitle?: string;
  badgeText?: string;
  onSignOut: () => void;
  rightSlot?: React.ReactNode;
}

export const InstitutionalHeader: React.FC<InstitutionalHeaderProps> = ({
  session,
  subtitle = 'STATE HEADQUARTERS',
  badgeText,
  onSignOut,
  rightSlot,
}) => {
  const effectiveBadge =
    badgeText ?? (session.isAdmin ? 'HQ ADMIN' : 'FIELD STAFF');

  return (
    <header className="no-print border-b border-[#E2E8F0] bg-white text-[#0F172A]">
      <div className="h-[2px] w-full bg-[#0B2545]" />
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex shrink-0 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="Hindustan Scouts & Guides Telangana Crest"
              className="h-9 w-9 object-contain sm:h-10 sm:w-10"
            />
            <div className="h-6 w-px bg-[#E2E8F0]" />
            <img
              src="/logos/wfis-emblem.png"
              alt="WFIS World Emblem"
              className="h-8 w-8 object-contain sm:h-9 sm:w-9"
            />
          </div>

          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold tracking-tight text-[#0B2545] sm:text-base">
              HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {subtitle}
              </span>
              <StatusBadge
                variant={session.isAdmin ? 'warning' : 'success'}
                className="text-[10px] uppercase tracking-wider"
              >
                {effectiveBadge}
              </StatusBadge>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-2 sm:justify-end sm:border-t-0 sm:pt-0">
          {rightSlot}
          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold text-[#0F172A]">
              {session.displayName}
            </p>
            <p className="text-[11px] text-slate-500">{session.email}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </header>
  );
};

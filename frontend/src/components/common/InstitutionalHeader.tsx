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
    <header className="no-print safe-top-bar border-b border-[#E2E8F0] bg-white text-[#0F172A]">
      <div className="h-[2px] w-full bg-[#0B2545]" />
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 pb-3.5 pt-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-1 sm:gap-2 sm:px-2">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="Hindustan Scouts & Guides Telangana Crest"
              className="h-8 w-8 object-contain sm:h-10 sm:w-10"
            />
            <div className="h-6 w-px bg-[#E2E8F0]" />
            <img
              src="/logos/wfis-emblem.png"
              alt="WFIS World Emblem"
              className="h-7 w-7 object-contain sm:h-9 sm:w-9"
            />
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-[12px] font-bold leading-snug tracking-tight text-[#0B2545] sm:truncate sm:text-base">
              HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[9px] font-semibold uppercase leading-tight tracking-[0.08em] text-slate-500 sm:text-[11px] sm:tracking-wider">
                {subtitle}
              </span>
              <StatusBadge
                variant={session.isAdmin ? 'warning' : 'success'}
                className="px-2 py-0.5 text-[9px] uppercase tracking-wider sm:text-[10px]"
              >
                {effectiveBadge}
              </StatusBadge>
            </div>
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t border-[#E2E8F0] pt-2.5 sm:flex sm:justify-end sm:gap-3 sm:border-t-0 sm:pt-0">
          {rightSlot && <div className="col-span-2 sm:col-auto">{rightSlot}</div>}
          <div className="min-w-0 text-left sm:text-right">
            <p className="truncate text-xs font-semibold text-[#0F172A]">
              {session.displayName}
            </p>
            <p className="truncate text-[11px] text-slate-500">{session.email}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </header>
  );
};

import React, { useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import type { AuthSession } from '../../types/domain';
import { StatusBadge } from './StatusBadge';

export interface HeaderQuickMenuItem {
  id: string;
  label: string;
  onClick: () => void;
}

export interface InstitutionalHeaderProps {
  session: AuthSession;
  subtitle?: string;
  badgeText?: string;
  onSignOut: () => void;
  rightSlot?: React.ReactNode;
  quickMenuItems?: HeaderQuickMenuItem[];
}

export const InstitutionalHeader: React.FC<InstitutionalHeaderProps> = ({
  session,
  subtitle = 'STATE HEADQUARTERS',
  badgeText,
  onSignOut,
  rightSlot,
  quickMenuItems,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const effectiveBadge =
    badgeText ?? (session.isAdmin ? 'HQ ADMIN' : 'FIELD STAFF');

  return (
    <header className="no-print safe-top-bar relative border-b border-[#E2E8F0] bg-white text-[#0F172A]">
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

        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-2 border-t border-[#E2E8F0] pt-2.5 sm:flex sm:justify-end sm:gap-3 sm:border-t-0 sm:pt-0">
          {rightSlot && <div className="col-span-2 sm:col-auto">{rightSlot}</div>}
          <div className="min-w-0 text-left sm:text-right">
            <p className="truncate text-xs font-semibold text-[#0F172A]">
              {session.displayName}
            </p>
            <p className="truncate text-[11px] text-slate-500">{session.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>

            {quickMenuItems && quickMenuItems.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  data-testid="header-hamburger-btn"
                  aria-label="Open quick navigation menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((prev) => !prev)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0B2545] transition hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545]"
                >
                  {menuOpen ? (
                    <X className="h-4 w-4" />
                  ) : (
                    <Menu className="h-4 w-4" />
                  )}
                </button>

                {menuOpen && (
                  <div
                    data-testid="header-hamburger-menu"
                    role="menu"
                    className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-xl"
                  >
                    {quickMenuItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        data-testid={`hamburger-item-${item.id}`}
                        onClick={() => {
                          setMenuOpen(false);
                          item.onClick();
                        }}
                        className="flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

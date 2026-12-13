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
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-1.5 py-1 sm:gap-2 sm:px-2">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="Hindustan Scouts & Guides Telangana Crest"
              className="h-7 w-7 object-contain sm:h-10 sm:w-10"
            />
            <div className="h-5 w-px bg-[#E2E8F0] sm:h-6" />
            <img
              src="/logos/wfis-emblem.png"
              alt="WFIS World Emblem"
              className="h-6 w-6 object-contain sm:h-9 sm:w-9"
            />
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[13px] font-bold leading-snug tracking-tight text-[#0B2545] sm:text-base">
              HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
            </h1>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 sm:mt-1 sm:flex-wrap sm:gap-x-2 sm:gap-y-1">
              <span className="truncate text-[9px] font-semibold uppercase leading-tight tracking-[0.06em] text-slate-500 sm:text-[11px] sm:tracking-wider">
                {subtitle}
              </span>
              <StatusBadge
                variant={session.isAdmin ? 'warning' : 'success'}
                className="shrink-0 px-1.5 py-0.5 text-[8px] uppercase tracking-wider sm:px-2 sm:text-[10px]"
              >
                {effectiveBadge}
              </StatusBadge>
            </div>
          </div>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2 sm:justify-end sm:gap-3 sm:border-t-0 sm:pt-0">
          {rightSlot && <div className="flex shrink-0 items-center">{rightSlot}</div>}
          <div className="min-w-0 flex-1 text-left sm:flex-initial sm:text-right">
            <p className="truncate text-xs font-semibold text-[#0F172A]">
              {session.displayName}
            </p>
            <p className="hidden truncate text-[11px] text-slate-500 sm:block">
              {session.email}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545] sm:min-h-9 sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
              <span className="sm:hidden">Exit</span>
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

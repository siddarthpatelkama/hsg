import React, { useState } from 'react';
import {
  Award,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Flame,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  Designation,
  EmployeeAttendanceStanding,
  StreakMetrics,
} from '../../types/domain';
import { StatusBadge } from '../common/StatusBadge';

export interface EmployeeStandingCardProps {
  designation: Designation;
  workingDaysInScope: number;
  daysWorked: number;
  fullDays: number;
  halfDays: number;
  missedDays: number;
  attendancePct: number;
  streak: StreakMetrics;
  standing: EmployeeAttendanceStanding | null;
  onOpenCalendar?: () => void;
}

function pluralizeDesignation(designation: Designation): string {
  switch (designation) {
    case 'Scout Master':
      return 'Scout Masters';
    case 'Guide Captain':
      return 'Guide Captains';
    case 'DOC Assistant':
      return 'DOC Assistants';
    case 'DOC':
      return 'DOCs';
    case 'State Organizing Commissioner':
      return 'State Organizing Commissioners';
    case 'State Secretary':
      return 'State Secretaries';
    default:
      return `${designation}s`;
  }
}

export const EmployeeStandingCard: React.FC<EmployeeStandingCardProps> = ({
  designation,
  workingDaysInScope,
  daysWorked,
  fullDays,
  halfDays,
  missedDays,
  attendancePct,
  streak,
  standing,
  onOpenCalendar,
}) => {
  const [activeDetail, setActiveDetail] = useState<'streak' | 'rank' | null>(
    null
  );

  const effectivePct =
    standing?.available && standing.working_days_in_scope > 0
      ? standing.attendance_pct
      : attendancePct;
  const effectiveCurrentStreak = standing?.available
    ? standing.current_streak
    : streak.currentStreak;
  const effectiveBestStreak = standing?.available
    ? standing.best_streak
    : streak.bestStreak;
  const effectiveDaysWorked = standing?.available
    ? standing.days_worked
    : daysWorked;
  const effectiveWorkingDays = standing?.available
    ? standing.working_days_in_scope
    : workingDaysInScope;
  const effectiveFullDays = standing?.available ? standing.full_days : fullDays;
  const effectiveHalfDays = standing?.available ? standing.half_days : halfDays;
  const effectiveBridged = standing?.available
    ? standing.bridged_holidays_count ?? streak.bridgedHolidaysCount
    : streak.bridgedHolidaysCount;
  const effectiveLastAttended =
    standing?.last_attended_date ?? streak.lastAttendedDate;

  const progressBarPct = Math.max(0, Math.min(100, Math.round(effectivePct)));
  const cohortTitle =
    standing?.scope_mode === 'designation'
      ? pluralizeDesignation(designation)
      : 'All Active Staff';

  const peers = standing?.peer_breakdown ?? [];

  return (
    <section
      data-testid="employee-standing-card"
      className="space-y-3"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* 1. Monthly Progress (Tap -> Opens Calendar automatically) */}
        <button
          type="button"
          data-testid="standing-monthly-progress-btn"
          onClick={() => onOpenCalendar?.()}
          className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 text-left shadow-sm transition hover:border-[#0B2545] hover:bg-[#F8FAFC]"
        >
          <div className="w-full">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <span>Monthly Progress</span>
              <TrendingUp className="h-4 w-4 text-[#15803D]" />
            </div>
            <p
              data-testid="employee-progress-headline"
              className="mt-2 text-lg font-bold tabular-nums text-[#0B2545]"
            >
              {effectiveDaysWorked} / {effectiveWorkingDays}{' '}
              <span className="text-xs font-semibold text-slate-500">
                Working Days ({effectivePct.toFixed(1)}%)
              </span>
            </p>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
              <div
                className="h-full rounded-full bg-[#15803D] transition-all"
                style={{ width: `${progressBarPct}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-slate-600 tabular-nums">
              Full: <strong className="text-[#14532D]">{effectiveFullDays}</strong>{' '}
              · Half:{' '}
              <strong className="text-[#059669]">{effectiveHalfDays}</strong> ·
              Missed: <strong className="text-rose-700">{missedDays}</strong>
            </p>
          </div>
          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B2545]">
            <CalendarDays className="h-3 w-3" />
            Tap to open Calendar
          </span>
        </button>

        {/* 2. Streak (Tap -> Expands Streak Details & Best Streak) */}
        <button
          type="button"
          data-testid="standing-streak-btn"
          aria-expanded={activeDetail === 'streak'}
          onClick={() =>
            setActiveDetail((prev) => (prev === 'streak' ? null : 'streak'))
          }
          className={`flex flex-col justify-between rounded-xl border p-4 text-left shadow-sm transition ${
            activeDetail === 'streak'
              ? 'border-[#0B2545] bg-[#F8FAFC]'
              : 'border-[#E2E8F0] bg-white hover:border-[#0B2545]'
          }`}
        >
          <div>
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <span>Streak</span>
              <Flame className="h-4 w-4 text-[#15803D]" />
            </div>
            <p
              data-testid="employee-streak-headline"
              className="mt-2 text-lg font-bold tabular-nums text-[#0B2545]"
            >
              {effectiveCurrentStreak}{' '}
              <span className="text-xs font-semibold text-slate-500">
                {effectiveCurrentStreak === 1 ? 'day' : 'days'} current
              </span>
            </p>
            <p className="mt-1 text-xs font-semibold tabular-nums text-[#15803D]">
              Best Streak: {effectiveBestStreak}{' '}
              {effectiveBestStreak === 1 ? 'day' : 'days'}
            </p>
          </div>
          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B2545]">
            {activeDetail === 'streak' ? (
              <>
                Hide Streak Details <ChevronUp className="h-3 w-3" />
              </>
            ) : (
              <>
                View Streak Details <ChevronDown className="h-3 w-3" />
              </>
            )}
          </span>
        </button>

        {/* 3. Rank (Tap -> Expands Peer Ranking & Comparisons) */}
        <button
          type="button"
          data-testid="standing-rank-btn"
          aria-expanded={activeDetail === 'rank'}
          onClick={() =>
            setActiveDetail((prev) => (prev === 'rank' ? null : 'rank'))
          }
          className={`flex min-w-0 flex-col justify-between rounded-xl border p-4 text-left shadow-sm transition ${
            activeDetail === 'rank'
              ? 'border-[#0B2545] bg-[#F8FAFC]'
              : 'border-[#E2E8F0] bg-white hover:border-[#0B2545]'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <span>Rank</span>
              <Award className="h-4 w-4 shrink-0 text-[#0B2545]" />
            </div>
            {standing?.available ? (
              <>
                <p
                  data-testid="employee-rank-headline"
                  className="mt-2 break-words text-lg font-bold tabular-nums text-[#0B2545]"
                >
                  #{standing.rank} of {standing.total_peers}{' '}
                  <span className="text-xs font-semibold text-slate-600">
                    {cohortTitle}
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-600 tabular-nums">
                  Team Avg:{' '}
                  <strong className="text-[#0F172A]">
                    {standing.peer_avg_pct.toFixed(1)}%
                  </strong>{' '}
                  · Top:{' '}
                  <strong className="text-[#15803D]">
                    {standing.top_peer_pct.toFixed(1)}%
                  </strong>
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 break-words text-sm font-bold text-[#0B2545]">
                  {designation}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Run SQL migrations 012/014 to unlock live peer rank.
                </p>
              </>
            )}
          </div>
          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B2545]">
            {activeDetail === 'rank' ? (
              <>
                Hide Peer Ranking <ChevronUp className="h-3 w-3" />
              </>
            ) : (
              <>
                Compare Peers &amp; Top Scores <ChevronDown className="h-3 w-3" />
              </>
            )}
          </span>
        </button>
      </div>

      {/* Expandable Streak Details Drawer */}
      {activeDetail === 'streak' && (
        <div
          data-testid="streak-details-panel"
          className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-[#15803D]" />
              <h3 className="text-sm font-bold text-[#0B2545]">
                Streak Breakdown &amp; Continuity Details
              </h3>
            </div>
            <StatusBadge variant="success">Auto-Protected on Holidays</StatusBadge>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <span className="text-[11px] font-medium text-slate-500">
                Current Streak
              </span>
              <p className="mt-1 text-base font-bold tabular-nums text-[#0B2545]">
                {effectiveCurrentStreak} days
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <span className="text-[11px] font-medium text-slate-500">
                Best Streak
              </span>
              <p className="mt-1 text-base font-bold tabular-nums text-[#15803D]">
                {effectiveBestStreak} days
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <span className="text-[11px] font-medium text-slate-500">
                Holidays / Sundays Bridged
              </span>
              <p className="mt-1 text-base font-bold tabular-nums text-[#0F172A]">
                {effectiveBridged} days
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <span className="text-[11px] font-medium text-slate-500">
                Last Attended Day
              </span>
              <p className="mt-1 font-mono text-xs font-bold text-[#0F172A]">
                {effectiveLastAttended ?? 'None yet'}
              </p>
            </div>
          </div>

          <p className="mt-3 text-xs text-slate-600">
            Declared holidays and Sundays bridge across your streak without resetting it — even if State HQ declares a holiday retroactively days later.
          </p>
        </div>
      )}

      {/* Expandable Rank Comparison Panel */}
      {activeDetail === 'rank' && (
        <div
          data-testid="rank-details-panel"
          className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#0B2545]">
                Peer Ranking &amp; Performance Comparison ({cohortTitle})
              </h3>
              <p className="text-xs text-slate-500">
                How your score compares with peers and what made top performers stand out
              </p>
            </div>
            {standing?.available && (
              <StatusBadge variant="info">
                Your Rank: #{standing.rank} of {standing.total_peers}
              </StatusBadge>
            )}
          </div>

          {!standing?.available ? (
            <p className="mt-3 text-xs text-slate-600">
              Peer comparison rows appear automatically once Supabase migration 014 is run by State HQ.
            </p>
          ) : peers.length === 0 ? (
            <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-slate-500">Your Attendance %</span>
                <p className="mt-1 text-base font-bold text-[#0B2545]">
                  {standing.attendance_pct.toFixed(1)}%
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-slate-500">Peer Cohort Average</span>
                <p className="mt-1 text-base font-bold text-slate-800">
                  {standing.peer_avg_pct.toFixed(1)}%
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-slate-500">Top Performer Score</span>
                <p className="mt-1 text-base font-bold text-[#15803D]">
                  {standing.top_peer_pct.toFixed(1)}%
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile Card Layout (prevents right-edge horizontal clipping on phones) */}
              <div
                data-testid="peer-ranking-mobile-cards"
                className="mt-3 space-y-2.5 sm:hidden"
              >
                {peers.map((peer, idx) => {
                  const deltaPct =
                    Math.round((peer.attendance_pct - standing.attendance_pct) * 10) /
                    10;
                  const deltaFull = peer.full_days - standing.full_days;
                  return (
                    <div
                      key={`mobile-${peer.peer_label}-${idx}`}
                      className={`rounded-xl border p-3 text-xs ${
                        peer.is_self
                          ? 'border-emerald-300 bg-emerald-50/70'
                          : 'border-[#E2E8F0] bg-[#F8FAFC]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-[#0B2545]">
                              #{peer.rank}
                            </span>
                            <span className="font-semibold text-[#0F172A]">
                              {peer.peer_label}
                            </span>
                          </div>
                          {peer.district && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {peer.district}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-[#0B2545]">
                          {peer.attendance_pct.toFixed(1)}%
                        </span>
                      </div>

                      <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-[11px]">
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-slate-400">
                            Full / Half
                          </span>
                          <span className="font-semibold tabular-nums text-slate-700">
                            {peer.full_days}F / {peer.half_days}H
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-slate-400">
                            Streak
                          </span>
                          <span className="font-semibold tabular-nums text-[#15803D]">
                            {peer.current_streak}d (Best {peer.best_streak}d)
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-slate-400">
                            Vs You
                          </span>
                          {peer.is_self ? (
                            <span className="font-semibold text-[#15803D]">
                              Your baseline
                            </span>
                          ) : (
                            <span
                              className={
                                deltaPct > 0
                                  ? 'font-semibold tabular-nums text-amber-800'
                                  : deltaPct < 0
                                    ? 'font-semibold tabular-nums text-[#15803D]'
                                    : 'tabular-nums text-slate-500'
                              }
                            >
                              {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                              {deltaFull !== 0
                                ? ` (${deltaFull > 0 ? `+${deltaFull}` : deltaFull}F)`
                                : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1">
                        {peer.standout_tags.length > 0 ? (
                          peer.standout_tags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#14532D]"
                            >
                              <Sparkles className="h-2.5 w-2.5 text-[#15803D]" />
                              {tag}
                            </span>
                          ))
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            Consistent check-ins
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table Layout */}
              <div className="mt-3 hidden overflow-x-auto sm:block">
                <table className="min-w-full divide-y divide-[#E2E8F0] text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2">Rank</th>
                      <th className="px-2.5 py-2">Peer</th>
                      <th className="px-2.5 py-2 text-center">Attendance</th>
                      <th className="px-2.5 py-2 text-center">Full / Half</th>
                      <th className="px-2.5 py-2 text-center">Streak</th>
                      <th className="px-2.5 py-2">Vs You</th>
                      <th className="px-2.5 py-2">What Made Them Stand Out</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {peers.map((peer, idx) => {
                      const deltaPct =
                        Math.round((peer.attendance_pct - standing.attendance_pct) * 10) /
                        10;
                      const deltaFull = peer.full_days - standing.full_days;
                      return (
                        <tr
                          key={`${peer.peer_label}-${idx}`}
                          className={
                            peer.is_self
                              ? 'bg-emerald-50/70 font-semibold'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="px-2.5 py-2.5 font-mono font-bold text-[#0B2545]">
                            #{peer.rank}
                          </td>
                          <td className="px-2.5 py-2.5">
                            <div className="font-semibold text-[#0F172A]">
                              {peer.peer_label}
                            </div>
                            {peer.district && (
                              <div className="text-[10px] text-slate-500">
                                {peer.district}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center font-bold tabular-nums text-[#0B2545]">
                            {peer.attendance_pct.toFixed(1)}%
                          </td>
                          <td className="px-2.5 py-2.5 text-center tabular-nums text-slate-700">
                            {peer.full_days}F / {peer.half_days}H
                          </td>
                          <td className="px-2.5 py-2.5 text-center tabular-nums text-[#15803D]">
                            {peer.current_streak}d (Best {peer.best_streak}d)
                          </td>
                          <td className="px-2.5 py-2.5 text-[11px] tabular-nums">
                            {peer.is_self ? (
                              <span className="font-semibold text-[#15803D]">
                                Your baseline
                              </span>
                            ) : (
                              <span
                                className={
                                  deltaPct > 0
                                    ? 'font-semibold text-amber-800'
                                    : deltaPct < 0
                                      ? 'font-semibold text-[#15803D]'
                                      : 'text-slate-500'
                                }
                              >
                                {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                                {deltaFull !== 0
                                  ? ` (${deltaFull > 0 ? `+${deltaFull}` : deltaFull} Full)`
                                  : ''}
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {peer.standout_tags.length > 0 ? (
                                peer.standout_tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#14532D]"
                                  >
                                    <Sparkles className="h-2.5 w-2.5 text-[#15803D]" />
                                    {tag}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[10px] text-slate-400">
                                  Consistent check-ins
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};

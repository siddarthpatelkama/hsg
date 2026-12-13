import React from 'react';
import { Award, Flame, TrendingUp } from 'lucide-react';
import type {
  Designation,
  EmployeeAttendanceStanding,
  StreakMetrics,
} from '../../types/domain';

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
}) => {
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

  const progressBarPct = Math.max(0, Math.min(100, Math.round(effectivePct)));
  const cohortTitle =
    standing?.scope_mode === 'designation'
      ? pluralizeDesignation(designation)
      : 'All Active Staff';

  return (
    <section
      data-testid="employee-standing-card"
      className="grid grid-cols-1 gap-3 sm:grid-cols-3"
    >
      {/* 1. Monthly Progress */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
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
          Full: <strong className="text-[#14532D]">{effectiveFullDays}</strong> ·
          Half: <strong className="text-[#059669]">{effectiveHalfDays}</strong> ·
          Missed: <strong className="text-rose-700">{missedDays}</strong>
        </p>
      </div>

      {/* 2. Fail-Proof Streak */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
          <span>Fail-Proof Streak</span>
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
        <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
          Sundays &amp; retroactive holidays bridge automatically without breaking your streak.
        </p>
      </div>

      {/* 3. Anonymized Peer Rank */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
          <span>Anonymized Peer Rank</span>
          <Award className="h-4 w-4 text-[#0B2545]" />
        </div>
        {standing?.available ? (
          <>
            <p
              data-testid="employee-rank-headline"
              className="mt-2 text-lg font-bold tabular-nums text-[#0B2545]"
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
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
              {standing.scope_mode === 'all_staff'
                ? 'Using All Active Staff (< 3 peers in designation). Names stay private.'
                : 'Peer standing within your designation. Colleague details stay private.'}
            </p>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm font-bold text-[#0B2545]">
              {designation}
            </p>
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
              Anonymized peer rank (# of {pluralizeDesignation(designation)}) unlocks once State HQ runs Supabase migration 012.
            </p>
          </>
        )}
      </div>
    </section>
  );
};

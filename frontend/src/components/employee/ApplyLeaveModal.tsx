import React, { useEffect, useState } from 'react';
import { CalendarPlus, Send, X } from 'lucide-react';
import type { LeaveRequest, LeaveType } from '../../types/domain';
import { getIstDateString } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export interface ApplyLeaveModalProps {
  existingLeaves: LeaveRequest[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: {
    leaveType: LeaveType;
    startDate: string;
    endDate: string;
    reason: string;
  }) => Promise<void>;
}

const LEAVE_OPTIONS: Array<{ value: LeaveType; label: string; hint: string }> = [
  { value: 'casual', label: 'Casual Leave', hint: 'Personal / family work' },
  { value: 'sick', label: 'Sick Leave', hint: 'Medical or health recovery' },
  {
    value: 'official_duty',
    label: 'Official Scout Duty',
    hint: 'Camp / HQ deputation',
  },
  { value: 'earned', label: 'Earned Leave', hint: 'Scheduled leave balance' },
];

export const ApplyLeaveModal: React.FC<ApplyLeaveModalProps> = ({
  existingLeaves,
  submitting,
  error,
  onClose,
  onSubmit,
}) => {
  const todayIst = getIstDateString();
  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [startDate, setStartDate] = useState<string>(todayIst);
  const [endDate, setEndDate] = useState<string>(todayIst);
  const [reason, setReason] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number | null>(() =>
    typeof window !== 'undefined' && window.visualViewport
      ? window.visualViewport.height
      : null
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) {
      return undefined;
    }
    const vv = window.visualViewport;
    const syncHeight = () => {
      setViewportHeight(vv.height);
    };
    syncHeight();
    vv.addEventListener('resize', syncHeight);
    return () => {
      vv.removeEventListener('resize', syncHeight);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate || endDate < startDate) {
      setLocalError('Leave end date must be on or after start date.');
      return;
    }
    if (reason.trim().length < 3) {
      setLocalError(
        'Please enter a brief reason (at least 3 characters) for State HQ review.'
      );
      return;
    }
    setLocalError(null);
    await onSubmit({
      leaveType,
      startDate,
      endDate,
      reason: reason.trim(),
    });
  };

  const displayError = localError || error;
  const modalMaxHeightStyle =
    viewportHeight !== null && viewportHeight > 0
      ? { maxHeight: `${Math.max(260, Math.round(viewportHeight - 20))}px` }
      : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-leave-title"
      data-testid="apply-leave-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-2 sm:items-center sm:p-4"
    >
      <div
        style={modalMaxHeightStyle}
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3 sm:px-5 sm:py-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <CalendarPlus className="h-4 w-4 text-[#1D4ED8]" />
              <h3
                id="apply-leave-title"
                className="text-sm font-bold text-[#0B2545] sm:text-base"
              >
                Apply for Leave / Official Duty Exception
              </h3>
            </div>
            <p className="text-[11px] leading-snug text-slate-500">
              Approved leave marks your calendar as exempt &ldquo;On Leave&rdquo; and keeps your streak intact.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close leave modal"
            data-testid="apply-leave-close-btn"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 sm:space-y-4 sm:p-5">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#0B2545]">
                Leave / Exception Category
              </span>
              <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                {LEAVE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`leave-type-${opt.value}`}
                    onClick={() => setLeaveType(opt.value)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left transition sm:px-3 sm:py-2 ${
                      leaveType === opt.value
                        ? 'border-[#0B2545] bg-[#0B2545] text-white'
                        : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="text-xs font-bold leading-tight">{opt.label}</div>
                    <div
                      className={`mt-0.5 text-[10px] leading-tight ${
                        leaveType === opt.value ? 'text-slate-200' : 'text-slate-500'
                      }`}
                    >
                      {opt.hint}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div>
                <label
                  htmlFor="leave-start-date"
                  className="mb-1 block text-xs font-semibold text-[#0B2545]"
                >
                  From Date
                </label>
                <input
                  id="leave-start-date"
                  data-testid="leave-start-date-input"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStartDate(val);
                    if (endDate < val) setEndDate(val);
                  }}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none sm:px-3 sm:py-2"
                />
              </div>
              <div>
                <label
                  htmlFor="leave-end-date"
                  className="mb-1 block text-xs font-semibold text-[#0B2545]"
                >
                  To Date
                </label>
                <input
                  id="leave-end-date"
                  data-testid="leave-end-date-input"
                  type="date"
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none sm:px-3 sm:py-2"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="leave-reason-input"
                className="mb-1 block text-xs font-semibold text-[#0B2545]"
              >
                Reason / Duty Details <span className="text-rose-600">*</span>
              </label>
              <textarea
                id="leave-reason-input"
                data-testid="leave-reason-input"
                rows={2}
                value={reason}
                onFocus={(e) => {
                  const target = e.currentTarget;
                  window.setTimeout(() => {
                    target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
                  }, 120);
                }}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="e.g., District Scout Training Workshop deputation or medical rest..."
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
              />
            </div>

            {existingLeaves.length > 0 && (
              <div className="space-y-1.5 border-t border-[#E2E8F0] pt-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Recent Leave Requests
                </p>
                <div className="max-h-28 space-y-1.5 overflow-y-auto">
                  {existingLeaves.slice(0, 5).map((lr) => (
                    <div
                      key={lr.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#0F172A]">
                          {lr.leave_type.replace('_', ' ')} · {lr.start_date}
                          {lr.end_date !== lr.start_date
                            ? ` -> ${lr.end_date}`
                            : ''}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {lr.reason}
                        </p>
                      </div>
                      <StatusBadge
                        variant={
                          lr.status === 'approved'
                            ? 'success'
                            : lr.status === 'rejected'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {lr.status}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 space-y-2 border-t border-[#E2E8F0] bg-white px-4 py-2.5 sm:px-5 sm:py-3">
            {displayError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {displayError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-[#F8FAFC] disabled:opacity-60 sm:px-4"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="submit-leave-request-btn"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B2545] px-3 py-2 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60 sm:px-4"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting ? 'Submitting...' : 'Submit Leave'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

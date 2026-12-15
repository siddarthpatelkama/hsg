import React, { useState } from 'react';
import { Clock, FileCheck2, MapPin, Send, X } from 'lucide-react';
import type { AttendanceRecord, AttendanceType } from '../../types/domain';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export interface RequestDocModalProps {
  record: AttendanceRecord;
  schoolName: string;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: {
    attendanceId: string;
    reason: string;
    requestedType: AttendanceType;
  }) => Promise<void>;
}

const QUICK_REASONS = [
  'Network / phone battery ran out before exit punch',
  'Camp / Scout duty concluded away from school gate',
  'Assigned urgent field duty transfer after Check-In',
  'Forgot live Check-Out before departing campus',
];

export const RequestDocModal: React.FC<RequestDocModalProps> = ({
  record,
  schoolName,
  submitting,
  error,
  onClose,
  onSubmit,
}) => {
  const [reason, setReason] = useState<string>(record.doc_request_reason ?? '');
  const [requestedType, setRequestedType] = useState<AttendanceType>(
    record.doc_requested_attendance_type ?? record.attendance_type
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setLocalError(
        'Please provide a brief reason (at least 5 characters) for State HQ Admin review.'
      );
      return;
    }
    setLocalError(null);
    await onSubmit({
      attendanceId: record.id,
      reason: trimmed,
      requestedType,
    });
  };

  const displayError = localError || error;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-doc-modal-title"
      data-testid="request-doc-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-lg rounded-t-2xl border border-[#E2E8F0] bg-white shadow-xl sm:rounded-2xl">
        {/* Institutional Pure-White Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-[#0B2545]" />
              <h3
                id="request-doc-modal-title"
                className="text-sm font-bold text-[#0B2545] sm:text-base"
              >
                Request DOC — Check-Out Closure
              </h3>
            </div>
            <p className="text-[11px] text-slate-500">
              Submit this pending check-out to State HQ Admin for verification. Full Day is credited only after approval.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Request DOC modal"
            data-testid="request-doc-close-btn"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {/* Verified Check-In Context Box */}
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs sm:grid-cols-2">
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                <Clock className="h-3 w-3" /> Attendance Date &amp; Check-In
              </span>
              <p className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                {record.attendance_date} · {formatIstDateTime(record.checkin_at)} IST
              </p>
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                <MapPin className="h-3 w-3" /> School / HQ
              </span>
              <p className="mt-0.5 font-semibold text-[#0F172A]">{schoolName}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <StatusBadge variant="warning">Pending Check-Out</StatusBadge>
              {record.checkin_geofence_status && (
                <StatusBadge
                  variant={
                    record.checkin_geofence_status === 'inside'
                      ? 'success'
                      : 'warning'
                  }
                >
                  Check-In Geofence: {record.checkin_geofence_status}
                </StatusBadge>
              )}
            </div>
          </div>

          {/* Requested Shift Credit */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-[#0B2545]">
              Requested Attendance Credit
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="doc-req-type-full"
                onClick={() => setRequestedType('full_day')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  requestedType === 'full_day'
                    ? 'border-[#0B2545] bg-[#0B2545] text-white'
                    : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F8FAFC]'
                }`}
              >
                Full Day
              </button>
              <button
                type="button"
                data-testid="doc-req-type-half"
                onClick={() => setRequestedType('half_day')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  requestedType === 'half_day'
                    ? 'border-[#0B2545] bg-[#0B2545] text-white'
                    : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F8FAFC]'
                }`}
              >
                Half Day
              </button>
            </div>
          </div>

          {/* Quick Reason Presets */}
          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Quick Reason Presets
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReason(preset);
                    setLocalError(null);
                  }}
                  className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#0B2545] hover:bg-white hover:text-[#0B2545]"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Reason Input */}
          <div>
            <label
              htmlFor="doc-closure-reason"
              className="mb-1.5 block text-xs font-semibold text-[#0B2545]"
            >
              Reason for Missing Live Check-Out <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="doc-closure-reason"
              data-testid="doc-closure-reason-input"
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder="Explain why live GPS + selfie Check-Out could not be captured..."
              className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
            />
          </div>

          {displayError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {displayError}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-[#E2E8F0] pt-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-[#F8FAFC] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="submit-doc-closure-btn"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Submitting Request...' : 'Submit Request DOC'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

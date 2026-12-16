import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Clock,
  Flame,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CheatAlert,
  Employee,
  LeaveRequest,
} from '../../types/domain';
import {
  getDevicePushStatus,
  isFirebaseWebPushConfigured,
  registerDevicePushNotifications,
  type DevicePushStatus,
} from '../../services/firebaseClient';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from './StatusBadge';

export interface StaffReminderNotification {
  id: string;
  severity: 'info' | 'warning' | 'success';
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface NotificationCenterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'admin' | 'staff';
  // Admin props
  adminCheckinProgress?: {
    checkedInCount: number;
    expectedCount: number;
    onLeaveCount: number;
    pendingNames: string[];
  };
  employeesById?: Record<string, Employee>;
  pendingDocRequests?: AttendanceRecord[];
  pendingLeaveRequests?: LeaveRequest[];
  unresolvedAlerts?: CheatAlert[];
  onJumpToDocPanel?: () => void;
  onReviewLeave?: (input: {
    leaveId: string;
    decision: 'approved' | 'rejected';
    reviewNotes?: string;
  }) => Promise<void>;
  // Staff props
  staffReminders?: StaffReminderNotification[];
}

export const NotificationCenterDrawer: React.FC<
  NotificationCenterDrawerProps
> = ({
  isOpen,
  onClose,
  mode,
  adminCheckinProgress,
  employeesById = {},
  pendingDocRequests = [],
  pendingLeaveRequests = [],
  unresolvedAlerts = [],
  onJumpToDocPanel,
  onReviewLeave,
  staffReminders = [],
}) => {
  const [busyLeaveId, setBusyLeaveId] = useState<string | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<DevicePushStatus>(() =>
    typeof Notification !== 'undefined' &&
    !Capacitor.isNativePlatform() &&
    Notification.permission === 'granted'
      ? 'enabled'
      : 'prompt'
  );

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void getDevicePushStatus().then((status) => {
      if (active) setPushStatus(status);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const canEnablePush =
    Capacitor.isNativePlatform() || isFirebaseWebPushConfigured();
  const isPushEnabled = pushStatus === 'enabled';

  const handleEnableDevicePush = async () => {
    if (enablingPush) return;
    setEnablingPush(true);
    setPushNotice(null);
    try {
      const outcome = await registerDevicePushNotifications({
        requestPermission: true,
      });
      if (outcome.status === 'registered') {
        setPushStatus('enabled');
        setPushNotice('Device registered for HSG Telangana FCM push alerts.');
      } else {
        if (outcome.status === 'denied') {
          setPushStatus('denied');
        }
        setPushNotice(
          outcome.reason ?? `Push status: ${outcome.status.replace('_', ' ')}`
        );
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const progressPct =
    adminCheckinProgress && adminCheckinProgress.expectedCount > 0
      ? Math.min(
          100,
          Math.round(
            (adminCheckinProgress.checkedInCount /
              adminCheckinProgress.expectedCount) *
              100
          )
        )
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="In-App Notification Center"
      data-testid="notification-center-drawer"
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/45 p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        {/* Centered Modal Header matching Admin Settings */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0B2545]">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0B2545] sm:text-base">
                {mode === 'admin'
                  ? 'State HQ Live Notifications'
                  : 'Attendance Reminders & Alerts'}
              </h3>
              <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Flame className="h-3 w-3 text-amber-600" />
                Delivered via Firebase Cloud Messaging
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="notification-center-close-btn"
            aria-label="Close notifications"
            onClick={onClose}
            className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {canEnablePush && (
            <div
              data-testid="device-push-status-card"
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                isPushEnabled
                  ? 'border-emerald-200 bg-[#F0FDF4]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-xs font-bold text-[#0B2545]">
                  <BellRing
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isPushEnabled ? 'text-[#15803D]' : 'text-[#0B2545]'
                    }`}
                  />
                  <span>Real-Time Push Notifications (FCM)</span>
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  {isPushEnabled
                    ? pushNotice ??
                      'Push alerts are active for attendance reminders, DOC reviews, and leave updates.'
                    : pushStatus === 'denied'
                      ? 'Notifications are blocked in device or browser settings.'
                      : pushNotice ??
                        'Enable device push alerts for instant HQ attendance and leave notifications.'}
                </p>
              </div>
              {isPushEnabled ? (
                <StatusBadge variant="success">
                  <span data-testid="device-push-enabled-badge">Enabled</span>
                </StatusBadge>
              ) : (
                <button
                  type="button"
                  data-testid="enable-device-push-btn"
                  disabled={enablingPush}
                  onClick={() => void handleEnableDevicePush()}
                  className="shrink-0 rounded-lg border border-[#0B2545] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
                >
                  {enablingPush ? 'Enabling...' : 'Enable Push'}
                </button>
              )}
            </div>
          )}
          {mode === 'admin' ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-4">
              {/* Live Admin Check-In Fraction Counter (e.g. "3 / 5 Staff Checked In") */}
              {adminCheckinProgress && (
                <div
                  data-testid="admin-checkin-fraction-card"
                  className="rounded-xl border border-emerald-200 bg-[#F0FDF4] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14532D]">
                      <Users className="h-4 w-4 text-[#15803D]" />
                      Today&apos;s Check-In Progress:{' '}
                      <span
                        data-testid="admin-checkin-fraction-text"
                        className="tabular-nums"
                      >
                        {adminCheckinProgress.checkedInCount} /{' '}
                        {adminCheckinProgress.expectedCount}
                      </span>{' '}
                      Staff Checked In
                    </span>
                    <span className="text-xs font-bold tabular-nums text-[#15803D]">
                      {progressPct}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full rounded-full bg-[#15803D] transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="mt-2 space-y-0.5 text-[11px] text-slate-700">
                    {adminCheckinProgress.onLeaveCount > 0 && (
                      <p>
                        {adminCheckinProgress.onLeaveCount} staff on approved leave
                        (excluded from expected count).
                      </p>
                    )}
                    <p>
                      {adminCheckinProgress.pendingNames.length === 0
                        ? 'All expected active staff have checked in today.'
                        : `Pending today: ${adminCheckinProgress.pendingNames.slice(0, 6).join(', ')}${adminCheckinProgress.pendingNames.length > 6 ? ` +${adminCheckinProgress.pendingNames.length - 6} more` : ''}`}
                    </p>
                  </div>
                </div>
              )}

              {/* Pending DOC Closure Notifications */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <ClipboardList className="h-4 w-4 text-[#D97706]" />
                    <span className="text-xs font-bold text-[#0B2545]">
                      Pending Request DOC ({pendingDocRequests.length})
                    </span>
                  </div>
                  {onJumpToDocPanel && (
                    <button
                      type="button"
                      data-testid="notif-jump-doc-btn"
                      onClick={() => {
                        onClose();
                        onJumpToDocPanel();
                      }}
                      className="text-[11px] font-semibold text-[#0B2545] underline hover:text-[#133560]"
                    >
                      Review in Overview
                    </button>
                  )}
                </div>
                {pendingDocRequests.length === 0 ? (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    No pending DOC check-out requests right now.
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {pendingDocRequests.slice(0, 4).map((rec) => {
                      const emp = employeesById[rec.employee_id];
                      return (
                        <div
                          key={rec.id}
                          className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                        >
                          <p className="font-semibold text-[#0F172A]">
                            {emp?.full_name ?? rec.employee_id} ·{' '}
                            <span className="font-mono text-[11px] text-slate-500">
                              {rec.attendance_date}
                            </span>
                          </p>
                          <p className="truncate text-[11px] text-amber-800">
                            {rec.doc_request_reason || 'Requested DOC approval'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              </div>

              <div className="space-y-4">
              {/* Leave / Official Duty Exception Requests */}
              <div
                data-testid="admin-leave-notifications-section"
                className="rounded-xl border border-[#E2E8F0] bg-white p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <CalendarPlus className="h-4 w-4 text-[#1D4ED8]" />
                    <span className="text-xs font-bold text-[#0B2545]">
                      Leave / Duty Exception Requests ({pendingLeaveRequests.length})
                    </span>
                  </div>
                </div>

                {leaveError && (
                  <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                    {leaveError}
                  </div>
                )}

                {pendingLeaveRequests.length === 0 ? (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    No pending staff leave requests.
                  </p>
                ) : (
                  <div className="mt-2.5 space-y-2.5">
                    {pendingLeaveRequests.map((lr) => {
                      const emp = employeesById[lr.employee_id];
                      const busy = busyLeaveId === lr.id;
                      return (
                        <div
                          key={lr.id}
                          data-testid={`leave-notification-${lr.id}`}
                          className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/40 p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-bold text-[#0F172A]">
                              {emp?.full_name ?? 'Staff Member'}
                            </span>
                            <StatusBadge variant="info">
                              {lr.leave_type.replace('_', ' ')}
                            </StatusBadge>
                          </div>
                          <p className="font-mono text-[11px] font-semibold text-[#1D4ED8]">
                            {lr.start_date}
                            {lr.end_date !== lr.start_date
                              ? ` to ${lr.end_date}`
                              : ''}
                          </p>
                          <p className="text-[11px] text-slate-700">
                            {lr.reason}
                          </p>
                          {onReviewLeave && (
                            <div className="flex items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                data-testid={`approve-leave-${lr.id}`}
                                disabled={busy}
                                onClick={async () => {
                                  setLeaveError(null);
                                  setBusyLeaveId(lr.id);
                                  try {
                                    await onReviewLeave({
                                      leaveId: lr.id,
                                      decision: 'approved',
                                    });
                                  } catch (err) {
                                    setLeaveError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to approve leave.'
                                    );
                                  } finally {
                                    setBusyLeaveId(null);
                                  }
                                }}
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#15803D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve Leave
                              </button>
                              <button
                                type="button"
                                data-testid={`reject-leave-${lr.id}`}
                                disabled={busy}
                                onClick={async () => {
                                  setLeaveError(null);
                                  setBusyLeaveId(lr.id);
                                  try {
                                    await onReviewLeave({
                                      leaveId: lr.id,
                                      decision: 'rejected',
                                    });
                                  } catch (err) {
                                    setLeaveError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Failed to decline leave.'
                                    );
                                  } finally {
                                    setBusyLeaveId(null);
                                  }
                                }}
                                className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Decline
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent Unresolved Security / Offline Clock Tamper Alerts */}
              {unresolvedAlerts.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-rose-600" />
                    <span className="text-xs font-bold text-rose-800">
                      Open Security &amp; Sync Alerts ({unresolvedAlerts.length})
                    </span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {unresolvedAlerts.slice(0, 3).map((al) => (
                      <div
                        key={al.id}
                        className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-[11px]"
                      >
                        <p className="font-semibold text-rose-900">{al.title}</p>
                        <p className="text-slate-600">
                          {al.email} · {formatIstDateTime(al.created_at)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {staffReminders.length === 0 ? (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-[#15803D]" />
                  <p className="mt-2 text-xs font-bold text-[#0B2545]">
                    You&apos;re all caught up!
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    No pending attendance reminders or action items for today.
                  </p>
                </div>
              ) : (
                staffReminders.map((item) => {
                  const styleClass =
                    item.severity === 'warning'
                      ? 'border-amber-300 bg-amber-50 text-[#92400E]'
                      : item.severity === 'success'
                        ? 'border-emerald-200 bg-[#F0FDF4] text-[#14532D]'
                        : 'border-sky-200 bg-sky-50 text-[#0B2545]';
                  return (
                    <div
                      key={item.id}
                      data-testid={`staff-reminder-${item.id}`}
                      className={`space-y-2 rounded-xl border p-3.5 text-xs ${styleClass}`}
                    >
                      <div className="flex items-start gap-2">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-bold">{item.title}</p>
                          <p className="text-[11px] opacity-90">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      {item.actionLabel && item.onAction && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            item.onAction?.();
                          }}
                          className="rounded-lg bg-[#0B2545] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#133560]"
                        >
                          {item.actionLabel}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

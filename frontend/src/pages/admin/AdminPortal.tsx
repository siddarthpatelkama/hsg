import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  Settings,
  Users,
} from 'lucide-react';
import type {
  AdminEmail,
  AppConfig,
  ApprovalStatus,
  AttendanceRecord,
  AttendanceType,
  AuthSession,
  CalendarInspectMode,
  CheatAlert,
  DailyTelemetrySummary,
  Designation,
  Employee,
  FirebaseArchiveResult,
  FirebaseStatus,
  Holiday,
  LeaveRequest,
  MonthlyEmployeeSummary,
  PushCoverageSummary,
  School,
  TelemetryEvent,
  TelemetryRollupResult,
  TestEmailResult,
  WorkingDayOverride,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import {
  buildEmployeeApprovedLeaveDateMap,
  computeLastNDaysIso,
  getIstDateString,
} from '../../services/monthlyReport';
import { AdminOverviewTab } from '../../components/admin/AdminOverviewTab';
import { AdminSettingsModal } from '../../components/admin/AdminSettingsModal';
import { AttendanceRegisterTab } from '../../components/admin/AttendanceRegisterTab';
import { MonthlyReportTab } from '../../components/admin/MonthlyReportTab';
import { ProfileMetricsTab } from '../../components/admin/ProfileMetricsTab';
import { SchoolsManagerTab } from '../../components/admin/SchoolsManagerTab';
import { StaffDirectoryTab } from '../../components/admin/StaffDirectoryTab';
import { AttendanceCalendar } from '../../components/common/AttendanceCalendar';
import { InstitutionalHeader } from '../../components/common/InstitutionalHeader';
import { NotificationCenterDrawer } from '../../components/common/NotificationCenterDrawer';
import { useToast } from '../../components/common/ToastProvider';

export interface AdminPortalProps {
  session: AuthSession;
  appConfig: AppConfig;
  onRefreshConfig: () => Promise<void>;
  onSignOut: () => void;
  onOpenPublicAnalytics?: () => void;
}

type AdminTabId =
  | 'overview'
  | 'register'
  | 'metrics'
  | 'report'
  | 'calendar'
  | 'schools'
  | 'staff';

export const AdminPortal: React.FC<AdminPortalProps> = ({
  session,
  appConfig,
  onRefreshConfig,
  onSignOut,
  onOpenPublicAnalytics,
}) => {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [alerts, setAlerts] = useState<CheatAlert[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [workingDayOverrides, setWorkingDayOverrides] = useState<
    WorkingDayOverride[]
  >([]);
  const [telemetryEvents, setTelemetryEvents] = useState<TelemetryEvent[]>([]);
  const [dailyTelemetrySummaries, setDailyTelemetrySummaries] = useState<
    DailyTelemetrySummary[]
  >([]);
  const [monthlyEmployeeSummaries, setMonthlyEmployeeSummaries] = useState<
    MonthlyEmployeeSummary[]
  >([]);
  const [adminEmails, setAdminEmails] = useState<AdminEmail[]>([]);
  const [pendingDocRequests, setPendingDocRequests] = useState<
    AttendanceRecord[]
  >([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveLoadWarning, setLeaveLoadWarning] = useState<string | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseStatus | null>(
    null
  );
  const [pushCoverage, setPushCoverage] = useState<PushCoverageSummary | null>(
    null
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calendarEmployeeId, setCalendarEmployeeId] = useState<string>('');
  const [calendarInspectMode, setCalendarInspectMode] =
    useState<CalendarInspectMode>('single');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadAllAdminData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLeaveLoadWarning(null);
    const todayIst = getIstDateString();
    const boundedFromDate = computeLastNDaysIso(45, todayIst);
    try {
      const [
        empList,
        schList,
        recList,
        alertList,
        holList,
        overrideList,
        telList,
        dailySumList,
        monthlySumList,
        adminList,
        docRequestList,
        leaveResult,
        fbStatus,
      ] = await Promise.all([
        dataClient.listEmployees(),
        dataClient.listSchools(true),
        dataClient.listAttendanceRecords({
          fromDate: boundedFromDate,
          limit: 500,
        }),
        dataClient.listCheatAlerts(),
        dataClient.listHolidays(),
        dataClient
          .listWorkingDayOverrides()
          .catch(() => [] as WorkingDayOverride[]),
        dataClient.listTelemetryEvents(),
        dataClient.listDailyTelemetrySummaries().catch(() => []),
        dataClient.listMonthlyEmployeeSummaries().catch(() => []),
        dataClient.listAdminEmails(),
        dataClient
          .listPendingDocClosureRequests(150)
          .catch(() => [] as AttendanceRecord[]),
        dataClient
          .listLeaveRequests()
          .then((rows) => ({ rows, errorMsg: null as string | null }))
          .catch((err) => ({
            rows: [] as LeaveRequest[],
            errorMsg:
              err instanceof Error
                ? err.message
                : 'Unable to load leave requests.',
          })),
        dataClient.getBackendFirebaseStatus().catch(() => null),
      ]);

      if (!mountedRef.current) return;
      setEmployees(empList);
      setSchools(schList);
      setRecords(recList);
      setAlerts(
        alertList.filter(
          (a) => (a.alert_type as string) !== 'rapid_toggle_anomaly'
        )
      );
      setHolidays(holList);
      setWorkingDayOverrides(overrideList);
      setTelemetryEvents(telList);
      setDailyTelemetrySummaries(dailySumList);
      setMonthlyEmployeeSummaries(monthlySumList);
      setAdminEmails(adminList);
      setPendingDocRequests(docRequestList);
      setLeaveRequests(leaveResult.rows);
      if (leaveResult.errorMsg) {
        setLeaveLoadWarning(leaveResult.errorMsg);
      }
      setFirebaseStatus(fbStatus);
      void dataClient
        .getPushCoverageSummary()
        .then((stats) => {
          if (mountedRef.current && typeof window !== 'undefined') {
            setPushCoverage(stats);
          }
        })
        .catch(() => {
          if (mountedRef.current && typeof window !== 'undefined') {
            setPushCoverage(null);
          }
        });
    } catch (err) {
      if (mountedRef.current && typeof window !== 'undefined') {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Failed to load State HQ Admin Portal data.'
        );
      }
    } finally {
      if (mountedRef.current && typeof window !== 'undefined') {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!session.isAdmin) return undefined;
    void loadAllAdminData();

    let lastAutoRefreshAt = Date.now();
    const refreshIfVisible = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastAutoRefreshAt < 15_000) return;
      lastAutoRefreshAt = now;
      void loadAllAdminData();
    };
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [session.isAdmin, loadAllAdminData]);

  const unresolvedAlerts = useMemo(
    () => alerts.filter((a) => !a.resolved),
    [alerts]
  );
  const unresolvedAlertsCount = unresolvedAlerts.length;
  const pendingDocCount = pendingDocRequests.length;
  const pendingLeaveRequests = useMemo(
    () => leaveRequests.filter((l) => l.status === 'pending'),
    [leaveRequests]
  );
  const employeesById = useMemo(
    () => Object.fromEntries(employees.map((e) => [e.id, e])),
    [employees]
  );
  const adminCheckinProgress = useMemo(() => {
    const todayIst = getIstDateString();
    const approvedStaff = employees.filter(
      (e) => e.approval_status === 'approved'
    );
    const leaveMap = buildEmployeeApprovedLeaveDateMap(leaveRequests);
    const onLeaveIds = new Set(
      approvedStaff
        .filter((e) => leaveMap.get(e.id)?.has(todayIst))
        .map((e) => e.id)
    );
    const checkedInIds = new Set(
      records
        .filter((r) => r.attendance_date === todayIst && r.checkin_at !== null)
        .map((r) => r.employee_id)
    );
    const expectedStaff = approvedStaff.filter((e) => !onLeaveIds.has(e.id));
    const checkedInCount = expectedStaff.filter((e) =>
      checkedInIds.has(e.id)
    ).length;
    const pendingNames = expectedStaff
      .filter((e) => !checkedInIds.has(e.id))
      .slice(0, 6)
      .map((e) => e.full_name);
    return {
      checkedInCount,
      expectedCount: expectedStaff.length,
      onLeaveCount: onLeaveIds.size,
      pendingNames,
    };
  }, [employees, leaveRequests, records]);

  // Defense-in-depth guard: non-admin sessions can never render Admin Portal tabs
  if (!session.isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-hsg-surface p-4 sm:p-6">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-4 text-center shadow-sm sm:p-6">
          <h1 className="text-lg font-bold text-red-700">
            Admin Authorization Required
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Signed-in account ({session.email}) does not have State HQ Admin
            authorization.
          </p>
          <button
            type="button"
            onClick={onSignOut}
            className="mt-4 rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }
  const totalNotificationsCount =
    pendingDocCount + pendingLeaveRequests.length + unresolvedAlertsCount;
  const pendingStaffCount = employees.filter(
    (e) => e.approval_status === 'pending'
  ).length;

  const handleResolveAlert = async (id: string) => {
    await dataClient.resolveCheatAlert(id);
    await loadAllAdminData();
  };

  const handleReviewLeaveRequest = async (input: {
    leaveId: string;
    decision: 'approved' | 'rejected';
    reviewNotes?: string;
  }) => {
    await dataClient.reviewLeaveRequest(input);
    await loadAllAdminData();
    showToast({
      variant: input.decision === 'approved' ? 'success' : 'info',
      title:
        input.decision === 'approved' ? 'Leave Approved' : 'Leave Declined',
      description:
        input.decision === 'approved'
          ? 'Approved Leave updated — calendar updated and staff streak protected.'
          : 'Leave request declined.',
    });
  };

  const handleArchiveToFirebase = async (): Promise<FirebaseArchiveResult> => {
    const res = await dataClient.triggerFirebaseArchive();
    const updatedFbStatus = await dataClient
      .getBackendFirebaseStatus()
      .catch(() => firebaseStatus);
    if (updatedFbStatus) setFirebaseStatus(updatedFbStatus);
    if (!res.skipped) {
      await loadAllAdminData();
    }
    showToast({
      variant: res.skipped ? 'info' : 'success',
      title: res.skipped
        ? 'Firebase Transfer Notice'
        : 'Telemetry Transferred to Firebase',
      description: res.skipped
        ? res.reason ?? 'Firebase Firestore is not configured or enabled yet.'
        : `Transferred ${res.archived.telemetry_events} detailed trace(s) to Firebase Firestore (summaries preserved in Supabase).`,
    });
    return res;
  };

  const handleReviewDocClosure = async (input: {
    attendanceId: string;
    decision: 'approved' | 'rejected';
    approvedType?: AttendanceType;
    reviewNotes?: string;
  }) => {
    const res = await dataClient.reviewDocCheckoutClosure(input);
    if (!res.success) {
      throw new Error(res.error ?? 'Failed to review DOC request.');
    }
    await loadAllAdminData();
    showToast({
      variant: input.decision === 'approved' ? 'success' : 'info',
      title:
        input.decision === 'approved'
          ? 'DOC Check-Out Approved'
          : 'DOC Request Rejected',
      description:
        input.decision === 'approved'
          ? `Attendance closed as ${input.approvedType === 'half_day' ? 'Half Day' : 'Full Day'} and calendar updated.`
          : 'Staff record stays Pending Check-Out until Check-Out or re-request.',
    });
  };

  const handleAddHoliday = async (input: {
    holiday_date: string;
    name: string;
  }) => {
    await dataClient.addHoliday(input);
    await loadAllAdminData();
    showToast({
      variant: 'success',
      title: 'Holiday Added',
      description: `${input.holiday_date}: ${input.name}`,
    });
  };

  const handleAddHolidayRange = async (input: {
    start_date: string;
    end_date?: string;
    name: string;
  }) => {
    const added = await dataClient.addHolidayRange(input);
    await loadAllAdminData();
    showToast({
      variant: 'success',
      title: 'Holiday Range Saved',
      description: `${added.length} day(s) marked for ${input.name}.`,
    });
    return added;
  };

  const handleSeedAnnualHolidays = async (year: number) => {
    const seeded = await dataClient.seedAnnualFixedHolidays(year);
    await loadAllAdminData();
    showToast({
      variant: 'success',
      title: `${year} Fixed Holidays Seeded`,
      description: `${seeded.length} national and Telangana holidays updated.`,
    });
    return seeded;
  };

  const handleRemoveHoliday = async (id: string) => {
    await dataClient.removeHoliday(id);
    await loadAllAdminData();
  };

  const handleDeclareWorkingDay = async (input: {
    override_date: string;
    reason: string;
  }) => {
    await dataClient.setWorkingDayOverride(input);
    await loadAllAdminData();
  };

  const handleRemoveWorkingOverride = async (id: string) => {
    await dataClient.removeWorkingDayOverride(id);
    await loadAllAdminData();
  };

  const handleCreateSchool = async (
    input: Omit<School, 'id' | 'created_at'>
  ) => {
    await dataClient.createSchool(input);
    await loadAllAdminData();
  };

  const handleUpdateSchool = async (
    id: string,
    patch: Partial<Omit<School, 'id' | 'created_at'>>
  ) => {
    await dataClient.updateSchool(id, patch);
    await loadAllAdminData();
  };

  const handleDeleteSchool = async (
    id: string,
    options?: { force?: boolean; confirmPhrase?: string }
  ) => {
    await dataClient.deleteSchool(id, options);
    await loadAllAdminData();
  };

  const handleLoadArchiveRange = async (opts: {
    fromDate?: string;
    toDate?: string;
  }) => {
    return dataClient.listAttendanceRecords({
      fromDate: opts.fromDate,
      toDate: opts.toDate,
      limit: 1000,
    });
  };

  const handlePreRegister = async (input: {
    email: string;
    full_name: string;
    hsg_id: string;
    designation: Designation;
    assigned_school_id: string | null;
    approval_status?: ApprovalStatus;
  }) => {
    await dataClient.preRegisterEmployee(input);
    await loadAllAdminData();
  };

  const handleUpdateEmployee = async (
    id: string,
    patch: Partial<
      Pick<
        Employee,
        | 'full_name'
        | 'hsg_id'
        | 'designation'
        | 'assigned_school_id'
        | 'approval_status'
        | 'profile_locked'
      >
    >
  ) => {
    await dataClient.updateEmployee(id, patch);
    await loadAllAdminData();
  };

  const handleUpdateAppConfig = async (
    patch: Partial<
      Pick<
        AppConfig,
        | 'onboarding_mode'
        | 'allow_field_profile_edit'
        | 'default_geofence_radius_m'
        | 'admin_email'
        | 'checkin_cutoff_ist'
        | 'full_day_checkout_after_ist'
        | 'working_days_mode'
        | 'max_gps_accuracy_meters'
        | 'telemetry_retention_days'
        | 'enforce_assigned_school'
        | 'selfie_retention_days'
        | 'nightly_digest_enabled'
        | 'weekly_admin_email_enabled'
        | 'weekly_staff_ai_email_enabled'
      >
    >
  ) => {
    await dataClient.updateAppConfig(patch);
    await onRefreshConfig();
    await loadAllAdminData();
    showToast({
      variant: 'success',
      title: 'Settings Saved',
      description: 'State HQ portal configuration updated.',
    });
  };

  const handleRunTelemetryRollup = async (
    retentionDays?: 15 | 30
  ): Promise<TelemetryRollupResult> => {
    const res = await dataClient.runTelemetryRollup({
      retentionDays: retentionDays ?? appConfig.telemetry_retention_days ?? 30,
    });
    await loadAllAdminData();
    return res;
  };

  const handleSendTestEmail = async (
    recipients?: string[]
  ): Promise<TestEmailResult> => {
    const res = await dataClient.sendTestEmail({ recipients });
    showToast({
      variant: res.skipped ? 'info' : res.ok ? 'success' : 'error',
      title: res.skipped
        ? 'SMTP Not Configured Yet'
        : res.ok
          ? 'Test Emails Dispatched'
          : 'Test Email Issue',
      description: res.skipped
        ? res.reason ?? 'Configure SMTP env vars on Render.'
        : `Delivered ${res.sent_count}/${res.recipients.length} test email(s) via ${res.channel}.`,
    });
    return res;
  };

  const handleAddAdminEmail = async (email: string) => {
    await dataClient.addAdminEmail(email);
    const updated = await dataClient.listAdminEmails();
    setAdminEmails(updated);
  };

  const handleDeleteAdminEmail = async (id: string) => {
    const target = adminEmails.find((a) => a.id === id);
    if (
      target &&
      target.email.trim().toLowerCase() === session.email.trim().toLowerCase()
    ) {
      throw new Error(
        'You cannot delete your own currently signed-in admin email.'
      );
    }
    if (adminEmails.length <= 1) {
      throw new Error(
        'At least one State HQ Admin email must remain authorized.'
      );
    }
    await dataClient.deleteAdminEmail(id);
    const updated = await dataClient.listAdminEmails();
    setAdminEmails(updated);
  };

  const tabs: Array<{
    id: AdminTabId;
    label: string;
    mobileLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'overview',
      label: 'Overview',
      mobileLabel: 'Overview',
      icon: <LayoutDashboard className="h-4 w-4" />,
      badge:
        totalNotificationsCount > 0 ? totalNotificationsCount : undefined,
    },
    {
      id: 'register',
      label: 'Daily Register',
      mobileLabel: 'Register',
      icon: <ClipboardList className="h-4 w-4" />,
    },
    {
      id: 'metrics',
      label: 'Profile Metrics',
      mobileLabel: 'Metrics',
      icon: <Activity className="h-4 w-4" />,
    },
    {
      id: 'report',
      label: 'Monthly Report',
      mobileLabel: 'Report',
      icon: <BarChart3 className="h-4 w-4" />,
    },
    {
      id: 'calendar',
      label: 'Calendar',
      mobileLabel: 'Calendar',
      icon: <CalendarDays className="h-4 w-4" />,
    },
    {
      id: 'schools',
      label: 'Schools Manager',
      mobileLabel: 'Schools',
      icon: <Building2 className="h-4 w-4" />,
    },
    {
      id: 'staff',
      label: 'Staff Directory',
      mobileLabel: 'Staff',
      icon: <Users className="h-4 w-4" />,
      badge: pendingStaffCount > 0 ? pendingStaffCount : undefined,
    },
  ];

  return (
    <div className="min-h-screen bg-hsg-surface pb-[env(safe-area-inset-bottom,0px)]">
      <div className="no-print">
        <InstitutionalHeader
          session={session}
          subtitle="State Headquarters — Admin Command Portal"
          badgeText="State HQ Admin"
          onSignOut={onSignOut}
          rightSlot={
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                data-testid="admin-doc-notifications-btn"
                aria-label="Notifications"
                onClick={() => {
                  setNotificationsOpen(true);
                  void loadAllAdminData();
                }}
                className={`relative inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0B2545] sm:min-h-9 sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs ${
                  totalNotificationsCount > 0
                    ? 'border-amber-300 bg-amber-50 text-[#92400E] hover:bg-amber-100'
                    : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-[#F8FAFC]'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Notifications</span>
                {totalNotificationsCount > 0 && (
                  <span
                    data-testid="admin-doc-notifications-badge"
                    className="inline-flex min-w-4 items-center justify-center rounded-full bg-[#D97706] px-1 text-[10px] font-bold leading-4 text-white tabular-nums"
                  >
                    {totalNotificationsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                data-testid="admin-settings-button"
                aria-label="Settings"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545] sm:min-h-9 sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs"
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Settings</span>
              </button>
            </div>
          }
        />

        {/* Desktop 7-Tab Institutional Navigation */}
        <nav
          aria-label="Admin portal sections"
          className="hidden border-b border-slate-200 bg-white sm:block"
        >
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6 py-2.5">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`admin-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-left text-xs font-semibold leading-tight transition ${
                    active
                      ? 'bg-hsg-navy text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-hsg-navy'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active
                          ? 'bg-white text-hsg-navy'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      <main className="mx-auto max-w-7xl px-3 py-4 pb-24 sm:px-6 sm:py-6 sm:pb-6">
        {loadError && (
          <div className="no-print mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {loadError}
          </div>
        )}

        {leaveLoadWarning && (
          <div
            role="alert"
            data-testid="admin-leave-load-warning"
            className="no-print mb-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900"
          >
            <strong>Leave Requests Sync Notice:</strong> {leaveLoadWarning}
          </div>
        )}

        {activeTab === 'overview' && (
          <AdminOverviewTab
            employees={employees}
            schools={schools}
            records={records}
            alerts={alerts}
            pendingDocRequests={pendingDocRequests}
            leaveRequests={leaveRequests}
            adminCheckinProgress={adminCheckinProgress}
            onReviewDocClosure={handleReviewDocClosure}
            onReviewLeaveRequest={handleReviewLeaveRequest}
            onResolveAlert={handleResolveAlert}
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'register' && (
          <AttendanceRegisterTab
            records={records}
            employees={employees}
            schools={schools}
            checkinCutoffIst={appConfig.checkin_cutoff_ist ?? '09:30'}
            fullDayCheckoutAfterIst={
              appConfig.full_day_checkout_after_ist ?? '15:30'
            }
            adminEmail={session.email}
            onLoadDateRange={handleLoadArchiveRange}
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'metrics' && (
          <ProfileMetricsTab
            employees={employees}
            records={records}
            schools={schools}
            telemetryEvents={telemetryEvents}
            alerts={alerts}
            dailyTelemetrySummaries={dailyTelemetrySummaries}
            monthlyEmployeeSummaries={monthlyEmployeeSummaries}
            holidays={holidays}
            workingDayOverrides={workingDayOverrides}
            leaveRequests={leaveRequests}
            pushCoverage={pushCoverage}
            checkinCutoffIst={appConfig.checkin_cutoff_ist ?? '09:30'}
            workingDaysMode={appConfig.working_days_mode ?? 'mon_sat'}
            onOpenPublicAnalytics={onOpenPublicAnalytics}
            telemetryRetentionDays={appConfig.telemetry_retention_days ?? 30}
            onRunTelemetryRollup={() => handleRunTelemetryRollup()}
            firebaseStatus={firebaseStatus}
            onArchiveToFirebase={handleArchiveToFirebase}
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'report' && (
          <MonthlyReportTab
            employees={employees}
            records={records}
            holidays={holidays}
            workingDayOverrides={workingDayOverrides}
            leaveRequests={leaveRequests}
            telemetryEvents={telemetryEvents}
            dailyTelemetrySummaries={dailyTelemetrySummaries}
            monthlyEmployeeSummaries={monthlyEmployeeSummaries}
            workingDaysMode={appConfig.working_days_mode ?? 'mon_sat'}
            onAddHoliday={handleAddHoliday}
            onAddHolidayRange={handleAddHolidayRange}
            onSeedAnnualHolidays={handleSeedAnnualHolidays}
            onRemoveHoliday={handleRemoveHoliday}
            adminEmail={session.email}
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'calendar' && (
          <AttendanceCalendar
            employee={
              employees.find(
                (e) => e.id === (calendarEmployeeId || employees[0]?.id)
              ) ?? null
            }
            employees={employees}
            inspectMode={calendarInspectMode}
            onInspectModeChange={setCalendarInspectMode}
            onSelectEmployeeId={setCalendarEmployeeId}
            inspectorSelectId="admin-calendar-employee-select"
            records={records}
            schools={schools}
            holidays={holidays}
            workingDayOverrides={workingDayOverrides}
            leaveRequests={leaveRequests}
            workingDaysMode={appConfig.working_days_mode ?? 'mon_sat'}
            canManageCalendar
            onDeclareHoliday={handleAddHoliday}
            onDeclareHolidayRange={handleAddHolidayRange}
            onSeedAnnualHolidays={handleSeedAnnualHolidays}
            onRemoveHoliday={handleRemoveHoliday}
            onDeclareWorkingDay={handleDeclareWorkingDay}
            onRemoveWorkingOverride={handleRemoveWorkingOverride}
            onClose={() => setActiveTab('overview')}
          />
        )}

        {activeTab === 'schools' && (
          <SchoolsManagerTab
            schools={schools}
            defaultRadiusMeters={appConfig.default_geofence_radius_m}
            onCreateSchool={handleCreateSchool}
            onUpdateSchool={handleUpdateSchool}
            onDeleteSchool={handleDeleteSchool}
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'staff' && (
          <StaffDirectoryTab
            employees={employees}
            schools={schools}
            appConfig={appConfig}
            onPreRegister={handlePreRegister}
            onUpdateEmployee={handleUpdateEmployee}
            onUpdateAppConfig={handleUpdateAppConfig}
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}
      </main>

      <AdminSettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        currentUserEmail={session.email}
        appConfig={appConfig}
        adminEmails={adminEmails}
        onUpdateAppConfig={handleUpdateAppConfig}
        onSendTestEmail={handleSendTestEmail}
        firebaseStatus={firebaseStatus}
        onArchiveToFirebase={handleArchiveToFirebase}
        onAddAdminEmail={handleAddAdminEmail}
        onDeleteAdminEmail={handleDeleteAdminEmail}
        onRefresh={loadAllAdminData}
        loading={loading}
      />

      <NotificationCenterDrawer
        isOpen={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        mode="admin"
        adminCheckinProgress={adminCheckinProgress}
        employeesById={employeesById}
        pendingDocRequests={pendingDocRequests}
        pendingLeaveRequests={pendingLeaveRequests}
        unresolvedAlerts={unresolvedAlerts}
        onJumpToDocPanel={() => {
          setActiveTab('overview');
          window.setTimeout(() => {
            document
              .getElementById('admin-doc-requests-panel')
              ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
          }, 60);
        }}
        onReviewLeave={handleReviewLeaveRequest}
      />

      {/* Mobile Pure-White 7-Tab Bottom Navigation Bar (<640px) */}
      <nav
        aria-label="Mobile admin navigation"
        data-testid="admin-mobile-bottom-nav"
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[#E2E8F0] bg-white pb-[env(safe-area-inset-bottom,0px)] sm:hidden"
      >
        <div className="flex w-full items-stretch overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={`mobile-${tab.id}`}
                type="button"
                data-testid={`admin-mobile-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex min-w-[66px] flex-1 flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[10px] font-semibold transition ${
                  active
                    ? 'border-[#0B2545] text-[#0B2545]'
                    : 'border-transparent text-slate-500 hover:text-[#0B2545]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  {tab.icon}
                  {tab.badge !== undefined && (
                    <span className="absolute -right-2 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold leading-4 text-white tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate px-1">{tab.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

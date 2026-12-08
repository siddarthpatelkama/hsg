import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  PlugZap,
  Users,
} from 'lucide-react';
import type {
  AppConfig,
  ApprovalStatus,
  AttendanceRecord,
  AuthSession,
  CheatAlert,
  Designation,
  Employee,
  Holiday,
  School,
  TelemetryEvent,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import { AdminOverviewTab } from '../../components/admin/AdminOverviewTab';
import { AttendanceRegisterTab } from '../../components/admin/AttendanceRegisterTab';
import { ConnectorsSetupTab } from '../../components/admin/ConnectorsSetupTab';
import { MonthlyReportTab } from '../../components/admin/MonthlyReportTab';
import { ProfileMetricsTab } from '../../components/admin/ProfileMetricsTab';
import { SchoolsManagerTab } from '../../components/admin/SchoolsManagerTab';
import { StaffDirectoryTab } from '../../components/admin/StaffDirectoryTab';
import { DevPreviewBanner } from '../../components/common/DevPreviewBanner';
import { InstitutionalHeader } from '../../components/common/InstitutionalHeader';

export interface AdminPortalProps {
  session: AuthSession;
  appConfig: AppConfig;
  onRefreshConfig: () => Promise<void>;
  onSignOut: () => void;
  onSwitchDevAccount?: (email: string, name?: string) => Promise<void>;
}

type AdminTabId =
  | 'overview'
  | 'register'
  | 'monthly'
  | 'metrics'
  | 'schools'
  | 'staff'
  | 'setup';

export const AdminPortal: React.FC<AdminPortalProps> = ({
  session,
  appConfig,
  onRefreshConfig,
  onSignOut,
  onSwitchDevAccount,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [alerts, setAlerts] = useState<CheatAlert[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [telemetryEvents, setTelemetryEvents] = useState<TelemetryEvent[]>([]);

  const loadAllAdminData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [empList, schList, recList, alertList, holList, telList] =
        await Promise.all([
          dataClient.listEmployees(),
          dataClient.listSchools(true),
          dataClient.listAttendanceRecords(),
          dataClient.listCheatAlerts(),
          dataClient.listHolidays(),
          dataClient.listTelemetryEvents(),
        ]);

      setEmployees(empList);
      setSchools(schList);
      setRecords(recList);
      setAlerts(alertList);
      setHolidays(holList);
      setTelemetryEvents(telList);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load State HQ Admin Portal data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session.isAdmin) {
      void loadAllAdminData();
    }
  }, [session.isAdmin, loadAllAdminData]);

  // Defense-in-depth guard: non-admin sessions can never render Admin Portal tabs
  if (!session.isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-hsg-surface p-6">
        <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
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

  const unresolvedAlertsCount = alerts.filter((a) => !a.resolved).length;
  const pendingStaffCount = employees.filter(
    (e) => e.approval_status === 'pending'
  ).length;

  const handleResolveAlert = async (id: string) => {
    await dataClient.resolveCheatAlert(id);
    await loadAllAdminData();
  };

  const handleAddHoliday = async (input: {
    holiday_date: string;
    name: string;
  }) => {
    await dataClient.addHoliday(input);
    await loadAllAdminData();
  };

  const handleRemoveHoliday = async (id: string) => {
    await dataClient.removeHoliday(id);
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

  const handleDeleteSchool = async (id: string) => {
    await dataClient.deleteSchool(id);
    await loadAllAdminData();
  };

  const handleDeleteDemoSeeds = async () => {
    await dataClient.deleteDemoSeeds();
    await loadAllAdminData();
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
      >
    >
  ) => {
    await dataClient.updateAppConfig(patch);
    await onRefreshConfig();
    await loadAllAdminData();
  };

  const tabs: Array<{
    id: AdminTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <LayoutDashboard className="h-4 w-4" />,
      badge: unresolvedAlertsCount > 0 ? unresolvedAlertsCount : undefined,
    },
    {
      id: 'register',
      label: 'Daily Register',
      icon: <ClipboardList className="h-4 w-4" />,
    },
    {
      id: 'monthly',
      label: 'Monthly Report',
      icon: <CalendarDays className="h-4 w-4" />,
    },
    {
      id: 'metrics',
      label: 'Profile Metrics',
      icon: <Activity className="h-4 w-4" />,
    },
    {
      id: 'schools',
      label: 'Schools Manager',
      icon: <Building2 className="h-4 w-4" />,
    },
    {
      id: 'staff',
      label: 'Staff Directory',
      icon: <Users className="h-4 w-4" />,
      badge: pendingStaffCount > 0 ? pendingStaffCount : undefined,
    },
    {
      id: 'setup',
      label: 'Setup & Connectors',
      icon: <PlugZap className="h-4 w-4" />,
    },
  ];

  return (
    <div className="min-h-screen bg-hsg-surface">
      <div className="no-print">
        <DevPreviewBanner
          session={session}
          onSwitchAccount={onSwitchDevAccount}
        />
        <InstitutionalHeader
          session={session}
          subtitle="State Headquarters — Admin Command Portal"
          badgeText="State HQ Admin"
          onSignOut={onSignOut}
        />

        {/* 7-Tab Institutional Navigation */}
        <nav
          aria-label="Admin portal sections"
          className="border-b border-slate-200 bg-white"
        >
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2 sm:px-6">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`admin-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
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

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {loadError && (
          <div className="no-print mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {loadError}
          </div>
        )}

        {activeTab === 'overview' && (
          <AdminOverviewTab
            employees={employees}
            schools={schools}
            records={records}
            alerts={alerts}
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
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'monthly' && (
          <MonthlyReportTab
            employees={employees}
            records={records}
            holidays={holidays}
            telemetryEvents={telemetryEvents}
            onAddHoliday={handleAddHoliday}
            onRemoveHoliday={handleRemoveHoliday}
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
            onRefresh={loadAllAdminData}
            loading={loading}
          />
        )}

        {activeTab === 'schools' && (
          <SchoolsManagerTab
            schools={schools}
            defaultRadiusMeters={appConfig.default_geofence_radius_m}
            onCreateSchool={handleCreateSchool}
            onUpdateSchool={handleUpdateSchool}
            onDeleteSchool={handleDeleteSchool}
            onDeleteDemoSeeds={handleDeleteDemoSeeds}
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

        {activeTab === 'setup' && (
          <ConnectorsSetupTab
            session={session}
            appConfig={appConfig}
            runtimeMode={dataClient.getRuntimeMode()}
            schoolsCount={schools.length}
            employeesCount={employees.length}
          />
        )}
      </main>
    </div>
  );
};

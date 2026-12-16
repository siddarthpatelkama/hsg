import React, { useEffect, useState } from 'react';
import {
  Clock,
  Database,
  ImageMinus,
  Loader2,
  Mail,
  MailPlus,
  MapPin,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdminEmail,
  AppConfig,
  FirebaseArchiveResult,
  FirebaseStatus,
  NightlyDigestResult,
  OnboardingMode,
  SelfieCleanupResult,
  TelemetryRollupResult,
  TestEmailResult,
  WeeklyReportsRunResult,
  WorkingDaysMode,
} from '../../types/domain';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

type SettingsSection = 'attendance' | 'geofence' | 'storage' | 'access';

export interface AdminSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserEmail: string;
  appConfig: AppConfig;
  adminEmails: AdminEmail[];
  onUpdateAppConfig: (
    patch: Partial<
      Pick<
        AppConfig,
        | 'onboarding_mode'
        | 'allow_field_profile_edit'
        | 'default_geofence_radius_m'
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
  ) => Promise<void>;
  onRunTelemetryRollup?: (retentionDays?: 15 | 30) => Promise<TelemetryRollupResult | void>;
  onRunSelfieCleanup?: (retentionDays?: number) => Promise<SelfieCleanupResult | void>;
  onSendNightlyDigest?: () => Promise<NightlyDigestResult | void>;
  onSendTestEmail?: (recipients?: string[]) => Promise<TestEmailResult | void>;
  onRunWeeklyReports?: () => Promise<WeeklyReportsRunResult | void>;
  firebaseStatus?: FirebaseStatus | null;
  onArchiveToFirebase?: () => Promise<FirebaseArchiveResult | void>;
  onAddAdminEmail: (email: string) => Promise<void>;
  onDeleteAdminEmail: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

export const AdminSettingsModal: React.FC<AdminSettingsModalProps> = ({
  isOpen,
  onClose,
  currentUserEmail,
  appConfig,
  adminEmails,
  onUpdateAppConfig,
  onRunTelemetryRollup,
  onRunSelfieCleanup,
  onSendNightlyDigest,
  onSendTestEmail,
  onRunWeeklyReports,
  firebaseStatus = null,
  onArchiveToFirebase,
  onAddAdminEmail,
  onDeleteAdminEmail,
  onRefresh,
  loading = false,
}) => {
  const [section, setSection] = useState<SettingsSection>('attendance');

  // Section 1: Attendance & Schedule Rules
  const [checkinCutoffIst, setCheckinCutoffIst] = useState<string>(
    appConfig.checkin_cutoff_ist ?? '09:30'
  );
  const [fullDayCheckoutAfterIst, setFullDayCheckoutAfterIst] =
    useState<string>(appConfig.full_day_checkout_after_ist ?? '15:30');
  const [workingDaysMode, setWorkingDaysMode] = useState<WorkingDaysMode>(
    appConfig.working_days_mode ?? 'mon_sat'
  );

  // Section 2: GPS & Geofence Tuning
  const [maxAccuracyMeters, setMaxAccuracyMeters] = useState<number>(
    appConfig.max_gps_accuracy_meters ?? 150
  );
  const [defaultRadiusMeters, setDefaultRadiusMeters] = useState<number>(
    appConfig.default_geofence_radius_m ?? 200
  );
  const [onboardingMode, setOnboardingMode] = useState<OnboardingMode>(
    appConfig.onboarding_mode
  );
  const [allowFieldEdit, setAllowFieldEdit] = useState<boolean>(
    appConfig.allow_field_profile_edit
  );
  const [enforceAssignedSchool, setEnforceAssignedSchool] = useState<boolean>(
    appConfig.enforce_assigned_school ?? false
  );

  // Section 3: Telemetry & Storage Retention
  const [telemetryRetentionDays, setTelemetryRetentionDays] = useState<15 | 30>(
    appConfig.telemetry_retention_days === 15 ? 15 : 30
  );
  const [selfieRetentionDays, setSelfieRetentionDays] = useState<
    30 | 60 | 90 | 180 | 365
  >(
    appConfig.selfie_retention_days === 30 ||
      appConfig.selfie_retention_days === 60 ||
      appConfig.selfie_retention_days === 90 ||
      appConfig.selfie_retention_days === 180 ||
      appConfig.selfie_retention_days === 365
      ? appConfig.selfie_retention_days
      : 90
  );
  const [nightlyDigestEnabled, setNightlyDigestEnabled] = useState<boolean>(
    appConfig.nightly_digest_enabled ?? false
  );
  const [weeklyAdminEmailEnabled, setWeeklyAdminEmailEnabled] =
    useState<boolean>(appConfig.weekly_admin_email_enabled ?? true);
  const [weeklyStaffAiEmailEnabled, setWeeklyStaffAiEmailEnabled] =
    useState<boolean>(appConfig.weekly_staff_ai_email_enabled ?? true);
  const [testRecipientsInput, setTestRecipientsInput] = useState(
    'snehith.hindhustanscouts@gmail.com, www.hindustanscoutsandguidestg@gmail.com, siddarthpatelkama9@gmail.com'
  );
  const [pruningNow, setPruningNow] = useState(false);
  const [cleaningSelfies, setCleaningSelfies] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [sendingTestMail, setSendingTestMail] = useState(false);
  const [runningWeeklyReports, setRunningWeeklyReports] = useState(false);
  const [archivingFirebase, setArchivingFirebase] = useState(false);

  // Section 4: Admin Access
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [savingConfig, setSavingConfig] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setCheckinCutoffIst(appConfig.checkin_cutoff_ist ?? '09:30');
    setFullDayCheckoutAfterIst(
      appConfig.full_day_checkout_after_ist ?? '15:30'
    );
    setWorkingDaysMode(appConfig.working_days_mode ?? 'mon_sat');
    setMaxAccuracyMeters(appConfig.max_gps_accuracy_meters ?? 150);
    setDefaultRadiusMeters(appConfig.default_geofence_radius_m ?? 200);
    setOnboardingMode(appConfig.onboarding_mode);
    setAllowFieldEdit(appConfig.allow_field_profile_edit);
    setEnforceAssignedSchool(appConfig.enforce_assigned_school ?? false);
    setTelemetryRetentionDays(
      appConfig.telemetry_retention_days === 15 ? 15 : 30
    );
    setSelfieRetentionDays(
      appConfig.selfie_retention_days === 30 ||
        appConfig.selfie_retention_days === 60 ||
        appConfig.selfie_retention_days === 90 ||
        appConfig.selfie_retention_days === 180 ||
        appConfig.selfie_retention_days === 365
        ? appConfig.selfie_retention_days
        : 90
    );
    setNightlyDigestEnabled(appConfig.nightly_digest_enabled ?? false);
    setWeeklyAdminEmailEnabled(appConfig.weekly_admin_email_enabled ?? true);
    setWeeklyStaffAiEmailEnabled(
      appConfig.weekly_staff_ai_email_enabled ?? true
    );
  }, [appConfig, isOpen]);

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

  if (!isOpen) {
    return null;
  }

  const normalizedCurrentEmail = currentUserEmail.trim().toLowerCase();

  const selectSection = (next: SettingsSection) => {
    setSection(next);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleSaveAttendanceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(checkinCutoffIst.trim())) {
      setErrorMsg('Please select a valid Last Check-In Cutoff time (HH:MM).');
      return;
    }
    if (
      !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(fullDayCheckoutAfterIst.trim())
    ) {
      setErrorMsg(
        'Please select a valid Full-Day Check-Out After Timing (HH:MM).'
      );
      return;
    }

    setSavingConfig(true);
    try {
      await onUpdateAppConfig({
        checkin_cutoff_ist: checkinCutoffIst.trim(),
        full_day_checkout_after_ist: fullDayCheckoutAfterIst.trim(),
        working_days_mode: workingDaysMode,
      });
      setSuccessMsg('Attendance & schedule rules saved.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to save attendance settings.'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveGeofenceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const clampedAccuracy = Math.max(
      30,
      Math.min(1000, Math.round(Number(maxAccuracyMeters) || 150))
    );
    const clampedRadius = Math.max(
      20,
      Math.min(5000, Math.round(Number(defaultRadiusMeters) || 200))
    );
    setSavingConfig(true);
    try {
      await onUpdateAppConfig({
        max_gps_accuracy_meters: clampedAccuracy,
        default_geofence_radius_m: clampedRadius,
        onboarding_mode: onboardingMode,
        allow_field_profile_edit: allowFieldEdit,
        enforce_assigned_school: enforceAssignedSchool,
      });
      setMaxAccuracyMeters(clampedAccuracy);
      setDefaultRadiusMeters(clampedRadius);
      setSuccessMsg('GPS accuracy & geofence policy saved.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save GPS settings.'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveStorageSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingConfig(true);
    try {
      await onUpdateAppConfig({
        telemetry_retention_days: telemetryRetentionDays,
        selfie_retention_days: selfieRetentionDays,
        nightly_digest_enabled: nightlyDigestEnabled,
        weekly_admin_email_enabled: weeklyAdminEmailEnabled,
        weekly_staff_ai_email_enabled: weeklyStaffAiEmailEnabled,
      });
      setSuccessMsg(
        `Retention & alert policy saved: ${telemetryRetentionDays}d telemetry, ${selfieRetentionDays}d selfie retention, nightly HQ digest ${nightlyDigestEnabled ? 'enabled' : 'disabled'}, weekly HQ/AI mails ${weeklyAdminEmailEnabled || weeklyStaffAiEmailEnabled ? 'enabled' : 'disabled'}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to save telemetry retention policy.'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunPruneNow = async () => {
    if (!onRunTelemetryRollup || pruningNow) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setPruningNow(true);
    try {
      const res = await onRunTelemetryRollup(telemetryRetentionDays);
      if (res && typeof res === 'object' && 'deleted_telemetry_rows' in res) {
        setSuccessMsg(
          `Summarized ${res.daily_rows_upserted} daily / ${res.monthly_rows_upserted} monthly rows and deleted ${res.deleted_telemetry_rows} expired trace(s) older than ${res.retention_days} days.`
        );
      } else {
        setSuccessMsg('Telemetry summaries updated and expired traces pruned.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Telemetry summarization failed.'
      );
    } finally {
      setPruningNow(false);
    }
  };

  const handleRunSelfieCleanupNow = async () => {
    if (!onRunSelfieCleanup || cleaningSelfies) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setCleaningSelfies(true);
    try {
      const res = await onRunSelfieCleanup(selfieRetentionDays);
      if (res && typeof res === 'object' && 'objects_deleted' in res) {
        setSuccessMsg(
          `Selfie cleanup complete: deleted ${res.objects_deleted} expired file(s) from ${res.records_cleaned} record(s) older than ${res.retention_days} days.`
        );
      } else {
        setSuccessMsg('Expired selfie storage cleanup completed.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Selfie cleanup job failed.'
      );
    } finally {
      setCleaningSelfies(false);
    }
  };

  const handleSendDigestNow = async () => {
    if (!onSendNightlyDigest || sendingDigest) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSendingDigest(true);
    try {
      const res = await onSendNightlyDigest();
      if (res && typeof res === 'object' && 'ist_date' in res) {
        const presentTotal = res.present_full + res.present_half;
        setSuccessMsg(
          !res.skipped
            ? `Sent HQ Digest (${res.ist_date}) to ${res.recipients.length} admin(s): ${presentTotal}/${res.approved_staff} present.`
            : `Digest skipped or SMTP not configured (${res.reason ?? 'disabled'}).`
        );
      } else {
        setSuccessMsg('Nightly HQ email digest dispatched.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to send nightly HQ digest.'
      );
    } finally {
      setSendingDigest(false);
    }
  };

  const handleSendTestEmailNow = async () => {
    if (!onSendTestEmail || sendingTestMail) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSendingTestMail(true);
    try {
      const parsedRecipients = testRecipientsInput
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await onSendTestEmail(
        parsedRecipients.length > 0 ? parsedRecipients : undefined
      );
      if (res && typeof res === 'object' && 'sent_count' in res) {
        if (res.skipped) {
          setSuccessMsg(
            res.reason ??
              'SMTP credentials are not configured yet on the backend server.'
          );
        } else if (res.sent_count > 0) {
          setSuccessMsg(
            `Test email delivered via ${res.channel} to ${res.sent_count} address(es) (${res.recipients.join(', ')}).`
          );
        } else {
          setErrorMsg(
            res.reason ?? 'No test emails were delivered. Check SMTP settings.'
          );
        }
      } else {
        setSuccessMsg('Test email verification completed.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to send test emails.'
      );
    } finally {
      setSendingTestMail(false);
    }
  };

  const handleRunWeeklyReportsNow = async () => {
    if (!onRunWeeklyReports || runningWeeklyReports) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setRunningWeeklyReports(true);
    try {
      const res = await onRunWeeklyReports();
      if (res && typeof res === 'object' && 'week_end_ist' in res) {
        if (res.skipped) {
          setSuccessMsg(
            res.reason ??
              'Weekly HQ & AI staff reports skipped (SMTP credentials not configured yet).'
          );
        } else {
          setSuccessMsg(
            `Weekly report (${res.week_start_ist} to ${res.week_end_ist}): ${res.properly_attending_count}/${res.approved_staff} proper, ${res.missed_checkouts_count} missed check-out(s), ${res.staff_emails_sent} AI staff mail(s) sent.`
          );
        }
      } else {
        setSuccessMsg('Weekly HQ & AI staff reports dispatched.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to run weekly HQ & AI staff reports.'
      );
    } finally {
      setRunningWeeklyReports(false);
    }
  };

  const handleArchiveFirebaseNow = async () => {
    if (!onArchiveToFirebase || archivingFirebase) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setArchivingFirebase(true);
    try {
      const res = await onArchiveToFirebase();
      if (res && typeof res === 'object') {
        if (res.skipped) {
          setSuccessMsg(
            res.reason ??
              'Firebase Firestore & FCM spillover is not configured yet (set backend FIREBASE_* env vars).'
          );
        } else {
          setSuccessMsg(
            `Archived to Firebase Firestore: ${res.archived.daily_summaries} daily, ${res.archived.monthly_summaries} monthly, ${res.archived.telemetry_events} raw trace, ${res.archived.audit_logs} audit docs.`
          );
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Firebase archive job failed.'
      );
    } finally {
      setArchivingFirebase(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmail.trim().toLowerCase();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setErrorMsg('Please enter a valid Gmail or email address.');
      return;
    }

    setAdding(true);
    try {
      await onAddAdminEmail(cleaned);
      setNewEmail('');
      setSuccessMsg(`Authorized ${cleaned} for State HQ Admin access.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to add admin email.'
      );
    } finally {
      setAdding(false);
    }
  };

  const handleConfirmDelete = async (row: AdminEmail) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (row.email.trim().toLowerCase() === normalizedCurrentEmail) {
      setErrorMsg('You cannot delete your own currently signed-in admin email.');
      setConfirmDeleteId(null);
      return;
    }
    if (adminEmails.length <= 1) {
      setErrorMsg('At least one State HQ Admin email must remain authorized.');
      setConfirmDeleteId(null);
      return;
    }

    setDeletingId(row.id);
    try {
      await onDeleteAdminEmail(row.id);
      setConfirmDeleteId(null);
      setSuccessMsg(`Removed ${row.email} from State HQ Admin access.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to remove admin email.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const navItems: Array<{
    id: SettingsSection;
    group: 'SETTINGS' | 'ACCESS';
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'attendance',
      group: 'SETTINGS',
      label: 'Attendance & Schedule',
      icon: <Clock className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'geofence',
      group: 'SETTINGS',
      label: 'GPS & Geofence',
      icon: <MapPin className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'storage',
      group: 'SETTINGS',
      label: 'Telemetry & Storage',
      icon: <Database className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'access',
      group: 'ACCESS',
      label: 'Admin Access',
      icon: <ShieldCheck className="h-4 w-4 shrink-0" />,
    },
  ];

  const sectionTitle =
    section === 'attendance'
      ? 'Attendance & Schedule'
      : section === 'geofence'
        ? 'GPS & Geofence'
        : section === 'storage'
          ? 'Telemetry & Storage'
          : 'Admin Access';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-settings-title"
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/45 p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl sm:flex-row">
        {/* Left Navigation Sidebar (Desktop) */}
        <aside className="hidden w-56 shrink-0 flex-col justify-between border-r border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:flex">
          <div className="space-y-5">
            <div>
              <p className="px-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Settings
              </p>
              <div className="mt-2 space-y-1">
                {navItems
                  .filter((i) => i.group === 'SETTINGS')
                  .map((item) => {
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`settings-nav-${item.id}`}
                        onClick={() => selectSection(item.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
                          active
                            ? 'border border-[#E2E8F0] bg-white text-[#0B2545] shadow-sm'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B2545]'
                        }`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
              </div>
            </div>

            <div>
              <p className="px-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Access
              </p>
              <div className="mt-2 space-y-1">
                {navItems
                  .filter((i) => i.group === 'ACCESS')
                  .map((item) => {
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`settings-nav-${item.id}`}
                        onClick={() => selectSection(item.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
                          active
                            ? 'border border-[#E2E8F0] bg-white text-[#0B2545] shadow-sm'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B2545]'
                        }`}
                      >
                        {item.icon}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] pt-3 px-2">
            <p className="text-[11px] font-medium text-slate-500">
              HSG Telangana HQ
            </p>
            <p className="text-[10px] text-slate-400">
              Portal Settings
            </p>
          </div>
        </aside>

        {/* Mobile Header & Nav Pills */}
        <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 sm:hidden">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#0B2545]" />
              <span className="text-sm font-bold text-[#0B2545]">
                Portal Settings
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Settings"
              className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-slate-500 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    active
                      ? 'bg-[#0B2545] text-white'
                      : 'border border-[#E2E8F0] bg-white text-slate-600'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Panel */}
        <div className="flex min-w-0 flex-1 flex-col bg-white">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3.5 sm:px-7 sm:py-5">
            <h2
              id="admin-settings-title"
              className="text-base font-bold tracking-tight text-[#0B2545] sm:text-xl"
            >
              {sectionTitle}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Settings"
              className="hidden rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-slate-500 transition hover:bg-[#F8FAFC] hover:text-slate-800 sm:inline-flex"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-7 sm:py-6">

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-[#15803D]"
              >
                {successMsg}
              </div>
            )}

            {section === 'attendance' && (
              <form
                onSubmit={(e) => void handleSaveAttendanceSettings(e)}
                className="space-y-4"
              >
                <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">
                  {/* Row 1: Last Check-In Cutoff */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-checkin-cutoff"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Last Check-In Cutoff (IST)
                      </label>
                      <p className="text-xs text-slate-500">
                        Check-ins recorded after this IST time are tagged as Late in the Daily Register.
                      </p>
                    </div>
                    <input
                      id="setting-checkin-cutoff"
                      type="time"
                      value={checkinCutoffIst}
                      onChange={(e) => setCheckinCutoffIst(e.target.value)}
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold tabular-nums text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-40"
                    />
                  </div>

                  {/* Row 2: Full-Day Check-Out After Timing */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-full-day-checkout-after"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Full-Day Check-Out After Timing (IST)
                      </label>
                      <p className="text-xs text-slate-500">
                        Earliest IST time allowed for an on-time Full-Day check-out. Earlier Full-Day check-outs are tagged Early in the Daily Register (use Half Day for earlier departures).
                      </p>
                    </div>
                    <input
                      id="setting-full-day-checkout-after"
                      type="time"
                      value={fullDayCheckoutAfterIst}
                      onChange={(e) =>
                        setFullDayCheckoutAfterIst(e.target.value)
                      }
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold tabular-nums text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-40"
                    />
                  </div>

                  {/* Row 3: Working Days Schedule */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-working-days"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Working Days Schedule
                      </label>
                      <p className="text-xs text-slate-500">
                        Defines expected working days for Monthly Report totals and missing check-in counts.
                      </p>
                    </div>
                    <select
                      id="setting-working-days"
                      value={workingDaysMode}
                      onChange={(e) =>
                        setWorkingDaysMode(e.target.value as WorkingDaysMode)
                      }
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-48"
                    >
                      <option value="mon_sat">Mon – Sat (6 days)</option>
                      <option value="mon_fri">Mon – Fri (5 days)</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60"
                  >
                    {savingConfig && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {savingConfig ? 'Saving...' : 'Save Attendance Rules'}
                  </button>
                </div>
              </form>
            )}

            {section === 'geofence' && (
              <form
                onSubmit={(e) => void handleSaveGeofenceSettings(e)}
                className="space-y-4"
              >
                <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">
                  {/* Row 1: Max GPS Accuracy Limit */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-max-gps-accuracy"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Max GPS Accuracy Limit (m)
                      </label>
                      <p className="text-xs text-slate-500">
                        Rejects coarse cell/Wi-Fi fixes above this radius; increase (e.g. 250 m) for thick-walled indoor halls.
                      </p>
                    </div>
                    <select
                      id="setting-max-gps-accuracy"
                      value={maxAccuracyMeters}
                      onChange={(e) =>
                        setMaxAccuracyMeters(Number(e.target.value))
                      }
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-48"
                    >
                      <option value={100}>100 m (Strict GPS)</option>
                      <option value={150}>150 m (Standard)</option>
                      <option value={250}>250 m (Indoor Balanced)</option>
                      <option value={400}>400 m (Rural / Indoor)</option>
                    </select>
                  </div>

                  {/* Row 2: Default Geofence Radius */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-default-radius"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Default School Radius (m)
                      </label>
                      <p className="text-xs text-slate-500">
                        Default perimeter applied when registering a new school or headquarters campus.
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <input
                        id="setting-default-radius"
                        type="number"
                        min={20}
                        max={5000}
                        value={defaultRadiusMeters}
                        onChange={(e) =>
                          setDefaultRadiusMeters(Number(e.target.value))
                        }
                        className="w-24 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none"
                      />
                      <span className="text-xs font-medium text-slate-500">
                        m
                      </span>
                    </div>
                  </div>

                  {/* Row 3: Staff Onboarding Policy */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-onboarding-mode"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Staff Onboarding Mode
                      </label>
                      <p className="text-xs text-slate-500">
                        Controls how new Google sign-ins verify and lock their HSG ID profile.
                      </p>
                    </div>
                    <select
                      id="setting-onboarding-mode"
                      value={onboardingMode}
                      onChange={(e) =>
                        setOnboardingMode(e.target.value as OnboardingMode)
                      }
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-48"
                    >
                      <option value="auto_lock">Auto-Lock Self Setup</option>
                      <option value="approval_required">Admin Approval</option>
                      <option value="pre_registered_only">Pre-Registered Only</option>
                    </select>
                  </div>

                  {/* Row 4: Allow Field Profile Edit Toggle */}
                  <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                    <div className="space-y-0.5">
                      <span className="block text-sm font-semibold text-[#0F172A]">
                        Allow Field Profile Editing
                      </span>
                      <p className="text-xs text-slate-500">
                        Lets approved field staff update their own school or HSG ID without admin unlock.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={allowFieldEdit}
                      aria-label="Allow Field Profile Editing"
                      onClick={() => setAllowFieldEdit((prev) => !prev)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                        allowFieldEdit
                          ? 'border-[#0B2545] bg-[#0B2545]'
                          : 'border-slate-300 bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          allowFieldEdit ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Row 5: Bind Staff to Assigned School Only Toggle */}
                  <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                    <div className="space-y-0.5">
                      <span className="block text-sm font-semibold text-[#0F172A]">
                        Bind Staff to Assigned School Only
                      </span>
                      <p className="text-xs text-slate-500">
                        Restricts field staff from punching attendance at other active schools; enforced in UI and SQL RPC.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="setting-enforce-assigned-school-switch"
                      aria-checked={enforceAssignedSchool}
                      aria-label="Bind Staff to Assigned School Only"
                      onClick={() => setEnforceAssignedSchool((prev) => !prev)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                        enforceAssignedSchool
                          ? 'border-[#0B2545] bg-[#0B2545]'
                          : 'border-slate-300 bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          enforceAssignedSchool ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60"
                  >
                    {savingConfig && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {savingConfig ? 'Saving...' : 'Save GPS & Geofence'}
                  </button>
                </div>
              </form>
            )}

            {section === 'storage' && (
              <form
                onSubmit={(e) => void handleSaveStorageSettings(e)}
                className="space-y-4"
              >
                <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-telemetry-retention"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Raw Telemetry Retention Window
                      </label>
                      <p className="text-xs text-slate-500">
                        Keep every pin-to-pin telemetry trace for 15 or 30 days. Daily and monthly summaries are compacted before older traces are deleted; cheat alerts and attendance records are never deleted.
                      </p>
                    </div>
                    <select
                      id="setting-telemetry-retention"
                      value={telemetryRetentionDays}
                      onChange={(e) =>
                        setTelemetryRetentionDays(
                          Number(e.target.value) === 15 ? 15 : 30
                        )
                      }
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-48"
                    >
                      <option value={30}>30 Days (Full Month)</option>
                      <option value={15}>15 Days (Compact Storage)</option>
                    </select>
                  </div>

                  {/* Row 2: Selfie Photo Retention Window */}
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <label
                        htmlFor="setting-selfie-retention"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        Selfie Photo Retention Window (DPDP Separation)
                      </label>
                      <p className="text-xs text-slate-500">
                        Biometric-adjacent selfies auto-expire separately after 30–365 days (shorter than attendance register dates/times) and are accessed strictly via 120s signed URLs.
                      </p>
                    </div>
                    <select
                      id="setting-selfie-retention"
                      value={selfieRetentionDays}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setSelfieRetentionDays(
                          v === 30
                            ? 30
                            : v === 60
                              ? 60
                              : v === 180
                                ? 180
                                : v === 365
                                  ? 365
                                  : 90
                        );
                      }}
                      className="w-full shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] focus:border-[#0B2545] focus:bg-white focus:outline-none sm:w-48"
                    >
                      <option value={30}>30 Days (Minimum Biometric)</option>
                      <option value={60}>60 Days (2 Months)</option>
                      <option value={90}>90 Days (Quarter · Default)</option>
                      <option value={180}>180 Days (6 Months)</option>
                      <option value={365}>365 Days (1 Year)</option>
                    </select>
                  </div>

                  {/* Row 3: Nightly HQ Email Digest Toggle */}
                  <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                    <div className="space-y-0.5">
                      <span className="block text-sm font-semibold text-[#0F172A]">
                        Nightly HQ Email Digest (08:00 PM IST)
                      </span>
                      <p className="text-xs text-slate-500">
                        Sends an automated 20:00 IST summary of daily present, late, and missed staff check-ins to all authorized admin emails via SMTP.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="setting-nightly-digest-switch"
                      aria-checked={nightlyDigestEnabled}
                      aria-label="Nightly HQ Email Digest"
                      onClick={() => setNightlyDigestEnabled((prev) => !prev)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                        nightlyDigestEnabled
                          ? 'border-[#0B2545] bg-[#0B2545]'
                          : 'border-slate-300 bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          nightlyDigestEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Row 3B: Weekly Admin Summary Toggle */}
                  <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <span className="block text-sm font-semibold text-[#0F172A]">
                        Weekly HQ Summary Email (Mondays 08:00 IST)
                      </span>
                      <p className="text-xs text-slate-500">
                        Sends missed check-outs, proper-attendance counts, and team scores to designated HQ admins.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="setting-weekly-admin-email-switch"
                      aria-checked={weeklyAdminEmailEnabled}
                      aria-label="Weekly HQ Summary Email"
                      onClick={() =>
                        setWeeklyAdminEmailEnabled((prev) => !prev)
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                        weeklyAdminEmailEnabled
                          ? 'border-[#0B2545] bg-[#0B2545]'
                          : 'border-slate-300 bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          weeklyAdminEmailEnabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Row 3C: Individual Staff Weekly AI Motivational Mail Toggle */}
                  <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <span className="block text-sm font-semibold text-[#0F172A]">
                        Weekly Staff AI Performance &amp; Motivation Emails
                      </span>
                      <p className="text-xs text-slate-500">
                        Sends personalized AI summaries with streaks, missed check-out reminders, and encouragement to each active staff member.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="setting-weekly-staff-ai-switch"
                      aria-checked={weeklyStaffAiEmailEnabled}
                      aria-label="Weekly Staff AI Performance Emails"
                      onClick={() =>
                        setWeeklyStaffAiEmailEnabled((prev) => !prev)
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                        weeklyStaffAiEmailEnabled
                          ? 'border-[#0B2545] bg-[#0B2545]'
                          : 'border-slate-300 bg-slate-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          weeklyStaffAiEmailEnabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Row 3D: Direct SMTP Test Mail Recipients */}
                  {onSendTestEmail && (
                    <div className="px-4 py-4 sm:px-5">
                      <label
                        htmlFor="setting-test-mail-recipients"
                        className="block text-sm font-semibold text-[#0F172A]"
                      >
                        SMTP Email Verification Recipients
                      </label>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Trigger a direct verification mail to confirm Gmail SMTP before enabling weekly HQ &amp; AI digests.
                      </p>
                      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                        <input
                          id="setting-test-mail-recipients"
                          data-testid="settings-test-mail-input"
                          type="text"
                          value={testRecipientsInput}
                          onChange={(e) =>
                            setTestRecipientsInput(e.target.value)
                          }
                          placeholder="email1@gmail.com, email2@gmail.com"
                          className="flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] focus:border-[#0B2545] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          data-testid="settings-send-test-email-btn"
                          onClick={() => void handleSendTestEmailNow()}
                          disabled={sendingTestMail || savingConfig}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#0B2545] bg-white px-3.5 py-2 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                        >
                          <MailPlus
                            className={`h-3.5 w-3.5 ${sendingTestMail ? 'animate-pulse' : ''}`}
                          />
                          {sendingTestMail ? 'Sending Test...' : 'Send Test Mail'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Row 4: Firebase Cold Archival & FCM Status */}
                  <div className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="space-y-0.5 pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="block text-sm font-semibold text-[#0F172A]">
                          Firebase Cold Archival &amp; Push Reminders
                        </span>
                        <StatusBadge
                          variant={
                            firebaseStatus?.firestoreReady
                              ? 'success'
                              : 'neutral'
                          }
                        >
                          {firebaseStatus?.firestoreReady
                            ? 'Configured'
                            : 'Not Configured'}
                        </StatusBadge>
                      </div>
                      <p className="text-xs text-slate-500">
                        {firebaseStatus?.firestoreReady
                          ? `Firestore spillover active (${firebaseStatus.projectId ?? 'Firebase'}) & FCM ${firebaseStatus.fcmReady ? 'ready' : 'inactive'}. Supabase rows are preserved.`
                          : 'Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL & FIREBASE_PRIVATE_KEY on backend to enable cold archival and push reminders.'}
                      </p>
                    </div>
                    {onArchiveToFirebase && (
                      <button
                        type="button"
                        data-testid="settings-archive-firebase-btn"
                        disabled={archivingFirebase || savingConfig}
                        onClick={() => void handleArchiveFirebaseNow()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                      >
                        <Database
                          className={`h-3.5 w-3.5 ${archivingFirebase ? 'animate-pulse' : ''}`}
                        />
                        {archivingFirebase ? 'Archiving...' : 'Archive Now'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {onRunTelemetryRollup && (
                      <button
                        type="button"
                        data-testid="settings-prune-now-btn"
                        onClick={() => void handleRunPruneNow()}
                        disabled={pruningNow || savingConfig}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${pruningNow ? 'animate-spin' : ''}`}
                        />
                        {pruningNow
                          ? 'Summarizing...'
                          : 'Summarize & Prune Now'}
                      </button>
                    )}

                    {onRunSelfieCleanup && (
                      <button
                        type="button"
                        data-testid="settings-cleanup-selfies-btn"
                        onClick={() => void handleRunSelfieCleanupNow()}
                        disabled={cleaningSelfies || savingConfig}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                      >
                        <ImageMinus
                          className={`h-3.5 w-3.5 ${cleaningSelfies ? 'animate-pulse' : ''}`}
                        />
                        {cleaningSelfies
                          ? 'Cleaning...'
                          : 'Cleanup Expired Selfies Now'}
                      </button>
                    )}

                    {onSendNightlyDigest && (
                      <button
                        type="button"
                        data-testid="settings-send-digest-btn"
                        onClick={() => void handleSendDigestNow()}
                        disabled={sendingDigest || savingConfig}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                      >
                        <Mail
                          className={`h-3.5 w-3.5 ${sendingDigest ? 'animate-pulse' : ''}`}
                        />
                        {sendingDigest
                          ? 'Sending...'
                          : 'Send Test Digest Now'}
                      </button>
                    )}

                    {onRunWeeklyReports && (
                      <button
                        type="button"
                        data-testid="settings-run-weekly-reports-btn"
                        onClick={() => void handleRunWeeklyReportsNow()}
                        disabled={runningWeeklyReports || savingConfig}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                      >
                        <MailPlus
                          className={`h-3.5 w-3.5 ${runningWeeklyReports ? 'animate-pulse' : ''}`}
                        />
                        {runningWeeklyReports
                          ? 'Generating...'
                          : 'Run Weekly AI Reports'}
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60"
                  >
                    {savingConfig && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {savingConfig ? 'Saving...' : 'Save Retention Policy'}
                  </button>
                </div>
              </form>
            )}

            {section === 'access' && (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => void handleAddSubmit(e)}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5"
                >
                  <label
                    htmlFor="new-admin-email-input"
                    className="block text-sm font-semibold text-[#0F172A]"
                  >
                    Authorize New Admin Gmail ID
                  </label>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Added Gmail addresses unlock the Admin Command Portal on their next Google Sign-In.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      id="new-admin-email-input"
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="admin.name@gmail.com"
                      required
                      className="flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#0B2545] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={adding}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#133560] disabled:opacity-60"
                    >
                      {adding ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <MailPlus className="h-3.5 w-3.5" />
                      )}
                      {adding ? 'Adding...' : 'Add Admin'}
                    </button>
                  </div>
                </form>

                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 sm:px-5">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      Authorized Admin Emails ({adminEmails.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => void onRefresh()}
                      disabled={loading}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`}
                      />
                      Refresh
                    </button>
                  </div>

                  {adminEmails.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-slate-500">
                      No admin emails returned. Refresh or check Supabase permissions.
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#E2E8F0]">
                      {adminEmails.map((row) => {
                        const isSelf =
                          row.email.trim().toLowerCase() ===
                          normalizedCurrentEmail;
                        const isLast = adminEmails.length <= 1;
                        const isProtected = isSelf || isLast;
                        const isConfirming = confirmDeleteId === row.id;
                        const isDeleting = deletingId === row.id;

                        return (
                          <li
                            key={row.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs sm:px-5"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate font-semibold text-[#0F172A]">
                                  {row.email}
                                </span>
                                {isSelf && (
                                  <StatusBadge variant="success">
                                    Current Session
                                  </StatusBadge>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Added {formatIstDateTime(row.created_at)}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {isProtected ? (
                                <span className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-slate-500">
                                  {isSelf ? 'Active Self' : 'Last Admin'}
                                </span>
                              ) : isConfirming ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => void handleConfirmDelete(row)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                                  >
                                    {isDeleting && (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    )}
                                    Confirm Delete
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setErrorMsg(null);
                                    setSuccessMsg(null);
                                    setConfirmDeleteId(row.id);
                                  }}
                                  aria-label={`Delete admin ${row.email}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

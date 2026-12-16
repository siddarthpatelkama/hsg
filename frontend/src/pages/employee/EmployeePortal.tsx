import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  HelpCircle,
  History,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  User,
  WifiOff,
} from 'lucide-react';
import { InstitutionalHeader } from '../../components/common/InstitutionalHeader';
import {
  NotificationCenterDrawer,
  type StaffReminderNotification,
} from '../../components/common/NotificationCenterDrawer';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AttendanceCalendar } from '../../components/common/AttendanceCalendar';
import { PortalCardSkeleton } from '../../components/common/SkeletonLoaders';
import { useToast } from '../../components/common/ToastProvider';
import { ApplyLeaveModal } from '../../components/employee/ApplyLeaveModal';
import {
  AttendanceActionCard,
  OfficialPunchReceiptCard,
  type AttendanceActionDraft,
} from '../../components/employee/AttendanceActionCard';
import { ProductTourModal } from '../../components/employee/ProductTourModal';
import { ProfileSetupCard } from '../../components/employee/ProfileSetupCard';
import { EmployeeStandingCard } from '../../components/employee/EmployeeStandingCard';
import { RequestDocModal } from '../../components/employee/RequestDocModal';
import {
  StaffHistoryPanel,
  type StaffHistoryMode,
} from '../../components/employee/StaffHistoryPanel';
import { useAppTelemetry } from '../../hooks/useAppTelemetry';
import { dataClient, getBackendUrl } from '../../services/dataClient';
import {
  buildEmployeeApprovedLeaveDateMap,
  computeEmployeeMonthlyProgress,
  formatIstDateTime,
  getIstDateString,
  getIstTimeHHMM,
  getTodayHolidayLockStatus,
} from '../../services/monthlyReport';
import { computeHaversineMeters } from '../../services/geofence';
import {
  anchorAndroidServerTime,
  configureAndroidCheckoutMonitor,
  getAndroidQueuedPhotoDataUrl,
  isAndroidOfflineVaultSupported,
  listAndroidQueuedPunches,
  loadAndroidOfflineCache,
  markAndroidTodayReminderDone,
  removeAndroidQueuedPunch,
  saveAndroidOfflineCache,
  scheduleAndroidLocalReminders,
} from '../../services/offlineVaultService';
import type {
  AppConfig,
  AttendanceActionType,
  AttendanceRecord,
  AuthSession,
  Employee,
  EmployeeAttendanceStanding,
  Holiday,
  LeaveRequest,
  OfflineQueuedPunch,
  School,
  WorkingDayOverride,
} from '../../types/domain';
import { AccessPendingPage } from '../AccessPendingPage';

export type ScoutTabId =
  | 'punch'
  | 'history'
  | 'performance'
  | 'calendar'
  | 'profile';

export interface EmployeePortalProps {
  session: AuthSession;
  employee: Employee | null;
  appConfig: AppConfig;
  onRefreshProfile: () => Promise<void>;
  onSignOut: () => void;
}

interface EmployeeSessionDraftState {
  activeAction: AttendanceActionType | null;
  drafts: Partial<Record<AttendanceActionType, AttendanceActionDraft>>;
}

function readEmployeeSessionDraft(
  storageKey: string
): EmployeeSessionDraftState {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return { activeAction: null, drafts: {} };
    }
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return { activeAction: null, drafts: {} };
    const parsed = JSON.parse(raw) as Partial<EmployeeSessionDraftState>;
    const validAction =
      parsed.activeAction === 'checkin' || parsed.activeAction === 'checkout'
        ? parsed.activeAction
        : null;
    return {
      activeAction: validAction,
      drafts: parsed.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : {},
    };
  } catch {
    return { activeAction: null, drafts: {} };
  }
}

function writeEmployeeSessionDraft(
  storageKey: string,
  state: EmployeeSessionDraftState
): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!state.activeAction && Object.keys(state.drafts).length === 0) {
      window.sessionStorage.removeItem(storageKey);
      return;
    }
    window.sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode failures gracefully.
  }
}

export const EmployeePortal: React.FC<EmployeePortalProps> = ({
  session,
  employee,
  appConfig,
  onRefreshProfile,
  onSignOut,
}) => {
  const { trackEvent } = useAppTelemetry(session);
  const { showToast } = useToast();
  const calendarSectionRef = useRef<HTMLDivElement | null>(null);
  const historySectionRef = useRef<HTMLDivElement | null>(null);
  const actionSectionRef = useRef<HTMLDivElement | null>(null);
  const draftStorageKey = `hsg_employee_draft:${session.userId}:${getIstDateString()}`;
  const [initialDraftState] = useState<EmployeeSessionDraftState>(() =>
    readEmployeeSessionDraft(draftStorageKey)
  );
  const [schools, setSchools] = useState<School[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [workingDayOverrides, setWorkingDayOverrides] = useState<
    WorkingDayOverride[]
  >([]);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [historyRecords, setHistoryRecords] = useState<AttendanceRecord[]>([]);
  const [standing, setStanding] = useState<EmployeeAttendanceStanding | null>(
    null
  );
  const [loadingData, setLoadingData] = useState<boolean>(true);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editDrawerOpen, setEditDrawerOpen] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<ScoutTabId>('punch');
  const [activeAction, setActiveAction] = useState<AttendanceActionType | null>(
    initialDraftState.activeAction
  );
  const [drafts, setDrafts] = useState<
    Partial<Record<AttendanceActionType, AttendanceActionDraft>>
  >(initialDraftState.drafts);
  const [activeHistory, setActiveHistory] = useState<StaffHistoryMode>('full');
  const [docModalRecord, setDocModalRecord] =
    useState<AttendanceRecord | null>(null);
  const [docSubmitting, setDocSubmitting] = useState<boolean>(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveModalOpen, setLeaveModalOpen] = useState<boolean>(false);
  const [leaveSubmitting, setLeaveSubmitting] = useState<boolean>(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState<boolean>(false);
  const [tourOpen, setTourOpen] = useState<boolean>(false);
  const [queuedOfflinePunches, setQueuedOfflinePunches] = useState<
    OfflineQueuedPunch[]
  >([]);
  const [syncingOfflineVault, setSyncingOfflineVault] = useState<boolean>(false);
  const androidVaultSupported = isAndroidOfflineVaultSupported();

  useEffect(() => {
    writeEmployeeSessionDraft(draftStorageKey, { activeAction, drafts });
  }, [activeAction, draftStorageKey, drafts]);

  const handleDraftChange = useCallback(
    (action: AttendanceActionType, nextDraft: AttendanceActionDraft) => {
      setDrafts((prev) => {
        const current = prev[action];
        if (
          current &&
          current.schoolId === nextDraft.schoolId &&
          current.attendanceType === nextDraft.attendanceType &&
          current.photoDataUrl === nextDraft.photoDataUrl &&
          (current.gpsSnapshot?.acquiredAtIso ?? null) ===
            (nextDraft.gpsSnapshot?.acquiredAtIso ?? null)
        ) {
          return prev;
        }
        return { ...prev, [action]: nextDraft };
      });
    },
    []
  );

  const [dpdpConsentBusy, setDpdpConsentBusy] = useState(false);
  const [dpdpConsentError, setDpdpConsentError] = useState<string | null>(null);
  const profileSectionRef = useRef<HTMLElement | null>(null);

  const handleAcceptDpdpConsent = async () => {
    setDpdpConsentBusy(true);
    setDpdpConsentError(null);
    try {
      await dataClient.recordMyDpdpConsent('2026-12-v1');
      await onRefreshProfile();
      showToast({
        variant: 'success',
        title: 'Privacy Notice Recorded',
        description: 'DPDP Act 2023 attendance verification consent saved.',
      });
    } catch (err) {
      setDpdpConsentError(
        err instanceof Error
          ? err.message
          : 'Failed to record privacy consent.'
      );
    } finally {
      setDpdpConsentBusy(false);
    }
  };

  const handleSignOutWithDraftClear = useCallback(() => {
    try {
      window.sessionStorage?.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors on sign-out.
    }
    onSignOut();
  }, [draftStorageKey, onSignOut]);

  const loadPortalData = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    const todayIst = getIstDateString();
    try {
      const currentMonthIst = todayIst.slice(0, 7);
      const [
        activeSchools,
        today,
        allMine,
        holidayList,
        overrideList,
        myStanding,
        leaveList,
      ] = await Promise.all([
        dataClient.listSchools(false),
        employee
          ? dataClient.getTodayAttendance(employee.id)
          : Promise.resolve(null),
        employee
          ? dataClient.listAttendanceRecords({ employeeId: employee.id })
          : Promise.resolve([]),
        dataClient.listHolidays().catch(() => [] as Holiday[]),
        dataClient
          .listWorkingDayOverrides()
          .catch(() => [] as WorkingDayOverride[]),
        employee && employee.approval_status === 'approved'
          ? dataClient
              .getMyAttendanceStanding(currentMonthIst)
              .catch(() => null)
          : Promise.resolve(null),
        employee && employee.approval_status === 'approved'
          ? dataClient
              .listLeaveRequests({ employeeId: employee.id })
              .catch(() => [] as LeaveRequest[])
          : Promise.resolve([] as LeaveRequest[]),
      ]);
      setSchools(activeSchools);
      setTodayRecord(today);
      setHistoryRecords(allMine);
      setHolidays(holidayList);
      setWorkingDayOverrides(overrideList);
      setStanding(myStanding);
      setLeaveRequests(leaveList);

      if (androidVaultSupported) {
        const backendUrl = getBackendUrl();
        if (backendUrl && typeof fetch === 'function') {
          void fetch(`${backendUrl}/api/server-time`)
            .then(async (resp) => {
              if (!resp.ok) return;
              const payload = (await resp.json()) as { epochMs?: number };
              if (
                typeof payload.epochMs === 'number' &&
                Number.isFinite(payload.epochMs)
              ) {
                await anchorAndroidServerTime(payload.epochMs);
              }
            })
            .catch(() => {});
        }
        if (employee) {
          void saveAndroidOfflineCache({
            employee,
            schools: activeSchools,
            holidays: holidayList,
            workingDayOverrides: overrideList,
            leaves: leaveList,
            todayRecord: today ?? null,
            appConfig,
            cachedAtIso: new Date().toISOString(),
          });
          const approvedLeaveDates = Array.from(
            buildEmployeeApprovedLeaveDateMap(leaveList).get(employee.id) ?? []
          );
          const skipDates = Array.from(
            new Set([
              ...holidayList.map((h) => h.holiday_date),
              ...approvedLeaveDates,
            ])
          );
          void scheduleAndroidLocalReminders({
            skipDatesIso: skipDates,
            workingOverridesIso: overrideList.map((o) => o.override_date),
          });
          if (today?.checkin_at) {
            void markAndroidTodayReminderDone('checkin', todayIst);
          }
          if (today?.checkout_at) {
            void markAndroidTodayReminderDone('checkout', todayIst);
          }
        }
        const pendingVault = await listAndroidQueuedPunches().catch(
          () => [] as OfflineQueuedPunch[]
        );
        setQueuedOfflinePunches(pendingVault);
      }
    } catch (err) {
      if (androidVaultSupported) {
        const cached = await loadAndroidOfflineCache().catch(() => null);
        const pendingVault = await listAndroidQueuedPunches().catch(
          () => [] as OfflineQueuedPunch[]
        );
        setQueuedOfflinePunches(pendingVault);
        if (cached) {
          setSchools(cached.schools);
          setHolidays(cached.holidays);
          setWorkingDayOverrides(cached.workingDayOverrides);
          setLeaveRequests(cached.leaves);
          setLoadError(null);
          return;
        }
      }
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load school and attendance data.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [androidVaultSupported, appConfig, employee]);

  const refreshHistoryOnly = useCallback(async () => {
    if (!employee) return;
    setLoadingHistory(true);
    try {
      const allMine = await dataClient.listAttendanceRecords({
        employeeId: employee.id,
      });
      setHistoryRecords(allMine);
    } finally {
      setLoadingHistory(false);
    }
  }, [employee]);

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  // First-time guided onboarding tour auto-launch (runs once per approved user)
  useEffect(() => {
    if (!employee || employee.approval_status !== 'approved') return;
    if (employee.dpdp_consent_at === null) return;
    if (employee.product_tour_completed_at) return;
    const localKey = `hsg_product_tour_done:${employee.id}`;
    try {
      if (window.localStorage?.getItem(localKey) === '1') return;
    } catch {
      // Ignore storage access errors
    }
    setTourOpen(true);
  }, [employee]);

  const syncOfflineAndroidVault = useCallback(
    async (silent = false) => {
      if (!androidVaultSupported || syncingOfflineVault) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const items = await listAndroidQueuedPunches().catch(
        () => [] as OfflineQueuedPunch[]
      );
      setQueuedOfflinePunches(items);
      if (items.length === 0) return;

      setSyncingOfflineVault(true);
      const sorted = [...items].sort((a, b) => {
        if (a.attendanceDateIst !== b.attendanceDateIst) {
          return a.attendanceDateIst.localeCompare(b.attendanceDateIst);
        }
        if (a.action === b.action) {
          return a.capturedAtDeviceIso.localeCompare(b.capturedAtDeviceIso);
        }
        return a.action === 'checkin' ? -1 : 1;
      });

      let syncedCount = 0;
      let lastError: string | null = null;
      for (const punch of sorted) {
        try {
          const photoDataUrl = await getAndroidQueuedPhotoDataUrl(punch.id);
          if (!photoDataUrl) {
            await removeAndroidQueuedPunch(punch.id);
            continue;
          }
          let parsedAntiCheatFlags: string[] = [];
          try {
            if (punch.antiCheatFlagsJson) {
              const p = JSON.parse(punch.antiCheatFlagsJson);
              if (Array.isArray(p)) parsedAntiCheatFlags = p;
            }
          } catch {
            // Ignore malformed JSON flags
          }
          let parsedAiFlags: string[] = [];
          try {
            if (punch.aiLivenessFlagsJson) {
              const f = JSON.parse(punch.aiLivenessFlagsJson);
              if (Array.isArray(f)) parsedAiFlags = f;
            }
          } catch {
            // Ignore malformed AI flags
          }
          const res = await dataClient.submitAttendanceAction({
            action: punch.action,
            schoolId: punch.schoolId,
            attendanceType: punch.attendanceType,
            lat: punch.lat,
            lng: punch.lng,
            accuracy: punch.accuracy,
            isMockGps: punch.isMockGps,
            photoDataUrlOrBlob: photoDataUrl,
            antiCheatFlags: parsedAntiCheatFlags,
            aiLiveness: punch.aiLivenessStatus
              ? {
                  status: punch.aiLivenessStatus,
                  score: punch.aiLivenessScore ?? 0.9,
                  faceCount: punch.aiLivenessStatus === 'passed' ? 1 : 0,
                  blinkDetected: false,
                  frameVarianceOk: true,
                  flags: parsedAiFlags,
                  summary: 'Offline on-device selfie check verified.',
                  modelSource: 'heuristic_fallback',
                }
              : undefined,
            offlineMeta: {
              is_offline_queued: true,
              platform: 'android',
              captured_at_device: punch.capturedAtDeviceIso,
              device_monotonic_uptime_ms: punch.deviceMonotonicUptimeMs,
              clock_tamper_suspected: punch.clockTamperSuspected,
              signature_b64: punch.signatureB64,
              device_pubkey_b64: punch.devicePubkeyB64,
            },
            clientTimestamp: punch.capturedAtDeviceIso,
          });
          if (res.success) {
            await removeAndroidQueuedPunch(punch.id);
            syncedCount += 1;
          } else {
            lastError = res.error ?? 'Offline punch rejected during sync.';
          }
        } catch (err) {
          lastError =
            err instanceof Error ? err.message : 'Network error during vault sync.';
        }
      }

      const remaining = await listAndroidQueuedPunches().catch(
        () => [] as OfflineQueuedPunch[]
      );
      setQueuedOfflinePunches(remaining);
      setSyncingOfflineVault(false);

      if (syncedCount > 0) {
        showToast({
          variant: 'success',
          title: 'Offline Vault Synced',
          description: `Uploaded ${syncedCount} sealed attendance punch(es) to State HQ.`,
        });
        await loadPortalData();
      } else if (!silent && lastError) {
        showToast({
          variant: 'error',
          title: 'Vault Sync Pending',
          description: lastError,
        });
      }
    },
    [androidVaultSupported, loadPortalData, showToast, syncingOfflineVault]
  );

  useEffect(() => {
    if (!androidVaultSupported || typeof window === 'undefined') return undefined;
    const onOnline = () => {
      void syncOfflineAndroidVault(true);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [androidVaultSupported, syncOfflineAndroidVault]);

  const handleFinishTour = async () => {
    setTourOpen(false);
    if (!employee) return;
    try {
      window.localStorage?.setItem(`hsg_product_tour_done:${employee.id}`, '1');
    } catch {
      // Ignore storage access errors
    }
    try {
      await dataClient.completeMyProductTour();
      await onRefreshProfile();
    } catch {
      // Tour completion stays recorded locally if network unavailable
    }
  };

  const todayIso = getIstDateString();
  const todayOfflineCheckin =
    queuedOfflinePunches.find(
      (p) => p.attendanceDateIst === todayIso && p.action === 'checkin'
    ) ?? null;
  const todayOfflineCheckout =
    queuedOfflinePunches.find(
      (p) => p.attendanceDateIst === todayIso && p.action === 'checkout'
    ) ?? null;
  const approvedLeaveDatesMap = useMemo(
    () =>
      employee
        ? buildEmployeeApprovedLeaveDateMap(leaveRequests).get(employee.id) ??
          new Set<string>()
        : new Set<string>(),
    [employee, leaveRequests]
  );
  const todayApprovedLeave = useMemo(
    () =>
      employee && approvedLeaveDatesMap.has(todayIso)
        ? leaveRequests.find(
            (lr) =>
              lr.employee_id === employee.id &&
              lr.status === 'approved' &&
              lr.start_date <= todayIso &&
              lr.end_date >= todayIso
          ) ?? null
        : null,
    [approvedLeaveDatesMap, employee, leaveRequests, todayIso]
  );

  const assignedSchool = schools.find(
    (s) => s.id === employee?.assigned_school_id
  );
  const hasCheckedInToday = Boolean(
    todayRecord?.checkin_at || todayOfflineCheckin
  );
  const hasCheckedOutToday = Boolean(
    todayRecord?.checkout_at || todayOfflineCheckout
  );
  const hasCompletedToday = Boolean(
    hasCheckedInToday &&
      (hasCheckedOutToday || todayRecord?.doc_closure_status === 'approved')
  );
  const todayHolidayStatus = getTodayHolidayLockStatus(
    todayIso,
    holidays,
    workingDayOverrides
  );
  const isHolidayLocked = todayHolidayStatus.isHolidayClosed;
  const lastProximityAlertMsRef = useRef(0);
  const activeMonitorSchool =
    schools.find(
      (s) =>
        s.id ===
        (todayRecord?.school_id ??
          todayOfflineCheckin?.schoolId ??
          employee?.assigned_school_id)
    ) ??
    assignedSchool ??
    null;

  useEffect(() => {
    if (!androidVaultSupported || !employee || employee.approval_status !== 'approved') {
      return;
    }
    let cancelled = false;
    void (async () => {
      const token = await dataClient.getSessionAccessToken().catch(() => null);
      if (cancelled) return;
      await configureAndroidCheckoutMonitor({
        dateIst: todayIso,
        isWorkingDay: !isHolidayLocked && !todayApprovedLeave,
        checkedIn: hasCheckedInToday,
        checkedOut: hasCompletedToday,
        schoolLat: activeMonitorSchool?.latitude ?? 0,
        schoolLng: activeMonitorSchool?.longitude ?? 0,
        schoolName: activeMonitorSchool?.name ?? 'Assigned Campus',
        backendUrl: getBackendUrl(),
        authToken: token ?? '',
        thresholdMeters: 155,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [
    activeMonitorSchool?.id,
    activeMonitorSchool?.latitude,
    activeMonitorSchool?.longitude,
    activeMonitorSchool?.name,
    androidVaultSupported,
    employee,
    hasCheckedInToday,
    hasCompletedToday,
    isHolidayLocked,
    todayApprovedLeave,
    todayIso,
  ]);

  useEffect(() => {
    if (
      androidVaultSupported ||
      !employee ||
      employee.approval_status !== 'approved' ||
      isHolidayLocked ||
      todayApprovedLeave ||
      !hasCheckedInToday ||
      hasCompletedToday ||
      !activeMonitorSchool ||
      typeof navigator === 'undefined' ||
      !('geolocation' in navigator)
    ) {
      return;
    }

    const checkProximityOnce = () => {
      const nowIstHHMM = getIstTimeHHMM(new Date().toISOString()) ?? '';
      if (nowIstHHMM < '15:30' || nowIstHHMM > '16:40') {
        return;
      }
      if (Date.now() - lastProximityAlertMsRef.current < 10 * 60_000) {
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (pos.coords.accuracy > 120) return;
          const distMeters = computeHaversineMeters(
            pos.coords.latitude,
            pos.coords.longitude,
            activeMonitorSchool.latitude,
            activeMonitorSchool.longitude
          );
          if (distMeters >= 155 && distMeters <= 50_000) {
            lastProximityAlertMsRef.current = Date.now();
            void dataClient
              .triggerCheckoutProximityAlert({
                distanceMeters: distMeters,
                schoolName: activeMonitorSchool.name,
              })
              .catch(() => {});
          }
        },
        () => {},
        {
          enableHighAccuracy: true,
          maximumAge: 20_000,
          timeout: 10_000,
        }
      );
    };

    checkProximityOnce();
    const timer = window.setInterval(checkProximityOnce, 30_000);
    return () => window.clearInterval(timer);
  }, [
    activeMonitorSchool,
    androidVaultSupported,
    employee,
    hasCheckedInToday,
    hasCompletedToday,
    isHolidayLocked,
    todayApprovedLeave,
  ]);

  const [curYearNum, curMonthNum] = todayIso.split('-').map(Number);
  const monthlyProgress = employee
    ? computeEmployeeMonthlyProgress({
        year: curYearNum || new Date().getFullYear(),
        month1To12: curMonthNum || 1,
        employee,
        records: historyRecords,
        holidays,
        workingDayOverrides,
        leaveRequests,
        workingDaysMode: appConfig.working_days_mode ?? 'mon_sat',
        todayIso,
      })
    : null;

  const staffReminders = useMemo<StaffReminderNotification[]>(() => {
    if (!employee || employee.approval_status !== 'approved') return [];
    const list: StaffReminderNotification[] = [];
    if (!isHolidayLocked && !todayApprovedLeave && !hasCheckedInToday) {
      list.push({
        id: `rem-checkin-${todayIso}`,
        title: 'Check-In Reminder',
        description: `Complete today's Check-In before ${appConfig.checkin_cutoff_ist ?? '09:30'} IST with live selfie and campus GPS.`,
        severity: 'warning',
        actionLabel: 'Check-In Now',
        onAction: () => {
          setNotificationsOpen(false);
          setActiveTab('punch');
          setActiveAction('checkin');
        },
      });
    } else if (
      !isHolidayLocked &&
      !todayApprovedLeave &&
      hasCheckedInToday &&
      !hasCheckedOutToday
    ) {
      list.push({
        id: `rem-checkout-${todayIso}`,
        title: 'Pending Check-Out Reminder',
        description:
          'Complete Check-Out before leaving campus so today marks Present instead of Pending Check-Out.',
        severity: 'info',
        actionLabel: 'Check-Out Now',
        onAction: () => {
          setNotificationsOpen(false);
          setActiveTab('punch');
          setActiveAction('checkout');
        },
      });
    }
    if (queuedOfflinePunches.length > 0) {
      list.push({
        id: 'rem-offline-vault',
        title: `${queuedOfflinePunches.length} Offline Vault Punch(es) Pending Sync`,
        description:
          'Signed offline attendance records are safely sealed on this Android device and will auto-upload when online.',
        severity: 'warning',
      });
    }
    leaveRequests.slice(0, 3).forEach((lr) => {
      if (lr.status !== 'pending') {
        list.push({
          id: `rem-leave-${lr.id}`,
          title: `Leave Request ${lr.status === 'approved' ? 'Approved' : 'Declined'} (${lr.start_date})`,
          description:
            lr.review_notes?.trim() ||
            `Leave ${lr.start_date} to ${lr.end_date} reviewed by State HQ.`,
          severity: 'info',
        });
      }
    });
    return list;
  }, [
    appConfig.checkin_cutoff_ist,
    employee,
    hasCheckedInToday,
    hasCheckedOutToday,
    isHolidayLocked,
    leaveRequests,
    queuedOfflinePunches.length,
    todayApprovedLeave,
    todayIso,
  ]);

  if (
    (!employee && appConfig.onboarding_mode === 'pre_registered_only') ||
    employee?.approval_status === 'pending' ||
    employee?.approval_status === 'suspended'
  ) {
    return (
      <AccessPendingPage
        session={session}
        employee={employee}
        onboardingMode={appConfig.onboarding_mode}
        onSignOut={onSignOut}
        onRetry={onRefreshProfile}
      />
    );
  }

  const selectScoutTab = (tab: ScoutTabId) => {
    setActionNotice(null);
    if (tab !== 'punch') {
      setActionSuccess(null);
      setActiveAction(null);
    }
    if (tab === 'history') {
      setActiveHistory('full');
      void refreshHistoryOnly();
    }
    setActiveTab(tab);
  };

  const handlePressCheckin = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveTab('punch');
    if (isHolidayLocked) {
      setActiveAction(null);
      setActionNotice(
        `Complete Holiday (${todayHolidayStatus.holidayName ?? 'Holiday'}): Attendance is closed today.`
      );
      return;
    }
    if (hasCheckedInToday) {
      setActiveAction(null);
      setActionNotice(
        `Today's Check-In was already recorded at ${formatIstDateTime(todayRecord?.checkin_at)} IST.`
      );
      return;
    }
    setActiveAction('checkin');
  };

  const handlePressCheckout = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveTab('punch');
    if (isHolidayLocked) {
      setActiveAction(null);
      setActionNotice(
        `Complete Holiday (${todayHolidayStatus.holidayName ?? 'Holiday'}): Attendance is closed today.`
      );
      return;
    }
    if (!hasCheckedInToday) {
      setActiveAction(null);
      setActionNotice(
        'Please complete today\'s Check-In first before starting Check-Out.'
      );
      return;
    }
    if (hasCheckedOutToday) {
      setActiveAction(null);
      setActionNotice(
        `Today's Check-Out was already recorded at ${formatIstDateTime(todayRecord?.checkout_at)} IST.`
      );
      return;
    }
    setActiveAction('checkout');
  };

  const handlePressHistory = (mode: StaffHistoryMode) => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setActiveHistory(mode);
    setActiveTab('history');
    void refreshHistoryOnly();
  };

  const handlePressCalendar = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setActiveTab('calendar');
  };

  const handleOpenCalendarFromStanding = () => {
    setActionNotice(null);
    setActionSuccess(null);
    setActiveAction(null);
    setActiveTab('calendar');
  };

  const scoutTabs: Array<{
    id: ScoutTabId;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'punch', label: 'Punch', icon: <LogIn className="h-4 w-4" /> },
    { id: 'history', label: 'History', icon: <History className="h-4 w-4" /> },
    {
      id: 'performance',
      label: 'Performance',
      icon: <TrendingUp className="h-4 w-4" />,
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: <CalendarDays className="h-4 w-4" />,
    },
    { id: 'profile', label: 'Profile', icon: <User className="h-4 w-4" /> },
  ];

  const quickMenuItems = employee
    ? [
        {
          id: 'quick-action',
          label: 'Punch (Check-In / Out)',
          onClick: () => selectScoutTab('punch'),
        },
        {
          id: 'quick-history',
          label: 'Today & Full History',
          onClick: () => handlePressHistory('full'),
        },
        {
          id: 'quick-performance',
          label: 'Performance (Progress, Streak & Rank)',
          onClick: () => selectScoutTab('performance'),
        },
        {
          id: 'quick-calendar',
          label: 'Attendance & Holiday Calendar',
          onClick: () => selectScoutTab('calendar'),
        },
        {
          id: 'quick-profile',
          label: 'My Profile & Leave Requests',
          onClick: () => selectScoutTab('profile'),
        },
      ]
    : undefined;

  const todaySchoolName =
    schools.find(
      (s) =>
        s.id ===
        (todayRecord?.school_id ?? todayOfflineCheckin?.schoolId ?? null)
    )?.name ??
    assignedSchool?.name ??
    'Selected School';

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-[env(safe-area-inset-bottom,0px)] text-[#0F172A]">
      <InstitutionalHeader
        session={session}
        subtitle="STATE HEADQUARTERS · FIELD STAFF"
        badgeText={employee?.hsg_id ?? 'ONBOARDING'}
        onSignOut={handleSignOutWithDraftClear}
        quickMenuItems={quickMenuItems}
        rightSlot={
          employee && employee.approval_status === 'approved' ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="staff-open-tour-btn"
                aria-label="Open Product Tour"
                onClick={() => setTourOpen(true)}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC] sm:min-h-9 sm:px-2.5 sm:text-xs"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Tour</span>
              </button>
              <button
                type="button"
                data-testid="staff-notifications-btn"
                aria-label="Notifications"
                onClick={() => setNotificationsOpen(true)}
                className={`relative inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition sm:min-h-9 sm:px-2.5 sm:text-xs ${
                  staffReminders.length > 0
                    ? 'border-amber-300 bg-amber-50 text-[#92400E] hover:bg-amber-100'
                    : 'border-[#E2E8F0] bg-white text-[#0B2545] hover:bg-[#F8FAFC]'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Alerts</span>
                {staffReminders.length > 0 && (
                  <span
                    data-testid="staff-notifications-badge"
                    className="inline-flex min-w-4 items-center justify-center rounded-full bg-[#D97706] px-1 text-[10px] font-bold leading-4 text-white tabular-nums"
                  >
                    {staffReminders.length}
                  </span>
                )}
              </button>
            </div>
          ) : undefined
        }
      />

      {/* Desktop 5-Tab Institutional Navigation */}
      {employee && employee.approval_status === 'approved' && (
        <nav
          aria-label="Scoutmaster portal sections"
          data-testid="scoutmaster-desktop-nav"
          className="no-print hidden border-b border-[#E2E8F0] bg-white sm:block"
        >
          <div className="mx-auto flex max-w-3xl gap-1 overflow-x-auto px-6 py-2.5">
            {scoutTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`scoutmaster-tab-${tab.id}`}
                  onClick={() => selectScoutTab(tab.id)}
                  className={`inline-flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#0B2545] text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B2545]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-4 sm:px-6 sm:py-6">
        {loadError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
          >
            {loadError}
          </div>
        )}

        {loadingData ? (
          <PortalCardSkeleton />
        ) : !employee ? (
          <ProfileSetupCard
            session={session}
            employee={null}
            schools={schools}
            onboardingMode={appConfig.onboarding_mode}
            onSaved={async () => {
              await onRefreshProfile();
            }}
          />
        ) : (
          <>
            {/* First-Login DPDP Act 2023 Purpose & Selfie Retention Notice (when explicitly unset) */}
            {employee.dpdp_consent_at === null && (
              <section
                data-testid="dpdp-first-login-banner"
                role="region"
                aria-label="DPDP Act 2023 Data Notice"
                className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-slate-800 shadow-sm sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0B2545]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <h3 className="text-sm font-bold text-[#0B2545]">
                      First-Login Data &amp; Privacy Notice (DPDP Act 2023)
                    </h3>
                    <p className="leading-relaxed text-slate-700">
                      Your Google account identity, GPS verification coordinates,
                      and live check-in/check-out selfies are collected strictly
                      for{' '}
                      <strong>
                        employment/volunteer duty verification for HSG Telangana
                      </strong>{' '}
                      (not analytics or third-party sharing). Live selfie photos
                      are{' '}
                      <strong>preserved permanently for verification audits</strong>{' '}
                      and viewed strictly via short-lived 120-second signed URLs.
                      This portal also requests device push notification
                      permissions via Firebase at startup for Check-In/Check-Out
                      reminders and sends a private Weekly Performance summary
                      strictly to your registered email address. Grievance Officer:{' '}
                      <a
                        href="mailto:hindustanscoutsandguidestg@gmail.com"
                        className="font-semibold text-[#0B2545] underline"
                      >
                        hindustanscoutsandguidestg@gmail.com
                      </a>{' '}
                      ·{' '}
                      <a
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#0B2545] underline"
                      >
                        Privacy Policy
                      </a>
                      .
                    </p>
                    {dpdpConsentError && (
                      <p className="font-semibold text-red-700">
                        {dpdpConsentError}
                      </p>
                    )}
                    <button
                      type="button"
                      data-testid="dpdp-consent-accept-btn"
                      disabled={dpdpConsentBusy}
                      onClick={() => void handleAcceptDpdpConsent()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
                    >
                      {dpdpConsentBusy
                        ? 'Recording Consent...'
                        : 'I Agree & Continue'}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* VIEW 1: PUNCH PAGE (Dedicated Check-In / Check-Out & Leave Trigger) */}
            {activeTab === 'punch' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#0B2545]">
                      {employee.full_name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {employee.hsg_id} ·{' '}
                      {assignedSchool?.name ?? 'Assigned Campus'}
                    </p>
                  </div>
                  <StatusBadge
                    variant={
                      isHolidayLocked
                        ? 'neutral'
                        : hasCompletedToday
                          ? 'success'
                          : hasCheckedInToday
                            ? 'warning'
                            : 'info'
                    }
                  >
                    {isHolidayLocked
                      ? 'Holiday'
                      : hasCompletedToday
                        ? 'Duty Complete'
                        : hasCheckedInToday
                          ? 'Pending Check-Out'
                          : 'Ready to Punch'}
                  </StatusBadge>
                </div>

                {/* Check-In / Check-Out Box + Shortcuts */}
                <section
                  data-testid="scoutmaster-action-box"
                  className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
                >
                  {isHolidayLocked ? (
                    <div
                      data-testid="holiday-lock-banner"
                      role="status"
                      className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-3.5 text-xs text-slate-700"
                    >
                      <p className="font-bold text-[#0B2545]">
                        Complete Holiday Today —{' '}
                        {todayHolidayStatus.holidayName ?? 'Holiday'}
                      </p>
                      <p className="mt-1 text-slate-600">
                        Check-In, Check-Out, live camera, and GPS verification are closed today. Your Calendar and attendance history remain available below.
                      </p>
                    </div>
                  ) : todayHolidayStatus.isWorkingOverride ? (
                    <div
                      role="status"
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#15803D]"
                    >
                      Declared Working Day: {todayHolidayStatus.overrideReason}
                    </div>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      data-testid="staff-checkin-btn"
                      disabled={isHolidayLocked}
                      onClick={handlePressCheckin}
                      className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:py-3.5 ${
                        isHolidayLocked
                          ? 'border-slate-200 bg-slate-100 text-slate-500'
                          : activeAction === 'checkin'
                            ? 'border-[#0B2545] bg-[#0B2545] text-white'
                            : hasCheckedInToday
                              ? 'border-emerald-200 bg-emerald-50 text-[#0F172A] hover:bg-emerald-100/70'
                              : 'border-[#0B2545] bg-[#0B2545] text-white hover:bg-[#133560]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <LogIn className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold sm:text-sm">Check-In</div>
                          <div
                            className={`text-[10px] leading-tight sm:text-[11px] ${
                              isHolidayLocked
                                ? 'text-slate-500'
                                : activeAction === 'checkin' || !hasCheckedInToday
                                  ? 'text-slate-200'
                                  : 'text-[#15803D]'
                            }`}
                          >
                            {isHolidayLocked
                              ? 'Closed — Holiday'
                              : hasCheckedInToday
                                ? todayRecord?.checkin_at
                                  ? `Recorded ${formatIstDateTime(todayRecord.checkin_at)} IST`
                                  : `Sealed Offline ${formatIstDateTime(todayOfflineCheckin?.capturedAtDeviceIso ?? null)} IST`
                                : drafts.checkin?.photoDataUrl
                                  ? 'Saved selfie draft ready · tap to resume'
                                  : 'Camera + GPS check-in'}
                          </div>
                        </div>
                      </div>
                      {hasCheckedInToday && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid="staff-checkout-btn"
                      disabled={isHolidayLocked}
                      onClick={handlePressCheckout}
                      className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:py-3.5 ${
                        isHolidayLocked
                          ? 'border-slate-200 bg-slate-100 text-slate-500'
                          : activeAction === 'checkout'
                            ? 'border-[#0B2545] bg-[#0B2545] text-white'
                            : hasCheckedOutToday
                              ? 'border-emerald-200 bg-emerald-50 text-[#0F172A] hover:bg-emerald-100/70'
                              : hasCheckedInToday
                                ? 'border-[#0B2545] bg-[#0B2545] text-white hover:bg-[#133560]'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <LogOut className="h-5 w-5 shrink-0" />
                        <div>
                          <div className="text-sm font-bold">Check-Out</div>
                          <div
                            className={`text-[11px] ${
                              isHolidayLocked
                                ? 'text-slate-500'
                                : activeAction === 'checkout' ||
                                    (hasCheckedInToday && !hasCheckedOutToday)
                                  ? 'text-slate-200'
                                  : hasCheckedOutToday
                                    ? 'text-[#15803D]'
                                    : 'text-slate-500'
                            }`}
                          >
                            {isHolidayLocked
                              ? 'Closed — Holiday'
                              : hasCheckedOutToday
                                ? todayRecord?.checkout_at
                                  ? `Recorded ${formatIstDateTime(todayRecord.checkout_at)} IST`
                                  : `Sealed Offline ${formatIstDateTime(todayOfflineCheckout?.capturedAtDeviceIso ?? null)} IST`
                                : hasCheckedInToday
                                  ? drafts.checkout?.photoDataUrl
                                    ? 'Saved selfie draft ready · tap to resume'
                                    : 'Start camera + GPS check-out'
                                  : 'Complete Check-In first'}
                          </div>
                        </div>
                      </div>
                      {hasCheckedOutToday && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                    </button>
                  </div>

                  {/* Three History Buttons + Calendar + Leave Application */}
                  <div className="grid grid-cols-2 gap-2 border-t border-[#E2E8F0] pt-3 sm:grid-cols-5">
                    <button
                      type="button"
                      data-testid="staff-checkin-history-btn"
                      onClick={() => handlePressHistory('checkin')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC]"
                    >
                      <History className="h-3.5 w-3.5" />
                      Check-In History
                    </button>

                    <button
                      type="button"
                      data-testid="staff-checkout-history-btn"
                      onClick={() => handlePressHistory('checkout')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC]"
                    >
                      <History className="h-3.5 w-3.5" />
                      Check-Out History
                    </button>

                    <button
                      type="button"
                      data-testid="staff-full-history-btn"
                      onClick={() => handlePressHistory('full')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC]"
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      Full History
                    </button>

                    <button
                      type="button"
                      data-testid="staff-calendar-btn"
                      onClick={handlePressCalendar}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] transition hover:bg-[#F8FAFC]"
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      Calendar
                    </button>

                    <button
                      type="button"
                      data-testid="staff-apply-leave-btn"
                      onClick={() => {
                        setLeaveError(null);
                        setLeaveModalOpen(true);
                      }}
                      className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 transition hover:bg-sky-100 sm:col-span-1"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      Apply Leave
                    </button>
                  </div>

                  {todayApprovedLeave && (
                    <div
                      data-testid="staff-approved-leave-notice"
                      role="status"
                      className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-medium text-sky-900"
                    >
                      Approved Leave Active ({todayApprovedLeave.start_date} to{' '}
                      {todayApprovedLeave.end_date}) — your streak is protected
                      with no absent penalty.
                    </div>
                  )}

                  {queuedOfflinePunches.length > 0 && (
                    <div
                      data-testid="staff-offline-vault-status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
                        <span>
                          {queuedOfflinePunches.length} Offline Vault punch(es)
                          sealed in Keystore awaiting sync.
                        </span>
                      </div>
                      <button
                        type="button"
                        data-testid="sync-offline-vault-btn"
                        disabled={syncingOfflineVault}
                        onClick={() => void syncOfflineAndroidVault(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${syncingOfflineVault ? 'animate-spin' : ''}`}
                        />
                        {syncingOfflineVault ? 'Syncing...' : 'Sync Vault Now'}
                      </button>
                    </div>
                  )}

                  {actionNotice && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
                    >
                      {actionNotice}
                    </div>
                  )}

                  {actionSuccess && (
                    <div
                      data-testid="attendance-coordination-success"
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#15803D]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{actionSuccess}</span>
                    </div>
                  )}
                </section>

                {/* Active Check-In / Check-Out Process */}
                {!isHolidayLocked && activeAction !== null && (
                  <div ref={actionSectionRef}>
                    <AttendanceActionCard
                      key={activeAction}
                      session={session}
                      employee={employee}
                      schools={schools}
                      todayRecord={todayRecord}
                      maxAccuracyMeters={appConfig.max_gps_accuracy_meters ?? 150}
                      fullDayCheckoutAfterIst={
                        appConfig.full_day_checkout_after_ist ?? '15:30'
                      }
                      enforceAssignedSchool={
                        appConfig.enforce_assigned_school ?? false
                      }
                      requestedAction={activeAction}
                      offlinePendingCheckin={todayOfflineCheckin}
                      offlinePendingCheckout={todayOfflineCheckout}
                      currentStreak={monthlyProgress?.streak.currentStreak ?? 0}
                      isOnApprovedLeaveToday={Boolean(todayApprovedLeave)}
                      draft={drafts[activeAction] ?? null}
                      onDraftChange={(nextDraft) =>
                        handleDraftChange(activeAction, nextDraft)
                      }
                      onClose={() => setActiveAction(null)}
                      onOfflinePunchQueued={async (queuedPunch) => {
                        const updated = await listAndroidQueuedPunches().catch(
                          () => [queuedPunch]
                        );
                        setQueuedOfflinePunches(updated);
                        setActiveAction(null);
                        setDrafts((prev) => {
                          const next = { ...prev };
                          delete next[queuedPunch.action];
                          return next;
                        });
                        if (androidVaultSupported) {
                          void markAndroidTodayReminderDone(
                            queuedPunch.action,
                            queuedPunch.attendanceDateIst
                          );
                        }
                        showToast({
                          variant: 'info',
                          title: 'Sealed Offline in Android Keystore',
                          description: `${queuedPunch.action === 'checkin' ? 'Check-In' : 'Check-Out'} queued safely and will sync when internet returns.`,
                        });
                      }}
                      onAttendanceUpdated={async (record) => {
                        const completedAction = activeAction;
                        setTodayRecord(record);
                        setActiveAction(null);
                        if (completedAction) {
                          setDrafts((prev) => {
                            const next = { ...prev };
                            delete next[completedAction];
                            return next;
                          });
                          if (androidVaultSupported) {
                            void markAndroidTodayReminderDone(
                              completedAction,
                              todayIso
                            );
                          }
                        }
                        if (completedAction === 'checkin' && record?.checkin_at) {
                          const msg = `Check-In recorded at ${formatIstDateTime(record.checkin_at)} IST. Live selfie uploaded — thank you for your coordination.`;
                          setActionSuccess(msg);
                          showToast({
                            variant: 'success',
                            title: 'Check-In Recorded',
                            description: msg,
                          });
                        } else if (
                          completedAction === 'checkout' &&
                          record?.checkout_at
                        ) {
                          const msg = `Check-Out recorded at ${formatIstDateTime(record.checkout_at)} IST. Live selfie uploaded — thank you for your coordination.`;
                          setActionSuccess(msg);
                          showToast({
                            variant: 'success',
                            title: 'Check-Out Completed',
                            description: msg,
                          });
                        }
                        await loadPortalData();
                      }}
                      onTrackEvent={trackEvent}
                    />
                  </div>
                )}
              </>
            )}

            {/* VIEW 2: HISTORY PAGE (Today's Attendance FIRST, followed by Full Attendance History) */}
            {activeTab === 'history' && (
              <>
                <section
                  ref={actionSectionRef}
                  data-testid="todays-attendance-box"
                >
                  {hasCompletedToday && todayRecord ? (
                    <OfficialPunchReceiptCard
                      employee={employee}
                      todayRecord={todayRecord}
                      schoolName={todaySchoolName}
                      currentStreak={monthlyProgress?.streak.currentStreak ?? 0}
                    />
                  ) : hasCompletedToday &&
                    todayOfflineCheckin &&
                    todayOfflineCheckout ? (
                    <div
                      data-testid="offline-vault-completed-card"
                      className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Android Offline Vault
                          </p>
                          <h3 className="text-sm font-bold text-[#0B2545]">
                            Full-Day Check-In &amp; Check-Out Sealed Offline
                          </h3>
                          <p className="text-xs text-slate-600">
                            Will auto-upload once signal returns.
                          </p>
                        </div>
                        <StatusBadge variant="warning">Pending Sync</StatusBadge>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-[#0B2545]" />
                          <h3 className="text-sm font-bold text-[#0B2545]">
                            Today&apos;s Attendance
                          </h3>
                        </div>
                        <StatusBadge
                          variant={
                            isHolidayLocked
                              ? 'neutral'
                              : hasCheckedInToday
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {isHolidayLocked
                            ? 'Holiday Closed'
                            : hasCheckedInToday
                              ? todayRecord?.doc_closure_status === 'pending'
                                ? 'Pending Check-Out · DOC Requested'
                                : 'Pending Check-Out'
                              : 'Pending'}
                        </StatusBadge>
                      </div>

                      {isHolidayLocked ? (
                        <p className="mt-3 text-xs text-slate-600">
                          Today ({todayIso}) is declared a complete holiday (
                          {todayHolidayStatus.holidayName ?? 'Holiday'}). No check-in or check-out is required.
                        </p>
                      ) : hasCheckedInToday && todayRecord ? (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="space-y-1 text-slate-600">
                            <p>
                              Check-In recorded at{' '}
                              <span className="font-semibold tabular-nums text-[#0F172A]">
                                {formatIstDateTime(todayRecord.checkin_at)} IST
                              </span>{' '}
                              · {todaySchoolName} (
                              {todayRecord.attendance_type === 'full_day'
                                ? 'Full Day'
                                : 'Half Day'}
                              )
                            </p>
                            <p className="text-[11px] font-medium text-[#B45309]">
                              Calendar status is{' '}
                              <span className="font-bold">Pending Check-Out</span>{' '}
                              (not Full Day) until you complete Check-Out or State HQ Admin approves a DOC closure request.
                            </p>
                            {todayRecord.doc_closure_status === 'pending' && (
                              <p
                                data-testid="todays-doc-pending-note"
                                className="text-[11px] font-semibold text-[#92400E]"
                              >
                                Request DOC submitted · Awaiting State HQ Admin review.
                              </p>
                            )}
                            {todayRecord.doc_closure_status === 'rejected' && (
                              <p className="text-[11px] font-semibold text-rose-700">
                                Previous Request DOC was rejected
                                {todayRecord.doc_review_notes
                                  ? `: ${todayRecord.doc_review_notes}`
                                  : '.'}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {todayRecord.doc_closure_status !== 'pending' && (
                              <button
                                type="button"
                                data-testid="todays-request-doc-btn"
                                onClick={() => {
                                  setDocError(null);
                                  setDocModalRecord(todayRecord);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#92400E] hover:bg-amber-100"
                              >
                                <ClipboardList className="h-3.5 w-3.5" />
                                {todayRecord.doc_closure_status === 'rejected'
                                  ? 'Request DOC Again'
                                  : 'Request DOC'}
                              </button>
                            )}
                            {activeAction !== 'checkout' && (
                              <button
                                type="button"
                                onClick={handlePressCheckout}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#133560]"
                              >
                                <LogOut className="h-3.5 w-3.5" />
                                Complete Check-Out
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <p className="text-slate-600">
                            Attendance for{' '}
                            <span className="font-semibold tabular-nums text-[#0F172A]">
                              {todayIso}
                            </span>{' '}
                            is currently{' '}
                            <span className="font-semibold text-[#0F172A]">
                              Pending
                            </span>
                            . Open the Punch page to verify GPS &amp; live selfie.
                          </p>
                          <button
                            type="button"
                            onClick={handlePressCheckin}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#133560]"
                          >
                            <LogIn className="h-3.5 w-3.5" />
                            Start Check-In
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <div ref={historySectionRef}>
                  <StaffHistoryPanel
                    mode={activeHistory}
                    records={historyRecords}
                    schools={schools}
                    loading={loadingHistory}
                    onModeChange={(nextMode) => setActiveHistory(nextMode)}
                    onRefresh={refreshHistoryOnly}
                  />
                </div>
              </>
            )}

            {/* VIEW 3: PERFORMANCE PAGE (Monthly Progress · Streak · Rank) */}
            {activeTab === 'performance' && (
              <>
                {monthlyProgress ? (
                  <EmployeeStandingCard
                    designation={employee.designation}
                    workingDaysInScope={monthlyProgress.workingDaysInScope}
                    daysWorked={monthlyProgress.daysWorked}
                    fullDays={monthlyProgress.fullDays}
                    halfDays={monthlyProgress.halfDays}
                    missedDays={monthlyProgress.missedDays}
                    attendancePct={monthlyProgress.attendancePct}
                    streak={monthlyProgress.streak}
                    standing={standing}
                    onOpenCalendar={handleOpenCalendarFromStanding}
                  />
                ) : (
                  <PortalCardSkeleton />
                )}
              </>
            )}

            {/* VIEW 4: DEDICATED CALENDAR PAGE */}
            {activeTab === 'calendar' && (
              <div ref={calendarSectionRef}>
                <AttendanceCalendar
                  employee={employee}
                  records={historyRecords}
                  schools={schools}
                  holidays={holidays}
                  workingDayOverrides={workingDayOverrides}
                  leaveRequests={leaveRequests}
                  workingDaysMode={appConfig.working_days_mode ?? 'mon_sat'}
                  onRequestDocClosure={(rec) => {
                    setDocError(null);
                    setDocModalRecord(rec);
                  }}
                  onClose={() => selectScoutTab('punch')}
                />
              </div>
            )}

            {/* VIEW 5: PROFILE PAGE */}
            {activeTab === 'profile' && (
              <>
                <section
                  ref={profileSectionRef}
                  data-testid="scoutmaster-profile-box"
                  className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        aria-hidden="true"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-sm font-bold uppercase text-[#0B2545]"
                      >
                        {employee.full_name
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((part) => part.charAt(0))
                          .join('') || 'SG'}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                          <h2
                            data-testid="scoutmaster-profile-name"
                            className="min-w-0 break-words text-base font-bold leading-snug text-[#0B2545]"
                          >
                            {employee.full_name}
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge variant="success">Approved</StatusBadge>
                            <StatusBadge variant="neutral">Logged In</StatusBadge>
                            {employee.profile_locked && (
                              <StatusBadge variant="neutral">
                                <Lock className="h-3 w-3" />
                                Locked
                              </StatusBadge>
                            )}
                          </div>
                        </div>

                        <p className="break-words text-xs leading-relaxed text-slate-600">
                          HSG ID:{' '}
                          <span className="font-semibold tabular-nums text-[#0F172A]">
                            {employee.hsg_id}
                          </span>{' '}
                          · Role:{' '}
                          <span className="font-semibold text-[#0F172A]">
                            {employee.designation}
                          </span>
                        </p>
                      </div>
                    </div>

                    {appConfig.allow_field_profile_edit && (
                      <button
                        type="button"
                        onClick={() => setEditDrawerOpen((prev) => !prev)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>
                          {editDrawerOpen ? 'Close Editor' : 'Edit Profile'}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="mt-4 grid gap-3 border-t border-[#E2E8F0] pt-4 text-xs sm:grid-cols-2">
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Account Email
                      </span>
                      <span className="mt-1 block break-all font-semibold text-[#0F172A]">
                        {employee.email || session.email}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Assigned Campus
                      </span>
                      <span className="mt-1 block font-semibold text-[#0F172A]">
                        {assignedSchool
                          ? `${assignedSchool.name} (${assignedSchool.district})`
                          : 'Any Active Telangana Campus'}
                      </span>
                    </div>
                  </div>
                </section>

                {appConfig.allow_field_profile_edit && editDrawerOpen && (
                  <ProfileSetupCard
                    session={session}
                    employee={employee}
                    schools={schools}
                    onboardingMode={appConfig.onboarding_mode}
                    isEditMode
                    onSaved={async () => {
                      setEditDrawerOpen(false);
                      await onRefreshProfile();
                    }}
                    onCancel={() => setEditDrawerOpen(false)}
                  />
                )}

                <section
                  data-testid="scoutmaster-leave-history-box"
                  className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0B2545]">
                        Leave &amp; Official Duty Applications
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Track State HQ approval status for submitted leave requests.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLeaveError(null);
                        setLeaveModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      Apply Leave
                    </button>
                  </div>

                  {leaveRequests.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No leave applications submitted yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {leaveRequests.slice(0, 10).map((lr) => (
                        <div
                          key={lr.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-[#0F172A]">
                              {lr.leave_type.replace('_', ' ').toUpperCase()} ·{' '}
                              {lr.start_date}
                              {lr.end_date !== lr.start_date
                                ? ` to ${lr.end_date}`
                                : ''}
                            </p>
                            <p className="text-[11px] text-slate-600">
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
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>

      {/* Mobile 5-Tab Bottom Navigation Bar (<640px) */}
      {employee && employee.approval_status === 'approved' && (
        <nav
          aria-label="Mobile staff navigation"
          data-testid="scoutmaster-mobile-bottom-nav"
          className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[#E2E8F0] bg-white pb-[env(safe-area-inset-bottom,0px)] sm:hidden"
        >
          <div className="grid grid-cols-5">
            {scoutTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={`mobile-${tab.id}`}
                  type="button"
                  data-testid={`scoutmaster-mobile-tab-${tab.id}`}
                  onClick={() => selectScoutTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[10px] font-semibold transition ${
                    active
                      ? 'border-[#0B2545] text-[#0B2545]'
                      : 'border-transparent text-slate-500 hover:text-[#0B2545]'
                  }`}
                >
                  {tab.icon}
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
      {docModalRecord && (
        <RequestDocModal
          record={docModalRecord}
          schoolName={
            schools.find((s) => s.id === docModalRecord.school_id)?.name ??
            docModalRecord.school_id
          }
          submitting={docSubmitting}
          error={docError}
          onClose={() => {
            if (!docSubmitting) {
              setDocModalRecord(null);
              setDocError(null);
            }
          }}
          onSubmit={async ({ attendanceId, reason, requestedType }) => {
            setDocSubmitting(true);
            setDocError(null);
            try {
              const res = await dataClient.requestDocCheckoutClosure({
                attendanceId,
                reason,
                requestedType,
              });
              if (!res.success) {
                setDocError(res.error ?? 'Unable to submit Request DOC.');
                return;
              }
              if (res.record) {
                if (todayRecord?.id === res.record.id) {
                  setTodayRecord(res.record);
                }
                setHistoryRecords((prev) =>
                  prev.map((item) =>
                    item.id === res.record!.id ? res.record! : item
                  )
                );
              }
              setDocModalRecord(null);
              showToast({
                variant: 'success',
                title: 'Request DOC Submitted',
                description:
                  'Your pending check-out closure request was sent to State HQ Admin for verification.',
              });
              await loadPortalData();
            } catch (err) {
              setDocError(
                err instanceof Error
                  ? err.message
                  : 'Unable to submit Request DOC.'
              );
            } finally {
              setDocSubmitting(false);
            }
          }}
        />
      )}
      {employee && (
        <>
          <NotificationCenterDrawer
            isOpen={notificationsOpen}
            onClose={() => setNotificationsOpen(false)}
            mode="staff"
            staffReminders={staffReminders}
          />
          {leaveModalOpen && (
            <ApplyLeaveModal
              existingLeaves={leaveRequests}
              submitting={leaveSubmitting}
              error={leaveError}
              onClose={() => {
                if (!leaveSubmitting) {
                  setLeaveModalOpen(false);
                  setLeaveError(null);
                }
              }}
              onSubmit={async (input) => {
                setLeaveSubmitting(true);
                setLeaveError(null);
                try {
                  await dataClient.submitLeaveRequest(input);
                  setLeaveModalOpen(false);
                  showToast({
                    variant: 'success',
                    title: 'Leave Application Submitted',
                    description: `Sent to State HQ Admin for ${input.startDate} to ${input.endDate}.`,
                  });
                  await loadPortalData();
                } catch (err) {
                  setLeaveError(
                    err instanceof Error
                      ? err.message
                      : 'Unable to submit leave request.'
                  );
                } finally {
                  setLeaveSubmitting(false);
                }
              }}
            />
          )}
          <ProductTourModal
            isOpen={tourOpen}
            staffName={employee.full_name}
            schoolName={assignedSchool?.name ?? schools[0]?.name ?? 'HSG Campus'}
            onComplete={() => void handleFinishTour()}
            onSkip={() => void handleFinishTour()}
          />
        </>
      )}
    </div>
  );
};

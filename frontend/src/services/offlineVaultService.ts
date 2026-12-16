import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  AiLivenessResult,
  AppConfig,
  AttendanceActionType,
  AttendanceRecord,
  AttendanceType,
  Employee,
  Holiday,
  LeaveRequest,
  OfflineQueuedPunch,
  School,
  WorkingDayOverride,
} from '../types/domain';

interface OfflineVaultNativePlugin {
  anchorServerTime(options: { serverUtcMs: number }): Promise<{
    anchored: boolean;
    serverUtcMs: number;
    elapsedMs: number;
  }>;
  getDeviceIntegrityState(): Promise<{
    pubkeyB64: string;
    autoTimeEnabled: boolean;
    sameBootSession: boolean;
    monotonicElapsedMs: number;
    estimatedUtcMs: number;
    clockDriftMs: number;
    clockTamperSuspected: boolean;
  }>;
  sealAndQueuePunch(options: {
    id: string;
    employeeId: string;
    action: AttendanceActionType;
    schoolId: string;
    attendanceType: AttendanceType;
    attendanceDateIst: string;
    lat: number;
    lng: number;
    accuracy: number;
    isMockGps: boolean;
    photoBase64: string;
    aiLivenessStatus?: string;
    aiLivenessScore?: number;
    aiLivenessFlagsJson?: string;
    antiCheatFlagsJson?: string;
  }): Promise<OfflineQueuedPunch>;
  listQueuedPunches(): Promise<{
    punches: OfflineQueuedPunch[];
    devicePubkeyB64: string;
    autoTimeEnabled: boolean;
  }>;
  getQueuedPunchPhoto(options: { id: string }): Promise<{
    photoDataUrl: string;
  }>;
  removeQueuedPunch(options: { id: string }): Promise<{
    removed: boolean;
    remaining: number;
  }>;
  saveOfflineCache(options: { payloadJson: string }): Promise<{ saved: boolean }>;
  loadOfflineCache(): Promise<{ payloadJson: string | null }>;
}

interface ReminderAlarmNativePlugin {
  requestPermissionAndSchedule(options: {
    skipDatesJson: string;
    workingOverridesJson: string;
    checkinHourIst: number;
    checkinMinuteIst: number;
    checkoutHourIst: number;
    checkoutMinuteIst: number;
  }): Promise<{ scheduled: boolean; permissionGranted: boolean }>;
  markTodayCompleted(options: {
    kind: AttendanceActionType;
    dateIst: string;
  }): Promise<{ updated: boolean }>;
  showInstantNotification(options: {
    title: string;
    body: string;
    id?: number;
  }): Promise<{ dispatched: boolean }>;
  configureCheckoutMonitor(options: {
    dateIst: string;
    isWorkingDay: boolean;
    checkedIn: boolean;
    checkedOut: boolean;
    schoolLat: number;
    schoolLng: number;
    schoolName: string;
    backendUrl: string;
    authToken: string;
    thresholdMeters?: number;
  }): Promise<{ configured: boolean; eligible: boolean; startedNow: boolean }>;
}

let offlineVaultInstance: OfflineVaultNativePlugin | null = null;
let reminderAlarmInstance: ReminderAlarmNativePlugin | null = null;

function getOfflineVaultPlugin(): OfflineVaultNativePlugin {
  if (!offlineVaultInstance) {
    const key = '__hsgOfflineVaultPlugin';
    const g = globalThis as Record<string, unknown>;
    if (!g[key]) {
      g[key] = registerPlugin<OfflineVaultNativePlugin>('OfflineVault');
    }
    offlineVaultInstance = g[key] as OfflineVaultNativePlugin;
  }
  return offlineVaultInstance;
}

function getReminderAlarmPlugin(): ReminderAlarmNativePlugin {
  if (!reminderAlarmInstance) {
    const key = '__hsgReminderAlarmPlugin';
    const g = globalThis as Record<string, unknown>;
    if (!g[key]) {
      g[key] = registerPlugin<ReminderAlarmNativePlugin>('ReminderAlarm');
    }
    reminderAlarmInstance = g[key] as ReminderAlarmNativePlugin;
  }
  return reminderAlarmInstance;
}

export interface OfflineReferenceCacheBundle {
  employee: Employee | null;
  schools: School[];
  appConfig: AppConfig;
  holidays: Holiday[];
  workingDayOverrides: WorkingDayOverride[];
  leaves: LeaveRequest[];
  todayRecord: AttendanceRecord | null;
  cachedAtIso: string;
}

/**
 * Per architectural option A1: True offline Check-In & Check-Out Keystore vault
 * is enabled strictly on the native Android APK build. Web remains online-only.
 */
export function isAndroidOfflineVaultSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function anchorAndroidServerTime(serverUtcMs: number): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  try {
    await getOfflineVaultPlugin().anchorServerTime({ serverUtcMs });
  } catch {
    // Non-blocking best-effort anchor sync
  }
}

export async function saveAndroidOfflineCache(
  bundle: OfflineReferenceCacheBundle
): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  try {
    await getOfflineVaultPlugin().saveOfflineCache({
      payloadJson: JSON.stringify(bundle),
    });
  } catch {
    // Ignore storage quota warnings safely
  }
}

export async function loadAndroidOfflineCache(): Promise<OfflineReferenceCacheBundle | null> {
  if (!isAndroidOfflineVaultSupported()) return null;
  try {
    const res = await getOfflineVaultPlugin().loadOfflineCache();
    if (!res?.payloadJson) return null;
    return JSON.parse(res.payloadJson) as OfflineReferenceCacheBundle;
  } catch {
    return null;
  }
}

export async function queueAndroidOfflinePunch(input: {
  id?: string;
  employeeId: string;
  action: AttendanceActionType;
  schoolId: string;
  attendanceType: AttendanceType;
  attendanceDateIst: string;
  lat: number;
  lng: number;
  accuracy: number;
  isMockGps: boolean;
  photoDataUrl: string;
  aiLiveness?: AiLivenessResult;
  antiCheatFlags?: string[];
}): Promise<OfflineQueuedPunch> {
  if (!isAndroidOfflineVaultSupported()) {
    throw new Error(
      'Offline Check-In and Check-Out queuing is only supported inside the native Android app.'
    );
  }
  const id =
    input.id ??
    `offline-${input.action}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return getOfflineVaultPlugin().sealAndQueuePunch({
    id,
    employeeId: input.employeeId,
    action: input.action,
    schoolId: input.schoolId,
    attendanceType: input.attendanceType,
    attendanceDateIst: input.attendanceDateIst,
    lat: input.lat,
    lng: input.lng,
    accuracy: input.accuracy,
    isMockGps: input.isMockGps,
    photoBase64: input.photoDataUrl,
    aiLivenessStatus: input.aiLiveness?.status ?? 'passed',
    aiLivenessScore: input.aiLiveness?.score ?? 0.9,
    aiLivenessFlagsJson: JSON.stringify(input.aiLiveness?.flags ?? []),
    antiCheatFlagsJson: JSON.stringify(input.antiCheatFlags ?? []),
  });
}

export async function listAndroidQueuedPunches(): Promise<OfflineQueuedPunch[]> {
  if (!isAndroidOfflineVaultSupported()) return [];
  try {
    const res = await getOfflineVaultPlugin().listQueuedPunches();
    const list = Array.isArray(res?.punches) ? res.punches : [];
    return [...list].sort(
      (a, b) => (a.capturedAtDeviceMs ?? 0) - (b.capturedAtDeviceMs ?? 0)
    );
  } catch {
    return [];
  }
}

export async function getAndroidQueuedPhotoDataUrl(id: string): Promise<string> {
  if (!isAndroidOfflineVaultSupported()) {
    throw new Error('Offline Android vault is unavailable.');
  }
  const res = await getOfflineVaultPlugin().getQueuedPunchPhoto({ id });
  if (!res?.photoDataUrl) {
    throw new Error('Offline queued selfie file missing on device.');
  }
  return res.photoDataUrl;
}

export async function removeAndroidQueuedPunch(id: string): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  await getOfflineVaultPlugin().removeQueuedPunch({ id });
}

export async function scheduleAndroidLocalReminders(input: {
  skipDatesIso: string[];
  workingOverridesIso: string[];
  checkinHourIst?: number;
  checkinMinuteIst?: number;
  checkoutHourIst?: number;
  checkoutMinuteIst?: number;
}): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  try {
    await getReminderAlarmPlugin().requestPermissionAndSchedule({
      skipDatesJson: JSON.stringify(input.skipDatesIso),
      workingOverridesJson: JSON.stringify(input.workingOverridesIso),
      checkinHourIst: input.checkinHourIst ?? 9,
      checkinMinuteIst: input.checkinMinuteIst ?? 0,
      checkoutHourIst: input.checkoutHourIst ?? 16,
      checkoutMinuteIst: input.checkoutMinuteIst ?? 0,
    });
  } catch {
    // Permission may be declined by user; app still works silently
  }
}

export async function markAndroidTodayReminderDone(
  kind: AttendanceActionType,
  dateIst: string
): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  try {
    await getReminderAlarmPlugin().markTodayCompleted({ kind, dateIst });
  } catch {
    // Non-blocking
  }
}

export async function showAndroidInstantNotification(
  title: string,
  body: string,
  id = 4201
): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  try {
    await getReminderAlarmPlugin().showInstantNotification({ title, body, id });
  } catch {
    // Non-blocking
  }
}

export async function configureAndroidCheckoutMonitor(input: {
  dateIst: string;
  isWorkingDay: boolean;
  checkedIn: boolean;
  checkedOut: boolean;
  schoolLat: number;
  schoolLng: number;
  schoolName: string;
  backendUrl: string;
  authToken: string;
  thresholdMeters?: number;
}): Promise<void> {
  if (!isAndroidOfflineVaultSupported()) return;
  try {
    await getReminderAlarmPlugin().configureCheckoutMonitor({
      dateIst: input.dateIst,
      isWorkingDay: input.isWorkingDay,
      checkedIn: input.checkedIn,
      checkedOut: input.checkedOut,
      schoolLat: input.schoolLat,
      schoolLng: input.schoolLng,
      schoolName: input.schoolName,
      backendUrl: input.backendUrl,
      authToken: input.authToken,
      thresholdMeters: input.thresholdMeters ?? 155,
    });
  } catch {
    // Non-blocking
  }
}

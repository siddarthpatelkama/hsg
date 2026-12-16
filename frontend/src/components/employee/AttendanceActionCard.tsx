import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { acquireVerifiedLocation } from '../../services/antiCheatService';
import { dataClient, getBackendUrl } from '../../services/dataClient';
import {
  buildAttendanceAppreciation,
  type AppreciationBannerData,
} from '../../services/faceLivenessService';
import {
  computeHaversineMeters,
  evaluateGeofence,
} from '../../services/geofence';
import {
  formatHHMMTo12Hour,
  formatIstDateTime,
  getIstDateString,
  isFullDayCheckoutBeforeTiming,
} from '../../services/monthlyReport';
import {
  isAndroidOfflineVaultSupported,
  queueAndroidOfflinePunch,
} from '../../services/offlineVaultService';
import type {
  AiLivenessResult,
  AttendanceActionType,
  AttendanceRecord,
  AttendanceType,
  AuthSession,
  Employee,
  OfflineQueuedPunch,
  School,
  TelemetryEventType,
  VerifiedGpsResult,
} from '../../types/domain';
import { StatusBadge } from '../common/StatusBadge';
import { LiveSelfieCamera } from './LiveSelfieCamera';

export interface AttendanceActionDraft {
  schoolId: string;
  attendanceType: AttendanceType;
  photoDataUrl: string | null;
  aiLiveness?: AiLivenessResult | null;
  gpsSnapshot?: VerifiedGpsResult | null;
}

function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /failed to fetch|networkerror|network request failed|err_internet_disconnected|timeout|load failed|abort/i.test(
    msg
  );
}

export interface OfficialPunchReceiptCardProps {
  employee: Employee;
  todayRecord: AttendanceRecord;
  schoolName: string;
  currentStreak?: number;
  appreciation?: AppreciationBannerData | null;
}

export const OfficialPunchReceiptCard: React.FC<
  OfficialPunchReceiptCardProps
> = ({
  employee,
  todayRecord,
  schoolName,
  currentStreak = 0,
  appreciation = null,
}) => {
  const receiptId = `HSG-RCPT-${todayRecord.attendance_date.replace(/-/g, '')}-${todayRecord.id.slice(0, 6).toUpperCase()}`;
  const displayAppreciation =
    appreciation ??
    buildAttendanceAppreciation({
      fullName: employee.full_name,
      designation: employee.designation,
      schoolName,
      action: 'checkout',
      attendanceType: todayRecord.attendance_type,
      timestampIso: todayRecord.checkout_at ?? todayRecord.checkin_at,
      currentStreak,
      aiLivenessStatus: todayRecord.ai_liveness_status ?? undefined,
    });

  return (
    <div
      data-testid="attendance-completed-receipt"
      className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
        <div className="flex items-center gap-3">
          <img
            src="/logos/hsg-telangana-logo.png"
            alt="HSG Telangana Crest"
            className="h-10 w-10 rounded-lg border border-[#E2E8F0] object-contain p-0.5"
          />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Official Attendance Receipt ·{' '}
              <span className="font-mono text-[#0B2545]">{receiptId}</span>
            </p>
            <h2 className="text-sm font-bold text-[#0B2545] sm:text-base">
              Today&apos;s Attendance — Completed
            </h2>
            <p className="text-xs tabular-nums text-slate-600">
              {employee.full_name} ({employee.hsg_id}) · {employee.designation} ·{' '}
              {schoolName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge variant="success">
            {todayRecord.attendance_type === 'full_day'
              ? 'Full Day'
              : 'Half Day'}
          </StatusBadge>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Check-In Receipt ({todayRecord.attendance_date})
          </p>
          <p className="mt-1 text-sm font-bold tabular-nums text-[#0F172A]">
            {formatIstDateTime(todayRecord.checkin_at)} IST
          </p>
          <p className="mt-1 text-xs tabular-nums text-slate-600">
            Distance:{' '}
            <span className="font-semibold text-[#0F172A]">
              {todayRecord.checkin_distance_m !== null
                ? `${Math.round(todayRecord.checkin_distance_m)} m`
                : '—'}
            </span>
          </p>
          <div className="mt-2">
            <StatusBadge
              variant={
                todayRecord.checkin_geofence_status === 'inside'
                  ? 'success'
                  : 'warning'
              }
            >
              {todayRecord.checkin_geofence_status === 'inside'
                ? 'Inside Geofence'
                : 'Outside Exception'}
            </StatusBadge>
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Check-Out Receipt ({todayRecord.attendance_date})
          </p>
          {todayRecord.checkout_at ? (
            <>
              <p className="mt-1 text-sm font-bold tabular-nums text-[#0F172A]">
                {formatIstDateTime(todayRecord.checkout_at)} IST
              </p>
              <p className="mt-1 text-xs tabular-nums text-slate-600">
                Distance:{' '}
                <span className="font-semibold text-[#0F172A]">
                  {todayRecord.checkout_distance_m !== null
                    ? `${Math.round(todayRecord.checkout_distance_m)} m`
                    : '—'}
                </span>
              </p>
              <div className="mt-2">
                <StatusBadge
                  variant={
                    todayRecord.checkout_geofence_status === 'inside'
                      ? 'success'
                      : 'warning'
                  }
                >
                  {todayRecord.checkout_geofence_status === 'inside'
                    ? 'Inside Geofence'
                    : 'Outside Exception'}
                </StatusBadge>
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm font-bold text-[#0F172A]">
                Closed via DOC Approval
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Reviewed:{' '}
                <span className="font-semibold text-[#0F172A]">
                  {todayRecord.doc_reviewed_at
                    ? `${formatIstDateTime(todayRecord.doc_reviewed_at)} IST`
                    : 'State HQ Admin'}
                </span>
              </p>
              <div className="mt-2">
                <StatusBadge variant="success">DOC Approved</StatusBadge>
              </div>
            </>
          )}
        </div>
      </div>

      <div
        data-testid="attendance-appreciation-card"
        className="mt-3 rounded-xl border border-[#BBF7D0] bg-[#F8FAFC] p-4"
      >
        <div className="flex items-start gap-2.5">
          <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#0B2545]">
              {displayAppreciation.headline}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {displayAppreciation.subtitle}
            </p>
            {displayAppreciation.badges.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {displayAppreciation.badges.map((badge) => (
                  <span
                    key={badge}
                    className="rounded-full border border-[#BBF7D0] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D]">
        Attendance &amp; live selfie photos uploaded cleanly. Thank you for your coordination.
      </p>
    </div>
  );
};

function dataUrlToBlob(dataUrl: string): Blob {
  try {
    const [header, base64] = dataUrl.split(',');
    const mimeMatch = header?.match(/data:(.*?);base64/);
    const mime = mimeMatch?.[1] ?? 'image/jpeg';
    const binary = atob(base64 ?? '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return new Blob([], { type: 'image/jpeg' });
  }
}

export interface AttendanceActionCardProps {
  session: AuthSession;
  employee: Employee;
  schools: School[];
  todayRecord: AttendanceRecord | null;
  maxAccuracyMeters?: number;
  fullDayCheckoutAfterIst?: string;
  enforceAssignedSchool?: boolean;
  requestedAction?: AttendanceActionType;
  offlinePendingCheckin?: OfflineQueuedPunch | null;
  offlinePendingCheckout?: OfflineQueuedPunch | null;
  currentStreak?: number;
  isOnApprovedLeaveToday?: boolean;
  draft?: AttendanceActionDraft | null;
  onDraftChange?: (draft: AttendanceActionDraft) => void;
  onClose?: () => void;
  onOfflinePunchQueued?: (punch: OfflineQueuedPunch) => Promise<void> | void;
  onAttendanceUpdated: (record: AttendanceRecord | null) => Promise<void> | void;
  onTrackEvent: (
    eventType: TelemetryEventType,
    metadata?: Record<string, unknown>,
    coords?: { lat?: number | null; lng?: number | null; accuracy?: number | null }
  ) => Promise<void>;
}

function getIstClockDisplay(date: Date): {
  dateLabel: string;
  weekday: string;
  timeLabel: string;
} {
  const dateLabel = getIstDateString(date);
  const weekday = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);

  return { dateLabel, weekday, timeLabel };
}

export const AttendanceActionCard: React.FC<AttendanceActionCardProps> = ({
  session,
  employee,
  schools,
  todayRecord,
  maxAccuracyMeters = 150,
  fullDayCheckoutAfterIst = '15:30',
  enforceAssignedSchool = false,
  requestedAction,
  offlinePendingCheckin = null,
  offlinePendingCheckout = null,
  currentStreak = 0,
  isOnApprovedLeaveToday = false,
  draft,
  onDraftChange,
  onClose,
  onOfflinePunchQueued,
  onAttendanceUpdated,
  onTrackEvent,
}) => {
  const androidOfflineVaultEnabled = isAndroidOfflineVaultSupported();
  const [now, setNow] = useState<Date>(() => new Date());
  const lockToAssignedSchool = Boolean(
    enforceAssignedSchool && employee.assigned_school_id
  );
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(
    lockToAssignedSchool
      ? employee.assigned_school_id || ''
      : draft?.schoolId ||
          todayRecord?.school_id ||
          offlinePendingCheckin?.schoolId ||
          employee.assigned_school_id ||
          schools[0]?.id ||
          ''
  );
  const [attendanceType, setAttendanceType] = useState<AttendanceType>(
    draft?.attendanceType ??
      todayRecord?.attendance_type ??
      offlinePendingCheckin?.attendanceType ??
      'full_day'
  );
  const [gps, setGps] = useState<VerifiedGpsResult | null>(
    draft?.gpsSnapshot ?? null
  );
  const [acquiringGps, setAcquiringGps] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [pendingOfflineRetry, setPendingOfflineRetry] = useState<boolean>(false);
  const [capturedPhoto, setCapturedPhoto] = useState<{
    blob: Blob;
    dataUrl: string;
    aiLiveness?: AiLivenessResult;
  } | null>(() =>
    draft?.photoDataUrl
      ? {
          blob: dataUrlToBlob(draft.photoDataUrl),
          dataUrl: draft.photoDataUrl,
          aiLiveness: draft.aiLiveness ?? undefined,
        }
      : null
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [appreciationCard, setAppreciationCard] =
    useState<AppreciationBannerData | null>(null);

  const hasEditedAttendanceTypeRef = useRef<boolean>(
    Boolean(draft?.attendanceType)
  );
  const serverOffsetMsRef = useRef<number>(0);
  const lastAnchorRef = useRef<{
    lat: number;
    lng: number;
    timestampMs: number;
  } | null>(null);
  const lastLoggedSecurityKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const backendUrl = getBackendUrl();
    if (backendUrl && typeof fetch === 'function') {
      void fetch(`${backendUrl}/api/server-time`)
        .then(async (resp) => {
          if (!resp.ok) return;
          const payload = (await resp.json()) as { epochMs?: number };
          if (typeof payload.epochMs === 'number' && Number.isFinite(payload.epochMs)) {
            serverOffsetMsRef.current = payload.epochMs - Date.now();
            setNow(new Date(Date.now() + serverOffsetMsRef.current));
          }
        })
        .catch(() => {});
    }

    const timer = setInterval(() => {
      setNow(new Date(Date.now() + serverOffsetMsRef.current));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const lockedSchoolId =
      todayRecord?.school_id ?? offlinePendingCheckin?.schoolId ?? null;
    if (lockedSchoolId) {
      setSelectedSchoolId(lockedSchoolId);
      if (!hasEditedAttendanceTypeRef.current) {
        setAttendanceType(
          todayRecord?.attendance_type ??
            offlinePendingCheckin?.attendanceType ??
            'full_day'
        );
      }
      return;
    }
    if (
      !selectedSchoolId &&
      (employee.assigned_school_id || schools.length > 0)
    ) {
      setSelectedSchoolId(
        employee.assigned_school_id ?? schools[0]?.id ?? ''
      );
    }
  }, [
    employee.assigned_school_id,
    offlinePendingCheckin,
    schools,
    selectedSchoolId,
    todayRecord,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!onDraftChange || submitSuccess) return;
    if (todayRecord?.checkin_at && todayRecord?.checkout_at) return;
    onDraftChange({
      schoolId: selectedSchoolId,
      attendanceType,
      photoDataUrl: capturedPhoto?.dataUrl ?? null,
      aiLiveness: capturedPhoto?.aiLiveness ?? null,
      gpsSnapshot: gps,
    });
  }, [
    attendanceType,
    capturedPhoto,
    gps,
    onDraftChange,
    selectedSchoolId,
    submitSuccess,
    todayRecord?.checkin_at,
    todayRecord?.checkout_at,
  ]);

  useEffect(() => {
    if (
      todayRecord?.checkin_at &&
      todayRecord.checkin_lat !== null &&
      todayRecord.checkin_lng !== null
    ) {
      lastAnchorRef.current = {
        lat: todayRecord.checkin_lat,
        lng: todayRecord.checkin_lng,
        timestampMs: Date.parse(todayRecord.checkin_at),
      };
    }
  }, [todayRecord]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? schools[0] ?? null,
    [schools, selectedSchoolId]
  );
  const selectedSchoolIdRef = useRef<string | null>(selectedSchool?.id ?? null);
  selectedSchoolIdRef.current = selectedSchool?.id ?? null;
  const manualGpsTriggerRef = useRef<boolean>(false);

  const effectiveHasCheckedIn = Boolean(
    todayRecord?.checkin_at || offlinePendingCheckin
  );
  const effectiveHasCheckedOut = Boolean(
    todayRecord?.checkout_at || offlinePendingCheckout
  );
  const isCompletedToday = Boolean(
    effectiveHasCheckedIn && effectiveHasCheckedOut
  );
  const nextAction: AttendanceActionType =
    requestedAction ?? (effectiveHasCheckedIn ? 'checkout' : 'checkin');

  const refreshGps = useCallback(async () => {
    if (isCompletedToday) return;
    setAcquiringGps(true);
    setSubmitError(null);
    try {
      const result = await acquireVerifiedLocation({
        previousAnchor: lastAnchorRef.current,
        maxAccuracyMeters,
      });
      setGps(result);

      if (
        result.status === 'ok' &&
        result.lat !== null &&
        result.lng !== null
      ) {
        lastAnchorRef.current = {
          lat: result.lat,
          lng: result.lng,
          timestampMs: Date.now(),
        };
      }

      void onTrackEvent(
        'gps_acquire',
        {
          status: result.status,
          provider: result.provider,
          flags: result.flags,
          school_id: selectedSchoolIdRef.current,
        },
        {
          lat: result.lat,
          lng: result.lng,
          accuracy: result.accuracy,
        }
      );
    } finally {
      setAcquiringGps(false);
    }
  }, [isCompletedToday, maxAccuracyMeters, onTrackEvent]);

  useEffect(() => {
    if (!isCompletedToday) {
      void refreshGps();
    }
  }, [isCompletedToday, refreshGps]);

  const distanceMeters = useMemo(() => {
    if (
      !gps ||
      gps.lat === null ||
      gps.lng === null ||
      !selectedSchool
    ) {
      return null;
    }
    return computeHaversineMeters(
      gps.lat,
      gps.lng,
      selectedSchool.latitude,
      selectedSchool.longitude
    );
  }, [gps, selectedSchool]);

  const evaluation = useMemo(
    () =>
      evaluateGeofence({
        distanceMeters,
        radiusMeters: selectedSchool?.radius_meters ?? 200,
        geofenceMode: selectedSchool?.geofence_mode ?? 'strict',
        gps,
        maxAccuracyMeters,
      }),
    [distanceMeters, gps, maxAccuracyMeters, selectedSchool]
  );

  useEffect(() => {
    if (isCompletedToday || !gps || acquiringGps) return;

    const key = `${gps.acquiredAtIso}:${selectedSchool?.id ?? 'none'}:${evaluation.geofenceStatus}:${gps.status}`;
    if (lastLoggedSecurityKeyRef.current === key) {
      return;
    }

    if (gps.isMock || gps.status === 'mock_detected') {
      lastLoggedSecurityKeyRef.current = key;
      void onTrackEvent(
        'mock_gps_detected',
        {
          flags: gps.flags,
          provider: gps.provider,
          mockSourcePackages: gps.mockSourcePackages,
          school_id: selectedSchool?.id ?? null,
          distance_meters: distanceMeters,
        },
        { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy }
      );
      void dataClient
        .createCheatAlert({
          employee_id: employee.id,
          email: session.email,
          alert_type: 'mock_gps_detected',
          severity: 'critical',
          title: 'Mock / Fake GPS Location Detected',
          description: `${employee.full_name} (${employee.hsg_id}) triggered mock GPS detection near ${selectedSchool?.name ?? 'assigned school'}.`,
          school_id: selectedSchool?.id ?? null,
          distance_meters: distanceMeters,
          metadata: {
            flags: gps.flags,
            provider: gps.provider,
            mockSourcePackages: gps.mockSourcePackages,
          },
        })
        .catch(() => {
          // Non-blocking alert persistence
        });
    } else if (!evaluation.allowedToRenderSubmit) {
      lastLoggedSecurityKeyRef.current = key;
      if (manualGpsTriggerRef.current) {
        manualGpsTriggerRef.current = false;
        void onTrackEvent(
          'geofence_blocked',
          {
            trigger: 'manual_gps_refresh',
            reason: evaluation.blockingReason,
            distance_meters: distanceMeters,
            radius_meters: selectedSchool?.radius_meters ?? 200,
            school_id: selectedSchool?.id ?? null,
          },
          { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy }
        );
      }
    } else {
      manualGpsTriggerRef.current = false;
    }
  }, [
    acquiringGps,
    distanceMeters,
    employee.full_name,
    employee.hsg_id,
    employee.id,
    evaluation.allowedToRenderSubmit,
    evaluation.blockingReason,
    evaluation.geofenceStatus,
    gps,
    isCompletedToday,
    onTrackEvent,
    selectedSchool,
    session.email,
  ]);

  useEffect(() => {
    if (gps?.isMock && capturedPhoto !== null) {
      setCapturedPhoto(null);
    }
  }, [capturedPhoto, gps?.isMock]);

  const handleCameraTelemetry = useCallback(
    (
      eventType: 'camera_open' | 'camera_cancel' | 'photo_capture',
      metadata?: Record<string, unknown>
    ) => {
      void onTrackEvent(eventType, metadata, {
        lat: gps?.lat ?? null,
        lng: gps?.lng ?? null,
        accuracy: gps?.accuracy ?? null,
      });
    },
    [gps?.accuracy, gps?.lat, gps?.lng, onTrackEvent]
  );

  const sealOfflinePunch = useCallback(async () => {
    if (!selectedSchool || !gps || gps.lat === null || gps.lng === null || gps.accuracy === null || !capturedPhoto) {
      return;
    }
    const todayIst = getIstDateString(new Date(Date.now() + serverOffsetMsRef.current));
    const queued = await queueAndroidOfflinePunch({
      employeeId: employee.id,
      action: nextAction,
      schoolId: selectedSchool.id,
      attendanceType,
      attendanceDateIst: todayIst,
      lat: gps.lat,
      lng: gps.lng,
      accuracy: gps.accuracy,
      isMockGps: gps.isMock,
      photoDataUrl: capturedPhoto.dataUrl,
      aiLiveness: capturedPhoto.aiLiveness,
      antiCheatFlags: gps.flags,
    });
    const appreciation = buildAttendanceAppreciation({
      fullName: employee.full_name,
      designation: employee.designation,
      schoolName: selectedSchool.name,
      action: nextAction,
      attendanceType,
      timestampIso: queued.capturedAtDeviceIso,
      currentStreak,
      aiLivenessStatus: capturedPhoto.aiLiveness?.status,
      isOfflineQueued: true,
    });
    setCapturedPhoto(null);
    setPendingOfflineRetry(false);
    setAppreciationCard(appreciation);
    setSubmitSuccess(
      nextAction === 'checkin'
        ? `Check-In sealed offline in Android Keystore for ${selectedSchool.name}. Will auto-sync when internet returns.`
        : `Check-Out sealed offline in Android Keystore for ${selectedSchool.name}. Will auto-sync when internet returns.`
    );
    await onOfflinePunchQueued?.(queued);
  }, [
    attendanceType,
    capturedPhoto,
    currentStreak,
    employee.designation,
    employee.full_name,
    employee.id,
    gps,
    nextAction,
    onOfflinePunchQueued,
    selectedSchool,
  ]);

  const handleSubmitAttendance = async () => {
    if (
      !evaluation.allowedToRenderSubmit ||
      !capturedPhoto ||
      !selectedSchool ||
      !gps ||
      gps.lat === null ||
      gps.lng === null ||
      gps.accuracy === null ||
      submitting
    ) {
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      if (androidOfflineVaultEnabled) {
        setSubmitting(true);
        setSubmitError(null);
        try {
          await sealOfflinePunch();
        } catch (vaultErr) {
          setSubmitError(
            vaultErr instanceof Error
              ? vaultErr.message
              : 'Failed to seal attendance into Android Keystore vault.'
          );
        } finally {
          setSubmitting(false);
        }
        return;
      }
      setPendingOfflineRetry(true);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    setPendingOfflineRetry(false);

    try {
      const photoPayload =
        capturedPhoto.blob.size > 0
          ? capturedPhoto.blob
          : capturedPhoto.dataUrl;

      const result = await dataClient.submitAttendanceAction({
        action: nextAction,
        schoolId: selectedSchool.id,
        attendanceType,
        lat: gps.lat,
        lng: gps.lng,
        accuracy: gps.accuracy,
        isMockGps: gps.isMock,
        photoDataUrlOrBlob: photoPayload,
        antiCheatFlags: gps.flags,
        aiLiveness: capturedPhoto.aiLiveness,
        clientTimestamp: new Date().toISOString(),
      });

      if (!result.success) {
        if (result.geofenceStatus === 'blocked') {
          void onTrackEvent(
            'geofence_blocked',
            {
              trigger: 'server_submit_blocked',
              reason: result.error,
              distance_meters: result.distanceMeters,
              radius_meters: selectedSchool.radius_meters ?? 200,
              school_id: selectedSchool.id,
            },
            { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy }
          );
        }
        setSubmitError(
          result.error ?? 'Attendance submission was rejected by server validation.'
        );
        return;
      }

      const appreciation = buildAttendanceAppreciation({
        fullName: employee.full_name,
        designation: employee.designation,
        schoolName: selectedSchool.name,
        action: nextAction,
        attendanceType,
        timestampIso:
          nextAction === 'checkin'
            ? result.record?.checkin_at ?? new Date().toISOString()
            : result.record?.checkout_at ?? new Date().toISOString(),
        currentStreak,
        aiLivenessStatus: capturedPhoto.aiLiveness?.status,
        isOfflineQueued: false,
      });

      setCapturedPhoto(null);
      setPendingOfflineRetry(false);
      setAppreciationCard(appreciation);
      setSubmitSuccess(
        nextAction === 'checkin'
          ? `Check-In recorded cleanly (${Math.round(result.distanceMeters)} m from ${selectedSchool.name}). Thank you for your coordination.`
          : `Check-Out completed cleanly (${Math.round(result.distanceMeters)} m from ${selectedSchool.name}). Thank you for your coordination.`
      );
      await onAttendanceUpdated(result.record);
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        if (androidOfflineVaultEnabled) {
          try {
            await sealOfflinePunch();
            return;
          } catch (vaultErr) {
            setSubmitError(
              vaultErr instanceof Error
                ? vaultErr.message
                : 'Failed to seal attendance into Android Keystore vault.'
            );
          }
        } else {
          setPendingOfflineRetry(true);
        }
      } else {
        setSubmitError(
          err instanceof Error ? err.message : 'Attendance submission failed.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const clock = getIstClockDisplay(now);

  if (isCompletedToday && todayRecord?.checkin_at && todayRecord?.checkout_at) {
    const completedSchool =
      schools.find((s) => s.id === todayRecord.school_id) ?? selectedSchool;

    return (
      <OfficialPunchReceiptCard
        employee={employee}
        todayRecord={todayRecord}
        schoolName={completedSchool?.name ?? 'Assigned School'}
        currentStreak={currentStreak}
        appreciation={appreciationCard}
      />
    );
  }

  if (isCompletedToday && (offlinePendingCheckin || offlinePendingCheckout)) {
    const completedSchool =
      schools.find(
        (s) =>
          s.id ===
          (todayRecord?.school_id ??
            offlinePendingCheckin?.schoolId ??
            offlinePendingCheckout?.schoolId)
      ) ?? selectedSchool;

    return (
      <div
        data-testid="offline-vault-completed-card"
        className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Android Hardware Keystore Vault
            </p>
            <h3 className="text-sm font-bold text-[#0B2545] sm:text-base">
              Today&apos;s Full Day Sealed Offline
            </h3>
            <p className="text-xs text-slate-600">
              {completedSchool?.name ?? 'Assigned School'} · Monotonic clock &amp; ECDSA signature attached
            </p>
          </div>
          <StatusBadge variant="warning">Pending Auto-Sync</StatusBadge>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <p className="font-semibold text-slate-500">Check-In</p>
            <p className="mt-1 font-bold text-[#0F172A]">
              {todayRecord?.checkin_at
                ? `${formatIstDateTime(todayRecord.checkin_at)} IST`
                : offlinePendingCheckin
                  ? `${formatIstDateTime(offlinePendingCheckin.capturedAtDeviceIso)} IST (Offline)`
                  : 'Recorded'}
            </p>
          </div>
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <p className="font-semibold text-slate-500">Check-Out</p>
            <p className="mt-1 font-bold text-[#0F172A]">
              {todayRecord?.checkout_at
                ? `${formatIstDateTime(todayRecord.checkout_at)} IST`
                : offlinePendingCheckout
                  ? `${formatIstDateTime(offlinePendingCheckout.capturedAtDeviceIso)} IST (Offline)`
                  : 'Sealed'}
            </p>
          </div>
        </div>

        {appreciationCard && (
          <div
            data-testid="attendance-appreciation-card"
            className="mt-4 rounded-xl border border-[#BBF7D0] bg-[#F8FAFC] p-4"
          >
            <div className="flex items-start gap-2.5">
              <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
              <div>
                <p className="text-xs font-bold text-[#0B2545]">
                  {appreciationCard.headline}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {appreciationCard.subtitle}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              IST Date &amp; Time
            </p>
            <p className="mt-0.5 text-base font-bold tabular-nums text-[#0B2545] sm:text-lg">
              {clock.dateLabel} · {clock.weekday}
            </p>
            <p className="text-xs font-medium tabular-nums text-slate-600">
              {clock.timeLabel} IST
            </p>
          </div>

          <div className="flex items-center gap-2">
            <StatusBadge variant={nextAction === 'checkin' ? 'info' : 'warning'}>
              {nextAction === 'checkin'
                ? 'Step 1 of 2: Check-In'
                : 'Step 2 of 2: Check-Out'}
            </StatusBadge>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {isOnApprovedLeaveToday && (
          <div
            data-testid="approved-leave-today-banner"
            className="mt-4 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs font-medium text-sky-900"
          >
            <span>
              Approved Leave is recorded for today — attendance punch is optional and your streak remains protected.
            </span>
          </div>
        )}

        {submitSuccess && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-[#15803D]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitSuccess}</span>
          </div>
        )}

        {appreciationCard && (
          <div
            data-testid="attendance-appreciation-card"
            className="mt-3 rounded-xl border border-[#BBF7D0] bg-[#F8FAFC] p-3.5"
          >
            <div className="flex items-start gap-2.5">
              <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#0B2545]">
                  {appreciationCard.headline}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {appreciationCard.subtitle}
                </p>
                {appreciationCard.badges.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {appreciationCard.badges.map((badge) => (
                      <span
                        key={badge}
                        className="rounded-full border border-[#BBF7D0] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#15803D]"
                      >
                        {badge}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="attendance-school-select"
              className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <span>School / HQ Location</span>
              {lockToAssignedSchool && (
                <span
                  data-testid="assigned-school-locked-notice"
                  className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#0B2545]"
                >
                  <Lock className="h-2.5 w-2.5" /> Assigned School Lock
                </span>
              )}
            </label>
            <select
              id="attendance-school-select"
              value={selectedSchool?.id ?? ''}
              disabled={effectiveHasCheckedIn || lockToAssignedSchool}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0B2545] focus:outline-none disabled:bg-[#F8FAFC] disabled:text-slate-600"
            >
              {schools.map((sch) => (
                <option key={sch.id} value={sch.id}>
                  {sch.name} ({sch.radius_meters} m)
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700">
              Attendance Type{' '}
              {todayRecord?.checkin_at && !todayRecord?.checkout_at ? (
                <span className="text-[11px] font-normal text-slate-500">
                  (Can update on Check-Out)
                </span>
              ) : todayRecord?.checkin_at && todayRecord?.checkout_at ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-500">
                  <Lock className="h-3 w-3" /> Recorded
                </span>
              ) : null}
            </span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(['full_day', 'half_day'] as const).map((typeOpt) => {
                const active = attendanceType === typeOpt;
                const lockedCompleted = Boolean(
                  todayRecord?.checkin_at && todayRecord?.checkout_at
                );
                return (
                  <button
                    key={typeOpt}
                    type="button"
                    data-testid={`attendance-type-${typeOpt}`}
                    disabled={submitting || lockedCompleted}
                    onClick={() => {
                      hasEditedAttendanceTypeRef.current = true;
                      setAttendanceType(typeOpt);
                    }}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      active
                        ? 'border-[#0B2545] bg-[#0B2545] text-white'
                        : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-[#F8FAFC]'
                    } disabled:cursor-not-allowed disabled:opacity-75`}
                  >
                    {typeOpt === 'full_day' ? 'Full Day' : 'Half Day'}
                  </button>
                );
              })}
            </div>
            {nextAction === 'checkout' &&
              attendanceType === 'full_day' &&
              isFullDayCheckoutBeforeTiming(
                now.toISOString(),
                fullDayCheckoutAfterIst,
                'full_day'
              ) && (
                <p
                  data-testid="early-checkout-timing-hint"
                  className="mt-1.5 text-[11px] font-medium text-amber-700"
                >
                  Full-Day Check-Out timing is after{' '}
                  {formatHHMMTo12Hour(fullDayCheckoutAfterIst)} IST — checking
                  out earlier as Full Day tags Early Check-Out (or select Half
                  Day).
                </p>
              )}
          </div>
        </div>

        {/* Verified GPS & Distance Telemetry */}
        <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0B2545]">
              GPS &amp; Geofence Telemetry
            </span>
            <button
              type="button"
              disabled={acquiringGps}
              onClick={() => {
                manualGpsTriggerRef.current = true;
                void refreshGps();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${acquiringGps ? 'animate-spin' : ''}`}
              />
              {acquiringGps ? 'Acquiring...' : 'Refresh GPS'}
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5">
              <span className="text-[11px] text-slate-500">Distance</span>
              <p className="mt-0.5 font-bold tabular-nums text-[#0F172A]">
                {distanceMeters !== null
                  ? `${Math.round(distanceMeters)} m`
                  : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5">
              <span className="text-[11px] text-slate-500">Radius</span>
              <p className="mt-0.5 font-bold tabular-nums text-[#0F172A]">
                {selectedSchool?.radius_meters ?? 200} m (
                {selectedSchool?.geofence_mode === 'strict'
                  ? 'Strict'
                  : 'Exception'}
                )
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5">
              <span className="text-[11px] text-slate-500">Accuracy</span>
              <p className="mt-0.5 font-bold tabular-nums text-[#0F172A]">
                {gps?.accuracy !== null && gps?.accuracy !== undefined
                  ? `±${Math.round(gps.accuracy)} m`
                  : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5">
              <span className="text-[11px] text-slate-500">Coordinates</span>
              <p className="mt-0.5 truncate font-semibold tabular-nums text-[#0F172A]">
                {gps?.lat !== null &&
                gps?.lat !== undefined &&
                gps?.lng !== null &&
                gps?.lng !== undefined
                  ? `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}`
                  : 'Waiting...'}
              </p>
            </div>
          </div>
        </div>

        {/* STRICT GEOFENCE DOM GATE */}
        {acquiringGps && !gps ? (
          <div
            data-testid="geofence-loading-box"
            className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-slate-700"
          >
            <div className="flex items-center gap-2.5">
              <RefreshCw className="h-4 w-4 animate-spin text-[#0B2545]" />
              <span className="text-xs font-semibold text-[#0B2545]">
                Acquiring verified GPS coordinates and checking school geofence...
              </span>
            </div>
          </div>
        ) : !evaluation.allowedToRenderSubmit ? (
          <div
            data-testid="geofence-blocking-error"
            role="alert"
            className="mt-4 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
              <div>
                <h4 className="text-sm font-bold text-red-900">
                  Attendance Locked — Move Inside School Premises
                </h4>
                <p className="mt-1 text-xs leading-relaxed text-red-800">
                  {evaluation.blockingReason}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {evaluation.geofenceStatus === 'outside_exception' ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Outside {selectedSchool?.radius_meters ?? 200} m perimeter (
                  {Math.round(distanceMeters ?? 0)} m). Exception-flagged mode
                  active; submission will notify Admin.
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#15803D]">
                <span>
                  Inside school geofence ({Math.round(distanceMeters ?? 0)} m /{' '}
                  {selectedSchool?.radius_meters ?? 200} m)
                </span>
                <StatusBadge variant="success">Verified</StatusBadge>
              </div>
            )}

            <LiveSelfieCamera
              employeeName={employee.full_name}
              hsgId={employee.hsg_id}
              schoolName={selectedSchool?.name ?? 'HSG School'}
              lat={gps?.lat ?? null}
              lng={gps?.lng ?? null}
              disabled={submitting}
              capturedPhotoUrl={capturedPhoto?.dataUrl ?? null}
              capturedAiLiveness={capturedPhoto?.aiLiveness ?? null}
              onCapture={setCapturedPhoto}
              onClear={() => setCapturedPhoto(null)}
              onTelemetry={handleCameraTelemetry}
            />

            {(isOffline || pendingOfflineRetry) && capturedPhoto && (
              androidOfflineVaultEnabled ? (
                <div
                  data-testid="android-offline-vault-banner"
                  role="status"
                  className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950"
                >
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Offline Mode — tap Seal{' '}
                    {nextAction === 'checkin' ? 'Check-In' : 'Check-Out'} Offline
                    to sign with Android Keystore &amp; monotonic clock and upload
                    when internet returns.
                  </span>
                </div>
              ) : (
                <div
                  data-testid="offline-upload-banner"
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950"
                >
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    No internet — captured selfie &amp; GPS saved safely, tap
                    Retry Upload when signal returns
                  </span>
                </div>
              )
            )}

            {capturedPhoto && (
              <div
                data-testid="sticky-action-footer"
                className="sticky bottom-2 z-20 flex flex-col gap-2 rounded-xl border border-[#E2E8F0] bg-white/95 p-3 shadow-lg backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 text-xs">
                  <p className="font-bold text-[#0B2545]">
                    {isOffline || pendingOfflineRetry
                      ? androidOfflineVaultEnabled
                        ? 'Ready to Seal Offline'
                        : 'Saved Offline Draft'
                      : 'Ready to Submit'}
                  </p>
                  <p className="truncate text-[11px] text-slate-600 tabular-nums">
                    {selectedSchool?.name ?? 'School'} ·{' '}
                    {distanceMeters !== null
                      ? `${Math.round(distanceMeters)} m`
                      : 'GPS ready'}{' '}
                    · Live Selfie Attached
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="submit-attendance-btn"
                  disabled={submitting}
                  onClick={() => void handleSubmitAttendance()}
                  className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0B2545] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#133560] focus:outline-none focus:ring-2 focus:ring-[#0B2545] disabled:opacity-60 sm:w-auto"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting
                    ? 'Submitting...'
                    : isOffline || pendingOfflineRetry
                      ? androidOfflineVaultEnabled
                        ? nextAction === 'checkin'
                          ? 'Seal Check-In Offline'
                          : 'Seal Check-Out Offline'
                        : 'Retry Upload'
                      : nextAction === 'checkin'
                        ? 'Submit Check-In'
                        : 'Submit Check-Out'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {todayRecord?.checkin_at && !todayRecord.checkout_at && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Today&apos;s Check-In Recorded
              </p>
              <p className="mt-0.5 text-sm font-bold tabular-nums text-[#0F172A]">
                {formatIstDateTime(todayRecord.checkin_at)} IST
              </p>
            </div>
            <StatusBadge variant="success">
              {todayRecord.attendance_type === 'full_day'
                ? 'Full Day'
                : 'Half Day'}
            </StatusBadge>
          </div>
        </div>
      )}

      <p className="px-1 text-center text-[11px] text-slate-500">
        GPS coordinates, device integrity checks, and watermarked live selfies
        are recorded solely during attendance actions for HSG Telangana HQ audit.
      </p>
    </div>
  );
};

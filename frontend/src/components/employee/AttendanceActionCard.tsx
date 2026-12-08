import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { acquireVerifiedLocation } from '../../services/antiCheatService';
import { dataClient } from '../../services/dataClient';
import { isDevPreviewMode } from '../../services/devPreviewStore';
import {
  computeHaversineMeters,
  evaluateGeofence,
} from '../../services/geofence';
import {
  formatIstDateTime,
  getIstDateString,
} from '../../services/monthlyReport';
import type {
  AttendanceActionType,
  AttendanceRecord,
  AttendanceType,
  AuthSession,
  DevSimulatedGpsOverride,
  Employee,
  School,
  TelemetryEventType,
  VerifiedGpsResult,
} from '../../types/domain';
import { StatusBadge } from '../common/StatusBadge';
import { LiveSelfieCamera } from './LiveSelfieCamera';

export interface AttendanceActionCardProps {
  session: AuthSession;
  employee: Employee;
  schools: School[];
  todayRecord: AttendanceRecord | null;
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
  onAttendanceUpdated,
  onTrackEvent,
}) => {
  const devPreview = isDevPreviewMode();
  const [now, setNow] = useState<Date>(() => new Date());
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(
    todayRecord?.school_id ??
      employee.assigned_school_id ??
      schools[0]?.id ??
      ''
  );
  const [attendanceType, setAttendanceType] = useState<AttendanceType>(
    todayRecord?.attendance_type ?? 'full_day'
  );
  const [gps, setGps] = useState<VerifiedGpsResult | null>(null);
  const [acquiringGps, setAcquiringGps] = useState<boolean>(false);
  const [activeDevPreset, setActiveDevPreset] = useState<string | null>(
    () => (devPreview ? dataClient.getDevSimulatedGps()?.preset ?? null : null)
  );
  const [capturedPhoto, setCapturedPhoto] = useState<{
    blob: Blob;
    dataUrl: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const lastAnchorRef = useRef<{
    lat: number;
    lng: number;
    timestampMs: number;
  } | null>(null);
  const lastLoggedSecurityKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (todayRecord?.school_id) {
      setSelectedSchoolId(todayRecord.school_id);
      setAttendanceType(todayRecord.attendance_type);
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
  }, [employee.assigned_school_id, schools, selectedSchoolId, todayRecord]);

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

  const isCompletedToday = Boolean(
    todayRecord?.checkin_at && todayRecord?.checkout_at
  );
  const nextAction: AttendanceActionType = todayRecord?.checkin_at
    ? 'checkout'
    : 'checkin';

  const refreshGps = useCallback(
    async (explicitOverride?: DevSimulatedGpsOverride | null) => {
      if (isCompletedToday) return;
      setAcquiringGps(true);
      setSubmitError(null);
      try {
        const overrideToUse =
          explicitOverride !== undefined
            ? explicitOverride
            : devPreview
              ? dataClient.getDevSimulatedGps()
              : null;

        const result = await acquireVerifiedLocation({
          previousAnchor: lastAnchorRef.current,
          simulatedOverride: overrideToUse,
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
            school_id: selectedSchool?.id ?? null,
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
    },
    [devPreview, isCompletedToday, onTrackEvent, selectedSchool?.id]
  );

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
      }),
    [distanceMeters, gps, selectedSchool]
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
      void onTrackEvent(
        'geofence_blocked',
        {
          reason: evaluation.blockingReason,
          distance_meters: distanceMeters,
          radius_meters: selectedSchool?.radius_meters ?? 200,
          school_id: selectedSchool?.id ?? null,
        },
        { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy }
      );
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
    if (!evaluation.allowedToRenderSubmit && capturedPhoto !== null) {
      setCapturedPhoto(null);
    }
  }, [capturedPhoto, evaluation.allowedToRenderSubmit]);

  const handleDevPreset = async (
    preset: 'inside_200m' | 'outside_200m' | 'mock_gps' | 'reset'
  ) => {
    if (!devPreview || !selectedSchool) return;

    if (preset === 'reset') {
      dataClient.setDevSimulatedGps(null);
      setActiveDevPreset(null);
      await refreshGps(null);
      return;
    }

    let override: DevSimulatedGpsOverride;
    if (preset === 'inside_200m') {
      override = {
        preset: 'inside_200m',
        lat: Number((selectedSchool.latitude + 0.00018).toFixed(6)),
        lng: Number((selectedSchool.longitude + 0.00012).toFixed(6)),
        accuracy: 12,
        isMock: false,
        label: 'Inside 200 m (~24 m)',
      };
    } else if (preset === 'outside_200m') {
      override = {
        preset: 'outside_200m',
        lat: Number((selectedSchool.latitude + 0.0038).toFixed(6)),
        lng: selectedSchool.longitude,
        accuracy: 15,
        isMock: false,
        label: 'Outside 200 m (~422 m)',
      };
    } else {
      override = {
        preset: 'mock_gps',
        lat: selectedSchool.latitude,
        lng: selectedSchool.longitude,
        accuracy: 5,
        isMock: true,
        label: 'Simulated Mock GPS',
      };
    }

    dataClient.setDevSimulatedGps(override);
    setActiveDevPreset(preset);
    await refreshGps(override);
  };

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

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    try {
      const photoPayload =
        capturedPhoto.blob.size > 0
          ? capturedPhoto.blob
          : capturedPhoto.dataUrl;

      const result = await dataClient.submitAttendanceAction({
        action: nextAction,
        schoolId: selectedSchool.id,
        attendanceType: todayRecord?.attendance_type ?? attendanceType,
        lat: gps.lat,
        lng: gps.lng,
        accuracy: gps.accuracy,
        isMockGps: gps.isMock,
        photoDataUrlOrBlob: photoPayload,
        antiCheatFlags: gps.flags,
        clientTimestamp: new Date().toISOString(),
      });

      if (!result.success) {
        setSubmitError(
          result.error ?? 'Attendance submission was rejected by server validation.'
        );
        return;
      }

      setCapturedPhoto(null);
      setSubmitSuccess(
        nextAction === 'checkin'
          ? `Check-In recorded cleanly (${Math.round(result.distanceMeters)} m from ${selectedSchool.name}).`
          : `Check-Out completed cleanly (${Math.round(result.distanceMeters)} m from ${selectedSchool.name}).`
      );
      await onAttendanceUpdated(result.record);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Attendance submission failed.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const clock = getIstClockDisplay(now);

  if (isCompletedToday && todayRecord) {
    const completedSchool =
      schools.find((s) => s.id === todayRecord.school_id) ?? selectedSchool;

    return (
      <div
        data-testid="attendance-completed-receipt"
        className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
            <div>
              <h2 className="text-base font-bold text-[#0B2545]">
                Today&apos;s Attendance Completed
              </h2>
              <p className="text-xs tabular-nums text-slate-500">
                {clock.dateLabel} ({clock.weekday}) ·{' '}
                {completedSchool?.name ?? 'Assigned School'}
              </p>
            </div>
          </div>
          <StatusBadge variant="success">
            {todayRecord.attendance_type === 'full_day'
              ? 'Full Day'
              : 'Half Day'}
          </StatusBadge>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Check-In Receipt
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
              Check-Out Receipt
            </p>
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
          </div>
        </div>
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

          <StatusBadge variant={nextAction === 'checkin' ? 'info' : 'warning'}>
            {nextAction === 'checkin'
              ? 'Step 1 of 2: Check-In'
              : 'Step 2 of 2: Check-Out'}
          </StatusBadge>
        </div>

        {submitSuccess && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-[#15803D]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitSuccess}</span>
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
              className="block text-xs font-semibold text-slate-700"
            >
              School / HQ Location
            </label>
            <select
              id="attendance-school-select"
              value={selectedSchool?.id ?? ''}
              disabled={Boolean(todayRecord?.checkin_at)}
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
              {todayRecord?.checkin_at && (
                <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-500">
                  <Lock className="h-3 w-3" /> Locked
                </span>
              )}
            </span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(['full_day', 'half_day'] as const).map((typeOpt) => {
                const active = attendanceType === typeOpt;
                return (
                  <button
                    key={typeOpt}
                    type="button"
                    disabled={Boolean(todayRecord?.checkin_at)}
                    onClick={() => setAttendanceType(typeOpt)}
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
              onClick={() => void refreshGps()}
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

          {/* Dev Preview GPS Simulator (ONLY when isDevPreviewMode() is true) */}
          {devPreview && selectedSchool && (
            <div
              data-testid="dev-gps-simulator"
              className="mt-3 rounded-lg border border-[#E2E8F0] bg-white p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Dev Preview GPS Simulator
                </span>
                {activeDevPreset && (
                  <StatusBadge variant="warning">{activeDevPreset}</StatusBadge>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDevPreset('inside_200m')}
                  data-testid="sim-gps-inside"
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                    activeDevPreset === 'inside_200m'
                      ? 'border-[#15803D] bg-[#15803D] text-white'
                      : 'border-[#E2E8F0] bg-white text-[#15803D] hover:bg-[#F8FAFC]'
                  }`}
                >
                  Inside 200 m
                </button>
                <button
                  type="button"
                  onClick={() => void handleDevPreset('outside_200m')}
                  data-testid="sim-gps-outside"
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                    activeDevPreset === 'outside_200m'
                      ? 'border-[#EA580C] bg-[#EA580C] text-white'
                      : 'border-[#E2E8F0] bg-white text-[#EA580C] hover:bg-[#F8FAFC]'
                  }`}
                >
                  Outside 200 m
                </button>
                <button
                  type="button"
                  onClick={() => void handleDevPreset('mock_gps')}
                  data-testid="sim-gps-mock"
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                    activeDevPreset === 'mock_gps'
                      ? 'border-red-700 bg-red-700 text-white'
                      : 'border-[#E2E8F0] bg-white text-red-700 hover:bg-[#F8FAFC]'
                  }`}
                >
                  Mock GPS
                </button>
                <button
                  type="button"
                  onClick={() => void handleDevPreset('reset')}
                  data-testid="sim-gps-reset"
                  className="rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-[#F8FAFC]"
                >
                  Reset to Real GPS
                </button>
              </div>
            </div>
          )}
        </div>

        {/* STRICT GEOFENCE DOM GATE */}
        {!evaluation.allowedToRenderSubmit ? (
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
              onCapture={setCapturedPhoto}
              onClear={() => setCapturedPhoto(null)}
              onTelemetry={handleCameraTelemetry}
            />

            {capturedPhoto && (
              <button
                type="button"
                data-testid="submit-attendance-btn"
                disabled={submitting}
                onClick={() => void handleSubmitAttendance()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B2545] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#133560] focus:outline-none focus:ring-2 focus:ring-[#0B2545] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                {submitting
                  ? 'Submitting...'
                  : nextAction === 'checkin'
                    ? 'Submit Check-In'
                    : 'Submit Check-Out'}
              </button>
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

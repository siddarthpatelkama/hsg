import React, { useMemo, useState } from 'react';
import { Camera, RefreshCw, X } from 'lucide-react';
import type {
  AttendanceRecord,
  GeofenceStatus,
  School,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export type StaffHistoryMode = 'checkin' | 'checkout' | 'full';

export interface StaffHistoryPanelProps {
  mode: StaffHistoryMode;
  records: AttendanceRecord[];
  schools: School[];
  loading?: boolean;
  onModeChange?: (mode: StaffHistoryMode) => void;
  onRefresh: () => Promise<void>;
  onClose?: () => void;
}

function geofenceVariant(
  status: GeofenceStatus | null
): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'inside') return 'success';
  if (status === 'outside_exception') return 'warning';
  if (status === 'blocked') return 'danger';
  return 'neutral';
}

function revokeBlob(url: string | null | undefined) {
  if (url && url.startsWith('blob:') && typeof URL !== 'undefined') {
    URL.revokeObjectURL(url);
  }
}

export const StaffHistoryPanel: React.FC<StaffHistoryPanelProps> = ({
  mode,
  records,
  schools,
  loading = false,
  onModeChange,
  onRefresh,
  onClose,
}) => {
  const [photoModal, setPhotoModal] = useState<{
    record: AttendanceRecord;
    schoolName: string;
    checkinUrl: string | null;
    checkoutUrl: string | null;
    checkinError: string | null;
    checkoutError: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  const schoolsById = useMemo(
    () => Object.fromEntries(schools.map((s) => [s.id, s])),
    [schools]
  );

  const filtered = useMemo(() => {
    if (mode === 'checkin') {
      return records.filter((r) => Boolean(r.checkin_at));
    }
    if (mode === 'checkout') {
      return records.filter((r) => Boolean(r.checkout_at));
    }
    return records;
  }, [mode, records]);

  const title =
    mode === 'checkin'
      ? 'Check-In History'
      : mode === 'checkout'
        ? 'Check-Out History'
        : 'Full Attendance History';

  const closePhotoModal = () => {
    setPhotoModal((prev) => {
      if (prev) {
        revokeBlob(prev.checkinUrl);
        revokeBlob(prev.checkoutUrl);
      }
      return null;
    });
  };

  const openPhotoModal = async (rec: AttendanceRecord) => {
    const sch = schoolsById[rec.school_id];
    setPhotoModal((prev) => {
      if (prev) {
        revokeBlob(prev.checkinUrl);
        revokeBlob(prev.checkoutUrl);
      }
      return {
        record: rec,
        schoolName: sch?.name ?? rec.school_id,
        checkinUrl: null,
        checkoutUrl: null,
        checkinError: null,
        checkoutError: null,
        loading: true,
        error: null,
      };
    });

    try {
      const [ciRes, coRes] = await Promise.allSettled([
        rec.checkin_photo_path
          ? dataClient.resolveSelfieDisplayUrl(rec.checkin_photo_path)
          : Promise.resolve(null),
        rec.checkout_photo_path
          ? dataClient.resolveSelfieDisplayUrl(rec.checkout_photo_path)
          : Promise.resolve(null),
      ]);
      const checkinError =
        ciRes.status === 'rejected'
          ? ciRes.reason instanceof Error
            ? ciRes.reason.message
            : 'Unable to load check-in photo.'
          : null;
      const checkoutError =
        coRes.status === 'rejected'
          ? coRes.reason instanceof Error
            ? coRes.reason.message
            : 'Unable to load check-out photo.'
          : null;
      setPhotoModal((prev) =>
        prev
          ? {
              ...prev,
              checkinUrl: ciRes.status === 'fulfilled' ? ciRes.value : null,
              checkoutUrl: coRes.status === 'fulfilled' ? coRes.value : null,
              checkinError,
              checkoutError,
              loading: false,
            }
          : null
      );
    } catch (err) {
      setPhotoModal((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error:
                err instanceof Error
                  ? err.message
                  : 'Unable to load selfie image.',
            }
          : null
      );
    }
  };

  const fallbackHistoryPhoto = async (
    slot: 'checkin' | 'checkout',
    photoPath: string | null
  ) => {
    if (!photoPath) return;
    try {
      const blobUrl = await dataClient.downloadSelfieObjectUrl(photoPath);
      setPhotoModal((prev) => {
        if (!prev) {
          revokeBlob(blobUrl);
          return null;
        }
        if (slot === 'checkin') {
          if (prev.checkinUrl?.startsWith('blob:')) {
            revokeBlob(blobUrl);
            return prev;
          }
          return { ...prev, checkinUrl: blobUrl, checkinError: null };
        }
        if (prev.checkoutUrl?.startsWith('blob:')) {
          revokeBlob(blobUrl);
          return prev;
        }
        return { ...prev, checkoutUrl: blobUrl, checkoutError: null };
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load selfie image.';
      setPhotoModal((prev) =>
        prev
          ? slot === 'checkin'
            ? { ...prev, checkinUrl: null, checkinError: msg }
            : { ...prev, checkoutUrl: null, checkoutError: msg }
          : null
      );
    }
  };

  return (
    <section
      data-testid={`staff-history-${mode}`}
      className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3.5 sm:px-5">
        <div>
          <h3 className="text-sm font-bold text-[#0B2545]">
            {title} ({filtered.length})
          </h3>
          <p className="text-[11px] text-slate-500">
            Verified IST timestamps &amp; school geofence records
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onModeChange && (
            <div
              role="tablist"
              aria-label="History filter"
              className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-semibold"
            >
              {(
                [
                  { id: 'full', label: 'Full History' },
                  { id: 'checkin', label: 'Check-In' },
                  { id: 'checkout', label: 'Check-Out' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab.id}
                  data-testid={`history-filter-${tab.id}`}
                  onClick={() => onModeChange(tab.id)}
                  className={`rounded-md px-2 py-1 transition ${
                    mode === tab.id
                      ? 'bg-[#0B2545] text-white shadow-sm'
                      : 'text-slate-600 hover:text-[#0B2545]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            />
            Refresh
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close history"
              className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500">
          Loading {title.toLowerCase()}...
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500">
          No records found for {title.toLowerCase()}.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filtered.map((rec) => {
            const schoolName = schoolsById[rec.school_id]?.name ?? rec.school_id;
            return (
              <div
                key={rec.id}
                className="flex flex-col gap-3 px-4 py-3.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold tabular-nums text-[#0B2545]">
                      {rec.attendance_date}
                    </span>
                    <StatusBadge
                      variant={
                        rec.attendance_type === 'full_day' ? 'info' : 'warning'
                      }
                    >
                      {rec.attendance_type === 'full_day'
                        ? 'Full Day'
                        : 'Half Day'}
                    </StatusBadge>
                    <span className="font-semibold text-slate-800">
                      {schoolName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                    {(mode === 'checkin' || mode === 'full') && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-700">
                          Check-In:
                        </span>
                        <span className="tabular-nums">
                          {rec.checkin_at
                            ? `${formatIstDateTime(rec.checkin_at)} IST`
                            : '—'}
                        </span>
                        {rec.checkin_distance_m !== null && (
                          <span className="font-mono">
                            ({Math.round(rec.checkin_distance_m)} m)
                          </span>
                        )}
                        {rec.checkin_geofence_status && (
                          <StatusBadge
                            variant={geofenceVariant(rec.checkin_geofence_status)}
                          >
                            {rec.checkin_geofence_status}
                          </StatusBadge>
                        )}
                      </div>
                    )}

                    {(mode === 'checkout' || mode === 'full') && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-700">
                          Check-Out:
                        </span>
                        <span className="tabular-nums">
                          {rec.checkout_at
                            ? `${formatIstDateTime(rec.checkout_at)} IST`
                            : 'Pending'}
                        </span>
                        {rec.checkout_distance_m !== null && (
                          <span className="font-mono">
                            ({Math.round(rec.checkout_distance_m)} m)
                          </span>
                        )}
                        {rec.checkout_geofence_status && (
                          <StatusBadge
                            variant={geofenceVariant(
                              rec.checkout_geofence_status
                            )}
                          >
                            {rec.checkout_geofence_status}
                          </StatusBadge>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {(rec.checkin_photo_path || rec.checkout_photo_path) && (
                  <button
                    type="button"
                    onClick={() => void openPhotoModal(rec)}
                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-[#0B2545]/20 bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-100 sm:self-center"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    View Photo
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {photoModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closePhotoModal();
          }}
        >
          <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h4 className="text-sm font-bold text-[#0B2545]">
                  Attendance Verification Photos
                </h4>
                <p className="text-[11px] text-slate-500">
                  {photoModal.record.attendance_date} · {photoModal.schoolName}
                </p>
              </div>
              <button
                type="button"
                onClick={closePhotoModal}
                aria-label="Close photo preview"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[75vh] space-y-4 overflow-y-auto p-4">
              {photoModal.loading && (
                <p className="py-6 text-center text-xs text-slate-500">
                  Loading verification photos...
                </p>
              )}
              {photoModal.error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {photoModal.error}
                </div>
              )}
              {!photoModal.loading && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(mode === 'checkin' || mode === 'full') && (
                    <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
                      <p className="mb-2 text-[11px] font-bold uppercase text-[#0B2545]">
                        Check-In Photo
                      </p>
                      {photoModal.checkinUrl ? (
                        <img
                          src={photoModal.checkinUrl}
                          alt="Check-in selfie"
                          onError={() =>
                            void fallbackHistoryPhoto(
                              'checkin',
                              photoModal.record.checkin_photo_path
                            )
                          }
                          className="aspect-[4/3] w-full rounded border border-slate-200 bg-slate-900 object-contain"
                        />
                      ) : photoModal.checkinError ? (
                        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-center text-[11px] text-red-700">
                          <span>{photoModal.checkinError}</span>
                          <button
                            type="button"
                            onClick={() => void openPhotoModal(photoModal.record)}
                            className="rounded border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-800 hover:bg-red-50"
                          >
                            Retry Photo
                          </button>
                        </div>
                      ) : (
                        <div className="flex aspect-[4/3] items-center justify-center rounded border border-dashed border-slate-300 bg-white text-[11px] text-slate-400">
                          Not available
                        </div>
                      )}
                    </div>
                  )}

                  {(mode === 'checkout' || mode === 'full') && (
                    <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
                      <p className="mb-2 text-[11px] font-bold uppercase text-[#0B2545]">
                        Check-Out Photo
                      </p>
                      {photoModal.checkoutUrl ? (
                        <img
                          src={photoModal.checkoutUrl}
                          alt="Check-out selfie"
                          onError={() =>
                            void fallbackHistoryPhoto(
                              'checkout',
                              photoModal.record.checkout_photo_path
                            )
                          }
                          className="aspect-[4/3] w-full rounded border border-slate-200 bg-slate-900 object-contain"
                        />
                      ) : photoModal.checkoutError ? (
                        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-center text-[11px] text-red-700">
                          <span>{photoModal.checkoutError}</span>
                          <button
                            type="button"
                            onClick={() => void openPhotoModal(photoModal.record)}
                            className="rounded border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-800 hover:bg-red-50"
                          >
                            Retry Photo
                          </button>
                        </div>
                      ) : (
                        <div className="flex aspect-[4/3] items-center justify-center rounded border border-dashed border-slate-300 bg-white text-[11px] text-slate-400">
                          Not recorded yet
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

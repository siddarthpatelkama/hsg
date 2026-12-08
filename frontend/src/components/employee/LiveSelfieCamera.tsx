import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera as CapacitorCamera,
  CameraDirection,
  CameraResultType,
  CameraSource,
} from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { AlertCircle, Camera, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export interface LiveSelfieCameraProps {
  employeeName: string;
  hsgId: string;
  schoolName: string;
  lat: number | null;
  lng: number | null;
  disabled?: boolean;
  capturedPhotoUrl: string | null;
  onCapture: (result: { blob: Blob; dataUrl: string }) => void;
  onClear: () => void;
  onTelemetry?: (
    eventType: 'camera_open' | 'camera_cancel' | 'photo_capture',
    metadata?: Record<string, unknown>
  ) => void;
}

function drawWatermarkedFrame(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  meta: {
    employeeName: string;
    hsgId: string;
    schoolName: string;
    lat: number | null;
    lng: number | null;
  }
): Promise<{ blob: Blob; dataUrl: string }> {
  const maxWidth = 480;
  const safeSrcW = Math.max(1, srcWidth);
  const safeSrcH = Math.max(1, srcHeight);
  const targetWidth = Math.min(maxWidth, safeSrcW);
  const targetHeight = Math.round((safeSrcH / safeSrcW) * targetWidth);
  const barHeight = 86;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight + barHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas graphics context.');
  }

  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  // Solid institutional Navy verification footer strip (zero gradients)
  ctx.fillStyle = '#0B2545';
  ctx.fillRect(0, targetHeight, targetWidth, barHeight);

  ctx.fillStyle = '#EA580C';
  ctx.fillRect(0, targetHeight, targetWidth, 3);

  const istTimestamp = formatIstDateTime(new Date().toISOString());
  const gpsText =
    meta.lat !== null && meta.lng !== null
      ? `${meta.lat.toFixed(5)}, ${meta.lng.toFixed(5)}`
      : 'Unavailable';

  ctx.fillStyle = '#F97316';
  ctx.font = 'bold 11px Inter, system-ui, sans-serif';
  ctx.fillText('HSG TELANGANA — LIVE VERIFIED SELFIE', 12, targetHeight + 20);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 12px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${meta.employeeName} (${meta.hsgId})`.slice(0, 52),
    12,
    targetHeight + 39
  );

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '11px Inter, system-ui, sans-serif';
  ctx.fillText(meta.schoolName.slice(0, 56), 12, targetHeight + 56);

  ctx.fillStyle = '#86EFAC';
  ctx.font = '10px Inter, system-ui, sans-serif';
  ctx.fillText(
    `IST ${istTimestamp} | GPS ${gpsText}`,
    12,
    targetHeight + 74
  );

  const dataUrl = canvas.toDataURL('image/jpeg', 0.72);

  return new Promise<{ blob: Blob; dataUrl: string }>((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve({ blob, dataUrl });
        } else {
          resolve({
            blob: new Blob([], { type: 'image/jpeg' }),
            dataUrl,
          });
        }
      },
      'image/jpeg',
      0.72
    );
  });
}

export const LiveSelfieCamera: React.FC<LiveSelfieCameraProps> = ({
  employeeName,
  hsgId,
  schoolName,
  lat,
  lng,
  disabled = false,
  capturedPhotoUrl,
  onCapture,
  onClear,
  onTelemetry,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, [stopStream]);

  const openWebCamera = useCallback(async () => {
    setCameraError(null);

    if (Capacitor.isNativePlatform()) {
      setStarting(true);
      onTelemetry?.('camera_open', { source: 'capacitor_camera' });
      try {
        const photo = await CapacitorCamera.getPhoto({
          source: CameraSource.Camera,
          resultType: CameraResultType.DataUrl,
          quality: 80,
          direction: CameraDirection.Front,
          allowEditing: false,
        });
        if (!photo.dataUrl) {
          onTelemetry?.('camera_cancel', { reason: 'empty_native_result' });
          return;
        }
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () =>
            reject(new Error('Failed to decode captured camera frame.'));
          el.src = photo.dataUrl!;
        });
        const result = await drawWatermarkedFrame(
          img,
          img.naturalWidth || 480,
          img.naturalHeight || 640,
          { employeeName, hsgId, schoolName, lat, lng }
        );
        onTelemetry?.('photo_capture', { source: 'capacitor_camera' });
        onCapture(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Camera capture cancelled.';
        if (msg.toLowerCase().includes('cancel')) {
          onTelemetry?.('camera_cancel', { source: 'capacitor_camera' });
        } else {
          setCameraError(msg);
        }
      } finally {
        setStarting(false);
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraError(
        'Live camera API (getUserMedia) is unavailable in this browser. Use Chrome, Safari, or the Android app.'
      );
      return;
    }

    setStarting(true);
    setCameraOpen(true);
    onTelemetry?.('camera_open', { source: 'web_getUserMedia' });

    try {
      stopStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 720 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      stopStream();
      setCameraOpen(false);
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera permission denied or device camera unavailable.';
      setCameraError(
        `Live camera access is required (file upload is disabled): ${msg}`
      );
    } finally {
      setStarting(false);
    }
  }, [employeeName, hsgId, lat, lng, onCapture, onTelemetry, schoolName, stopStream]);

  const handleCancelCamera = () => {
    stopStream();
    setCameraOpen(false);
    onTelemetry?.('camera_cancel', { source: 'user_cancelled' });
  };

  const handleSnapFrame = async () => {
    const video = videoRef.current;
    if (!video || capturing) return;

    setCapturing(true);
    setCameraError(null);
    try {
      const width = video.videoWidth || 640;
      const height = video.videoHeight || 480;
      const result = await drawWatermarkedFrame(video, width, height, {
        employeeName,
        hsgId,
        schoolName,
        lat,
        lng,
      });
      stopStream();
      setCameraOpen(false);
      onTelemetry?.('photo_capture', {
        source: 'web_getUserMedia',
        width,
        height,
      });
      onCapture(result);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Failed to capture selfie frame.'
      );
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div
      data-testid="live-selfie-camera"
      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[#0B2545]">
          Live Camera Verification
        </span>
        <StatusBadge variant="success">Live Camera Only</StatusBadge>
      </div>

      {cameraError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{cameraError}</span>
        </div>
      )}

      {capturedPhotoUrl && !cameraOpen && (
        <div className="mt-3 space-y-3">
          <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
            <img
              src={capturedPhotoUrl}
              alt="Watermarked Live Attendance Selfie"
              className="mx-auto max-h-80 w-full bg-[#0B2545] object-contain"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" />
              Watermarked selfie ready
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                onClear();
                void openWebCamera();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retake Selfie
            </button>
          </div>
        </div>
      )}

      {cameraOpen && (
        <div className="mt-3 space-y-3">
          <div className="relative overflow-hidden rounded-lg border border-[#0B2545] bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="mx-auto max-h-80 w-full object-cover"
            />
            {starting && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs font-semibold text-white">
                Starting front camera...
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCancelCamera}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
              Cancel
            </button>

            <button
              type="button"
              disabled={starting || capturing}
              onClick={() => void handleSnapFrame()}
              data-testid="capture-selfie-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {capturing ? 'Watermarking...' : 'Capture Live Selfie'}
            </button>
          </div>
        </div>
      )}

      {!capturedPhotoUrl && !cameraOpen && (
        <div className="mt-3 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center">
          <Camera className="h-7 w-7 text-[#0B2545]" />
          <p className="mt-2 text-xs font-semibold text-[#0F172A]">
            Capture a live front-camera selfie at the school premises
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Stamps Name, HSG ID, School, IST Timestamp, and GPS coordinates.
          </p>
          <button
            type="button"
            disabled={disabled || starting}
            onClick={() => void openWebCamera()}
            data-testid="open-camera-btn"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
          >
            <Camera className="h-4 w-4" />
            {starting ? 'Opening Camera...' : 'Open Live Camera'}
          </button>
        </div>
      )}
    </div>
  );
};

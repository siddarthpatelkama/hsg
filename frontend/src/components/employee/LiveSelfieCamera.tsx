import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera as CapacitorCamera,
  CameraDirection,
  CameraResultType,
  CameraSource,
} from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  RefreshCw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

import { verifyOnDeviceSelfieLiveness } from '../../services/faceLivenessService';
import type { AiLivenessResult } from '../../types/domain';

export interface LiveSelfieCameraProps {
  employeeName: string;
  hsgId: string;
  schoolName: string;
  lat: number | null;
  lng: number | null;
  disabled?: boolean;
  capturedPhotoUrl: string | null;
  capturedAiLiveness?: AiLivenessResult | null;
  onCapture: (result: {
    blob: Blob;
    dataUrl: string;
    aiLiveness?: AiLivenessResult;
  }) => void;
  onClear: () => void;
  onTelemetry?: (
    eventType: 'camera_open' | 'camera_cancel' | 'photo_capture',
    metadata?: Record<string, unknown>
  ) => void;
}

type FacingMode = 'user' | 'environment';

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
        if (blob && blob.size > 0) {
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

async function runOnDeviceLivenessAnalysis(
  source: HTMLVideoElement | HTMLImageElement,
  width: number,
  height: number,
  mode: FacingMode
): Promise<AiLivenessResult> {
  const analysisCanvas = document.createElement('canvas');
  analysisCanvas.width = Math.max(160, Math.min(320, width || 240));
  analysisCanvas.height = Math.max(160, Math.min(320, height || 240));
  const ctx = analysisCanvas.getContext('2d');
  if (ctx) {
    try {
      ctx.drawImage(source, 0, 0, analysisCanvas.width, analysisCanvas.height);
    } catch {
      // Headless / synthetic canvas tests fallback safely
    }
  }
  return verifyOnDeviceSelfieLiveness({
    canvas: analysisCanvas,
    video:
      typeof HTMLVideoElement !== 'undefined' &&
      source instanceof HTMLVideoElement
        ? source
        : null,
    forceHeuristicFallback: mode !== 'user',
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
  capturedAiLiveness = null,
  onCapture,
  onClear,
  onTelemetry,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<FacingMode>('user');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [streamReadySeq, setStreamReadySeq] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [internalAiLiveness, setInternalAiLiveness] =
    useState<AiLivenessResult | null>(null);

  useEffect(() => {
    if (!capturedPhotoUrl) {
      setInternalAiLiveness(null);
    }
  }, [capturedPhotoUrl]);

  const effectiveAiLiveness = capturedAiLiveness ?? internalAiLiveness;

  const stopStream = useCallback(() => {
    setVideoReady(false);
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

  // Attach active MediaStream whenever the <video> element mounts or swaps lens
  useEffect(() => {
    const videoEl = videoRef.current;
    const stream = streamRef.current;
    if (!cameraOpen || !videoEl || !stream) return;

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      setVideoReady(true);
    }
    void videoEl.play().catch(() => {
      // Autoplay handled by user gesture on button press
    });
  }, [cameraOpen, streamReadySeq]);

  const openNativeCameraFallback = useCallback(
    async (mode: FacingMode) => {
      setStarting(true);
      onTelemetry?.('camera_open', {
        source: 'capacitor_camera',
        facingMode: mode,
      });
      try {
        const photo = await CapacitorCamera.getPhoto({
          source: CameraSource.Camera,
          resultType: CameraResultType.DataUrl,
          quality: 80,
          width: 960,
          height: 1280,
          correctOrientation: true,
          direction:
            mode === 'user' ? CameraDirection.Front : CameraDirection.Rear,
          allowEditing: false,
          saveToGallery: false,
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
        const aiLiveness = await runOnDeviceLivenessAnalysis(
          img,
          img.naturalWidth || 480,
          img.naturalHeight || 640,
          mode
        );
        const result = await drawWatermarkedFrame(
          img,
          img.naturalWidth || 480,
          img.naturalHeight || 640,
          { employeeName, hsgId, schoolName, lat, lng }
        );
        setInternalAiLiveness(aiLiveness);
        onTelemetry?.('photo_capture', {
          source: 'capacitor_camera',
          facingMode: mode,
          ai_liveness_status: aiLiveness.status,
        });
        onCapture({ ...result, aiLiveness });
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
    },
    [employeeName, hsgId, lat, lng, onCapture, onTelemetry, schoolName]
  );

  const openCamera = useCallback(
    async (requestedMode: FacingMode = facingMode) => {
      setCameraError(null);

      // Prefer live in-app getUserMedia viewfinder (supports instant Camera Flip
      // on both Android Capacitor WebView and desktop/mobile browsers).
      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function'
      ) {
        setStarting(true);
        setCameraOpen(true);
        onTelemetry?.('camera_open', {
          source: Capacitor.isNativePlatform()
            ? 'android_webview_getUserMedia'
            : 'web_getUserMedia',
          facingMode: requestedMode,
        });

        try {
          const hadActiveStream = Boolean(streamRef.current);
          stopStream();
          if (hadActiveStream) {
            // Give Android Camera2 HAL a brief moment to release the previous lens
            await new Promise<void>((resolve) => {
              setTimeout(resolve, 150);
            });
          }
          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { exact: requestedMode },
                width: { ideal: 720 },
                height: { ideal: 960 },
              },
              audio: false,
            });
          } catch (exactErr) {
            const errName =
              exactErr instanceof DOMException ? exactErr.name : '';
            if (errName === 'NotAllowedError' || errName === 'SecurityError') {
              throw exactErr;
            }
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: requestedMode },
                width: { ideal: 720 },
                height: { ideal: 960 },
              },
              audio: false,
            });
          }
          streamRef.current = stream;
          setStreamReadySeq((n) => n + 1);
          return;
        } catch (err) {
          stopStream();
          setCameraOpen(false);

          // On native Android, gracefully fall back to Capacitor Camera plugin
          if (Capacitor.isNativePlatform()) {
            setStarting(false);
            await openNativeCameraFallback(requestedMode);
            return;
          }

          const msg =
            err instanceof Error
              ? err.message
              : 'Camera permission denied or device camera unavailable.';
          setCameraError(
            `Live camera access is required (file upload is disabled): ${msg}`
          );
          return;
        } finally {
          setStarting(false);
        }
      }

      if (Capacitor.isNativePlatform()) {
        await openNativeCameraFallback(requestedMode);
        return;
      }

      setCameraError(
        'Live camera API (getUserMedia) is unavailable in this browser. Use Chrome, Safari, or the Android app.'
      );
    },
    [facingMode, onTelemetry, openNativeCameraFallback, stopStream]
  );

  const handleFlipCamera = useCallback(() => {
    const nextMode: FacingMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    if (cameraOpen) {
      void openCamera(nextMode);
    }
  }, [cameraOpen, facingMode, openCamera]);

  const handleCancelCamera = () => {
    stopStream();
    setCameraOpen(false);
    onTelemetry?.('camera_cancel', { source: 'user_cancelled' });
  };

  const handleSnapFrame = async () => {
    const video = videoRef.current;
    if (!video || capturing || video.videoWidth === 0) return;

    setCapturing(true);
    setCameraError(null);
    try {
      const width = video.videoWidth || 640;
      const height = video.videoHeight || 480;
      const aiLiveness = await runOnDeviceLivenessAnalysis(
        video,
        width,
        height,
        facingMode
      );
      const result = await drawWatermarkedFrame(video, width, height, {
        employeeName,
        hsgId,
        schoolName,
        lat,
        lng,
      });
      stopStream();
      setCameraOpen(false);
      setInternalAiLiveness(aiLiveness);
      onTelemetry?.('photo_capture', {
        source: Capacitor.isNativePlatform()
          ? 'android_webview_getUserMedia'
          : 'web_getUserMedia',
        facingMode,
        width,
        height,
        ai_liveness_status: aiLiveness.status,
      });
      onCapture({ ...result, aiLiveness });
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
        <div className="flex items-center gap-2">
          <StatusBadge variant="info">
            {facingMode === 'user' ? 'Selfie (Front)' : 'Rear Camera'}
          </StatusBadge>
          <StatusBadge variant="success">Live Camera Only</StatusBadge>
        </div>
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
          {effectiveAiLiveness && (
            <div
              data-testid="ai-liveness-summary"
              className={`rounded-lg border px-3 py-2.5 text-xs ${
                effectiveAiLiveness.status === 'passed'
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-[11px] font-bold ${
                    effectiveAiLiveness.status === 'passed'
                      ? 'border-[#BBF7D0] text-[#15803D]'
                      : 'border-amber-300 text-amber-800'
                  }`}
                >
                  {effectiveAiLiveness.status === 'passed' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-amber-700" />
                  )}
                  {effectiveAiLiveness.faceCount === 1
                    ? 'Face Detected'
                    : effectiveAiLiveness.faceCount > 1
                      ? `${effectiveAiLiveness.faceCount} Faces`
                      : 'Retake Guidance'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-[11px] font-semibold ${
                    effectiveAiLiveness.status === 'passed'
                      ? 'border-[#BBF7D0] text-[#15803D]'
                      : 'border-amber-300 text-amber-800'
                  }`}
                >
                  {effectiveAiLiveness.status === 'passed'
                    ? 'Liveness & Contrast Passed'
                    : 'Review & Retake Optional'}
                </span>
                <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  On-Device AI
                </span>
              </div>
              <p className="mt-1.5 text-[11px] font-medium leading-snug">
                {effectiveAiLiveness.summary}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" />
              Watermarked photo ready
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  const nextMode: FacingMode =
                    facingMode === 'user' ? 'environment' : 'user';
                  setFacingMode(nextMode);
                  onClear();
                  void openCamera(nextMode);
                }}
                data-testid="flip-retake-camera-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
              >
                <SwitchCamera className="h-3.5 w-3.5" />
                Flip &amp; Retake
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onClear();
                  void openCamera(facingMode);
                }}
                data-testid="retake-photo-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retake Photo
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onClear()}
                data-testid="discard-photo-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                <X className="h-3.5 w-3.5" />
                Discard
              </button>
            </div>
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
              onLoadedMetadata={() => setVideoReady(true)}
              onLoadedData={() => setVideoReady(true)}
              onCanPlay={() => setVideoReady(true)}
              onPlaying={() => setVideoReady(true)}
              className={`mx-auto max-h-80 w-full object-cover ${
                facingMode === 'user' ? '-scale-x-100' : ''
              }`}
            />
            {(starting || !videoReady) && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs font-semibold text-white">
                Starting {facingMode === 'user' ? 'front selfie' : 'rear'} camera...
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelCamera}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
                Cancel
              </button>

              <button
                type="button"
                disabled={starting || capturing}
                onClick={handleFlipCamera}
                data-testid="flip-camera-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B2545]/25 bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
              >
                <SwitchCamera className="h-4 w-4" />
                Flip Camera
              </button>
            </div>

            <button
              type="button"
              disabled={starting || capturing || !videoReady}
              onClick={() => void handleSnapFrame()}
              data-testid="capture-selfie-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {capturing ? 'Watermarking...' : 'Capture Photo'}
            </button>
          </div>
        </div>
      )}

      {!capturedPhotoUrl && !cameraOpen && (
        <div className="mt-3 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center">
          <Camera className="h-7 w-7 text-[#0B2545]" />
          <p className="mt-2 text-xs font-semibold text-[#0F172A]">
            Capture a live selfie or campus verification photo
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Stamps Name, HSG ID, School, IST Timestamp, and GPS coordinates.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={disabled || starting}
              onClick={handleFlipCamera}
              data-testid="toggle-camera-lens-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#0B2545] hover:bg-slate-50 disabled:opacity-60"
            >
              <SwitchCamera className="h-4 w-4" />
              {facingMode === 'user' ? 'Using Front (Flip)' : 'Using Rear (Flip)'}
            </button>
            <button
              type="button"
              disabled={disabled || starting}
              onClick={() => void openCamera(facingMode)}
              data-testid="open-camera-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {starting ? 'Opening Camera...' : 'Open Camera'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

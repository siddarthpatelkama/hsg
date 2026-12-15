import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Compass,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  SwitchCamera,
  X,
} from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';

export interface ProductTourModalProps {
  isOpen: boolean;
  staffName: string;
  schoolName: string;
  onComplete: () => void | Promise<void>;
  onSkip: () => void | Promise<void>;
}

/**
 * First-time Guided Product Tour with Zero-Storage Selfie Practice Sandbox.
 * Practice photos live strictly in volatile component state (memory only) and are
 * discarded immediately on reset/close — NEVER uploaded to Supabase Storage or Telemetry.
 */
export const ProductTourModal: React.FC<ProductTourModalProps> = ({
  isOpen,
  staffName,
  schoolName,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState<number>(1);
  const [simGpsTested, setSimGpsTested] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [practicePhotoDataUrl, setPracticePhotoDataUrl] = useState<
    string | null
  >(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopSandboxCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const cleanupPracticeAndClose = (cb: () => void | Promise<void>) => {
    stopSandboxCamera();
    setPracticePhotoDataUrl(null);
    setSimGpsTested(false);
    setStep(1);
    void cb();
  };

  useEffect(() => {
    if (!isOpen || step !== 3) {
      stopSandboxCamera();
    }
    return () => {
      stopSandboxCamera();
    };
  }, [isOpen, step]);

  if (!isOpen) return null;

  const startPracticeCamera = async (requestedFacing = facingMode) => {
    setCameraError(null);
    stopSandboxCamera();
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'Camera preview unavailable on this browser; tap Capture Test Frame below to practice watermark & capture.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: requestedFacing },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        'Camera permission paused — tap Capture Test Frame to preview practice mode safely without saving.'
      );
    }
  };

  const handlePracticeCapture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (
        cameraActive &&
        videoRef.current &&
        videoRef.current.readyState >= 2
      ) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      } else {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#0B2545';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText('HSG TELANGANA PRACTICE FRAME', 42, 165);
        ctx.fillStyle = '#15803D';
        ctx.font = '14px sans-serif';
        ctx.fillText(`Staff: ${staffName} · Zero-Storage Sandbox`, 42, 200);
      }
      // Draw sandbox watermark cleanly so staff understand how production watermarks look
      ctx.fillStyle = 'rgba(11, 37, 69, 0.85)';
      ctx.fillRect(0, canvas.height - 44, canvas.width, 44);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(
        `SANDBOX PRACTICE (NOT SAVED) · 18m Inside ${schoolName.slice(0, 22)}`,
        12,
        canvas.height - 17
      );
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      setPracticePhotoDataUrl(dataUrl);
    }
    stopSandboxCamera();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-tour-title"
      data-testid="product-tour-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-[#0B2545]" />
            <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-bold text-[#0B2545]">
              Welcome Tour · Step {step} of 4
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="tour-skip-btn"
              onClick={() => cleanupPracticeAndClose(onSkip)}
              className="text-xs font-semibold text-slate-500 hover:text-[#0B2545]"
            >
              Skip Tour
            </button>
            <button
              type="button"
              aria-label="Close Welcome Tour"
              onClick={() => cleanupPracticeAndClose(onSkip)}
              className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {step === 1 && (
            <div className="space-y-3">
              <h3
                id="product-tour-title"
                className="text-base font-bold text-[#0B2545]"
              >
                Welcome to HSG Telangana Attendance, {staffName}!
              </h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Let&apos;s walk through how daily verified Check-In, Check-Out, Request DOC, Leaves, and Offline Android Keystore queuing work before your first punch at{' '}
                <strong className="text-[#0F172A]">{schoolName}</strong>.
              </p>
              <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#0B2545]">
                  <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                  Full-Day credit requires BOTH Check-In &amp; Check-Out
                </div>
                <p className="text-[11px] text-slate-600">
                  Checking in alone marks your calendar in amber as{' '}
                  <strong>Pending Check-Out</strong> until you complete evening Check-Out or State HQ approves your <strong>Request DOC</strong>.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h3
                id="product-tour-title"
                className="text-base font-bold text-[#0B2545]"
              >
                Step 2: 200 m Campus Geofence &amp; GPS Check
              </h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Every punch verifies high-accuracy GPS distance against your assigned school coordinates ({schoolName}). Mock GPS apps are blocked automatically.
              </p>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B2545]">
                    <MapPin className="h-4 w-4 text-[#15803D]" />
                    Geofence Radius: 200 m (Strict)
                  </span>
                  <button
                    type="button"
                    data-testid="tour-simulate-gps-btn"
                    onClick={() => setSimGpsTested(true)}
                    className="rounded-lg bg-[#0B2545] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#133560]"
                  >
                    Simulate Campus GPS
                  </button>
                </div>
                {simGpsTested && (
                  <p
                    data-testid="tour-gps-sim-result"
                    className="mt-2.5 rounded-lg border border-emerald-200 bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-[#15803D]"
                  >
                    Simulated Fix: 18 m Inside {schoolName} · Ready for Live Selfie!
                  </p>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div
                data-testid="tour-zero-storage-banner"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-[#92400E]"
              >
                PRACTICE SANDBOX ONLY — This test selfie stays strictly on screen in temporary memory and is NEVER uploaded or stored in the database.
              </div>
              <h3
                id="product-tour-title"
                className="text-base font-bold text-[#0B2545]"
              >
                Practice Live Selfie &amp; Watermark Capture
              </h3>

              {practicePhotoDataUrl ? (
                <div className="space-y-2.5">
                  <img
                    src={practicePhotoDataUrl}
                    alt="Practice sandbox selfie preview"
                    data-testid="tour-practice-preview-img"
                    className="aspect-[4/3] w-full rounded-xl border border-emerald-300 bg-slate-900 object-contain"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge variant="success">
                      Practice Preview OK (Not Stored)
                    </StatusBadge>
                    <button
                      type="button"
                      data-testid="tour-retake-selfie-btn"
                      onClick={() => setPracticePhotoDataUrl(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Clear Practice Photo
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                    />
                    {!cameraActive && (
                      <div className="space-y-2 p-4 text-center">
                        <Camera className="mx-auto h-9 w-9 text-[#0B2545]" />
                        <p className="text-xs font-medium text-slate-600">
                          Try opening your live front camera or capturing a safe practice frame below.
                        </p>
                      </div>
                    )}
                  </div>
                  {cameraError && (
                    <p className="text-[11px] text-amber-800">{cameraError}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="tour-open-camera-btn"
                      onClick={() => void startPracticeCamera()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {cameraActive ? 'Restart Camera' : 'Try Live Camera'}
                    </button>
                    <button
                      type="button"
                      data-testid="tour-flip-camera-btn"
                      onClick={() => {
                        const next =
                          facingMode === 'user' ? 'environment' : 'user';
                        setFacingMode(next);
                        if (cameraActive) {
                          void startPracticeCamera(next);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
                    >
                      <SwitchCamera className="h-3.5 w-3.5" />
                      Flip Camera ({facingMode === 'user' ? 'Front' : 'Back'})
                    </button>
                    <button
                      type="button"
                      data-testid="tour-capture-sandbox-btn"
                      onClick={handlePracticeCapture}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0B2545] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#133560]"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Practice Capture Test Selfie
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <h3
                id="product-tour-title"
                className="text-base font-bold text-[#0B2545]"
              >
                Step 4: Offline Vault, Leaves &amp; Streak Protection
              </h3>
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                  <div>
                    <p className="font-bold text-[#0B2545]">
                      No-Internet Android Vault
                    </p>
                    <p className="text-[11px]">
                      In the Android app, both Check-In and Check-Out seal cryptographically offline with GPS satellites and auto-sync when signal returns.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
                  <div>
                    <p className="font-bold text-[#0B2545]">
                      In-App Leave &amp; DOC Requests
                    </p>
                    <p className="text-[11px]">
                      Apply Leave anytime for Casual / Sick / Official Scout Duty — approved leave preserves your active streak cleanly without red Absent tiles.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Pagination & Controls */}
        <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3">
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4].map((dot) => (
              <span
                key={dot}
                className={`h-2 w-2 rounded-full ${
                  dot === step ? 'bg-[#0B2545]' : 'bg-slate-300'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
            )}
            {step < 4 ? (
              <button
                type="button"
                data-testid="tour-next-btn"
                onClick={() => setStep((s) => Math.min(4, s + 1))}
                className="rounded-lg bg-[#0B2545] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#133560]"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                data-testid="tour-finish-btn"
                onClick={() => cleanupPracticeAndClose(onComplete)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#166534]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Finish Tour
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

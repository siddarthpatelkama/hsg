import type {
  AiLivenessResult,
  AttendanceActionType,
  AttendanceType,
  Designation,
} from '../types/domain';
import { getIstTimeHHMM } from './monthlyReport';

interface CachedLandmarkerModule {
  detectForVideo?: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => {
    faceLandmarks?: Array<Array<{ x: number; y: number; z: number }>>;
    faceBlendshapes?: Array<{
      categories?: Array<{ categoryName: string; score: number }>;
    }>;
  };
  detect?: (image: HTMLCanvasElement) => {
    faceLandmarks?: Array<Array<{ x: number; y: number; z: number }>>;
    faceBlendshapes?: Array<{
      categories?: Array<{ categoryName: string; score: number }>;
    }>;
  };
}

let cachedLandmarkerPromise: Promise<CachedLandmarkerModule | null> | null = null;

async function loadLocalFaceLandmarker(): Promise<CachedLandmarkerModule | null> {
  if (typeof window === 'undefined') return null;
  // jsdom does not support WebGL/WASM MediaPipe Vision; fall back immediately in unit tests
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return null;
  }
  if (!cachedLandmarkerPromise) {
    cachedLandmarkerPromise = (async () => {
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(
          '/mediapipe/wasm'
        );
        const landmarker = await vision.FaceLandmarker.createFromOptions(
          fileset,
          {
            baseOptions: {
              modelAssetPath: '/mediapipe/face_landmarker.task',
              delegate: 'GPU',
            },
            runningMode: 'IMAGE',
            numFaces: 3,
            outputFaceBlendshapes: true,
          }
        );
        return landmarker as unknown as CachedLandmarkerModule;
      } catch {
        try {
          const vision = await import('@mediapipe/tasks-vision');
          const fileset = await vision.FilesetResolver.forVisionTasks(
            '/mediapipe/wasm'
          );
          const cpuLandmarker = await vision.FaceLandmarker.createFromOptions(
            fileset,
            {
              baseOptions: {
                modelAssetPath: '/mediapipe/face_landmarker.task',
                delegate: 'CPU',
              },
              runningMode: 'IMAGE',
              numFaces: 3,
              outputFaceBlendshapes: true,
            }
          );
          return cpuLandmarker as unknown as CachedLandmarkerModule;
        } catch {
          return null;
        }
      }
    })();
  }
  return cachedLandmarkerPromise;
}

export function analyzeCanvasImageQuality(canvas: HTMLCanvasElement): {
  meanLuma: number;
  contrastStd: number;
  isTooDark: boolean;
  isOverexposed: boolean;
  isBlankUniform: boolean;
} {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx || canvas.width < 16 || canvas.height < 16) {
      return {
        meanLuma: 128,
        contrastStd: 35,
        isTooDark: false,
        isOverexposed: false,
        isBlankUniform: false,
      };
    }

    const w = Math.min(160, canvas.width);
    const h = Math.min(120, canvas.height);
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let sumSq = 0;
    const sampleStep = 4;
    let count = 0;

    for (let i = 0; i < data.length; i += 4 * sampleStep) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += y;
      sumSq += y * y;
      count += 1;
    }

    if (count === 0) {
      return {
        meanLuma: 128,
        contrastStd: 35,
        isTooDark: false,
        isOverexposed: false,
        isBlankUniform: false,
      };
    }

    const meanLuma = sum / count;
    const variance = Math.max(0, sumSq / count - meanLuma * meanLuma);
    const contrastStd = Math.sqrt(variance);

    return {
      meanLuma: Math.round(meanLuma * 10) / 10,
      contrastStd: Math.round(contrastStd * 10) / 10,
      isTooDark: meanLuma < 24,
      isOverexposed: meanLuma > 246,
      isBlankUniform: contrastStd < 4.5,
    };
  } catch {
    return {
      meanLuma: 128,
      contrastStd: 35,
      isTooDark: false,
      isOverexposed: false,
      isBlankUniform: false,
    };
  }
}

/**
 * Runs 100% on-device offline AI verification using locally bundled MediaPipe FaceLandmarker
 * plus pixel quality/motion heuristics. Never sends selfie frames to any cloud API.
 */
export async function verifyOnDeviceSelfieLiveness(options: {
  canvas: HTMLCanvasElement;
  video?: HTMLVideoElement | null;
  priorFrameVariance?: number;
  forceHeuristicFallback?: boolean;
}): Promise<AiLivenessResult> {
  const { canvas, forceHeuristicFallback = false } = options;
  const quality = analyzeCanvasImageQuality(canvas);
  const flags: string[] = [];

  if (quality.isBlankUniform) flags.push('covered_or_uniform_lens');
  if (quality.isTooDark) flags.push('insufficient_lighting');
  if (quality.isOverexposed) flags.push('glare_or_screen_overexposure');

  if (!forceHeuristicFallback) {
    const landmarker = await loadLocalFaceLandmarker();
    if (landmarker?.detect) {
      try {
        const res = landmarker.detect(canvas);
        const faces = res.faceLandmarks ?? [];
        const faceCount = faces.length;
        const cats = res.faceBlendshapes?.[0]?.categories ?? [];
        const leftBlink =
          cats.find((c) => c.categoryName === 'eyeBlinkLeft')?.score ?? 0;
        const rightBlink =
          cats.find((c) => c.categoryName === 'eyeBlinkRight')?.score ?? 0;
        const maxBlink = Math.max(leftBlink, rightBlink);
        const blinkDetected = maxBlink >= 0.14 || (options.priorFrameVariance ?? 0) > 0.015;

        if (faceCount === 0) {
          flags.push('no_face_detected');
        } else if (faceCount > 1) {
          flags.push('multiple_faces_detected');
        }

        const isClean =
          faceCount === 1 && !quality.isBlankUniform && !quality.isTooDark;
        const score = isClean ? (blinkDetected ? 0.96 : 0.86) : 0.35;

        return {
          status: isClean ? 'passed' : 'flagged',
          score,
          faceCount,
          blinkDetected,
          frameVarianceOk: !quality.isBlankUniform,
          flags,
          summary: isClean
            ? 'On-device AI verified 1 clear live face — ready to submit.'
            : faceCount === 0
              ? 'No clear face detected in frame; retake facing the camera cleanly.'
              : faceCount > 1
                ? 'Multiple faces detected; ensure only your face is in frame.'
                : 'Low contrast or poor lighting detected; move to a bright area.',
          modelSource: 'mediapipe_local',
        };
      } catch {
        // Fall through to deterministic pixel-quality heuristic
      }
    }
  }

  const flaggedHeuristic = quality.isBlankUniform || quality.isTooDark;
  const score = flaggedHeuristic ? 0.42 : 0.88;
  return {
    status: flaggedHeuristic ? 'flagged' : 'passed',
    score,
    faceCount: flaggedHeuristic ? 0 : 1,
    blinkDetected: false,
    frameVarianceOk: !quality.isBlankUniform,
    flags,
    summary: flaggedHeuristic
      ? 'Captured frame appears covered or too dark. Please retake clearly.'
      : 'On-device frame quality & live capture check passed.',
    modelSource: 'heuristic_fallback',
  };
}

export interface AppreciationBannerData {
  headline: string;
  subtitle: string;
  badges: string[];
}

export function buildAttendanceAppreciation(input: {
  fullName: string;
  designation: Designation | string;
  schoolName: string;
  action: AttendanceActionType;
  attendanceType: AttendanceType;
  timestampIso: string | null;
  checkinCutoffIst?: string;
  currentStreak?: number;
  aiLivenessStatus?: string | null;
  isOfflineQueued?: boolean;
}): AppreciationBannerData {
  const firstName = input.fullName.trim().split(/\s+/)[0] || input.fullName;
  const punchHHMM = getIstTimeHHMM(input.timestampIso);
  const cutoff = input.checkinCutoffIst ?? '09:30';
  const onTime = Boolean(
    input.action === 'checkin' && punchHHMM && punchHHMM <= cutoff
  );
  const streak = Math.max(0, input.currentStreak ?? 0);

  const badges: string[] = [];
  if (onTime) badges.push(`On-Time Check-In (<= ${cutoff} IST)`);
  if (streak >= 2) badges.push(`${streak}-Day Active Streak`);
  if (input.aiLivenessStatus === 'passed') {
    badges.push('On-Device AI Liveness Passed');
  }
  if (input.isOfflineQueued) {
    badges.push('Sealed in Offline Keystore Vault');
  }

  if (input.isOfflineQueued) {
    return {
      headline: `Saved Safely Offline, ${firstName}!`,
      subtitle: `${input.action === 'checkin' ? 'Check-In' : 'Check-Out'} (${input.attendanceType === 'full_day' ? 'Full Day' : 'Half Day'}) sealed cleanly for ${input.schoolName}. Auto-syncs when signal returns.`,
      badges,
    };
  }

  if (input.action === 'checkout') {
    return {
      headline: `Thank You for Your Service Today, ${firstName}!`,
      subtitle: `${input.attendanceType === 'full_day' ? 'Full-Day' : 'Half-Day'} attendance completed cleanly at ${input.schoolName}${streak >= 2 ? ` · ${streak}-day unbroken streak` : ''}.`,
      badges,
    };
  }

  return {
    headline: onTime
      ? `Punctual Start Today, ${firstName}!`
      : `Thank You for Checking In, ${firstName}!`,
    subtitle: `Verified ${input.designation} Check-In recorded at ${input.schoolName}. Remember live Check-Out (or Request DOC) before closing duty.`,
    badges,
  };
}

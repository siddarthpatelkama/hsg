import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  GpsSample,
  VerifiedGpsResult,
} from '../types/domain';
import { computeHaversineMeters } from './geofence';

export interface MockLocationCheckPlugin {
  checkCurrentLocation(): Promise<{
    lat: number;
    lng: number;
    accuracy: number;
    isMock: boolean;
    mockSourcePackages: string[];
    provider: string;
  }>;
}

export const MockLocationCheck =
  registerPlugin<MockLocationCheckPlugin>('MockLocationCheck');

export function detectImpossibleTravel(
  prev: { lat: number; lng: number; timestampMs: number },
  curr: { lat: number; lng: number; timestampMs: number }
): {
  isImpossible: boolean;
  distanceMeters: number;
  speedKmh: number;
  elapsedSeconds: number;
} {
  const distanceMeters = computeHaversineMeters(
    prev.lat,
    prev.lng,
    curr.lat,
    curr.lng
  );
  const elapsedSeconds = (curr.timestampMs - prev.timestampMs) / 1000;

  let speedKmh: number;
  if (elapsedSeconds <= 0) {
    speedKmh = distanceMeters > 0 ? Infinity : 0;
  } else {
    speedKmh = distanceMeters / 1000 / (elapsedSeconds / 3600);
  }

  const isImpossible = distanceMeters > 1000 && speedKmh > 120;

  return {
    isImpossible,
    distanceMeters,
    speedKmh,
    elapsedSeconds,
  };
}

export function analyzeGpsSamples(
  samples: GpsSample[],
  previousAnchor?: { lat: number; lng: number; timestampMs: number } | null,
  maxAccuracyMeters = 150
): VerifiedGpsResult {
  const acquiredAtIso = new Date().toISOString();

  if (!samples || samples.length === 0) {
    return {
      status: 'error',
      lat: null,
      lng: null,
      accuracy: null,
      samples: [],
      isMock: false,
      flags: [],
      reason: 'Unable to acquire device GPS samples.',
      provider: 'unknown',
      mockSourcePackages: [],
      acquiredAtIso,
    };
  }

  const ordered = [...samples].sort((a, b) => a.timestampMs - b.timestampMs);
  const latestSample = ordered[ordered.length - 1];
  const nonMockSamples = ordered.filter((s) => !s.isMock);
  const bestSample =
    nonMockSamples.length > 0
      ? nonMockSamples.reduce(
          (best, s) => (s.accuracy <= best.accuracy ? s : best),
          nonMockSamples[0]
        )
      : latestSample;

  const mockPackagesSet = new Set<string>();
  for (const s of ordered) {
    if (Array.isArray(s.mockSourcePackages)) {
      for (const pkg of s.mockSourcePackages) {
        if (pkg) mockPackagesSet.add(pkg);
      }
    }
  }

  const flags: string[] = [];
  let isMock = false;

  // 1. Native or explicit mock flag
  if (ordered.some((s) => s.isMock === true)) {
    isMock = true;
    flags.push('native_mock_flag');
  }

  // 2. Impossible teleport jump within the sampling window
  for (let i = 1; i < ordered.length; i += 1) {
    const dt = ordered[i].timestampMs - ordered[i - 1].timestampMs;
    const dist = computeHaversineMeters(
      ordered[i - 1].lat,
      ordered[i - 1].lng,
      ordered[i].lat,
      ordered[i].lng
    );
    if (dt >= 0 && dt <= 2000 && dist > 100) {
      isMock = true;
      if (!flags.includes('impossible_teleport_in_window')) {
        flags.push('impossible_teleport_in_window');
      }
    }
  }

  // 3. Static zero-jitter synthetic fix across 3+ readings with ultra-low accuracy
  if (ordered.length >= 3) {
    let allZeroDistance = true;
    for (let i = 0; i < ordered.length && allZeroDistance; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        if (
          computeHaversineMeters(
            ordered[i].lat,
            ordered[i].lng,
            ordered[j].lat,
            ordered[j].lng
          ) !== 0
        ) {
          allZeroDistance = false;
          break;
        }
      }
    }
    const minAccuracy = Math.min(...ordered.map((s) => s.accuracy));
    if (allZeroDistance && minAccuracy <= 1.5) {
      isMock = true;
      flags.push('static_zero_jitter_synthetic');
    }
  }

  // 4. Impossible travel vs previous anchor
  let hasImpossibleTravel = false;
  if (previousAnchor) {
    const travel = detectImpossibleTravel(previousAnchor, latestSample);
    if (travel.isImpossible) {
      hasImpossibleTravel = true;
      flags.push('impossible_travel');
    }
  }

  // 5. Coarse GPS accuracy (configurable threshold, default 150 m)
  const accuracyLimit =
    Number.isFinite(maxAccuracyMeters) && maxAccuracyMeters >= 30
      ? Math.round(maxAccuracyMeters)
      : 150;
  const isLowAccuracy = bestSample.accuracy > accuracyLimit;
  if (isLowAccuracy) {
    flags.push(
      accuracyLimit === 150
        ? 'coarse_accuracy_over_150m'
        : `coarse_accuracy_over_${accuracyLimit}m`
    );
  }

  let status: VerifiedGpsResult['status'] = 'ok';
  let reason: string | null = null;

  if (isMock) {
    status = 'mock_detected';
    reason =
      'Mock or fake GPS location detected. Disable mock location apps and use genuine device GPS.';
  } else if (hasImpossibleTravel) {
    status = 'suspicious_flagged';
    reason =
      'Impossible travel speed detected since previous GPS fix. Flagged for admin review.';
  } else if (isLowAccuracy) {
    status = 'low_accuracy';
    reason = `GPS accuracy is too coarse (${Math.round(bestSample.accuracy)} m > ${accuracyLimit} m). Move outdoors for a clear satellite fix.`;
  }

  return {
    status,
    lat: bestSample.lat,
    lng: bestSample.lng,
    accuracy: bestSample.accuracy,
    samples: ordered,
    isMock,
    flags,
    reason,
    provider: bestSample.provider ?? 'web_geolocation',
    mockSourcePackages: Array.from(mockPackagesSet),
    acquiredAtIso,
  };
}

export async function acquireVerifiedLocation(options?: {
  previousAnchor?: { lat: number; lng: number; timestampMs: number } | null;
  timeoutMs?: number;
  maxAccuracyMeters?: number;
  nativeSampleCount?: number;
  nativeSampleDelayMs?: number;
  nativeCheckFn?: MockLocationCheckPlugin['checkCurrentLocation'];
}): Promise<VerifiedGpsResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const checkLocation =
        options?.nativeCheckFn ?? (() => MockLocationCheck.checkCurrentLocation());
      const sampleCount = Math.max(
        1,
        Math.min(5, options?.nativeSampleCount ?? 3)
      );
      const sampleDelayMs = Math.max(0, options?.nativeSampleDelayMs ?? 200);
      const nativeSamples: GpsSample[] = [];

      for (let i = 0; i < sampleCount; i += 1) {
        if (i > 0 && sampleDelayMs > 0) {
          await new Promise<void>((resolve) =>
            setTimeout(resolve, sampleDelayMs)
          );
        }
        const nativeLoc = await checkLocation();
        const sample: GpsSample = {
          lat: nativeLoc.lat,
          lng: nativeLoc.lng,
          accuracy: nativeLoc.accuracy,
          timestampMs: Date.now(),
          isMock: Boolean(nativeLoc.isMock),
          provider: nativeLoc.provider || 'android_native',
          mockSourcePackages: Array.isArray(nativeLoc.mockSourcePackages)
            ? nativeLoc.mockSourcePackages
            : [],
        };
        nativeSamples.push(sample);
        if (sample.isMock) {
          break;
        }
      }

      return analyzeGpsSamples(
        nativeSamples,
        options?.previousAnchor,
        options?.maxAccuracyMeters
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to acquire native Android location.';
      return {
        status: 'error',
        lat: null,
        lng: null,
        accuracy: null,
        samples: [],
        isMock: false,
        flags: ['native_location_error'],
        reason: msg,
        provider: 'android_native',
        mockSourcePackages: [],
        acquiredAtIso: new Date().toISOString(),
      };
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      status: 'error',
      lat: null,
      lng: null,
      accuracy: null,
      samples: [],
      isMock: false,
      flags: ['geolocation_unsupported'],
      reason: 'Device geolocation API is unavailable in this browser.',
      provider: 'web_geolocation',
      mockSourcePackages: [],
      acquiredAtIso: new Date().toISOString(),
    };
  }

  const timeoutMs = options?.timeoutMs ?? 8000;

  const samples = await new Promise<GpsSample[]>((resolve) => {
    const collected: GpsSample[] = [];
    let settled = false;
    let watchId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const finish = (resultSamples: GpsSample[]) => {
      if (settled) return;
      settled = true;
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      resolve(resultSamples);
    };

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          collected.push({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestampMs: pos.timestamp || Date.now(),
            isMock: false,
            provider: 'web_geolocation',
          });
          if (collected.length >= 3) {
            finish(collected);
          }
        },
        () => {
          if (collected.length > 0) {
            finish(collected);
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: timeoutMs,
        }
      );
    } catch {
      finish(collected);
      return;
    }

    timerId = setTimeout(() => {
      if (collected.length >= 1) {
        finish(collected);
        return;
      }
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          collected.push({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestampMs: pos.timestamp || Date.now(),
            isMock: false,
            provider: 'web_geolocation',
          });
          finish(collected);
        },
        () => {
          finish([]);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: Math.min(4000, timeoutMs),
        }
      );
    }, timeoutMs);
  });

  if (samples.length === 0) {
    return {
      status: 'error',
      lat: null,
      lng: null,
      accuracy: null,
      samples: [],
      isMock: false,
      flags: ['gps_permission_or_timeout'],
      reason:
        'Unable to obtain GPS fix. Ensure location permission is granted and GPS is enabled.',
      provider: 'web_geolocation',
      mockSourcePackages: [],
      acquiredAtIso: new Date().toISOString(),
    };
  }

  return analyzeGpsSamples(
    samples,
    options?.previousAnchor,
    options?.maxAccuracyMeters
  );
}

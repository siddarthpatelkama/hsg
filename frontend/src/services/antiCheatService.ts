import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  DevSimulatedGpsOverride,
  GpsSample,
  TelemetryEvent,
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

const TOGGLE_BURST_EVENT_TYPES = new Set([
  'app_open',
  'app_close',
  'app_background',
  'app_resume',
  'camera_open',
  'camera_cancel',
]);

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

export function detectRapidToggleBurst(
  events: Array<
    Pick<TelemetryEvent, 'event_type' | 'server_timestamp' | 'client_timestamp'>
  >,
  windowMs = 180_000,
  threshold = 8
): { isBurst: boolean; count: number } {
  const timestamps = events
    .filter((ev) => TOGGLE_BURST_EVENT_TYPES.has(ev.event_type))
    .map((ev) => Date.parse(ev.server_timestamp || ev.client_timestamp))
    .filter((ts) => !Number.isNaN(ts))
    .sort((a, b) => a - b);

  if (timestamps.length === 0) {
    return { isBurst: false, count: 0 };
  }

  let left = 0;
  let maxCount = 0;

  for (let right = 0; right < timestamps.length; right += 1) {
    while (timestamps[right] - timestamps[left] > windowMs) {
      left += 1;
    }
    const windowCount = right - left + 1;
    if (windowCount > maxCount) {
      maxCount = windowCount;
    }
  }

  return {
    isBurst: maxCount > threshold,
    count: maxCount,
  };
}

export function analyzeGpsSamples(
  samples: GpsSample[],
  previousAnchor?: { lat: number; lng: number; timestampMs: number } | null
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

  // 5. Coarse GPS accuracy (> 150 m)
  const isLowAccuracy = bestSample.accuracy > 150;
  if (isLowAccuracy) {
    flags.push('coarse_accuracy_over_150m');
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
    reason = `GPS accuracy is too coarse (${Math.round(bestSample.accuracy)} m > 150 m). Move outdoors for a clear satellite fix.`;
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
  simulatedOverride?: DevSimulatedGpsOverride | null;
}): Promise<VerifiedGpsResult> {
  if (options?.simulatedOverride) {
    const ov = options.simulatedOverride;
    const sample: GpsSample = {
      lat: ov.lat,
      lng: ov.lng,
      accuracy: ov.accuracy,
      timestampMs: Date.now(),
      isMock: ov.isMock,
      provider: 'dev_simulated',
      mockSourcePackages: ov.isMock ? ['dev.preview.mock'] : [],
    };
    return analyzeGpsSamples([sample], options.previousAnchor);
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const nativeLoc = await MockLocationCheck.checkCurrentLocation();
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
      return analyzeGpsSamples([sample], options?.previousAnchor);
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

  return analyzeGpsSamples(samples, options?.previousAnchor);
}

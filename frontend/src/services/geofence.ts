import type {
  GeofenceEvaluation,
  GeofenceMode,
  VerifiedGpsResult,
} from '../types/domain';

const EARTH_RADIUS_METERS = 6371000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function computeHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (lat1 === lat2 && lng1 === lng2) {
    return 0;
  }

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);

  const rawA =
    sinDLat * sinDLat +
    Math.cos(rLat1) * Math.cos(rLat2) * sinDLng * sinDLng;
  const a = Math.min(1, Math.max(0, rawA));
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(EARTH_RADIUS_METERS * c * 100) / 100;
}

export function evaluateGeofence(params: {
  distanceMeters: number | null;
  radiusMeters: number;
  geofenceMode: GeofenceMode;
  gps: VerifiedGpsResult | null;
  maxAccuracyMeters?: number;
}): GeofenceEvaluation {
  const {
    distanceMeters,
    radiusMeters,
    geofenceMode,
    gps,
    maxAccuracyMeters = 150,
  } = params;

  if (
    !gps ||
    gps.status === 'error' ||
    gps.lat === null ||
    gps.lng === null ||
    distanceMeters === null ||
    Number.isNaN(distanceMeters)
  ) {
    return {
      allowedToRenderSubmit: false,
      geofenceStatus: 'blocked',
      blockingReason:
        gps?.reason ??
        'Unable to acquire verified device GPS coordinates. Enable high-accuracy location.',
      requiresExceptionFlag: false,
    };
  }

  if (gps.isMock || gps.status === 'mock_detected') {
    return {
      allowedToRenderSubmit: false,
      geofenceStatus: 'blocked',
      blockingReason:
        'Mock or fake GPS location detected. Disable mock location apps and use genuine device GPS.',
      requiresExceptionFlag: false,
    };
  }

  if (gps.status === 'low_accuracy') {
    return {
      allowedToRenderSubmit: false,
      geofenceStatus: 'blocked',
      blockingReason:
        gps.reason ??
        `GPS accuracy is too coarse (> ${maxAccuracyMeters} m). Move outdoors for a clear satellite fix.`,
      requiresExceptionFlag: false,
    };
  }

  if (distanceMeters <= radiusMeters) {
    return {
      allowedToRenderSubmit: true,
      geofenceStatus: 'inside',
      blockingReason: null,
      requiresExceptionFlag: false,
    };
  }

  if (geofenceMode === 'strict') {
    return {
      allowedToRenderSubmit: false,
      geofenceStatus: 'blocked',
      blockingReason: `You are outside the ${radiusMeters} m school geofence (${Math.round(distanceMeters)} m away). Please move inside the school premises to unlock attendance.`,
      requiresExceptionFlag: false,
    };
  }

  return {
    allowedToRenderSubmit: true,
    geofenceStatus: 'outside_exception',
    blockingReason: null,
    requiresExceptionFlag: true,
  };
}

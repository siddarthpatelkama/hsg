import type {
  GeofenceMode,
  GeofenceVerifyRequest,
  GeofenceVerifyResponse,
  ServerTimeResponse,
} from './types.js';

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

export function getServerTimePayload(now = new Date()): ServerTimeResponse {
  const istDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const istTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  const istWeekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
  }).format(now);

  return {
    serverTimeIso: now.toISOString(),
    istDate,
    istTime,
    istWeekday,
    timezone: 'Asia/Kolkata',
    epochMs: now.getTime(),
  };
}

export function verifyGeofencePayload(
  req: GeofenceVerifyRequest
): GeofenceVerifyResponse {
  const radiusMeters =
    typeof req.radiusMeters === 'number' &&
    Number.isFinite(req.radiusMeters) &&
    req.radiusMeters >= 20
      ? req.radiusMeters
      : 200;

  const maxAccuracyMeters =
    typeof req.maxAccuracyMeters === 'number' &&
    Number.isFinite(req.maxAccuracyMeters) &&
    req.maxAccuracyMeters >= 30 &&
    req.maxAccuracyMeters <= 1000
      ? Math.round(req.maxAccuracyMeters)
      : 150;

  const geofenceMode: GeofenceMode =
    req.geofenceMode === 'exception_flagged' ? 'exception_flagged' : 'strict';

  const distanceMeters = computeHaversineMeters(
    req.lat,
    req.lng,
    req.schoolLat,
    req.schoolLng
  );

  if (req.isMockGps) {
    return {
      valid: false,
      allowedToSubmit: false,
      distanceMeters,
      radiusMeters,
      geofenceMode,
      geofenceStatus: 'blocked',
      blockingReason:
        'Mock or fake GPS location detected. Disable mock location apps and use genuine device GPS.',
      alertRequired: true,
      alertType: 'mock_gps_detected',
    };
  }

  if (
    typeof req.accuracy === 'number' &&
    Number.isFinite(req.accuracy) &&
    req.accuracy > maxAccuracyMeters
  ) {
    return {
      valid: false,
      allowedToSubmit: false,
      distanceMeters,
      radiusMeters,
      geofenceMode,
      geofenceStatus: 'blocked',
      blockingReason: `GPS accuracy is too coarse (${Math.round(req.accuracy)} m > ${maxAccuracyMeters} m). Move outdoors for a clear satellite fix.`,
      alertRequired: true,
      alertType: 'unusual_accuracy',
    };
  }

  if (distanceMeters <= radiusMeters) {
    return {
      valid: true,
      allowedToSubmit: true,
      distanceMeters,
      radiusMeters,
      geofenceMode,
      geofenceStatus: 'inside',
      blockingReason: null,
      alertRequired: false,
      alertType: null,
    };
  }

  if (geofenceMode === 'strict') {
    return {
      valid: false,
      allowedToSubmit: false,
      distanceMeters,
      radiusMeters,
      geofenceMode,
      geofenceStatus: 'blocked',
      blockingReason: `Outside ${radiusMeters} m strict school geofence (${Math.round(distanceMeters)} m away). Move inside the school premises to unlock attendance.`,
      alertRequired: true,
      alertType: 'security_override_attempt',
    };
  }

  return {
    valid: true,
    allowedToSubmit: true,
    distanceMeters,
    radiusMeters,
    geofenceMode,
    geofenceStatus: 'outside_exception',
    blockingReason: null,
    alertRequired: true,
    alertType: 'geofence_outside_exception',
  };
}

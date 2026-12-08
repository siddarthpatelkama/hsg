import { describe, expect, it } from 'vitest';
import type { VerifiedGpsResult } from '../../types/domain';
import { computeHaversineMeters, evaluateGeofence } from '../geofence';

const HQ_LAT = 17.4036;
const HQ_LNG = 78.5144;

function makeValidGps(overrides: Partial<VerifiedGpsResult> = {}): VerifiedGpsResult {
  return {
    status: 'ok',
    lat: HQ_LAT,
    lng: HQ_LNG,
    accuracy: 12,
    samples: [
      {
        lat: HQ_LAT,
        lng: HQ_LNG,
        accuracy: 12,
        timestampMs: 1_700_000_000_000,
      },
    ],
    isMock: false,
    flags: [],
    reason: null,
    provider: 'web_geolocation',
    mockSourcePackages: [],
    acquiredAtIso: '2025-03-01T04:30:00.000Z',
    ...overrides,
  };
}

describe('computeHaversineMeters', () => {
  it('returns 0 for identical coordinates', () => {
    expect(computeHaversineMeters(HQ_LAT, HQ_LNG, HQ_LAT, HQ_LNG)).toBe(0);
  });

  it('computes ~120 m for a nearby Hyderabad offset within 200 m', () => {
    // +0.00108 deg latitude is ~120.1 m north of HSG Telangana HQ
    const dist = computeHaversineMeters(HQ_LAT, HQ_LNG, 17.40468, HQ_LNG);
    expect(dist).toBeGreaterThan(115);
    expect(dist).toBeLessThan(125);
    expect(dist).toBeLessThanOrEqual(200);
  });

  it('computes ~350 m and ~1.5 km for offsets outside 200 m', () => {
    // +0.00315 deg latitude is ~350.3 m north
    const dist350 = computeHaversineMeters(HQ_LAT, HQ_LNG, 17.40675, HQ_LNG);
    expect(dist350).toBeGreaterThan(340);
    expect(dist350).toBeLessThan(360);

    // +0.0135 deg latitude is ~1501 m north (~1.5 km)
    const dist1500 = computeHaversineMeters(HQ_LAT, HQ_LNG, 17.4171, HQ_LNG);
    expect(dist1500).toBeGreaterThan(1480);
    expect(dist1500).toBeLessThan(1520);
  });
});

describe('evaluateGeofence', () => {
  it('blocks submission when GPS is missing or has error status', () => {
    const missing = evaluateGeofence({
      distanceMeters: null,
      radiusMeters: 200,
      geofenceMode: 'strict',
      gps: null,
    });
    expect(missing).toEqual({
      allowedToRenderSubmit: false,
      geofenceStatus: 'blocked',
      blockingReason:
        'Unable to acquire verified device GPS coordinates. Enable high-accuracy location.',
      requiresExceptionFlag: false,
    });

    const errored = evaluateGeofence({
      distanceMeters: 50,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
      gps: makeValidGps({
        status: 'error',
        lat: null,
        lng: null,
        reason: 'Location permission denied.',
      }),
    });
    expect(errored.allowedToRenderSubmit).toBe(false);
    expect(errored.geofenceStatus).toBe('blocked');
    expect(errored.blockingReason).toBe('Location permission denied.');
    expect(errored.requiresExceptionFlag).toBe(false);
  });

  it('blocks submission when mock GPS is detected', () => {
    const byFlag = evaluateGeofence({
      distanceMeters: 15,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
      gps: makeValidGps({ isMock: true, status: 'ok' }),
    });
    expect(byFlag.allowedToRenderSubmit).toBe(false);
    expect(byFlag.geofenceStatus).toBe('blocked');
    expect(byFlag.blockingReason).toMatch(/Mock or fake GPS/i);
    expect(byFlag.requiresExceptionFlag).toBe(false);

    const byStatus = evaluateGeofence({
      distanceMeters: 15,
      radiusMeters: 200,
      geofenceMode: 'strict',
      gps: makeValidGps({ isMock: false, status: 'mock_detected' }),
    });
    expect(byStatus.allowedToRenderSubmit).toBe(false);
    expect(byStatus.geofenceStatus).toBe('blocked');
  });

  it('blocks submission when GPS accuracy is low_accuracy', () => {
    const res = evaluateGeofence({
      distanceMeters: 40,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
      gps: makeValidGps({
        status: 'low_accuracy',
        accuracy: 220,
        reason: 'GPS accuracy is too coarse (220 m > 150 m).',
      }),
    });
    expect(res.allowedToRenderSubmit).toBe(false);
    expect(res.geofenceStatus).toBe('blocked');
    expect(res.blockingReason).toContain('220 m');
    expect(res.requiresExceptionFlag).toBe(false);
  });

  it('allows submission with inside status when distance is <= 200 m', () => {
    const inside = evaluateGeofence({
      distanceMeters: 120,
      radiusMeters: 200,
      geofenceMode: 'strict',
      gps: makeValidGps(),
    });
    expect(inside).toEqual({
      allowedToRenderSubmit: true,
      geofenceStatus: 'inside',
      blockingReason: null,
      requiresExceptionFlag: false,
    });

    const onBoundary = evaluateGeofence({
      distanceMeters: 200,
      radiusMeters: 200,
      geofenceMode: 'strict',
      gps: makeValidGps(),
    });
    expect(onBoundary.allowedToRenderSubmit).toBe(true);
    expect(onBoundary.geofenceStatus).toBe('inside');
  });

  it('blocks submission with blocking message when outside > 200 m in strict mode', () => {
    const res = evaluateGeofence({
      distanceMeters: 350.4,
      radiusMeters: 200,
      geofenceMode: 'strict',
      gps: makeValidGps(),
    });
    expect(res.allowedToRenderSubmit).toBe(false);
    expect(res.geofenceStatus).toBe('blocked');
    expect(res.requiresExceptionFlag).toBe(false);
    expect(res.blockingReason).toContain('200 m school geofence');
    expect(res.blockingReason).toContain('350 m away');
  });

  it('allows submission with outside_exception and requiresExceptionFlag when outside > 200 m in exception_flagged mode', () => {
    const res = evaluateGeofence({
      distanceMeters: 350,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
      gps: makeValidGps(),
    });
    expect(res).toEqual({
      allowedToRenderSubmit: true,
      geofenceStatus: 'outside_exception',
      blockingReason: null,
      requiresExceptionFlag: true,
    });
  });
});

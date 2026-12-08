import { describe, expect, it } from 'vitest';
import type { GpsSample, TelemetryEvent } from '../../types/domain';
import {
  analyzeGpsSamples,
  detectImpossibleTravel,
  detectRapidToggleBurst,
} from '../antiCheatService';

const BASE_LAT = 17.4036;
const BASE_LNG = 78.5144;
const BASE_TS = 1_740_000_000_000;

describe('analyzeGpsSamples', () => {
  it('returns error status when samples array is empty', () => {
    const res = analyzeGpsSamples([]);
    expect(res.status).toBe('error');
    expect(res.lat).toBeNull();
    expect(res.lng).toBeNull();
    expect(res.isMock).toBe(false);
  });

  it('flags native isMock: true as mock_detected', () => {
    const samples: GpsSample[] = [
      {
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 10,
        timestampMs: BASE_TS,
        isMock: true,
        provider: 'android_native',
        mockSourcePackages: ['com.lexa.fakegps'],
      },
    ];
    const res = analyzeGpsSamples(samples);
    expect(res.status).toBe('mock_detected');
    expect(res.isMock).toBe(true);
    expect(res.flags).toContain('native_mock_flag');
    expect(res.mockSourcePackages).toEqual(['com.lexa.fakegps']);
  });

  it('flags teleport jump > 100 m in <= 2 s as mock_detected', () => {
    const samples: GpsSample[] = [
      {
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 12,
        timestampMs: BASE_TS,
        isMock: false,
      },
      {
        // +0.00135 deg latitude ≈ 150 m in 1500 ms
        lat: BASE_LAT + 0.00135,
        lng: BASE_LNG,
        accuracy: 12,
        timestampMs: BASE_TS + 1500,
        isMock: false,
      },
    ];
    const res = analyzeGpsSamples(samples);
    expect(res.status).toBe('mock_detected');
    expect(res.isMock).toBe(true);
    expect(res.flags).toContain('impossible_teleport_in_window');
  });

  it('flags 3 static zero-jitter readings with accuracy <= 1.5 as mock_detected', () => {
    const samples: GpsSample[] = [
      { lat: BASE_LAT, lng: BASE_LNG, accuracy: 1.0, timestampMs: BASE_TS },
      {
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 1.2,
        timestampMs: BASE_TS + 2500,
      },
      {
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 1.5,
        timestampMs: BASE_TS + 5000,
      },
    ];
    const res = analyzeGpsSamples(samples);
    expect(res.status).toBe('mock_detected');
    expect(res.isMock).toBe(true);
    expect(res.flags).toContain('static_zero_jitter_synthetic');
  });

  it('returns ok for realistic slight GPS drift', () => {
    const samples: GpsSample[] = [
      {
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 16,
        timestampMs: BASE_TS,
      },
      {
        lat: BASE_LAT + 0.00002,
        lng: BASE_LNG + 0.00001,
        accuracy: 12,
        timestampMs: BASE_TS + 2500,
      },
      {
        lat: BASE_LAT + 0.00001,
        lng: BASE_LNG - 0.00001,
        accuracy: 10,
        timestampMs: BASE_TS + 5000,
      },
    ];
    const res = analyzeGpsSamples(samples);
    expect(res.status).toBe('ok');
    expect(res.isMock).toBe(false);
    expect(res.flags).toEqual([]);
    expect(res.accuracy).toBe(10);
  });

  it('returns low_accuracy when best sample accuracy > 150 m', () => {
    const samples: GpsSample[] = [
      {
        lat: BASE_LAT,
        lng: BASE_LNG,
        accuracy: 185,
        timestampMs: BASE_TS,
      },
    ];
    const res = analyzeGpsSamples(samples);
    expect(res.status).toBe('low_accuracy');
    expect(res.isMock).toBe(false);
    expect(res.flags).toContain('coarse_accuracy_over_150m');
  });

  it('flags impossible travel vs previousAnchor (> 1 km and > 120 km/h) as suspicious_flagged', () => {
    const previousAnchor = {
      lat: BASE_LAT,
      lng: BASE_LNG,
      timestampMs: BASE_TS - 30_000, // 30 seconds earlier
    };
    const samples: GpsSample[] = [
      {
        // +0.025 deg latitude ≈ 2.78 km in 30 s (> 330 km/h)
        lat: BASE_LAT + 0.025,
        lng: BASE_LNG,
        accuracy: 14,
        timestampMs: BASE_TS,
      },
    ];
    const res = analyzeGpsSamples(samples, previousAnchor);
    expect(res.status).toBe('suspicious_flagged');
    expect(res.isMock).toBe(false);
    expect(res.flags).toContain('impossible_travel');
  });
});

describe('detectImpossibleTravel', () => {
  it('allows normal travel speed', () => {
    // ~1.5 km in 10 minutes = ~9 km/h
    const result = detectImpossibleTravel(
      { lat: BASE_LAT, lng: BASE_LNG, timestampMs: BASE_TS },
      { lat: BASE_LAT + 0.0135, lng: BASE_LNG, timestampMs: BASE_TS + 600_000 }
    );
    expect(result.isImpossible).toBe(false);
    expect(result.distanceMeters).toBeGreaterThan(1400);
    expect(result.speedKmh).toBeLessThan(20);
  });

  it('flags travel > 120 km/h when distance > 1 km', () => {
    // ~5 km in 60 seconds = ~300 km/h
    const result = detectImpossibleTravel(
      { lat: BASE_LAT, lng: BASE_LNG, timestampMs: BASE_TS },
      { lat: BASE_LAT + 0.045, lng: BASE_LNG, timestampMs: BASE_TS + 60_000 }
    );
    expect(result.distanceMeters).toBeGreaterThan(1000);
    expect(result.speedKmh).toBeGreaterThan(120);
    expect(result.isImpossible).toBe(true);
  });

  it('does not flag short hops <= 1 km even if computed speed exceeds 120 km/h', () => {
    // ~500 m in 5 seconds = ~360 km/h, but distance <= 1000 m
    const result = detectImpossibleTravel(
      { lat: BASE_LAT, lng: BASE_LNG, timestampMs: BASE_TS },
      { lat: BASE_LAT + 0.0045, lng: BASE_LNG, timestampMs: BASE_TS + 5_000 }
    );
    expect(result.distanceMeters).toBeLessThanOrEqual(1000);
    expect(result.speedKmh).toBeGreaterThan(120);
    expect(result.isImpossible).toBe(false);
  });
});

describe('detectRapidToggleBurst', () => {
  function makeEvents(
    types: TelemetryEvent['event_type'][],
    stepMs = 10_000
  ): Array<Pick<TelemetryEvent, 'event_type' | 'server_timestamp' | 'client_timestamp'>> {
    return types.map((event_type, idx) => {
      const iso = new Date(BASE_TS + idx * stepMs).toISOString();
      return {
        event_type,
        server_timestamp: iso,
        client_timestamp: iso,
      };
    });
  }

  it('returns isBurst: false for <= 8 toggle events within 3 minutes', () => {
    const events = makeEvents([
      'app_open',
      'app_background',
      'app_resume',
      'camera_open',
      'camera_cancel',
      'camera_open',
      'camera_cancel',
      'app_close',
    ]);
    const res = detectRapidToggleBurst(events);
    expect(res.count).toBe(8);
    expect(res.isBurst).toBe(false);
  });

  it('returns isBurst: true for >= 9 open/close/camera_cancel events within 3 minutes', () => {
    const events = makeEvents([
      'app_open',
      'app_close',
      'app_open',
      'camera_open',
      'camera_cancel',
      'camera_open',
      'camera_cancel',
      'app_background',
      'app_resume',
    ]);
    const res = detectRapidToggleBurst(events);
    expect(res.count).toBe(9);
    expect(res.isBurst).toBe(true);
  });

  it('ignores non-toggle events and events spread beyond the 3-minute window', () => {
    const nonToggle = makeEvents(
      Array(12).fill('gps_acquire') as TelemetryEvent['event_type'][],
      5_000
    );
    expect(detectRapidToggleBurst(nonToggle)).toEqual({
      isBurst: false,
      count: 0,
    });

    // 9 toggle events spaced 30 s apart -> spans 240 s (4 min), max inside 180 s is 7
    const spreadOut = makeEvents(
      Array(9).fill('camera_cancel') as TelemetryEvent['event_type'][],
      30_000
    );
    const res = detectRapidToggleBurst(spreadOut);
    expect(res.count).toBe(7);
    expect(res.isBurst).toBe(false);
  });
});

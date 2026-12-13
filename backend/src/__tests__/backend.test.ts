import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  computeHaversineMeters,
  getServerTimePayload,
  verifyGeofencePayload,
} from '../geofenceValidator.js';
import { createAppServer } from '../server.js';
import {
  handleAlertNotifierWebhook,
  handleSheetsSyncWebhook,
} from '../webhookHandlers.js';

const HQ_LAT = 17.4036;
const HQ_LNG = 78.5144;

describe('geofenceValidator', () => {
  it('computeHaversineMeters handles identical and offset coordinates accurately', () => {
    expect(computeHaversineMeters(HQ_LAT, HQ_LNG, HQ_LAT, HQ_LNG)).toBe(0);

    const nearby = computeHaversineMeters(HQ_LAT, HQ_LNG, 17.40468, HQ_LNG);
    expect(nearby).toBeGreaterThan(115);
    expect(nearby).toBeLessThan(125);

    const far = computeHaversineMeters(HQ_LAT, HQ_LNG, 17.4171, HQ_LNG);
    expect(far).toBeGreaterThan(1480);
    expect(far).toBeLessThan(1520);
  });

  it('getServerTimePayload returns authoritative IST fields', () => {
    // 2025-03-01T19:00:00.000Z is 2025-03-02 00:30:00 IST (Sunday)
    const sampleDate = new Date('2025-03-01T19:00:00.000Z');
    const payload = getServerTimePayload(sampleDate);
    expect(payload.timezone).toBe('Asia/Kolkata');
    expect(payload.istDate).toBe('2025-03-02');
    expect(payload.istTime).toBe('00:30:00');
    expect(payload.istWeekday).toBe('Sunday');
    expect(payload.serverTimeIso).toBe('2025-03-01T19:00:00.000Z');
    expect(payload.epochMs).toBe(sampleDate.getTime());
  });

  it('verifyGeofencePayload handles inside 200 m, strict block, exception_flagged, mock GPS, and coarse accuracy', () => {
    const inside = verifyGeofencePayload({
      lat: 17.40468,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
    });
    expect(inside.valid).toBe(true);
    expect(inside.allowedToSubmit).toBe(true);
    expect(inside.geofenceStatus).toBe('inside');
    expect(inside.alertRequired).toBe(false);

    const strictBlocked = verifyGeofencePayload({
      lat: 17.40675,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
    });
    expect(strictBlocked.valid).toBe(false);
    expect(strictBlocked.allowedToSubmit).toBe(false);
    expect(strictBlocked.geofenceStatus).toBe('blocked');
    expect(strictBlocked.alertRequired).toBe(true);
    expect(strictBlocked.alertType).toBe('security_override_attempt');

    const exceptionAllowed = verifyGeofencePayload({
      lat: 17.40675,
      lng: HQ_LNG,
      accuracy: 15,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
    });
    expect(exceptionAllowed.valid).toBe(true);
    expect(exceptionAllowed.allowedToSubmit).toBe(true);
    expect(exceptionAllowed.geofenceStatus).toBe('outside_exception');
    expect(exceptionAllowed.alertRequired).toBe(true);
    expect(exceptionAllowed.alertType).toBe('geofence_outside_exception');

    const mockBlocked = verifyGeofencePayload({
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 5,
      isMockGps: true,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      geofenceMode: 'exception_flagged',
    });
    expect(mockBlocked.valid).toBe(false);
    expect(mockBlocked.allowedToSubmit).toBe(false);
    expect(mockBlocked.geofenceStatus).toBe('blocked');
    expect(mockBlocked.alertType).toBe('mock_gps_detected');

    const coarseBlocked = verifyGeofencePayload({
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 180,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      geofenceMode: 'exception_flagged',
    });
    expect(coarseBlocked.valid).toBe(false);
    expect(coarseBlocked.allowedToSubmit).toBe(false);
    expect(coarseBlocked.geofenceStatus).toBe('blocked');
    expect(coarseBlocked.alertType).toBe('unusual_accuracy');
  });
});

describe('webhookHandlers', () => {
  it('handleSheetsSyncWebhook skips cleanly when unconfigured and handles mocked fetch success/error', async () => {
    const skipped = await handleSheetsSyncWebhook(
      { rows: [{ id: '1' }] },
      ''
    );
    expect(skipped).toEqual({
      ok: false,
      skipped: true,
      reason: 'GOOGLE_SHEETS_WEBHOOK_URL is not configured.',
      count: 1,
    });

    const fetchOk = vi.fn(async () => new Response('ok', { status: 200 }));
    const success = await handleSheetsSyncWebhook(
      { fromDate: '2025-03-01', toDate: '2025-03-02', rows: [{ id: '1' }, { id: '2' }] },
      'https://sheets.example.test/webhook',
      fetchOk as unknown as typeof fetch
    );
    expect(success).toEqual({
      ok: true,
      statusCode: 200,
      deliveries: ['google_sheets'],
      count: 2,
    });
    expect(fetchOk).toHaveBeenCalledTimes(1);

    const fetchErr = vi.fn(async () => new Response('Upstream error', { status: 502 }));
    const failed = await handleSheetsSyncWebhook(
      { records: [{ id: '3' }] },
      'https://sheets.example.test/webhook',
      fetchErr as unknown as typeof fetch
    );
    expect(failed.ok).toBe(false);
    expect(failed.statusCode).toBe(502);
    expect(failed.reason).toBe('Upstream error');
  });

  it('handleAlertNotifierWebhook handles unconfigured skip, severity filter, and SMTP mail server + Gmail webhook delivery', async () => {
    const skippedUnconfigured = await handleAlertNotifierWebhook(
      {
        record: {
          alert_type: 'mock_gps_detected',
          severity: 'critical',
          email: 'staff@hsgtelangana.in',
        },
      },
      {
        smtpHost: '',
        smtpUser: '',
        smtpPass: '',
        gmailAlertWebhookUrl: '',
        adminAlertEmail: '',
      }
    );
    expect(skippedUnconfigured.ok).toBe(false);
    expect(skippedUnconfigured.skipped).toBe(true);

    const skippedLowSeverity = await handleAlertNotifierWebhook(
      {
        record: {
          alert_type: 'unusual_accuracy',
          severity: 'low',
        },
      },
      {
        smtpUser: 'alerts@gmail.com',
        smtpPass: 'app-password-16ch',
        adminAlertEmail: 'admin@hsgtelangana.in',
      }
    );
    expect(skippedLowSeverity.ok).toBe(true);
    expect(skippedLowSeverity.skipped).toBe(true);

    const smtpSenderOk = vi.fn(async () => undefined);
    const fetchSuccess = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    const delivered = await handleAlertNotifierWebhook(
      {
        record: {
          alert_type: 'mock_gps_detected',
          severity: 'critical',
          title: 'Fake GPS Detected',
          description: 'Mock location app active',
          email: 'staff@hsgtelangana.in',
          distance_meters: 245.6,
        },
      },
      {
        smtpUser: 'sender@gmail.com',
        smtpPass: 'abcdefghijklmnop',
        adminAlertEmail: 'admin@hsgtelangana.in',
        gmailAlertWebhookUrl: 'https://script.google.com/macros/s/test/exec',
      },
      fetchSuccess as unknown as typeof fetch,
      smtpSenderOk
    );
    expect(delivered).toEqual({
      ok: true,
      deliveries: ['smtp', 'gmail_webhook'],
    });
    expect(smtpSenderOk).toHaveBeenCalledTimes(1);
    expect(smtpSenderOk).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        user: 'sender@gmail.com',
        to: 'admin@hsgtelangana.in',
      })
    );
    expect(fetchSuccess).toHaveBeenCalledTimes(1);

    const smtpSenderFail = vi.fn(async () => {
      throw new Error('535 5.7.8 Username and Password not accepted');
    });
    const smtpError = await handleAlertNotifierWebhook(
      { test: true },
      {
        smtpHost: 'mail.hsgtelangana.in',
        smtpPort: 587,
        smtpSecure: false,
        smtpUser: 'alerts@hsgtelangana.in',
        smtpPass: 'bad_pass',
        adminAlertEmail: 'admin@hsgtelangana.in',
      },
      fetchSuccess as unknown as typeof fetch,
      smtpSenderFail
    );
    expect(smtpError.ok).toBe(false);
    expect(smtpError.statusCode).toBe(502);
    expect(smtpError.reason).toMatch(/535 5\.7\.8/);
  });
});

describe('createAppServer HTTP endpoints', () => {
  let baseUrl = '';
  let server: ReturnType<typeof createAppServer>;

  beforeAll(async () => {
    server = createAppServer({ webhookSecret: 'super-secret-token' });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  it('serves GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('hsg-telangana-backend');
    expect(typeof body.istDate).toBe('string');
  });

  it('serves GET /api/server-time', async () => {
    const res = await fetch(`${baseUrl}/api/server-time`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.timezone).toBe('Asia/Kolkata');
    expect(String(body.istDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('serves POST /api/verify-geofence and validates payloads', async () => {
    const badRes = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 'invalid' }),
    });
    expect(badRes.status).toBe(400);

    const okRes = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: 17.40468,
        lng: HQ_LNG,
        accuracy: 12,
        isMockGps: false,
        schoolLat: HQ_LAT,
        schoolLng: HQ_LNG,
        radiusMeters: 200,
        geofenceMode: 'strict',
      }),
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as Record<string, unknown>;
    expect(body.valid).toBe(true);
    expect(body.geofenceStatus).toBe('inside');
  });

  it('enforces x-webhook-secret 401 on POST /api/webhooks/sheets-sync and relays when authorized', async () => {
    const unauth = await fetch(`${baseUrl}/api/webhooks/sheets-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: [] }),
    });
    expect(unauth.status).toBe(401);

    const wrongSecret = await fetch(`${baseUrl}/api/webhooks/sheets-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': 'wrong-secret',
      },
      body: JSON.stringify({ rows: [] }),
    });
    expect(wrongSecret.status).toBe(401);

    const prevEnv = process.env.GOOGLE_SHEETS_WEBHOOK_URL;
    delete process.env.GOOGLE_SHEETS_WEBHOOK_URL;
    try {
      const authRes = await fetch(`${baseUrl}/api/webhooks/sheets-sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-secret': 'super-secret-token',
        },
        body: JSON.stringify({ rows: [{ id: 'row-1' }] }),
      });
      expect(authRes.status).toBe(200);
      const body = (await authRes.json()) as Record<string, unknown>;
      expect(body.skipped).toBe(true);
      expect(body.count).toBe(1);
    } finally {
      if (prevEnv !== undefined) {
        process.env.GOOGLE_SHEETS_WEBHOOK_URL = prevEnv;
      }
    }
  });

  it('returns 400 clean JSON error without stack traces on malformed JSON or missing coordinates', async () => {
    const malformed = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"lat": 17.40, bad json',
    });
    expect(malformed.status).toBe(400);
    const malformedText = await malformed.text();
    const malformedJson = JSON.parse(malformedText) as Record<string, unknown>;
    expect(typeof malformedJson.error).toBe('string');
    expect(malformedText).not.toMatch(/\bat\s+\w+\s+\(/);
    expect(malformedJson.stack).toBeUndefined();

    const missingCoords = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: HQ_LAT, lng: HQ_LNG }),
    });
    expect(missingCoords.status).toBe(400);
    const missingJson = (await missingCoords.json()) as Record<string, unknown>;
    expect(missingJson.error).toMatch(/Numeric lat, lng, schoolLat, and schoolLng/i);

    const nanCoords = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: null,
        lng: HQ_LNG,
        schoolLat: HQ_LAT,
        schoolLng: HQ_LNG,
      }),
    });
    expect(nanCoords.status).toBe(400);
  });

  it('returns 404 clean JSON error for unknown routes', async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ error: 'Not found' });
  });

  it('enforces x-webhook-secret 401 on POST /api/webhooks/alert-notifier and validates malformed JSON', async () => {
    const unauth = await fetch(`${baseUrl}/api/webhooks/alert-notifier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: true }),
    });
    expect(unauth.status).toBe(401);

    const badJson = await fetch(`${baseUrl}/api/webhooks/alert-notifier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': 'super-secret-token',
      },
      body: '{not-valid-json',
    });
    expect(badJson.status).toBe(400);
    const badBody = (await badJson.json()) as Record<string, unknown>;
    expect(badBody.ok).toBe(false);
    expect(typeof badBody.error).toBe('string');
  });

  it('evaluates strict vs exception_flagged vs mock GPS vs coarse accuracy via POST /api/verify-geofence', async () => {
    const postVerify = async (payload: Record<string, unknown>) => {
      const res = await fetch(`${baseUrl}/api/verify-geofence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as Record<string, unknown>;
    };

    const strictOut = await postVerify({
      lat: 17.40675,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
    });
    expect(strictOut.allowedToSubmit).toBe(false);
    expect(strictOut.geofenceStatus).toBe('blocked');
    expect(strictOut.alertType).toBe('security_override_attempt');

    const exceptionOut = await postVerify({
      lat: 17.40675,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
    });
    expect(exceptionOut.allowedToSubmit).toBe(true);
    expect(exceptionOut.geofenceStatus).toBe('outside_exception');
    expect(exceptionOut.alertType).toBe('geofence_outside_exception');

    const mockOut = await postVerify({
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 5,
      isMockGps: true,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'exception_flagged',
    });
    expect(mockOut.allowedToSubmit).toBe(false);
    expect(mockOut.geofenceStatus).toBe('blocked');
    expect(mockOut.alertType).toBe('mock_gps_detected');

    const coarseOut = await postVerify({
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 250,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
    });
    expect(coarseOut.allowedToSubmit).toBe(false);
    expect(coarseOut.geofenceStatus).toBe('blocked');
    expect(coarseOut.alertType).toBe('unusual_accuracy');
  });

  it('enforces 200 m boundary precision, OPTIONS CORS preflight, and 1 MiB body limit cleanly', async () => {
    const corsRes = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'OPTIONS',
    });
    expect(corsRes.status).toBe(204);
    expect(corsRes.headers.get('access-control-allow-methods')).toContain('POST');

    const exactInside = verifyGeofencePayload({
      lat: 17.40539,
      lng: HQ_LNG,
      accuracy: 150,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
    });
    expect(exactInside.distanceMeters).toBeLessThanOrEqual(200);
    expect(exactInside.allowedToSubmit).toBe(true);

    const slightlyOutside = verifyGeofencePayload({
      lat: 17.40541,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
    });
    expect(slightlyOutside.distanceMeters).toBeGreaterThan(200);
    expect(slightlyOutside.allowedToSubmit).toBe(false);

    const oversized = await fetch(`${baseUrl}/api/verify-geofence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(1_050_000) }),
    });
    expect(oversized.status).toBe(400);
    const oversizedJson = (await oversized.json()) as Record<string, unknown>;
    expect(String(oversizedJson.error)).toMatch(/1 MiB/i);

    const customAccAllowed = verifyGeofencePayload({
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 210,
      isMockGps: false,
      schoolLat: HQ_LAT,
      schoolLng: HQ_LNG,
      radiusMeters: 200,
      geofenceMode: 'strict',
      maxAccuracyMeters: 250,
    });
    expect(customAccAllowed.allowedToSubmit).toBe(true);
  });
});

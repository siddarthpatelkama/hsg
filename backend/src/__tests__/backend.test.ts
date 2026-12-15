import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  computeHaversineMeters,
  getServerTimePayload,
  verifyGeofencePayload,
} from '../geofenceValidator.js';
import { executeTelemetryRollupJob } from '../jobs/telemetryRollupJob.js';
import { createAppServer, startDailyTelemetryRollupScheduler } from '../server.js';
import { createSupabaseAdminClient } from '../supabaseAdminService.js';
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

describe('backend hardening: strict CORS, rate limiting, Admin JWT, rollup cron & monthly CSV', () => {
  it('enforces strict CORS allowlist, HTTP 429 rate limiting, and Admin JWT / Cron guards cleanly', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
        if (auth === 'Bearer valid-admin-jwt') {
          return new Response(
            JSON.stringify({ id: 'uid-admin', email: 'hindustanscoutsandguidestg@gmail.com' }),
            { status: 200 }
          );
        }
        if (auth === 'Bearer valid-staff-jwt') {
          return new Response(
            JSON.stringify({ id: 'uid-staff', email: 'staff@example.com' }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401 });
      }
      if (url.includes('/rest/v1/admin_emails')) {
        if (url.includes('hindustanscoutsandguidestg%40gmail.com')) {
          return new Response(
            JSON.stringify([{ email: 'hindustanscoutsandguidestg@gmail.com' }]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/rollup_and_prune_telemetry')) {
        return new Response(
          JSON.stringify({
            success: true,
            retention_days: 15,
            cutoff_date: '2026-11-28',
            target_month: '2026-12',
            daily_rows_upserted: 4,
            monthly_rows_upserted: 2,
            deleted_telemetry_rows: 120,
            remaining_telemetry_rows: 35,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/rest/v1/app_config')) {
        return new Response(JSON.stringify([{ working_days_mode: 'mon_sat' }]), { status: 200 });
      }
      if (url.includes('/rest/v1/employees')) {
        return new Response(
          JSON.stringify([
            {
              id: 'emp-1',
              full_name: '=Ramesh Kumar',
              hsg_id: 'HSG-TG-001',
              email: 'ramesh@example.com',
              designation: 'Scout Master',
              approval_status: 'approved',
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('/rest/v1/attendance_records')) {
        return new Response(
          JSON.stringify([
            {
              employee_id: 'emp-1',
              attendance_date: '2026-12-01',
              attendance_type: 'full_day',
              checkin_at: '2026-12-01T03:30:00.000Z',
              checkout_at: '2026-12-01T11:30:00.000Z',
              checkin_geofence_status: 'inside',
              checkout_geofence_status: 'inside',
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('/rest/v1/holidays')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/daily_telemetry_summaries')) {
        return new Response(
          JSON.stringify([
            {
              employee_id: 'emp-1',
              summary_date: '2026-12-01',
              app_opens: 3,
              geofence_blocks: 1,
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('/rest/v1/monthly_employee_summaries')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/telemetry_events')) {
        return new Response(
          JSON.stringify([
            {
              employee_id: 'emp-1',
              email: 'ramesh@example.com',
              event_type: 'app_open',
              event_date: '2026-12-13',
            },
          ]),
          { status: 200 }
        );
      }
      return new Response('[]', { status: 200 });
    });

    const supaAdmin = createSupabaseAdminClient({
      supabaseUrl: 'https://proj.supabase.co',
      supabaseServiceRoleKey: 'service-role-secret-never-exposed',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const server = createAppServer({
      corsOrigin: 'https://hindusthanscoutsandguidestg.onvoroa.com,capacitor://localhost',
      cronSecret: 'nightly-cron-secret',
      rateLimitMax: 9,
      rateLimitWindowMs: 60_000,
      supabaseAdminClient: supaAdmin,
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Strict CORS never echoes arbitrary disallowed origin
      const evilCors = await fetch(`${url}/health`, {
        headers: { Origin: 'https://evil-site.example' },
      });
      expect(evilCors.headers.get('access-control-allow-origin')).toBe(
        'https://hindusthanscoutsandguidestg.onvoroa.com'
      );
      expect(evilCors.headers.get('x-frame-options')).toBe('DENY');

      const capCors = await fetch(`${url}/health`, {
        headers: { Origin: 'capacitor://localhost' },
      });
      expect(capCors.headers.get('access-control-allow-origin')).toBe(
        'capacitor://localhost'
      );

      // 2. Unauthenticated & non-admin callers blocked on admin routes (401 & 403)
      const unauthSummary = await fetch(`${url}/api/admin/monthly-summary?month=2026-12`);
      expect(unauthSummary.status).toBe(401);

      const nonAdminSummary = await fetch(`${url}/api/admin/monthly-summary?month=2026-12`, {
        headers: { Authorization: 'Bearer valid-staff-jwt' },
      });
      expect(nonAdminSummary.status).toBe(403);

      // 3. Valid admin JWT succeeds & merges live + daily summaries without double-counting
      const badMonth = await fetch(`${url}/api/admin/monthly-summary?month=2026-99-01`, {
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      });
      expect(badMonth.status).toBe(400);

      const okSummary = await fetch(`${url}/api/admin/monthly-summary?month=2026-12`, {
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      });
      expect(okSummary.status).toBe(200);
      const summaryJson = (await okSummary.json()) as {
        month: string;
        employees: Array<{
          days_worked: number;
          total_app_opens: number;
          geofence_violations_count: number;
        }>;
      };
      expect(summaryJson.month).toBe('2026-12');
      expect(summaryJson.employees[0]).toMatchObject({
        days_worked: 1,
        total_app_opens: 4, // 3 from Dec-01 compacted + 1 from Dec-13 live
        geofence_violations_count: 1,
      });

      // 4. Formula-safe CSV download endpoint requires admin JWT
      const okCsv = await fetch(`${url}/api/admin/export-monthly.csv?month=2026-12`, {
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      });
      expect(okCsv.status).toBe(200);
      expect(okCsv.headers.get('content-type')).toContain('text/csv');
      const csvText = await okCsv.text();
      expect(csvText).toContain("'=Ramesh Kumar");

      // 5. Cron rollup works via x-cron-secret OR Admin JWT, blocks unauthorized
      const unauthRollup = await fetch(`${url}/api/jobs/telemetry-rollup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: 15 }),
      });
      expect(unauthRollup.status).toBe(401);

      const cronRollup = await fetch(`${url}/api/jobs/telemetry-rollup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-cron-secret': 'nightly-cron-secret',
        },
        body: JSON.stringify({ retentionDays: 15, targetMonth: '2026-12' }),
      });
      expect(cronRollup.status).toBe(200);
      const rollupBody = (await cronRollup.json()) as {
        ok: boolean;
        summary: { deleted_telemetry_rows: number; retention_days: number };
      };
      expect(rollupBody.ok).toBe(true);
      expect(rollupBody.summary.deleted_telemetry_rows).toBe(120);

      // 6. Rate limiting triggers 429 once limit reached (next API calls hit limit)
      let hit429 = false;
      for (let i = 0; i < 4; i += 1) {
        const res = await fetch(`${url}/api/server-time`);
        if (res.status === 429) {
          hit429 = true;
          expect(res.headers.get('retry-after')).toBeTruthy();
          break;
        }
      }
      expect(hit429).toBe(true);

      // CLI job runner executes cleanly too
      const jobRes = await executeTelemetryRollupJob(supaAdmin, {
        retentionDays: 15,
      });
      expect(jobRes.success).toBe(true);

      // 7. Health endpoints (/health and /api/health) NEVER get rate-limited and save zero telemetry
      const h1 = await fetch(`${url}/health`);
      const h2 = await fetch(`${url}/api/health`);
      expect(h1.status).toBe(200);
      expect(h2.status).toBe(200);
      const h2Body = (await h2.json()) as Record<string, unknown>;
      expect(h2Body).toMatchObject({
        status: 'ok',
        service: 'hsg-telangana-backend',
        telemetrySaved: false,
      });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('requires WEBHOOK_SHARED_SECRET (503) and Bearer JWT on /api/verify-geofence (401) in production mode', async () => {
    const authClient = createSupabaseAdminClient({
      supabaseUrl: 'https://proj.supabase.co',
      supabaseServiceRoleKey: 'service-key',
      fetchImpl: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/auth/v1/user')) {
          const h = String((init?.headers as Record<string, string>)?.Authorization ?? '');
          if (h === 'Bearer valid-user-jwt') {
            return new Response(JSON.stringify({ id: 'u-1', email: 'staff@example.com' }), {
              status: 200,
            });
          }
          return new Response(JSON.stringify({ error: 'Invalid' }), { status: 401 });
        }
        return new Response('[]', { status: 200 });
      }) as unknown as typeof fetch,
    });

    const prodServer = createAppServer({
      webhookSecret: '',
      requireWebhookSecret: true,
      requireAuthOnVerifyGeofence: true,
      supabaseAdminClient: authClient,
    });

    await new Promise<void>((resolve) => {
      prodServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = prodServer.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    try {
      const hookDisabled = await fetch(`${url}/api/webhooks/sheets-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: [] }),
      });
      expect(hookDisabled.status).toBe(503);

      const unauthVerify = await fetch(`${url}/api/verify-geofence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: HQ_LAT,
          lng: HQ_LNG,
          schoolLat: HQ_LAT,
          schoolLng: HQ_LNG,
        }),
      });
      expect(unauthVerify.status).toBe(401);

      const authVerify = await fetch(`${url}/api/verify-geofence`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-user-jwt',
        },
        body: JSON.stringify({
          lat: HQ_LAT,
          lng: HQ_LNG,
          schoolLat: HQ_LAT,
          schoolLng: HQ_LNG,
        }),
      });
      expect(authVerify.status).toBe(200);
      const rollupMock = {
        runTelemetryRollup: vi.fn(async () => ({
          success: true,
          retention_days: 30,
          cutoff_date: '2026-11-13',
          target_month: '2026-12',
          daily_rows_upserted: 2,
          monthly_rows_upserted: 1,
          deleted_telemetry_rows: 10,
          remaining_telemetry_rows: 5,
        })),
      };
      const scheduler = startDailyTelemetryRollupScheduler(rollupMock, {
        initialDelayMs: 60_000,
      });
      const firstTick = await scheduler.tick();
      const secondTickSameDay = await scheduler.tick();
      scheduler.stop();
      expect(firstTick).toBe(true);
      expect(secondTickSameDay).toBe(false);
      expect(rollupMock.runTelemetryRollup).toHaveBeenCalledTimes(1);
    } finally {
      await new Promise<void>((resolve, reject) => {
        prodServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('cleanupExpiredSelfies & sendNightlyHqDigest execute via /api/jobs/selfie-cleanup and /api/jobs/nightly-digest', async () => {
    const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
    const deletedStorageBodies: unknown[] = [];
    const patchedRecords: unknown[] = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.includes('selfie_retention_days')) {
        return new Response(JSON.stringify([{ selfie_retention_days: 90 }]), { status: 200 });
      }
      if (u.includes('nightly_digest_enabled')) {
        return new Response(JSON.stringify([{ nightly_digest_enabled: true }]), { status: 200 });
      }
      if (u.includes('/rest/v1/admin_emails')) {
        return new Response(JSON.stringify([{ email: 'hq@hsgtelangana.in' }]), { status: 200 });
      }
      if (u.includes('/rest/v1/employees')) {
        return new Response(
          JSON.stringify([
            {
              id: 'e1',
              full_name: 'Arjun',
              hsg_id: 'HSG-1',
              email: 'a@hsgtelangana.in',
              designation: 'Scout Master',
              approval_status: 'approved',
            },
            {
              id: 'e2',
              full_name: 'Bala',
              hsg_id: 'HSG-2',
              email: 'b@hsgtelangana.in',
              designation: 'Scout Master',
              approval_status: 'approved',
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes('/rest/v1/attendance_records') && (!init?.method || init.method === 'GET')) {
        if (u.includes('checkin_photo_path')) {
          return new Response(
            JSON.stringify([
              {
                id: 'rec-old',
                checkin_photo_path: 'uid-1/2025-01-01/checkin.jpg',
                checkout_photo_path: 'uid-1/2025-01-01/checkout.jpg',
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify([
            {
              employee_id: 'e1',
              attendance_date: '2026-12-13',
              attendance_type: 'full_day',
              checkin_at: '2026-12-13T03:30:00Z',
              checkout_at: '2026-12-13T11:30:00Z',
              checkin_geofence_status: 'inside',
              checkout_geofence_status: 'inside',
            },
            {
              employee_id: 'e-pending',
              attendance_date: '2026-12-13',
              attendance_type: 'full_day',
              checkin_at: '2026-12-13T03:45:00Z',
              checkout_at: null,
              doc_closure_status: 'pending',
              checkin_geofence_status: 'inside',
              checkout_geofence_status: null,
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes('/rest/v1/holidays') || u.includes('/rest/v1/working_day_overrides') || u.includes('/rest/v1/cheat_alerts')) {
        return new Response('[]', { status: 200 });
      }
      if (u.includes('/storage/v1/object/attendance-selfies') && init?.method === 'DELETE') {
        deletedStorageBodies.push(JSON.parse(String(init.body ?? '{}')));
        return new Response('[]', { status: 200 });
      }
      if (u.includes('/rest/v1/attendance_records') && init?.method === 'PATCH') {
        patchedRecords.push(JSON.parse(String(init.body ?? '{}')));
        return new Response(null, { status: 204 });
      }
      return new Response('[]', { status: 200 });
    });

    vi.stubEnv('SMTP_USER', 'alerts@hsgtelangana.in');
    vi.stubEnv('SMTP_PASS', 'app-pass');

    try {
      const adminSvc = createSupabaseAdminClient({
        supabaseUrl: 'https://proj.supabase.co',
        supabaseServiceRoleKey: 'service-key',
        fetchImpl: mockFetch as unknown as typeof fetch,
        smtpSender: async (params) => {
          sentEmails.push({ to: params.to, subject: params.subject, text: params.text });
        },
      });

      const appServer = createAppServer({
        cronSecret: 'cron-123',
        requireWebhookSecret: false,
        requireAuthOnVerifyGeofence: false,
        supabaseAdminClient: adminSvc,
      });

      await new Promise<void>((resolve) => {
        appServer.listen(0, '127.0.0.1', () => resolve());
      });
      const port = (appServer.address() as AddressInfo).port;
      const base = `http://127.0.0.1:${port}`;

      try {
        const unauth = await fetch(`${base}/api/jobs/selfie-cleanup`, { method: 'POST' });
        expect(unauth.status).toBe(401);

        const cleanupRes = await fetch(`${base}/api/jobs/selfie-cleanup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'cron-123' },
          body: JSON.stringify({ retentionDays: 90 }),
        });
        expect(cleanupRes.status).toBe(200);
        const cleanupJson = (await cleanupRes.json()) as {
          ok: boolean;
          objects_deleted: number;
          records_cleaned: number;
        };
        expect(cleanupJson).toMatchObject({
          ok: true,
          objects_deleted: 2,
          records_cleaned: 1,
        });
        expect(deletedStorageBodies[0]).toEqual({
          prefixes: [
            'uid-1/2025-01-01/checkin.jpg',
            'uid-1/2025-01-01/checkout.jpg',
          ],
        });
        expect(patchedRecords[0]).toEqual({
          checkin_photo_path: null,
          checkout_photo_path: null,
        });

        const digestRes = await fetch(`${base}/api/jobs/nightly-digest`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'cron-123' },
          body: JSON.stringify({ force: true }),
        });
        expect(digestRes.status).toBe(200);
        const digestJson = (await digestRes.json()) as {
          ok: boolean;
          present_full: number;
          absent_count: number;
        };
        expect(digestJson).toMatchObject({
          ok: true,
          present_full: 1,
          absent_count: 1,
        });
        expect(sentEmails).toHaveLength(1);
        expect(sentEmails[0].to).toContain('hq@hsgtelangana.in');
        expect(sentEmails[0].text).toContain('Bala (HSG-2, Scout Master)');
      } finally {
        await new Promise<void>((resolve, reject) => {
          appServer.close((err) => (err ? reject(err) : resolve()));
        });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reports real unconfigured Firebase state, archives Supabase telemetry safely to Firestore, and dispatches Admin Checked-In progress FCM notifications', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CRON_SECRET', 'cron-fb-123');
    vi.stubEnv('CORS_ORIGIN', 'https://hindusthanscoutsandguidestg.onvoroa.com');
    try {
      const firestoreWrites: Array<{ url: string; body: unknown }> = [];
      const fcmSends: Array<{ url: string; body: unknown }> = [];
      const auditInserts: Array<unknown> = [];

      const unconfiguredClient = createSupabaseAdminClient({
        supabaseUrl: 'https://demo.supabase.co',
        supabaseServiceRoleKey: 'service-role',
        fetchImpl: (async (url: string | URL) => {
          const target = String(url);
          if (target.includes('/auth/v1/user')) {
            return new Response(
              JSON.stringify({ id: 'adm-1', email: 'hq@hsgtelangana.in' }),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/admin_emails')) {
            return new Response(
              JSON.stringify([{ email: 'hq@hsgtelangana.in' }]),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify([]), { status: 200 });
        }) as typeof fetch,
      });

      const unconfServer = createAppServer({ supabaseAdminClient: unconfiguredClient });
      await new Promise<void>((resolve) => unconfServer.listen(0, resolve));
      try {
        const port = (unconfServer.address() as AddressInfo).port;
        const base = `http://127.0.0.1:${port}`;

        const unauthRes = await fetch(`${base}/api/admin/firebase-status`);
        expect(unauthRes.status).toBe(401);

        const statusRes = await fetch(`${base}/api/admin/firebase-status`, {
          headers: { Authorization: 'Bearer adm-jwt' },
        });
        expect(statusRes.status).toBe(200);
        const statusJson = (await statusRes.json()) as {
          configured: boolean;
          fcmReady: boolean;
          firestoreReady: boolean;
        };
        expect(statusJson.configured).toBe(false);
        expect(statusJson.fcmReady).toBe(false);
        expect(statusJson.firestoreReady).toBe(false);

        const skipArchRes = await fetch(`${base}/api/jobs/archive-to-firebase`, {
          method: 'POST',
          headers: { 'x-cron-secret': 'cron-fb-123' },
        });
        expect(skipArchRes.status).toBe(200);
        const skipArchJson = (await skipArchRes.json()) as { skipped?: boolean };
        expect(skipArchJson.skipped).toBe(true);
      } finally {
        await new Promise<void>((resolve, reject) => {
          unconfServer.close((err) => (err ? reject(err) : resolve()));
        });
      }

      const configuredClient = createSupabaseAdminClient({
        supabaseUrl: 'https://demo.supabase.co',
        supabaseServiceRoleKey: 'service-role',
        firebaseConfig: {
          projectId: 'hsg-tg-archive',
          clientEmail: 'firebase-admin@hsg-tg-archive.iam.gserviceaccount.com',
          privateKey: 'mock-unused-because-override',
          archiveEnabled: true,
          accessTokenOverride: 'mock-google-oauth-token',
        },
        fetchImpl: (async (url: string | URL, init?: RequestInit) => {
          const target = String(url);
          if (target.includes('firestore.googleapis.com')) {
            firestoreWrites.push({
              url: target,
              body: JSON.parse(String(init?.body ?? '{}')),
            });
            return new Response(JSON.stringify({ name: target }), { status: 200 });
          }
          if (target.includes('fcm.googleapis.com')) {
            fcmSends.push({
              url: target,
              body: JSON.parse(String(init?.body ?? '{}')),
            });
            return new Response(JSON.stringify({ name: 'msg-1' }), { status: 200 });
          }
          if (target.includes('/rest/v1/admin_audit_logs') && init?.method === 'POST') {
            auditInserts.push(JSON.parse(String(init.body ?? '{}')));
            return new Response('', { status: 201 });
          }
          if (target.includes('/rest/v1/daily_telemetry_summaries')) {
            return new Response(
              JSON.stringify([
                { employee_id: 'e1', summary_date: '2026-12-10', app_opens: 4 },
              ]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/monthly_employee_summaries')) {
            return new Response(
              JSON.stringify([
                { employee_id: 'e1', summary_month: '2026-12', days_worked: 8 },
              ]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/telemetry_events')) {
            return new Response(
              JSON.stringify([{ id: 'te-old-1', event_type: 'app_open' }]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/device_push_tokens')) {
            return new Response(
              JSON.stringify([
                {
                  email: 'hq@hsgtelangana.in',
                  platform: 'android',
                  fcm_token: 'fcm-admin-device-token-123456',
                },
                {
                  email: 'scout@hsgtelangana.in',
                  platform: 'android',
                  fcm_token: 'fcm-staff-device-token-123456',
                },
              ]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/admin_emails')) {
            return new Response(
              JSON.stringify([{ email: 'hq@hsgtelangana.in' }]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/employees')) {
            return new Response(
              JSON.stringify([
                {
                  id: 'e1',
                  full_name: 'Arjun',
                  hsg_id: 'HSG-1',
                  email: 'scout@hsgtelangana.in',
                  designation: 'Scout Master',
                  approval_status: 'approved',
                },
                {
                  id: 'e2',
                  full_name: 'Kavya',
                  hsg_id: 'HSG-2',
                  email: 'kavya@hsgtelangana.in',
                  designation: 'Guide Captain',
                  approval_status: 'approved',
                },
                {
                  id: 'e3',
                  full_name: 'Ramesh',
                  hsg_id: 'HSG-3',
                  email: 'ramesh@hsgtelangana.in',
                  designation: 'Scout Master',
                  approval_status: 'approved',
                },
              ]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/attendance_records')) {
            return new Response(
              JSON.stringify([
                { employee_id: 'e1', checkin_at: '2026-12-15T04:00:00Z' },
              ]),
              { status: 200 }
            );
          }
          if (target.includes('/rest/v1/leave_requests')) {
            return new Response(
              JSON.stringify([{ employee_id: 'e3' }]),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify([]), { status: 200 });
        }) as typeof fetch,
      });

      const confServer = createAppServer({ supabaseAdminClient: configuredClient });
      await new Promise<void>((resolve) => confServer.listen(0, resolve));
      try {
        const port = (confServer.address() as AddressInfo).port;
        const base = `http://127.0.0.1:${port}`;

        const archRes = await fetch(`${base}/api/jobs/archive-to-firebase`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-cron-secret': 'cron-fb-123',
          },
          body: JSON.stringify({ retentionDays: 15, dryRun: false }),
        });
        expect(archRes.status).toBe(200);
        const archJson = (await archRes.json()) as {
          ok: boolean;
          archived: {
            daily_summaries: number;
            monthly_summaries: number;
            telemetry_events: number;
          };
        };
        expect(archJson.ok).toBe(true);
        expect(archJson.archived.daily_summaries).toBe(1);
        expect(archJson.archived.monthly_summaries).toBe(1);
        expect(archJson.archived.telemetry_events).toBe(1);
        expect(firestoreWrites).toHaveLength(3);
        expect(auditInserts).toHaveLength(1);

        const pushRes = await fetch(`${base}/api/jobs/send-push-reminder`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-cron-secret': 'cron-fb-123',
          },
          body: JSON.stringify({ targetRole: 'admin' }),
        });
        expect(pushRes.status).toBe(200);
        const pushJson = (await pushRes.json()) as {
          ok: boolean;
          target_tokens: number;
          fcm: { sentCount: number };
        };
        expect(pushJson.ok).toBe(true);
        expect(pushJson.target_tokens).toBe(1);
        expect(pushJson.fcm.sentCount).toBe(1);
        const sentMsg = fcmSends[0].body as {
          message: { notification: { title: string; body: string } };
        };
        // 3 approved minus 1 on approved leave = 2 expected; 1 checked in = 1/2
        expect(sentMsg.message.notification.title).toContain('1/2 Staff Checked In');
      } finally {
        await new Promise<void>((resolve, reject) => {
          confServer.close((err) => (err ? reject(err) : resolve()));
        });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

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
  attachWeekOverWeekComparison,
  buildWeeklyAttendanceReport,
  GEMINI_COOLDOWN_MS,
  GeminiKeyPool,
  generateStaffWeeklyAiMotivation,
  renderWeeklyAdminEmail,
  renderWeeklyStaffEmail,
} from '../weeklyReportService.js';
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

  it('keeps selfies permanent (disables selfie deletion) while sendNightlyHqDigest still executes cleanly', async () => {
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
          disabled?: boolean;
          objects_deleted: number;
          records_cleaned: number;
        };
        expect(cleanupJson).toMatchObject({
          ok: true,
          disabled: true,
          objects_deleted: 0,
          records_cleaned: 0,
        });
        expect(deletedStorageBodies).toHaveLength(0);
        expect(patchedRecords).toHaveLength(0);

        const earlySkip = await adminSvc.sendNightlyHqDigest({
          nowOverride: new Date('2026-12-16T20:10:00.000Z'), // 01:40:00 IST Dec 17
        });
        expect(earlySkip.skipped).toBe(true);
        expect(earlySkip.reason).toMatch(/19:30 IST/i);
        expect(sentEmails).toHaveLength(0);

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
      const deletedHotTelemetryUrls: string[] = [];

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
          if (target.includes('/auth/v1/user')) {
            return new Response(
              JSON.stringify({ id: 'adm-1', email: 'hq@hsgtelangana.in' }),
              { status: 200 }
            );
          }
          if (target.includes('firestore.googleapis.com') && target.includes(':runQuery')) {
            return new Response(
              JSON.stringify([
                {
                  document: {
                    name: 'projects/hsg-tg-archive/databases/(default)/documents/hsg_telemetry_raw_archive/te-old-1',
                    fields: {
                      id: { stringValue: 'te-old-1' },
                      employee_id: { stringValue: 'e1' },
                      email: { stringValue: 'scout@hsgtelangana.in' },
                      session_id: { stringValue: 'sess-1' },
                      event_type: { stringValue: 'app_open' },
                      event_date: { stringValue: '2026-11-10' },
                      client_timestamp: { stringValue: '2026-11-10T04:00:00Z' },
                      server_timestamp: { stringValue: '2026-11-10T04:00:01Z' },
                      platform: { stringValue: 'android' },
                      metadata: { mapValue: { fields: {} } },
                    },
                  },
                },
              ]),
              { status: 200 }
            );
          }
          if (target.includes('firestore.googleapis.com')) {
            if (init?.method === 'PATCH') {
              firestoreWrites.push({
                url: target,
                body: JSON.parse(String(init?.body ?? '{}')),
              });
            }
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
          if (target.includes('/rest/v1/rpc/rollup_and_prune_telemetry')) {
            return new Response(
              JSON.stringify({
                success: true,
                retention_days: 15,
                cutoff_date: '2026-12-01',
                target_month: '2026-12',
                daily_rows_upserted: 2,
                monthly_rows_upserted: 1,
                deleted_telemetry_rows: 0,
                remaining_telemetry_rows: 1,
              }),
              { status: 200 }
            );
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
            if (init?.method === 'DELETE') {
              deletedHotTelemetryUrls.push(target);
              return new Response('', { status: 204 });
            }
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
        // Summaries live in Supabase only; ONLY detailed telemetry traces move to Firebase
        expect(archJson.archived.daily_summaries).toBe(0);
        expect(archJson.archived.monthly_summaries).toBe(0);
        expect(archJson.archived.telemetry_events).toBe(1);
        expect(firestoreWrites).toHaveLength(1);
        expect(firestoreWrites[0].url).toContain('/hsg_telemetry_raw_archive/te-old-1');
        expect(deletedHotTelemetryUrls).toHaveLength(1);
        expect(deletedHotTelemetryUrls[0]).toContain('id=in.(te-old-1)');
        expect(auditInserts).toHaveLength(1);

        // Retrieve archived trace back from Firebase through Admin API
        const retrieveRes = await fetch(
          `${base}/api/admin/archived-telemetry?month=2026-11&employeeId=e1`,
          {
            headers: { Authorization: 'Bearer adm-jwt' },
          }
        );
        expect(retrieveRes.status).toBe(200);
        const retrieveJson = (await retrieveRes.json()) as {
          ok: boolean;
          count: number;
          source: string;
          events: Array<{ id: string; source: string; event_type: string }>;
        };
        expect(retrieveJson.ok).toBe(true);
        expect(retrieveJson.source).toBe('firebase_firestore');
        expect(retrieveJson.count).toBe(1);
        expect(retrieveJson.events[0]).toMatchObject({
          id: 'te-old-1',
          source: 'firebase_archive',
          event_type: 'app_open',
        });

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

  it('detects Cloud Firestore API disabled (403 SERVICE_DISABLED) cleanly and preserves Supabase telemetry without deleting', async () => {
    let deletedTelemetryCount = 0;
    const disabledClient = createSupabaseAdminClient({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseServiceRoleKey: 'service-role',
      firebaseConfig: {
        projectId: 'hsgtg-a5c04',
        clientEmail: 'firebase-admin@hsgtg-a5c04.iam.gserviceaccount.com',
        privateKey: 'mock-unused-because-override',
        archiveEnabled: true,
        accessTokenOverride: 'mock-google-oauth-token',
      },
      fetchImpl: (async (url: string | URL, init?: RequestInit) => {
        const target = String(url);
        if (target.includes('firestore.googleapis.com')) {
          return new Response(
            JSON.stringify({
              error: {
                code: 403,
                status: 'PERMISSION_DENIED',
                message:
                  'Cloud Firestore API has not been used in project hsgtg-a5c04 before or it is disabled.',
              },
            }),
            { status: 403 }
          );
        }
        if (target.includes('/rest/v1/rpc/rollup_and_prune_telemetry')) {
          return new Response(
            JSON.stringify({
              success: true,
              retention_days: 30,
              cutoff_date: '2026-11-16',
              target_month: '2026-12',
              daily_rows_upserted: 3,
              monthly_rows_upserted: 1,
              deleted_telemetry_rows: 0,
              remaining_telemetry_rows: 25,
            }),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/telemetry_events') && init?.method === 'DELETE') {
          deletedTelemetryCount += 1;
          return new Response('', { status: 204 });
        }
        return new Response('[]', { status: 200 });
      }) as typeof fetch,
    });

    const live = await disabledClient.checkLiveFirebaseStatus!();
    expect(live.configured).toBe(true);
    expect(live.fcmReady).toBe(true);
    expect(live.firestoreReady).toBe(false);
    expect(live.reason).toContain('firestore.googleapis.com/overview?project=hsgtg-a5c04');

    const rollupRes = await disabledClient.runTelemetryRollup({ retentionDays: 30 });
    expect(rollupRes.success).toBe(true);
    expect(rollupRes.deleted_telemetry_rows).toBe(0);
    expect(rollupRes.transferred_to_firebase_rows).toBe(0);
    expect(rollupRes.remaining_telemetry_rows).toBe(25);
    expect(deletedTelemetryCount).toBe(0);
  });
});

describe('weekly HQ summary, AI staff motivational mails, test mail & 42501 hardening', () => {
  it('buildWeeklyAttendanceReport flags missed checkouts separately from properly attending staff', () => {
    const report = buildWeeklyAttendanceReport({
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      workingDaysMode: 'mon_sat',
      holidays: [{ holiday_date: '2026-12-09', name: 'State Holiday' }],
      overrides: [],
      leaves: [
        {
          employee_id: 'emp-leave',
          start_date: '2026-12-07',
          end_date: '2026-12-12',
          status: 'approved',
        },
      ],
      schools: [{ id: 'sch-1', name: 'Sage School Medipalli' }],
      employees: [
        {
          id: 'emp-good',
          email: 'good@example.com',
          full_name: 'Arjun Rao',
          hsg_id: 'HSG/TS/001',
          designation: 'Scout Master',
          assigned_school_id: 'sch-1',
          approval_status: 'approved',
        },
        {
          id: 'emp-missed',
          email: 'missed@example.com',
          full_name: 'Daud Sushmita',
          hsg_id: 'HSG/TS/002',
          designation: 'Guide Captain',
          assigned_school_id: 'sch-1',
          approval_status: 'approved',
        },
        {
          id: 'emp-leave',
          email: 'leave@example.com',
          full_name: 'Kiran Verma',
          hsg_id: 'HSG/TS/003',
          designation: 'DOC',
          assigned_school_id: 'sch-1',
          approval_status: 'approved',
        },
      ],
      attendance: [
        // Arjun Rao completed all 5 working days (Mon, Tue, Thu, Fri, Sat; Wed 9th holiday)
        ...['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11', '2026-12-12'].map((d) => ({
          employee_id: 'emp-good',
          attendance_date: d,
          attendance_type: 'full_day' as const,
          checkin_at: `${d}T03:30:00Z`,
          checkout_at: `${d}T11:30:00Z`,
          doc_closure_status: 'none',
          school_id: 'sch-1',
        })),
        // Daud Sushmita completed 4 days and missed checkout on Dec 12
        ...['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11'].map((d) => ({
          employee_id: 'emp-missed',
          attendance_date: d,
          attendance_type: 'full_day' as const,
          checkin_at: `${d}T03:30:00Z`,
          checkout_at: `${d}T11:30:00Z`,
          doc_closure_status: 'none',
          school_id: 'sch-1',
        })),
        {
          employee_id: 'emp-missed',
          attendance_date: '2026-12-12',
          attendance_type: 'full_day',
          checkin_at: '2026-12-12T03:45:00Z',
          checkout_at: null,
          doc_closure_status: 'pending',
          school_id: 'sch-1',
        },
      ],
    });

    expect(report.totalApprovedStaff).toBe(3);
    expect(report.totalMissedCheckouts).toBe(1);
    expect(report.missedCheckoutEntries[0].fullName).toBe('Daud Sushmita');
    expect(report.missedCheckoutEntries[0].docClosureStatus).toBe('pending');
    expect(report.properlyAttendingCount).toBe(2); // Arjun (100%) + Kiran (100% exempt via leave)
    expect(report.needsAttentionCount).toBe(1); // Daud had missed check-out

    const adminMail = renderWeeklyAdminEmail(report);
    expect(adminMail.subject).toContain('1 Missed Check-Outs');
    expect(adminMail.html).toContain('Daud Sushmita');
    expect(adminMail.html).toContain('DOC Pending HQ');
    expect(adminMail.text).toContain('Arjun Rao');
  });

  it('generateStaffWeeklyAiMotivation uses Gemini API when configured and falls back cleanly offline', async () => {
    const sampleMetric = buildWeeklyAttendanceReport({
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      holidays: [],
      overrides: [],
      leaves: [],
      schools: [{ id: 's1', name: 'Uppal Campus' }],
      employees: [
        {
          id: 'e1',
          email: 'staff@hsgtg.in',
          full_name: 'Arjun Rao',
          hsg_id: 'HSG/TS/010',
          designation: 'Scout Master',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
      ],
      attendance: [],
    }).staffMetrics[0];

    const geminiFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      headline: 'Restart Your Streak Monday Morning',
                      summaryText:
                        'Namaste Arjun, let us bring back your regular campus rhythm next week at Uppal Campus so your verified Scout Master presence stays steady for every student and HQ review.\n\nUse the Offline Encrypted Vault or in-app Leave Request whenever signal drops or field duties keep you away.',
                      actionTip: 'Log in before 09:00 IST on Monday at Uppal Campus.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const aiRes = await generateStaffWeeklyAiMotivation({
      staff: sampleMetric,
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      geminiApiKey: 'test-gemini-key',
      fetchImpl: geminiFetch,
    });
    expect(aiRes.engine).toBe('gemini-2.5-flash');
    expect(aiRes.headline).toContain('Streak');

    const fallbackRes = await generateStaffWeeklyAiMotivation({
      staff: sampleMetric,
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      geminiApiKey: '',
    });
    expect(fallbackRes.engine).toBe('coaching_template');
    expect(fallbackRes.summaryText).toContain('Uppal Campus');
  });

  it('verifyAdminJwt handles 42501 permission denied without crashing and falls back to rpc/is_admin', async () => {
    const client = createSupabaseAdminClient({
      supabaseUrl: 'https://example.supabase.co',
      supabaseServiceRoleKey: 'mistaken-anon-key',
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) {
          return new Response(
            JSON.stringify({ id: 'u-admin', email: 'snehith.hindhustanscouts@gmail.com' }),
            { status: 200 }
          );
        }
        if (url.includes('/rest/v1/admin_emails')) {
          return new Response(
            JSON.stringify({
              code: '42501',
              message: 'permission denied for table admin_emails',
            }),
            { status: 403 }
          );
        }
        if (url.endsWith('/rest/v1/rpc/is_admin')) {
          return new Response('true', { status: 200 });
        }
        return new Response('[]', { status: 200 });
      }) as typeof fetch,
    });

    const verified = await client.verifyAdminJwt('Bearer valid-admin-jwt');
    expect(verified).toEqual({
      ok: true,
      email: 'snehith.hindhustanscouts@gmail.com',
      userId: 'u-admin',
    });

    const failingClient = createSupabaseAdminClient({
      supabaseUrl: 'https://example.supabase.co',
      supabaseServiceRoleKey: 'mistaken-anon-key',
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) {
          return new Response(
            JSON.stringify({ id: 'u-admin', email: 'snehith.hindhustanscouts@gmail.com' }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            code: '42501',
            message: 'permission denied for table admin_emails',
          }),
          { status: 403 }
        );
      }) as typeof fetch,
    });

    const failedResult = await failingClient.verifyAdminJwt('Bearer valid-admin-jwt');
    expect(failedResult.ok).toBe(false);
    if (!failedResult.ok) {
      expect(failedResult.statusCode).toBe(500);
      expect(failedResult.error).toContain('service_role Secret key');
    }
  });

  it('POST /api/admin/send-test-email & POST /api/jobs/weekly-reports dispatch emails cleanly via mocked SMTP', async () => {
    vi.stubEnv('CORS_ORIGIN', 'https://hindusthanscoutsandguidestg.onvoroa.com');
    vi.stubEnv('CRON_SECRET', 'cron-weekly-secret');
    vi.stubEnv('SMTP_HOST', 'smtp.gmail.com');
    vi.stubEnv('SMTP_PORT', '465');
    vi.stubEnv('SMTP_SECURE', 'true');
    vi.stubEnv('SMTP_USER', 'hq@hsgtelangana.in');
    vi.stubEnv('SMTP_PASS', 'app-pass-1234');
    vi.stubEnv('ALERT_FROM_EMAIL', 'HSG Telangana <hq@hsgtelangana.in>');

    const sentMails: Array<{ to: string; subject: string; text: string; html?: string }> = [];

    try {
      const adminClient = createSupabaseAdminClient({
        supabaseUrl: 'https://example.supabase.co',
        supabaseServiceRoleKey: 'service-role-key',
        geminiApiKey: '',
        smtpSender: async (params) => {
          sentMails.push({
            to: params.to,
            subject: params.subject,
            text: params.text,
            html: params.html,
          });
        },
        fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.endsWith('/auth/v1/user')) {
            return new Response(
              JSON.stringify({ id: 'u1', email: 'snehith.hindhustanscouts@gmail.com' }),
              { status: 200 }
            );
          }
          if (url.includes('/rest/v1/admin_emails')) {
            return new Response(
              JSON.stringify([
                { email: 'snehith.hindhustanscouts@gmail.com' },
                { email: 'www.hindustanscoutsandguidestg@gmail.com' },
                { email: 'hindustanscoutsandguidestg@gmail.com' },
              ]),
              { status: 200 }
            );
          }
          if (url.includes('/rest/v1/app_config')) {
            return new Response(
              JSON.stringify([
                {
                  working_days_mode: 'mon_sat',
                  weekly_admin_email_enabled: true,
                  weekly_staff_ai_email_enabled: true,
                },
              ]),
              { status: 200 }
            );
          }
          if (url.includes('/rest/v1/employees')) {
            return new Response(
              JSON.stringify([
                {
                  id: 'e1',
                  email: 'scout1@example.com',
                  full_name: 'Suresh Naik',
                  hsg_id: 'HSG/TS/101',
                  designation: 'Scout Master',
                  assigned_school_id: 'sch-1',
                  approval_status: 'approved',
                },
              ]),
              { status: 200 }
            );
          }
          if (url.includes('/rest/v1/schools')) {
            return new Response(
              JSON.stringify([{ id: 'sch-1', name: 'Narepally Campus' }]),
              { status: 200 }
            );
          }
          if (url.includes('/rest/v1/attendance_records')) {
            return new Response(
              JSON.stringify([
                {
                  employee_id: 'e1',
                  attendance_date: '2026-12-12',
                  attendance_type: 'full_day',
                  checkin_at: '2026-12-12T04:00:00Z',
                  checkout_at: null,
                  doc_closure_status: 'none',
                  school_id: 'sch-1',
                },
              ]),
              { status: 200 }
            );
          }
          return new Response('[]', { status: 200 });
        }) as typeof fetch,
      });

      const server = createAppServer({ supabaseAdminClient: adminClient });
      await new Promise<void>((resolve) => server.listen(0, resolve));
      try {
        const port = (server.address() as AddressInfo).port;
        const base = `http://127.0.0.1:${port}`;

        // 1. Unauthenticated request blocked cleanly
        const unauthTest = await fetch(`${base}/api/admin/send-test-email`, {
          method: 'POST',
        });
        expect(unauthTest.status).toBe(401);

        // 2. Test Email dispatched to all target recipients
        const testRes = await fetch(`${base}/api/admin/send-test-email`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-cron-secret': 'cron-weekly-secret',
          },
          body: JSON.stringify({
            recipients: [
              'snehith.hindhustanscouts@gmail.com',
              'www.hindustanscoutsandguidestg@gmail.com',
              'siddarthpatelkama9@gmail.com',
            ],
          }),
        });
        expect(testRes.status).toBe(200);
        const testJson = (await testRes.json()) as {
          ok: boolean;
          sent_count: number;
          channel: string;
        };
        expect(testJson.ok).toBe(true);
        expect(testJson.sent_count).toBe(3);
        expect(testJson.channel).toBe('smtp');

        // 3. Weekly reports send both Admin summary & Individual AI staff summary
        sentMails.length = 0;
        const weeklyRes = await fetch(`${base}/api/jobs/weekly-reports`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-cron-secret': 'cron-weekly-secret',
          },
          body: JSON.stringify({ weekEndIst: '2026-12-13' }),
        });
        expect(weeklyRes.status).toBe(200);
        const weeklyJson = (await weeklyRes.json()) as {
          ok: boolean;
          admin_email_sent: boolean;
          staff_emails_sent: number;
          missed_checkouts_count: number;
          admin_recipients: string[];
        };
        expect(weeklyJson.ok).toBe(true);
        expect(weeklyJson.admin_email_sent).toBe(true);
        expect(weeklyJson.staff_emails_sent).toBe(1);
        expect(weeklyJson.missed_checkouts_count).toBe(1);
        expect(weeklyJson.admin_recipients).toContain(
          'snehith.hindhustanscouts@gmail.com'
        );
        expect(weeklyJson.admin_recipients).toContain(
          'www.hindustanscoutsandguidestg@gmail.com'
        );
        expect(
          sentMails.some(
            (m) => m.to === 'scout1@example.com' && (m.html ?? '').includes('Suresh Naik')
          )
        ).toBe(true);

        // 4. Calling /api/jobs/weekly-reports twice on same IST day without force skips duplicate dispatch
        sentMails.length = 0;
        const dupWeeklyRes = await fetch(`${base}/api/jobs/weekly-reports`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-cron-secret': 'cron-weekly-secret',
          },
          body: JSON.stringify({ weekEndIst: '2026-12-13' }),
        });
        expect(dupWeeklyRes.status).toBe(200);
        const dupWeeklyJson = (await dupWeeklyRes.json()) as {
          ok: boolean;
          skipped?: boolean;
          reason?: string;
        };
        expect(dupWeeklyJson.ok).toBe(true);
        expect(dupWeeklyJson.skipped).toBe(true);
        expect(sentMails).toHaveLength(0);

        // 5. ?async=true returns 202 Accepted immediately for cron-job.org 30s timeout safety
        const asyncRes = await fetch(
          `${base}/api/jobs/weekly-reports?async=true`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-cron-secret': 'cron-weekly-secret',
            },
            body: JSON.stringify({ weekEndIst: '2026-12-13', dryRun: true }),
          }
        );
        expect(asyncRes.status).toBe(202);
        const asyncJson = (await asyncRes.json()) as {
          ok: boolean;
          queued: boolean;
          job: string;
        };
        expect(asyncJson).toEqual({
          ok: true,
          queued: true,
          job: 'weekly-reports',
        });
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('GeminiKeyPool rotates across 3 API keys on errors and enforces 24-hour cooldown on quota hits', async () => {
    const sampleMetric = buildWeeklyAttendanceReport({
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      holidays: [],
      overrides: [],
      leaves: [],
      schools: [{ id: 's1', name: 'Narepally Campus' }],
      employees: [
        {
          id: 'e1',
          email: 'scout@hsgtg.in',
          full_name: 'Kiran Verma',
          hsg_id: 'HSG/TS/022',
          designation: 'Scout Master',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
      ],
      attendance: [],
    }).staffMetrics[0];

    let nowMs = 1_797_000_000_000;
    const pool = new GeminiKeyPool(['key-one', 'key-two', 'key-three'], () => nowMs);
    const attemptedKeys: string[] = [];

    const validJsonBody = (headline: string) =>
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    headline,
                    summaryText:
                      'Namaste Kiran, your service with Hindustan Scouts & Guides Telangana at Narepally Campus builds student discipline and community trust every single week.\n\nStart Monday with an on-time geofenced Check-In and lock Check-Out cleanly before departure.',
                    actionTip: 'Capture Check-In and Check-Out selfies at campus gate.',
                  }),
                },
              ],
            },
          },
        ],
      });

    let failKeyTwoToo = false;
    let failAllThree = false;
    const rotatingFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const keyUsed = new URL(url).searchParams.get('key') ?? '';
      attemptedKeys.push(keyUsed);

      if (failAllThree) {
        return new Response('quota exceeded', { status: 429 });
      }
      if (keyUsed === 'key-one') {
        return new Response(
          JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }),
          { status: 429 }
        );
      }
      if (keyUsed === 'key-two' && failKeyTwoToo) {
        return new Response('server overloaded', { status: 503 });
      }
      return new Response(validJsonBody(`Rotated via ${keyUsed}`), { status: 200 });
    }) as unknown as typeof fetch;

    // 1. Key 1 hits 429 -> immediately rotates to Key 2 and succeeds
    const r1 = await generateStaffWeeklyAiMotivation({
      staff: sampleMetric,
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      geminiKeyPool: pool,
      fetchImpl: rotatingFetch,
    });
    expect(r1.engine).toBe('gemini-2.5-flash');
    expect(r1.headline).toBe('Rotated via key-two');
    expect(attemptedKeys).toEqual(['key-one', 'key-two']);

    // 2. 1 hour later: Key 1 stays in 24h cooldown, so Key 2 runs directly without wasting a request
    attemptedKeys.length = 0;
    nowMs += 60 * 60 * 1000;
    failKeyTwoToo = true;
    const r2 = await generateStaffWeeklyAiMotivation({
      staff: sampleMetric,
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      geminiKeyPool: pool,
      fetchImpl: rotatingFetch,
    });
    // Key 2 errored with 503, so it rotated to Key 3 automatically
    expect(r2.engine).toBe('gemini-2.5-flash');
    expect(r2.headline).toBe('Rotated via key-three');
    expect(attemptedKeys).toEqual(['key-two', 'key-three']);

    const midSummary = pool.getSummary();
    expect(midSummary.slots[0].active).toBe(false);
    expect(midSummary.slots[0].cooldownRemainingMinutes).toBeGreaterThan(22 * 60);

    // 3. After full 24h cooldown elapses, Key 1 automatically comes back as active
    nowMs += GEMINI_COOLDOWN_MS + 1000;
    expect(pool.getSummary().slots[0].active).toBe(true);

    // 4. If all 3 keys error/limit, falls back cleanly to coaching_template
    failAllThree = true;
    const r3 = await generateStaffWeeklyAiMotivation({
      staff: sampleMetric,
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      geminiKeyPool: pool,
      fetchImpl: rotatingFetch,
    });
    expect(r3.engine).toBe('coaching_template');
    expect(pool.getSummary().cooldownCount).toBe(3);
  });

  it('sendTestEmails fails fast on Render SMTP timeout and prioritizes GMAIL_ALERT_WEBHOOK_URL / BREVO_API_KEY HTTPS relays', async () => {
    // 1. When SMTP hits Connection timeout on recipient #1, stops immediately instead of hanging remaining recipients
    vi.stubEnv('SMTP_HOST', 'smtp.gmail.com');
    vi.stubEnv('SMTP_PORT', '465');
    vi.stubEnv('SMTP_USER', 'hq@hsgtelangana.in');
    vi.stubEnv('SMTP_PASS', 'app-pass-123');
    vi.stubEnv('GMAIL_ALERT_WEBHOOK_URL', '');
    vi.stubEnv('BREVO_API_KEY', '');
    vi.stubEnv('RESEND_API_KEY', '');

    let smtpCalls = 0;
    try {
      const smtpBlockedClient = createSupabaseAdminClient({
        supabaseUrl: 'https://example.supabase.co',
        supabaseServiceRoleKey: 'service-role-key',
        smtpSender: async () => {
          smtpCalls += 1;
          throw new Error('Connection timeout');
        },
      });

      const blockedRes = await smtpBlockedClient.sendTestEmails({
        recipients: ['a@gmail.com', 'b@gmail.com', 'c@gmail.com'],
      });
      expect(smtpCalls).toBe(1); // Failed fast on first recipient without waiting for b & c!
      expect(blockedRes.ok).toBe(false);
      expect(blockedRes.sent_count).toBe(0);
      expect(blockedRes.reason).toContain('Render Free Tier blocks outbound SMTP ports 465 & 587');
      expect(blockedRes.reason).toContain('GMAIL_ALERT_WEBHOOK_URL');

      // 2. When GMAIL_ALERT_WEBHOOK_URL (HTTPS port 443) is set, delivers via HTTPS without calling blocked SMTP
      smtpCalls = 0;
      vi.stubEnv(
        'GMAIL_ALERT_WEBHOOK_URL',
        'https://script.google.com/macros/s/demo/exec'
      );
      const webhookCalls: Array<{ url: string; body: string }> = [];
      const httpsRelayClient = createSupabaseAdminClient({
        supabaseUrl: 'https://example.supabase.co',
        supabaseServiceRoleKey: 'service-role-key',
        smtpSender: async () => {
          smtpCalls += 1;
          throw new Error('Should not hit blocked SMTP when HTTPS relay exists');
        },
        fetchImpl: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          webhookCalls.push({
            url: String(input),
            body: String(init?.body ?? ''),
          });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as typeof fetch,
      });

      const relayRes = await httpsRelayClient.sendTestEmails({
        recipients: ['a@gmail.com', 'b@gmail.com'],
      });
      expect(smtpCalls).toBe(0);
      expect(relayRes.ok).toBe(true);
      expect(relayRes.channel).toBe('gmail_webhook');
      expect(relayRes.sent_count).toBe(2);
      expect(webhookCalls).toHaveLength(2);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('attachWeekOverWeekComparison & mobile-first renderWeeklyAdminEmail / renderWeeklyStaffEmail include deltas and responsive layout', () => {
    const prevReport = buildWeeklyAttendanceReport({
      weekStartIst: '2026-12-03',
      weekEndIst: '2026-12-09',
      holidays: [],
      overrides: [],
      leaves: [],
      schools: [{ id: 's1', name: 'Medipalli Campus' }],
      employees: [
        {
          id: 'e1',
          email: 'e1@hsgtg.in',
          full_name: 'Arjun Rao',
          hsg_id: 'HSG/TS/001',
          designation: 'Scout Master',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
      ],
      attendance: [
        {
          employee_id: 'e1',
          attendance_date: '2026-12-04',
          attendance_type: 'full_day',
          checkin_at: '2026-12-04T03:30:00Z',
          checkout_at: '2026-12-04T11:30:00Z',
          doc_closure_status: 'none',
          school_id: 's1',
        },
      ],
    });

    const currRaw = buildWeeklyAttendanceReport({
      weekStartIst: '2026-12-10',
      weekEndIst: '2026-12-16',
      holidays: [],
      overrides: [],
      leaves: [],
      schools: [{ id: 's1', name: 'Medipalli Campus' }],
      employees: [
        {
          id: 'e1',
          email: 'e1@hsgtg.in',
          full_name: 'Arjun Rao',
          hsg_id: 'HSG/TS/001',
          designation: 'Scout Master',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
      ],
      attendance: [
        ...['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14', '2026-12-15', '2026-12-16'].map((d) => ({
          employee_id: 'e1',
          attendance_date: d,
          attendance_type: 'full_day' as const,
          checkin_at: `${d}T03:30:00Z`,
          checkout_at: `${d}T11:30:00Z`,
          doc_closure_status: 'none',
          school_id: 's1',
        })),
      ],
    });

    const compared = attachWeekOverWeekComparison(currRaw, prevReport);
    expect(compared.staffMetrics[0].previousCompliancePct).toBe(16.7);
    expect(compared.staffMetrics[0].complianceDeltaPct).toBe(83.3);
    expect(compared.averageComplianceDeltaPct).toBe(83.3);

    const adminEmail = renderWeeklyAdminEmail(compared);
    expect(adminEmail.html).toContain('viewport');
    expect(adminEmail.html).toContain('#0f766e');
    expect(adminEmail.html).toContain('#d97706');
    expect(adminEmail.html).toContain('Last Wk:');
    expect(adminEmail.html).toContain('+83.3%');
    expect(adminEmail.text).toContain('Prev Wk: 16.7%');

    const staffEmail = renderWeeklyStaffEmail(
      compared.staffMetrics[0],
      {
        weekStartIst: '2026-12-10',
        weekEndIst: '2026-12-16',
        generatedAtIst: '16 Dec 2026 IST',
      },
      {
        engine: 'coaching_template',
        headline: 'Great Week Ahead',
        summaryText: 'Thank you for regular attendance this week.',
        actionTip: 'Keep the same routine next week.',
      }
    );
    expect(staffEmail.subject).toMatch(/^Your Weekly Performance\b/);
    expect(staffEmail.html).toContain('>Weekly Performance</h1>');
    expect(staffEmail.html).not.toMatch(/Engagement|Encouragement|Exemplary Consistency|Mentor Note|Gemini/i);
    expect(staffEmail.text).not.toMatch(/Exemplary Consistency|Mentor Note|Gemini/i);
    expect(staffEmail.html).toContain('#0f766e');
    expect(staffEmail.html).toContain('Last Week:');
    expect(staffEmail.html).toContain('+83.3%');
    expect(staffEmail.text).toContain('Your weekly rank is 1 out of 1.');
    expect(staffEmail.html).toContain('Your weekly rank is');
  });

  it('applies exact score cutoffs (70% Below Average, 71-84% Average, >=85% Good), assigns weekly ranks cleanly, and keeps staff emails private', async () => {
    // 5 working days (Mon-Fri Dec 7-11 2026, Sat Dec 12 holiday -> effective 5 working days)
    // - Good (100%): 5 full days = Rank 1 of 3
    // - Average (80%): 4 full days = Rank 2 of 3
    // - Below Average (70%): 3 full days + 1 half day = 3.5/5 = 70.0% -> Rank 3 of 3
    const report = buildWeeklyAttendanceReport({
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      workingDaysMode: 'mon_sat',
      holidays: [{ holiday_date: '2026-12-12', name: 'Holiday' }],
      overrides: [],
      leaves: [],
      schools: [{ id: 's1', name: 'Medipalli Campus' }],
      employees: [
        {
          id: 'emp-100',
          email: 'ananya@hsgtg.in',
          full_name: 'Ananya Sharma',
          hsg_id: 'HSG/TS/101',
          designation: 'Guide Captain',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
        {
          id: 'emp-80',
          email: 'meera@hsgtg.in',
          full_name: 'Meera Nair',
          hsg_id: 'HSG/TS/102',
          designation: 'Scout Master',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
        {
          id: 'emp-70',
          email: 'ramesh@hsgtg.in',
          full_name: 'Ramesh Naik',
          hsg_id: 'HSG/TS/103',
          designation: 'Scout Master',
          assigned_school_id: 's1',
          approval_status: 'approved',
        },
      ],
      attendance: [
        ...['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map((d) => ({
          employee_id: 'emp-100',
          attendance_date: d,
          attendance_type: 'full_day' as const,
          checkin_at: `${d}T03:30:00Z`,
          checkout_at: `${d}T11:30:00Z`,
          doc_closure_status: 'none',
          school_id: 's1',
        })),
        ...['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map((d) => ({
          employee_id: 'emp-80',
          attendance_date: d,
          attendance_type: 'full_day' as const,
          checkin_at: `${d}T03:30:00Z`,
          checkout_at: `${d}T11:30:00Z`,
          doc_closure_status: 'none',
          school_id: 's1',
        })),
        ...['2026-12-07', '2026-12-08', '2026-12-09'].map((d) => ({
          employee_id: 'emp-70',
          attendance_date: d,
          attendance_type: 'full_day' as const,
          checkin_at: `${d}T03:30:00Z`,
          checkout_at: `${d}T11:30:00Z`,
          doc_closure_status: 'none',
          school_id: 's1',
        })),
        {
          employee_id: 'emp-70',
          attendance_date: '2026-12-10',
          attendance_type: 'half_day',
          checkin_at: '2026-12-10T03:30:00Z',
          checkout_at: '2026-12-10T08:30:00Z',
          doc_closure_status: 'none',
          school_id: 's1',
        },
      ],
    });

    const ananya = report.staffMetrics.find((m) => m.employeeId === 'emp-100')!;
    const meera = report.staffMetrics.find((m) => m.employeeId === 'emp-80')!;
    const ramesh = report.staffMetrics.find((m) => m.employeeId === 'emp-70')!;

    expect(ananya.compliancePct).toBe(100);
    expect(ananya.performanceTier).toBe('Good');
    expect(ananya.weeklyRank).toBe(1);
    expect(ananya.totalRankedStaff).toBe(3);

    expect(meera.compliancePct).toBe(80);
    expect(meera.performanceTier).toBe('Average');
    expect(meera.weeklyRank).toBe(2);
    expect(meera.totalRankedStaff).toBe(3);

    // 70% must be classified as 'Below Average', never Average
    expect(ramesh.compliancePct).toBe(70);
    expect(ramesh.performanceTier).toBe('Below Average');
    expect(ramesh.attendingProperly).toBe(false);
    expect(ramesh.weeklyRank).toBe(3);
    expect(ramesh.totalRankedStaff).toBe(3);

    // Verify per-person privacy, simple wording, heading, subject & forbidden words
    const rameshAi = await generateStaffWeeklyAiMotivation({
      staff: ramesh,
      weekStartIst: '2026-12-07',
      weekEndIst: '2026-12-13',
      geminiApiKey: '',
    });
    const rameshMail = renderWeeklyStaffEmail(
      ramesh,
      {
        weekStartIst: '2026-12-07',
        weekEndIst: '2026-12-13',
        generatedAtIst: '13 Dec 2026 IST',
      },
      rameshAi
    );
    expect(rameshMail.text).toContain('Your weekly rank is 3 out of 3.');
    expect(rameshMail.html).toContain('>Weekly Performance</h1>');
    expect(rameshMail.html).toContain('Below Average');
    // Must contain only Ramesh's own data, zero colleagues
    expect(rameshMail.text).toContain('Ramesh Naik');
    expect(rameshMail.text).not.toContain('Ananya Sharma');
    expect(rameshMail.text).not.toContain('Meera Nair');
    expect(rameshMail.html).not.toContain('Ananya Sharma');
    expect(rameshMail.html).not.toContain('Meera Nair');
    expect(rameshMail.html).not.toMatch(/Exemplary|Mentor Note|Gemini/i);
  });
});

describe('Firebase timed push reminders, working-day/leave filters, checkout proximity alerts & 60s scheduler', () => {
  it('filters checkin (8:30/9:00/9:15/9:28) & checkout (3:35/4:30) slots by working day, leave, and punch state via Firebase FCM', async () => {
    const fcmPayloads: Array<{
      tokens: string[];
      title: string;
      body: string;
      slot?: string;
    }> = [];
    let isHolidayToday = false;

    const client = createSupabaseAdminClient({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseServiceRoleKey: 'service-role',
      firebaseConfig: {
        projectId: 'hsg-tg-archive',
        clientEmail: 'firebase-admin@hsg-tg-archive.iam.gserviceaccount.com',
        privateKey: 'mock-unused-because-override',
        accessTokenOverride: 'mock-google-oauth-token',
      },
      fetchImpl: (async (url: string | URL, init?: RequestInit) => {
        const target = String(url);
        if (target.includes('fcm.googleapis.com')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as {
            message?: {
              token?: string;
              notification?: { title?: string; body?: string };
              data?: { slot?: string };
            };
          };
          fcmPayloads.push({
            tokens: parsed.message?.token ? [parsed.message.token] : [],
            title: parsed.message?.notification?.title ?? '',
            body: parsed.message?.notification?.body ?? '',
            slot: parsed.message?.data?.slot,
          });
          return new Response(JSON.stringify({ name: 'msg-fcm-1' }), { status: 200 });
        }
        if (target.includes('/rest/v1/app_config')) {
          return new Response(
            JSON.stringify([{ working_days_mode: 'mon_sat' }]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/holidays')) {
          return new Response(
            JSON.stringify(
              isHolidayToday
                ? [{ holiday_date: '2026-12-14', name: 'State Day' }]
                : []
            ),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/working_day_overrides')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (target.includes('/rest/v1/admin_emails')) {
          return new Response(
            JSON.stringify([{ email: 'hq@hsgtelangana.in' }]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/device_push_tokens')) {
          return new Response(
            JSON.stringify([
              {
                email: 'scout1@hsg.in',
                platform: 'android',
                fcm_token: 'fcm-tok-unchecked-100001',
              },
              {
                email: 'scout2@hsg.in',
                platform: 'android',
                fcm_token: 'fcm-tok-checkedin-200002',
              },
              {
                email: 'scout3@hsg.in',
                platform: 'android',
                fcm_token: 'fcm-tok-onleave-300003',
              },
              {
                email: 'hq@hsgtelangana.in',
                platform: 'web',
                fcm_token: 'fcm-tok-admin-400004',
              },
            ]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/employees')) {
          return new Response(
            JSON.stringify([
              {
                id: 'e1',
                full_name: 'Unchecked Staff',
                hsg_id: 'HSG-1',
                email: 'scout1@hsg.in',
                designation: 'Scout Master',
                approval_status: 'approved',
              },
              {
                id: 'e2',
                full_name: 'CheckedIn Staff',
                hsg_id: 'HSG-2',
                email: 'scout2@hsg.in',
                designation: 'Scout Master',
                approval_status: 'approved',
              },
              {
                id: 'e3',
                full_name: 'Leave Staff',
                hsg_id: 'HSG-3',
                email: 'scout3@hsg.in',
                designation: 'Guide Captain',
                approval_status: 'approved',
              },
            ]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/attendance_records')) {
          return new Response(
            JSON.stringify([
              {
                employee_id: 'e2',
                attendance_type: 'full_day',
                checkin_at: '2026-12-14T03:20:00Z',
                checkout_at: null,
                doc_closure_status: 'none',
              },
            ]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/leave_requests')) {
          return new Response(JSON.stringify([{ employee_id: 'e3' }]), {
            status: 200,
          });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch,
    });

    // 1. 09:00 IST (03:30 UTC on Monday 2026-12-14): ONLY unchecked working staff e1 receives exact copy
    const res900 = await client.dispatchPushReminder!({
      targetRole: 'staff',
      slot: 'auto',
      nowOverride: new Date('2026-12-14T03:30:00.000Z'),
    });
    expect(res900.slot).toBe('checkin_900');
    expect(res900.target_tokens).toBe(1);
    expect(fcmPayloads[0]).toMatchObject({
      tokens: ['fcm-tok-unchecked-100001'],
      body: 'This is a reminder to check in.',
    });

    // 2. 09:28 IST (03:58 UTC): exact final reminder ONLY to unchecked e1
    const res928 = await client.dispatchPushReminder!({
      targetRole: 'staff',
      slot: 'checkin_928',
      nowOverride: new Date('2026-12-14T03:58:00.000Z'),
    });
    expect(res928.target_tokens).toBe(1);
    expect(fcmPayloads[1].tokens).toEqual(['fcm-tok-unchecked-100001']);
    expect(fcmPayloads[1].body).toContain(
      'You have 2 minutes left for checking in.'
    );
    expect(fcmPayloads[1].body).toContain(
      'This is the last minute for you to check in.'
    );

    // 3. 15:35 IST (10:05 UTC): ONLY checked-in open shift e2 receives 'Please check out.'
    const res1530 = await client.dispatchPushReminder!({
      targetRole: 'staff',
      slot: 'checkout_1530',
      nowOverride: new Date('2026-12-14T10:05:00.000Z'),
    });
    expect(res1530.target_tokens).toBe(1);
    expect(fcmPayloads[2]).toMatchObject({
      tokens: ['fcm-tok-checkedin-200002'],
      body: 'Please check out.',
    });

    // 4. 16:30 IST (11:00 UTC): ONLY checked-in open shift e2 receives 'Don't forget to check out and leave.'
    const res1630 = await client.dispatchPushReminder!({
      targetRole: 'staff',
      slot: 'checkout_1630',
      nowOverride: new Date('2026-12-14T11:00:00.000Z'),
    });
    expect(res1630.target_tokens).toBe(1);
    expect(fcmPayloads[3]).toMatchObject({
      tokens: ['fcm-tok-checkedin-200002'],
      body: "Don't forget to check out and leave.",
    });

    // 5. Mistimed UTC cron trigger at 14:00 IST (08:30 UTC) for checkin_830 skips safely without buzzing staff
    const resMistimed830 = await client.dispatchPushReminder!({
      targetRole: 'staff',
      slot: 'checkin_830',
      nowOverride: new Date('2026-12-14T08:30:00.000Z'),
    });
    expect(resMistimed830.skipped).toBe(true);
    expect(resMistimed830.target_tokens).toBe(0);
    expect(fcmPayloads.length).toBe(4);

    // 6. Holiday skips completely without sending FCM
    isHolidayToday = true;
    const resHoliday = await client.dispatchPushReminder!({
      targetRole: 'staff',
      slot: 'checkin_900',
      nowOverride: new Date('2026-12-14T03:30:00.000Z'),
    });
    expect(resHoliday.skipped).toBe(true);
    expect(fcmPayloads.length).toBe(4);
  });

  it('dispatches background >200m checkout proximity Firebase alert with window, open-shift & 10-min dedupe checks, and supports HTTP + 60s scheduler', async () => {
    const sentFcm: Array<{ token: string; title: string; body: string }> = [];

    const client = createSupabaseAdminClient({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseServiceRoleKey: 'service-role',
      firebaseConfig: {
        projectId: 'hsg-tg-archive',
        clientEmail: 'firebase-admin@hsg-tg-archive.iam.gserviceaccount.com',
        privateKey: 'mock-unused-because-override',
        accessTokenOverride: 'mock-google-oauth-token',
      },
      fetchImpl: (async (url: string | URL, init?: RequestInit) => {
        const target = String(url);
        if (target.includes('fcm.googleapis.com')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as {
            message?: {
              token?: string;
              notification?: { title?: string; body?: string };
            };
          };
          sentFcm.push({
            token: parsed.message?.token ?? '',
            title: parsed.message?.notification?.title ?? '',
            body: parsed.message?.notification?.body ?? '',
          });
          return new Response(JSON.stringify({ name: 'prox-1' }), { status: 200 });
        }
        if (target.includes('/rest/v1/employees')) {
          if (target.includes('scout2%40hsg.in')) {
            return new Response(
              JSON.stringify([{ id: 'e2', email: 'scout2@hsg.in' }]),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify([{ id: 'e1', email: 'scout1@hsg.in' }]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/device_push_tokens')) {
          return new Response(
            JSON.stringify([
              { email: 'scout2@hsg.in', fcm_token: 'fcm-tok-e2-500005' },
            ]),
            { status: 200 }
          );
        }
        if (target.includes('/rest/v1/attendance_records')) {
          if (target.includes('e2')) {
            return new Response(
              JSON.stringify([
                {
                  employee_id: 'e2',
                  checkin_at: '2026-12-14T03:30:00Z',
                  checkout_at: null,
                  doc_closure_status: 'none',
                },
              ]),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch,
    });

    // Outside afternoon window (12:00 IST = 06:30 UTC) skips
    const noonSkip = await client.dispatchCheckoutProximityAlert!({
      email: 'scout2@hsg.in',
      distanceMeters: 170,
      schoolName: 'Sage School Medipalli',
      nowOverride: new Date('2026-12-14T06:30:00.000Z'),
    });
    expect(noonSkip.skipped).toBe(true);

    // No open check-in (e1) at 15:45 IST skips
    const noShiftSkip = await client.dispatchCheckoutProximityAlert!({
      email: 'scout1@hsg.in',
      distanceMeters: 170,
      schoolName: 'Sage School Medipalli',
      nowOverride: new Date('2026-12-14T10:15:00.000Z'),
    });
    expect(noShiftSkip.skipped).toBe(true);
    expect(noShiftSkip.reason).toMatch(/No open shift/i);

    // Open shift inside 15:30–16:40 IST (15:45 IST) dispatches Firebase FCM before 200m
    const proxSent = await client.dispatchCheckoutProximityAlert!({
      email: 'scout2@hsg.in',
      distanceMeters: 165,
      schoolName: 'Sage School Medipalli',
      nowOverride: new Date('2026-12-14T10:15:00.000Z'),
    });
    expect(proxSent.ok).toBe(true);
    expect(proxSent.target_tokens).toBe(1);
    expect(sentFcm[0]).toMatchObject({
      token: 'fcm-tok-e2-500005',
      title: 'Please Check Out Before Leaving',
    });
    expect(sentFcm[0].body).toContain('~165 m');
    expect(sentFcm[0].body).toContain('200 m');

    // Second trigger 2 minutes later deduplicates within 10-minute cooldown
    const proxDedupe = await client.dispatchCheckoutProximityAlert!({
      email: 'scout2@hsg.in',
      distanceMeters: 185,
      schoolName: 'Sage School Medipalli',
      nowOverride: new Date('2026-12-14T10:17:00.000Z'),
    });
    expect(proxDedupe.skipped).toBe(true);
    expect(sentFcm.length).toBe(1);

    // HTTP endpoints: /api/staff/checkout-proximity-alert + ?slot=checkin_928&async=true
    const asyncSlots: string[] = [];
    const proxCalls: number[] = [];
    const httpServer = createAppServer({
      cronSecret: 'cron-push-secret',
      supabaseAdminClient: {
        ...client,
        verifyAuthenticatedJwt: async (authHeader) =>
          authHeader === 'Bearer staff-jwt'
            ? { ok: true, email: 'scout2@hsg.in', userId: 'uid-e2' }
            : { ok: false, statusCode: 401, error: 'Auth required' },
        dispatchPushReminder: async (input) => {
          asyncSlots.push(String(input.slot ?? ''));
          return {
            ok: true,
            configured: true,
            slot: input.slot,
            target_role: input.targetRole,
            target_tokens: 1,
            fcm: { ok: true, configured: true, sentCount: 1, failedCount: 0 },
          };
        },
        dispatchCheckoutProximityAlert: async (input) => {
          proxCalls.push(input.distanceMeters);
          return {
            ok: true,
            configured: true,
            target_tokens: 1,
            distance_meters: input.distanceMeters,
          };
        },
      },
    });
    await new Promise<void>((resolve) =>
      httpServer.listen(0, '127.0.0.1', () => resolve())
    );
    const addr = httpServer.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const unauthProx = await fetch(`${base}/api/staff/checkout-proximity-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ distanceMeters: 162 }),
      });
      expect(unauthProx.status).toBe(401);

      const badDist = await fetch(`${base}/api/staff/checkout-proximity-alert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer staff-jwt',
        },
        body: JSON.stringify({ distanceMeters: -5 }),
      });
      expect(badDist.status).toBe(400);

      const okProx = await fetch(`${base}/api/staff/checkout-proximity-alert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer staff-jwt',
        },
        body: JSON.stringify({
          distanceMeters: 162,
          schoolName: 'Sage School Medipalli',
        }),
      });
      expect(okProx.status).toBe(200);
      expect(proxCalls).toEqual([162]);

      const asyncPushRes = await fetch(
        `${base}/api/jobs/send-push-reminder?slot=checkin_928&async=true`,
        {
          method: 'POST',
          headers: { 'x-cron-secret': 'cron-push-secret' },
        }
      );
      expect(asyncPushRes.status).toBe(202);
      await new Promise((r) => setTimeout(r, 20));
      expect(asyncSlots).toContain('checkin_928');

      // Scheduler dispatches 09:28 IST push exactly once per IST day even when called twice
      const scheduledSlots: string[] = [];
      const sched = startDailyTelemetryRollupScheduler(
        {
          runTelemetryRollup: async () => ({
            success: true,
            retention_days: 30,
            cutoff_date: '2026-11-14',
            target_month: '2026-12',
            daily_rows_upserted: 0,
            monthly_rows_upserted: 0,
            deleted_telemetry_rows: 0,
            remaining_telemetry_rows: 0,
          }),
          dispatchPushReminder: async (inp) => {
            scheduledSlots.push(String(inp.slot ?? ''));
            return {
              ok: true,
              configured: true,
              slot: inp.slot,
              target_role: inp.targetRole,
              target_tokens: 1,
              fcm: { ok: true, configured: true, sentCount: 1, failedCount: 0 },
            };
          },
        },
        {
          intervalMs: 600_000,
          initialDelayMs: 600_000,
          nowProvider: () => new Date('2026-12-14T03:58:15.000Z'),
        }
      );
      try {
        expect(await sched.tick()).toBe(true);
        expect(await sched.tick()).toBe(false);
        expect(scheduledSlots).toEqual(['checkin_928']);
      } finally {
        sched.stop();
      }
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  it('GET /api/admin/leave-requests requires Admin JWT and returns service-role leave rows cleanly', async () => {
    const baseClient = createSupabaseAdminClient({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseServiceRoleKey: 'service-role',
      fetchImpl: (async (url: string | URL) => {
        if (String(url).includes('/rest/v1/leave_requests')) {
          return new Response(
            JSON.stringify([
              {
                id: 'lr-srv-1',
                employee_id: 'emp-1',
                leave_type: 'sick',
                start_date: '2026-12-18',
                end_date: '2026-12-29',
                reason: 'Medical checkup',
                status: 'pending',
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch,
    });

    const httpServer = createAppServer({
      supabaseAdminClient: {
        ...baseClient,
        verifyAdminJwt: async (authHeader?: string) => {
          if (authHeader === 'Bearer admin-leave-jwt') {
            return {
              ok: true,
              userId: 'adm-1',
              email: 'admin@hsg.in',
            };
          }
          return {
            ok: false,
            statusCode: 403,
            error: 'Admin required',
          };
        },
      },
    });

    await new Promise<void>((resolve) =>
      httpServer.listen(0, '127.0.0.1', () => resolve())
    );
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      const deniedRes = await fetch(`${base}/api/admin/leave-requests`);
      expect(deniedRes.status).toBe(403);

      const okRes = await fetch(`${base}/api/admin/leave-requests`, {
        headers: { Authorization: 'Bearer admin-leave-jwt' },
      });
      expect(okRes.status).toBe(200);
      const body = (await okRes.json()) as {
        rows: Array<{ id: string; status: string }>;
      };
      expect(body.rows).toHaveLength(1);
      expect(body.rows[0].id).toBe('lr-srv-1');
      expect(body.rows[0].status).toBe('pending');
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  it('GET /api/public/analytics returns zero-PII aggregate metrics and validates month format', async () => {
    const baseClient = createSupabaseAdminClient({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseServiceRoleKey: 'service-role',
      fetchImpl: (async (url: string | URL) => {
        const u = String(url);
        if (u.includes('/rest/v1/schools')) {
          return new Response(
            JSON.stringify([
              { id: 'sch-1', district: 'Medchal-Malkajgiri', is_active: true },
              { id: 'sch-2', district: 'Hyderabad', is_active: true },
            ]),
            { status: 200 }
          );
        }
        if (u.includes('/rest/v1/employees')) {
          return new Response(
            JSON.stringify([{ id: 'emp-1' }, { id: 'emp-2' }]),
            { status: 200 }
          );
        }
        if (u.includes('/rest/v1/attendance_records')) {
          return new Response(
            JSON.stringify([
              {
                school_id: 'sch-1',
                attendance_date: '2026-12-16',
                attendance_type: 'full_day',
                checkin_at: '2026-12-16T03:45:00.000Z',
                checkout_at: '2026-12-16T10:30:00.000Z',
                doc_closure_status: null,
                checkin_geofence_status: 'inside',
                checkout_geofence_status: 'inside',
                checkin_accuracy: 12,
                is_offline_queued: true,
                ai_liveness_status: 'passed',
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }) as typeof fetch,
    });

    const httpServer = createAppServer({
      supabaseAdminClient: baseClient,
    });

    await new Promise<void>((resolve) =>
      httpServer.listen(0, '127.0.0.1', () => resolve())
    );
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      const badRes = await fetch(`${base}/api/public/analytics?month=bad-month`);
      expect(badRes.status).toBe(400);

      const okRes = await fetch(`${base}/api/public/analytics?month=2026-12`);
      expect(okRes.status).toBe(200);
      const data = (await okRes.json()) as {
        available: boolean;
        privacy_mode: string;
        kpis: {
          active_schools: number;
          districts_covered: number;
          approved_staff: number;
          completed_shifts: number;
          offline_sealed_punches: number;
        };
      };
      expect(data.available).toBe(true);
      expect(data.privacy_mode).toBe('aggregated_zero_pii');
      expect(data.kpis.active_schools).toBe(2);
      expect(data.kpis.districts_covered).toBe(2);
      expect(data.kpis.approved_staff).toBe(2);
      expect(data.kpis.completed_shifts).toBe(1);
      expect(data.kpis.offline_sealed_punches).toBe(1);
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });
});

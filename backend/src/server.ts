import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  getServerTimePayload,
  verifyGeofencePayload,
} from './geofenceValidator.js';
import { SlidingWindowRateLimiter } from './rateLimiter.js';
import {
  createSupabaseAdminClient,
  formatMonthlyAdminReportCsv,
  type PushReminderSlot,
  type SupabaseAdminClient,
} from './supabaseAdminService.js';
import type { GeofenceVerifyRequest } from './types.js';
import {
  handleAlertNotifierWebhook,
  handleSheetsSyncWebhook,
  type AlertNotifierWebhookPayload,
  type SheetsSyncWebhookPayload,
} from './webhookHandlers.js';

export interface AppServerOptions {
  corsOrigin?: string;
  webhookSecret?: string;
  cronSecret?: string;
  requireWebhookSecret?: boolean;
  requireAuthOnVerifyGeofence?: boolean;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  supabaseAdminClient?: SupabaseAdminClient;
}

const MAX_BODY_BYTES = 1024 * 1024;
const VALID_PUSH_SLOTS = new Set<PushReminderSlot>([
  'auto',
  'checkin_830',
  'checkin_900',
  'checkin_915',
  'checkin_928',
  'checkout_1530',
  'checkout_1630',
  'admin_progress',
]);
const PUSH_CRON_WINDOWS: Array<{
  slot: PushReminderSlot;
  startIst: string;
  endIst: string;
}> = [
  { slot: 'checkin_830', startIst: '08:30:00', endIst: '09:00:00' },
  { slot: 'checkin_900', startIst: '09:00:00', endIst: '09:15:00' },
  { slot: 'checkin_915', startIst: '09:15:00', endIst: '09:28:00' },
  { slot: 'checkin_928', startIst: '09:28:00', endIst: '10:00:00' },
  { slot: 'checkout_1530', startIst: '15:35:00', endIst: '16:25:00' },
  { slot: 'checkout_1630', startIst: '16:30:00', endIst: '17:15:00' },
];
const DEFAULT_PRODUCTION_ORIGINS = [
  'https://hindusthanscoutsandguidestg.onvoroa.com',
  'https://localhost',
  'capacitor://localhost',
];

function parseAllowedOrigins(rawCorsOrigin: string | undefined): string[] {
  const cleaned = (rawCorsOrigin ?? '').trim();
  if (cleaned) {
    return cleaned
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  }
  if (process.env.NODE_ENV === 'production') {
    return DEFAULT_PRODUCTION_ORIGINS;
  }
  return ['*'];
}

function buildSecurityHeaders(
  req: IncomingMessage,
  allowedOrigins: string[]
): Record<string, string> {
  const reqOrigin = String(req.headers.origin ?? '').trim();
  let allowOriginHeader =
    allowedOrigins[0] ?? 'https://hindusthanscoutsandguidestg.onvoroa.com';

  if (allowedOrigins.includes('*')) {
    allowOriginHeader = '*';
  } else if (reqOrigin && allowedOrigins.includes(reqOrigin)) {
    allowOriginHeader = reqOrigin;
  }

  return {
    'Access-Control-Allow-Origin': allowOriginHeader,
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, x-webhook-secret, x-cron-secret',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  };
}

function writeJson(
  req: IncomingMessage,
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  allowedOrigins: string[],
  extraHeaders: Record<string, string> = {}
): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...buildSecurityHeaders(req, allowedOrigins),
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0]!.trim();
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Request payload exceeds 1 MiB limit.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {} as T;
  }
  return JSON.parse(raw) as T;
}

function isValidNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function createAppServer(options: AppServerOptions = {}): Server {
  const allowedOrigins = parseAllowedOrigins(
    options.corsOrigin ?? process.env.CORS_ORIGIN
  );
  const webhookSecret = (
    options.webhookSecret ??
    process.env.WEBHOOK_SHARED_SECRET ??
    ''
  ).trim();
  const cronSecret = (
    options.cronSecret ??
    process.env.CRON_SECRET ??
    webhookSecret
  ).trim();
  const requireWebhookSecret =
    options.requireWebhookSecret ?? process.env.NODE_ENV === 'production';
  const requireAuthOnVerifyGeofence =
    options.requireAuthOnVerifyGeofence ?? process.env.NODE_ENV === 'production';
  const rateLimiter = new SlidingWindowRateLimiter({
    maxRequests: options.rateLimitMax ?? 120,
    windowMs: options.rateLimitWindowMs ?? 60_000,
  });
  const adminClient =
    options.supabaseAdminClient ?? createSupabaseAdminClient();

  const verifyCronOrAdminAccess = async (
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<boolean> => {
    const providedCron = String(
      req.headers['x-cron-secret'] ?? req.headers['x-webhook-secret'] ?? ''
    ).trim();
    const hasValidCronSecret = Boolean(
      cronSecret && providedCron && providedCron === cronSecret
    );
    if (hasValidCronSecret) return true;

    const authResult = await adminClient.verifyAdminJwt(
      req.headers.authorization
    );
    if (!authResult.ok) {
      writeJson(
        req,
        res,
        authResult.statusCode,
        { ok: false, error: authResult.error },
        allowedOrigins
      );
      return false;
    }
    return true;
  };

  return createServer(async (req, res) => {
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const rawUrl = req.url ?? '/';
      const parsedUrl = new URL(rawUrl, 'http://localhost');
      const urlPath = parsedUrl.pathname;

    if (method === 'OPTIONS') {
      res.writeHead(204, buildSecurityHeaders(req, allowedOrigins));
      res.end();
      return;
    }

    if (
      method === 'GET' &&
      (urlPath === '/health' || urlPath === '/api/health')
    ) {
      const time = getServerTimePayload();
      writeJson(
        req,
        res,
        200,
        {
          status: 'ok',
          service: 'hsg-telangana-backend',
          telemetrySaved: false,
          serverTimeIso: time.serverTimeIso,
          istDate: time.istDate,
        },
        allowedOrigins,
        { 'Cache-Control': 'no-store' }
      );
      return;
    }

    if (urlPath.startsWith('/api/')) {
      const rl = rateLimiter.check(getClientIp(req));
      if (!rl.allowed) {
        writeJson(
          req,
          res,
          429,
          { error: 'Rate limit exceeded. Please retry shortly.' },
          allowedOrigins,
          { 'Retry-After': String(rl.retryAfterSec) }
        );
        return;
      }
    }

    if (method === 'GET' && urlPath === '/api/server-time') {
      writeJson(req, res, 200, getServerTimePayload(), allowedOrigins);
      return;
    }

    if (method === 'GET' && urlPath === '/api/public/analytics') {
      const monthParam = parsedUrl.searchParams.get('month')?.trim();
      if (monthParam && !/^\d{4}-\d{2}$/.test(monthParam)) {
        writeJson(
          req,
          res,
          400,
          { available: false, error: 'Invalid month parameter. Expected YYYY-MM.' },
          allowedOrigins
        );
        return;
      }
      if (!adminClient.fetchPublicAnalyticsSummary) {
        writeJson(
          req,
          res,
          501,
          { available: false, error: 'Public analytics service unavailable.' },
          allowedOrigins
        );
        return;
      }
      try {
        const summary = await adminClient.fetchPublicAnalyticsSummary(monthParam);
        writeJson(req, res, 200, summary, allowedOrigins, {
          'Cache-Control': 'public, max-age=30',
        });
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            available: false,
            error:
              err instanceof Error
                ? err.message
                : 'Unable to aggregate public analytics.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/verify-geofence') {
      if (requireAuthOnVerifyGeofence) {
        const authUser = await adminClient.verifyAuthenticatedJwt(
          req.headers.authorization
        );
        if (!authUser.ok) {
          writeJson(
            req,
            res,
            authUser.statusCode,
            { error: authUser.error },
            allowedOrigins
          );
          return;
        }
      }

      let body: Partial<GeofenceVerifyRequest>;
      try {
        body = await readJsonBody<Partial<GeofenceVerifyRequest>>(req);
      } catch (err) {
        writeJson(
          req,
          res,
          400,
          {
            error:
              err instanceof Error ? err.message : 'Invalid JSON request body.',
          },
          allowedOrigins
        );
        return;
      }

      if (
        !isValidNumber(body.lat) ||
        !isValidNumber(body.lng) ||
        !isValidNumber(body.schoolLat) ||
        !isValidNumber(body.schoolLng)
      ) {
        writeJson(
          req,
          res,
          400,
          {
            error:
              'Numeric lat, lng, schoolLat, and schoolLng fields are required.',
          },
          allowedOrigins
        );
        return;
      }

      const result = verifyGeofencePayload({
        lat: body.lat,
        lng: body.lng,
        accuracy: body.accuracy,
        isMockGps: Boolean(body.isMockGps),
        schoolLat: body.schoolLat,
        schoolLng: body.schoolLng,
        radiusMeters: body.radiusMeters,
        geofenceMode: body.geofenceMode,
        maxAccuracyMeters: body.maxAccuracyMeters,
      });

      writeJson(req, res, 200, result, allowedOrigins);
      return;
    }

    if (
      method === 'POST' &&
      (urlPath === '/api/webhooks/sheets-sync' ||
        urlPath === '/api/webhooks/alert-notifier')
    ) {
      if (requireWebhookSecret && !webhookSecret) {
        writeJson(
          req,
          res,
          503,
          {
            ok: false,
            error:
              'Webhook endpoints require WEBHOOK_SHARED_SECRET when running in production.',
          },
          allowedOrigins
        );
        return;
      }

      if (webhookSecret) {
        const provided = String(req.headers['x-webhook-secret'] ?? '').trim();
        if (provided !== webhookSecret) {
          writeJson(
            req,
            res,
            401,
            { ok: false, error: 'Invalid or missing x-webhook-secret header.' },
            allowedOrigins
          );
          return;
        }
      }

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody<Record<string, unknown>>(req);
      } catch (err) {
        writeJson(
          req,
          res,
          400,
          {
            ok: false,
            error:
              err instanceof Error ? err.message : 'Invalid JSON request body.',
          },
          allowedOrigins
        );
        return;
      }

      if (urlPath === '/api/webhooks/sheets-sync') {
        const result = await handleSheetsSyncWebhook(
          body as SheetsSyncWebhookPayload
        );
        writeJson(req, res, 200, result, allowedOrigins);
        return;
      }

      const result = await handleAlertNotifierWebhook(
        body as AlertNotifierWebhookPayload
      );
      writeJson(req, res, 200, result, allowedOrigins);
      return;
    }

    if (method === 'POST' && urlPath === '/api/jobs/telemetry-rollup') {
      if (!(await verifyCronOrAdminAccess(req, res))) {
        return;
      }

      let body: { retentionDays?: unknown; targetMonth?: unknown };
      try {
        body = await readJsonBody<{
          retentionDays?: unknown;
          targetMonth?: unknown;
        }>(req);
      } catch (err) {
        writeJson(
          req,
          res,
          400,
          {
            ok: false,
            error:
              err instanceof Error ? err.message : 'Invalid JSON request body.',
          },
          allowedOrigins
        );
        return;
      }

      const retentionDays =
        typeof body.retentionDays === 'number' &&
        Number.isInteger(body.retentionDays)
          ? body.retentionDays
          : undefined;
      const targetMonth =
        typeof body.targetMonth === 'string' &&
        /^\d{4}-\d{2}$/.test(body.targetMonth.trim())
          ? body.targetMonth.trim()
          : undefined;

      try {
        const summary = await adminClient.runTelemetryRollup({
          retentionDays,
          targetMonth,
        });
        writeJson(req, res, 200, { ok: true, summary }, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Telemetry rollup execution failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/jobs/selfie-cleanup') {
      if (!(await verifyCronOrAdminAccess(req, res))) {
        return;
      }

      let body: { retentionDays?: unknown } = {};
      try {
        body = await readJsonBody<{ retentionDays?: unknown }>(req);
      } catch {
        // Ignore empty body safely
      }

      const retentionDays =
        typeof body.retentionDays === 'number' &&
        Number.isInteger(body.retentionDays)
          ? body.retentionDays
          : undefined;

      try {
        const cleanup = await adminClient.cleanupExpiredSelfies(retentionDays);
        writeJson(req, res, 200, cleanup, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error ? err.message : 'Selfie cleanup failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/jobs/nightly-digest') {
      if (!(await verifyCronOrAdminAccess(req, res))) {
        return;
      }

      let body: { force?: unknown; async?: unknown } = {};
      try {
        body = await readJsonBody<{ force?: unknown; async?: unknown }>(req);
      } catch {
        // Ignore empty body safely
      }

      const runAsync =
        parsedUrl.searchParams.get('async') === 'true' ||
        Boolean(body.async);

      if (runAsync) {
        void adminClient
          .sendNightlyHqDigest({ force: Boolean(body.force) })
          .catch((err) =>
            console.warn(
              '[hsg-nightly-digest async]',
              err instanceof Error ? err.message : err
            )
          );
        writeJson(
          req,
          res,
          202,
          { ok: true, queued: true, job: 'nightly-digest' },
          allowedOrigins
        );
        return;
      }

      try {
        const digest = await adminClient.sendNightlyHqDigest({
          force: Boolean(body.force),
        });
        writeJson(req, res, 200, digest, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Nightly digest delivery failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (
      method === 'GET' &&
      (urlPath === '/api/admin/monthly-summary' ||
        urlPath === '/api/admin/export-monthly.csv')
    ) {
      const authResult = await adminClient.verifyAdminJwt(
        req.headers.authorization
      );
      if (!authResult.ok) {
        writeJson(
          req,
          res,
          authResult.statusCode,
          { error: authResult.error },
          allowedOrigins
        );
        return;
      }

      const monthParam = (
        parsedUrl.searchParams.get('month') ??
        getServerTimePayload().istDate.slice(0, 7)
      ).trim();

      if (!/^\d{4}-\d{2}$/.test(monthParam)) {
        writeJson(
          req,
          res,
          400,
          { error: 'Query parameter month must be formatted as YYYY-MM.' },
          allowedOrigins
        );
        return;
      }

      try {
        const report = await adminClient.fetchMonthlyAdminReport(monthParam);
        if (urlPath === '/api/admin/export-monthly.csv') {
          const csv = formatMonthlyAdminReportCsv(report);
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="hsg-telangana-monthly-report-${monthParam}.csv"`,
            ...buildSecurityHeaders(req, allowedOrigins),
          });
          res.end(csv);
          return;
        }
        writeJson(req, res, 200, report, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            error:
              err instanceof Error
                ? err.message
                : 'Failed to generate monthly admin report.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'GET' && urlPath === '/api/admin/leave-requests') {
      const authResult = await adminClient.verifyAdminJwt(
        req.headers.authorization
      );
      if (!authResult.ok) {
        writeJson(
          req,
          res,
          authResult.statusCode,
          { error: authResult.error },
          allowedOrigins
        );
        return;
      }

      const employeeId =
        parsedUrl.searchParams.get('employeeId')?.trim() || undefined;
      const statusParam =
        parsedUrl.searchParams.get('status')?.trim() || undefined;
      const rawLimit = Number(parsedUrl.searchParams.get('limit') ?? 150);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 150;

      try {
        const rows = adminClient.listLeaveRequests
          ? await adminClient.listLeaveRequests({
              employeeId,
              status: statusParam,
              limit,
            })
          : [];
        writeJson(req, res, 200, { rows }, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            error:
              err instanceof Error
                ? err.message
                : 'Failed to load leave requests.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'GET' && urlPath === '/api/admin/firebase-status') {
      const authResult = await adminClient.verifyAdminJwt(
        req.headers.authorization
      );
      if (!authResult.ok) {
        writeJson(
          req,
          res,
          authResult.statusCode,
          { error: authResult.error },
          allowedOrigins
        );
        return;
      }
      const status = adminClient.checkLiveFirebaseStatus
        ? await adminClient.checkLiveFirebaseStatus()
        : adminClient.getFirebaseStatus
          ? adminClient.getFirebaseStatus()
          : {
              configured: false,
              archiveEnabled: false,
              projectId: null,
              fcmReady: false,
              firestoreReady: false,
              reason: 'Firebase client unavailable.',
            };
      writeJson(req, res, 200, status, allowedOrigins);
      return;
    }

    if (method === 'GET' && urlPath === '/api/admin/archived-telemetry') {
      const authResult = await adminClient.verifyAdminJwt(
        req.headers.authorization
      );
      if (!authResult.ok) {
        writeJson(
          req,
          res,
          authResult.statusCode,
          { error: authResult.error },
          allowedOrigins
        );
        return;
      }

      const employeeId =
        parsedUrl.searchParams.get('employeeId')?.trim() || undefined;
      const email = parsedUrl.searchParams.get('email')?.trim() || undefined;
      const monthParam = parsedUrl.searchParams.get('month')?.trim();
      const monthPrefix =
        monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : undefined;
      const dateParam = parsedUrl.searchParams.get('date')?.trim();
      const eventDate =
        dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
          ? dateParam
          : undefined;
      const rawLimit = Number(parsedUrl.searchParams.get('limit') ?? 1000);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 1000;

      try {
        if (!adminClient.listArchivedTelemetry) {
          writeJson(
            req,
            res,
            200,
            { ok: true, events: [], count: 0, source: 'firebase_firestore' },
            allowedOrigins
          );
          return;
        }
        const events = await adminClient.listArchivedTelemetry({
          employeeId,
          email,
          monthPrefix,
          eventDate,
          limit,
        });
        writeJson(
          req,
          res,
          200,
          {
            ok: true,
            events,
            count: events.length,
            source: 'firebase_firestore',
          },
          allowedOrigins
        );
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Failed to retrieve archived telemetry from Firebase.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/jobs/archive-to-firebase') {
      if (!(await verifyCronOrAdminAccess(req, res))) {
        return;
      }

      let body: {
        retentionDays?: unknown;
        includeAuditLogs?: unknown;
        dryRun?: unknown;
        async?: unknown;
      } = {};
      try {
        body = await readJsonBody<{
          retentionDays?: unknown;
          includeAuditLogs?: unknown;
          dryRun?: unknown;
          async?: unknown;
        }>(req);
      } catch {
        // Optional body
      }

      const runAsync =
        parsedUrl.searchParams.get('async') === 'true' ||
        Boolean(body.async);

      try {
        if (!adminClient.archiveToFirebase) {
          throw new Error('Firebase archival service is not initialized.');
        }
        if (runAsync) {
          void adminClient
            .archiveToFirebase({
              retentionDays:
                typeof body.retentionDays === 'number'
                  ? body.retentionDays
                  : undefined,
              includeAuditLogs:
                typeof body.includeAuditLogs === 'boolean'
                  ? body.includeAuditLogs
                  : undefined,
              dryRun:
                typeof body.dryRun === 'boolean' ? body.dryRun : undefined,
            })
            .catch((err) =>
              console.warn(
                '[hsg-firebase-archive async]',
                err instanceof Error ? err.message : err
              )
            );
          writeJson(
            req,
            res,
            202,
            { ok: true, queued: true, job: 'archive-to-firebase' },
            allowedOrigins
          );
          return;
        }
        const summary = await adminClient.archiveToFirebase({
          retentionDays:
            typeof body.retentionDays === 'number'
              ? body.retentionDays
              : undefined,
          includeAuditLogs:
            typeof body.includeAuditLogs === 'boolean'
              ? body.includeAuditLogs
              : undefined,
          dryRun: typeof body.dryRun === 'boolean' ? body.dryRun : undefined,
        });
        writeJson(req, res, 200, summary, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Firebase archival failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/jobs/send-push-reminder') {
      if (!(await verifyCronOrAdminAccess(req, res))) {
        return;
      }

      let body: {
        targetRole?: unknown;
        slot?: unknown;
        title?: unknown;
        body?: unknown;
        route?: unknown;
        force?: unknown;
      } = {};
      try {
        body = await readJsonBody<{
          targetRole?: unknown;
          slot?: unknown;
          title?: unknown;
          body?: unknown;
          route?: unknown;
          force?: unknown;
        }>(req);
      } catch {
        // Optional body
      }

      const querySlot = parsedUrl.searchParams.get('slot')?.trim();
      const bodySlot =
        typeof body.slot === 'string' ? body.slot.trim() : '';
      const rawSlot = querySlot || bodySlot || 'auto';
      if (!VALID_PUSH_SLOTS.has(rawSlot as PushReminderSlot)) {
        writeJson(
          req,
          res,
          400,
          { ok: false, error: `Invalid push reminder slot "${rawSlot}".` },
          allowedOrigins
        );
        return;
      }
      const slot = rawSlot as PushReminderSlot;
      const queryRole = parsedUrl.searchParams.get('targetRole')?.trim();
      const targetRole =
        body.targetRole === 'admin' ||
        queryRole === 'admin' ||
        slot === 'admin_progress'
          ? 'admin'
          : 'staff';
      const runAsync = parsedUrl.searchParams.get('async') === 'true';

      if (!adminClient.dispatchPushReminder) {
        writeJson(
          req,
          res,
          500,
          { ok: false, error: 'Firebase FCM dispatcher is not initialized.' },
          allowedOrigins
        );
        return;
      }

      const dispatchInput = {
        targetRole: targetRole as 'admin' | 'staff',
        slot,
        title: typeof body.title === 'string' ? body.title : undefined,
        body: typeof body.body === 'string' ? body.body : undefined,
        route: typeof body.route === 'string' ? body.route : undefined,
        force:
          parsedUrl.searchParams.get('force') === 'true' || Boolean(body.force),
      };

      if (runAsync) {
        void adminClient
          .dispatchPushReminder(dispatchInput)
          .then((summary) => {
            console.log(
              '[hsg-push-reminder-async]',
              JSON.stringify({
                slot,
                targetRole,
                target_tokens: summary.target_tokens,
                sent: summary.fcm?.sentCount ?? 0,
                skipped: summary.skipped ?? false,
                reason: summary.reason ?? null,
              })
            );
          })
          .catch((err) => {
            console.error(
              '[hsg-push-reminder-async]',
              err instanceof Error ? err.message : err
            );
          });
        writeJson(
          req,
          res,
          202,
          {
            ok: true,
            accepted: true,
            slot,
            target_role: targetRole,
            message: 'Firebase push reminder queued.',
          },
          allowedOrigins
        );
        return;
      }

      try {
        const summary = await adminClient.dispatchPushReminder(dispatchInput);
        writeJson(req, res, 200, summary, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error ? err.message : 'Push dispatch failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (
      method === 'POST' &&
      urlPath === '/api/staff/checkout-proximity-alert'
    ) {
      const authUser = await adminClient.verifyAuthenticatedJwt(
        req.headers.authorization
      );
      if (!authUser.ok) {
        writeJson(
          req,
          res,
          authUser.statusCode,
          { ok: false, error: authUser.error },
          allowedOrigins
        );
        return;
      }

      let body: {
        distanceMeters?: unknown;
        schoolName?: unknown;
      } = {};
      try {
        body = await readJsonBody<{
          distanceMeters?: unknown;
          schoolName?: unknown;
        }>(req);
      } catch (err) {
        writeJson(
          req,
          res,
          400,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Invalid JSON request body.',
          },
          allowedOrigins
        );
        return;
      }

      if (!isValidNumber(body.distanceMeters) || body.distanceMeters < 0) {
        writeJson(
          req,
          res,
          400,
          {
            ok: false,
            error: 'Non-negative numeric distanceMeters field is required.',
          },
          allowedOrigins
        );
        return;
      }

      try {
        if (!adminClient.dispatchCheckoutProximityAlert) {
          throw new Error(
            'Firebase checkout proximity dispatcher is not initialized.'
          );
        }
        const result = await adminClient.dispatchCheckoutProximityAlert({
          email: authUser.email,
          userId: authUser.userId,
          distanceMeters: body.distanceMeters,
          schoolName:
            typeof body.schoolName === 'string' ? body.schoolName : undefined,
        });
        writeJson(req, res, 200, result, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Checkout proximity push alert failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/admin/send-test-email') {
      const providedCron = String(
        req.headers['x-cron-secret'] ?? req.headers['x-webhook-secret'] ?? ''
      ).trim();
      const hasValidCron = Boolean(
        cronSecret && providedCron && providedCron === cronSecret
      );
      let triggeredBy = 'State HQ Automation';
      if (!hasValidCron) {
        const authResult = await adminClient.verifyAdminJwt(
          req.headers.authorization
        );
        if (!authResult.ok) {
          writeJson(
            req,
            res,
            authResult.statusCode,
            { ok: false, error: authResult.error },
            allowedOrigins
          );
          return;
        }
        triggeredBy = authResult.email;
      }

      let body: { recipients?: unknown; triggeredBy?: unknown } = {};
      try {
        body = await readJsonBody<{ recipients?: unknown; triggeredBy?: unknown }>(
          req
        );
      } catch {
        // Optional body
      }

      const recipients = Array.isArray(body.recipients)
        ? body.recipients.filter((v): v is string => typeof v === 'string')
        : typeof body.recipients === 'string'
          ? [body.recipients]
          : undefined;

      try {
        if (!adminClient.sendTestEmails) {
          throw new Error('Test email dispatcher is not initialized.');
        }
        const summary = await adminClient.sendTestEmails({
          recipients,
          triggeredBy:
            typeof body.triggeredBy === 'string' && body.triggeredBy.trim()
              ? body.triggeredBy.trim()
              : triggeredBy,
          backendUrl:
            typeof req.headers.host === 'string'
              ? req.headers.host
              : undefined,
        });
        writeJson(req, res, 200, summary, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Failed to dispatch test emails.',
          },
          allowedOrigins
        );
      }
      return;
    }

    if (method === 'POST' && urlPath === '/api/jobs/weekly-reports') {
      if (!(await verifyCronOrAdminAccess(req, res))) {
        return;
      }

      let body: {
        weekEndIst?: unknown;
        dryRun?: unknown;
        sendAdmin?: unknown;
        sendStaffAi?: unknown;
        force?: unknown;
        async?: unknown;
      } = {};
      try {
        body = await readJsonBody<{
          weekEndIst?: unknown;
          dryRun?: unknown;
          sendAdmin?: unknown;
          sendStaffAi?: unknown;
          force?: unknown;
          async?: unknown;
        }>(req);
      } catch {
        // Optional body
      }

      const runAsync =
        parsedUrl.searchParams.get('async') === 'true' ||
        Boolean(body.async);

      try {
        if (!adminClient.sendWeeklyReports) {
          throw new Error('Weekly report dispatcher is not initialized.');
        }
        const reportArgs = {
          weekEndIst:
            typeof body.weekEndIst === 'string' ? body.weekEndIst : undefined,
          dryRun: typeof body.dryRun === 'boolean' ? body.dryRun : undefined,
          sendAdmin:
            typeof body.sendAdmin === 'boolean' ? body.sendAdmin : undefined,
          sendStaffAi:
            typeof body.sendStaffAi === 'boolean' ? body.sendStaffAi : undefined,
          force: typeof body.force === 'boolean' ? body.force : undefined,
        };
        if (runAsync) {
          void adminClient
            .sendWeeklyReports(reportArgs)
            .catch((err) =>
              console.warn(
                '[hsg-weekly-reports async]',
                err instanceof Error ? err.message : err
              )
            );
          writeJson(
            req,
            res,
            202,
            { ok: true, queued: true, job: 'weekly-reports' },
            allowedOrigins
          );
          return;
        }
        const summary = await adminClient.sendWeeklyReports(reportArgs);
        writeJson(req, res, 200, summary, allowedOrigins);
      } catch (err) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Weekly HQ & AI staff report job failed.',
          },
          allowedOrigins
        );
      }
      return;
    }

    writeJson(req, res, 404, { error: 'Not found' }, allowedOrigins);
    } catch (err) {
      console.error('[hsg-telangana-backend] Unhandled request error:', err);
      if (!res.headersSent) {
        writeJson(
          req,
          res,
          500,
          {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Unexpected backend error occurred.',
          },
          allowedOrigins
        );
      } else {
        res.end();
      }
    }
  });
}

export interface AutoRollupSchedulerHandle {
  stop: () => void;
  tick: () => Promise<boolean>;
}

export function startDailyTelemetryRollupScheduler(
  adminClient: Pick<SupabaseAdminClient, 'runTelemetryRollup'> &
    Partial<
      Pick<
        SupabaseAdminClient,
        'sendNightlyHqDigest' | 'sendWeeklyReports' | 'dispatchPushReminder'
      >
    > = createSupabaseAdminClient(),
  options: {
    intervalMs?: number;
    initialDelayMs?: number;
    nowProvider?: () => Date;
  } = {}
): AutoRollupSchedulerHandle {
  let lastRunIstDate = '';
  let lastDigestIstDate = '';
  let lastWeeklyIstDate = '';
  const firedPushSlots = new Set<string>();
  let inFlight = false;

  const tick = async (): Promise<boolean> => {
    const now = options.nowProvider ? options.nowProvider() : new Date();
    const timePayload = getServerTimePayload(now);
    const todayIst = timePayload.istDate;
    const isAfterDigestHour = timePayload.istTime >= '20:00:00';
    const [istY, istM, istD] = todayIst.split('-').map(Number);
    const isMondayMorningIst =
      new Date(Date.UTC(istY, istM - 1, istD)).getUTCDay() === 1 &&
      timePayload.istTime >= '08:00:00';

    if (inFlight) {
      return false;
    }

    const allowAutoEmailCron = process.env.ENABLE_AUTO_EMAIL_CRON !== 'false';
    const allowAutoPushCron = process.env.ENABLE_AUTO_PUSH_CRON !== 'false';
    const needRollup = lastRunIstDate !== todayIst;
    const needDigest =
      allowAutoEmailCron &&
      Boolean(adminClient.sendNightlyHqDigest) &&
      isAfterDigestHour &&
      lastDigestIstDate !== todayIst;
    const needWeekly =
      allowAutoEmailCron &&
      Boolean(adminClient.sendWeeklyReports) &&
      isMondayMorningIst &&
      lastWeeklyIstDate !== todayIst;

    for (const existingKey of Array.from(firedPushSlots)) {
      if (!existingKey.endsWith(`:${todayIst}`)) {
        firedPushSlots.delete(existingKey);
      }
    }

    const duePushWindows =
      allowAutoPushCron && Boolean(adminClient.dispatchPushReminder)
        ? PUSH_CRON_WINDOWS.filter(
            (w) =>
              timePayload.istTime >= w.startIst &&
              timePayload.istTime < w.endIst &&
              !firedPushSlots.has(`${w.slot}:${todayIst}`)
          )
        : [];

    if (!needRollup && !needDigest && !needWeekly && duePushWindows.length === 0) {
      return false;
    }

    inFlight = true;
    try {
      let didWork = false;
      if (lastRunIstDate !== todayIst) {
        try {
          const summary = await adminClient.runTelemetryRollup({});
          lastRunIstDate = todayIst;
          console.log('[hsg-auto-rollup]', JSON.stringify(summary));
          didWork = true;
        } catch (rollupErr) {
          console.warn(
            '[hsg-auto-rollup] skipped:',
            rollupErr instanceof Error ? rollupErr.message : rollupErr
          );
        }
      }

      if (
        isAfterDigestHour &&
        lastDigestIstDate !== todayIst &&
        adminClient.sendNightlyHqDigest
      ) {
        await adminClient.sendNightlyHqDigest({}).catch(() => undefined);
        lastDigestIstDate = todayIst;
        didWork = true;
      }

      if (
        isMondayMorningIst &&
        lastWeeklyIstDate !== todayIst &&
        adminClient.sendWeeklyReports
      ) {
        await adminClient.sendWeeklyReports({}).catch(() => undefined);
        lastWeeklyIstDate = todayIst;
        didWork = true;
      }

      if (adminClient.dispatchPushReminder && duePushWindows.length > 0) {
        for (const win of duePushWindows) {
          const slotKey = `${win.slot}:${todayIst}`;
          const pushResult = await adminClient
            .dispatchPushReminder({
              targetRole: 'staff',
              slot: win.slot,
              nowOverride: now,
            })
            .catch(() => null);
          if (pushResult) {
            firedPushSlots.add(slotKey);
            console.log(
              '[hsg-auto-push]',
              JSON.stringify({
                slot: win.slot,
                istDate: todayIst,
                target_tokens: pushResult.target_tokens,
                sent: pushResult.fcm?.sentCount ?? 0,
                skipped: pushResult.skipped ?? false,
                reason: pushResult.reason ?? null,
              })
            );
            didWork = true;
          }
        }
      }
      return didWork;
    } catch (err) {
      console.warn(
        '[hsg-auto-rollup] skipped:',
        err instanceof Error ? err.message : err
      );
      return false;
    } finally {
      inFlight = false;
    }
  };

  const intervalMs = Math.max(60_000, options.intervalMs ?? 60_000);
  const initialDelayMs = Math.max(0, options.initialDelayMs ?? 15_000);

  const bootTimer = setTimeout(() => {
    void tick();
  }, initialDelayMs);
  bootTimer.unref?.();

  const recurringTimer = setInterval(() => {
    void tick();
  }, intervalMs);
  recurringTimer.unref?.();

  return {
    stop: () => {
      clearTimeout(bootTimer);
      clearInterval(recurringTimer);
    },
    tick,
  };
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const port = Number(process.env.PORT ?? 8787);
  const sharedAdminClient = createSupabaseAdminClient();
  const server = createAppServer({ supabaseAdminClient: sharedAdminClient });
  server.listen(port, () => {
    console.log(
      `[hsg-telangana-backend] listening on http://localhost:${port}`
    );
  });

  if (
    process.env.SUPABASE_URL?.trim() &&
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() &&
    process.env.ENABLE_AUTO_TELEMETRY_ROLLUP !== 'false'
  ) {
    startDailyTelemetryRollupScheduler(sharedAdminClient);
  }
}

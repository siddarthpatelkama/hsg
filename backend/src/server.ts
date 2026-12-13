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
}

const MAX_BODY_BYTES = 1024 * 1024;

function writeJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  corsOrigin: string
): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-webhook-secret',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(body));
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
  const corsOrigin = (
    options.corsOrigin ??
    process.env.CORS_ORIGIN ??
    '*'
  ).trim();
  const webhookSecret = (
    options.webhookSecret ??
    process.env.WEBHOOK_SHARED_SECRET ??
    ''
  ).trim();

  return createServer(async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const urlPath = (req.url ?? '/').split('?')[0];

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Headers':
          'Content-Type, Authorization, x-webhook-secret',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    if (method === 'GET' && urlPath === '/health') {
      const time = getServerTimePayload();
      writeJson(
        res,
        200,
        {
          status: 'ok',
          service: 'hsg-telangana-backend',
          serverTimeIso: time.serverTimeIso,
          istDate: time.istDate,
        },
        corsOrigin
      );
      return;
    }

    if (method === 'GET' && urlPath === '/api/server-time') {
      writeJson(res, 200, getServerTimePayload(), corsOrigin);
      return;
    }

    if (method === 'POST' && urlPath === '/api/verify-geofence') {
      let body: Partial<GeofenceVerifyRequest>;
      try {
        body = await readJsonBody<Partial<GeofenceVerifyRequest>>(req);
      } catch (err) {
        writeJson(
          res,
          400,
          {
            error:
              err instanceof Error ? err.message : 'Invalid JSON request body.',
          },
          corsOrigin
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
          res,
          400,
          {
            error:
              'Numeric lat, lng, schoolLat, and schoolLng fields are required.',
          },
          corsOrigin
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

      writeJson(res, 200, result, corsOrigin);
      return;
    }

    if (
      method === 'POST' &&
      (urlPath === '/api/webhooks/sheets-sync' ||
        urlPath === '/api/webhooks/alert-notifier')
    ) {
      if (webhookSecret) {
        const provided = String(req.headers['x-webhook-secret'] ?? '').trim();
        if (provided !== webhookSecret) {
          writeJson(
            res,
            401,
            { ok: false, error: 'Invalid or missing x-webhook-secret header.' },
            corsOrigin
          );
          return;
        }
      }

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody<Record<string, unknown>>(req);
      } catch (err) {
        writeJson(
          res,
          400,
          {
            ok: false,
            error:
              err instanceof Error ? err.message : 'Invalid JSON request body.',
          },
          corsOrigin
        );
        return;
      }

      if (urlPath === '/api/webhooks/sheets-sync') {
        const result = await handleSheetsSyncWebhook(
          body as SheetsSyncWebhookPayload
        );
        writeJson(res, 200, result, corsOrigin);
        return;
      }

      const result = await handleAlertNotifierWebhook(
        body as AlertNotifierWebhookPayload
      );
      writeJson(res, 200, result, corsOrigin);
      return;
    }

    writeJson(res, 404, { error: 'Not found' }, corsOrigin);
  });
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const port = Number(process.env.PORT ?? 8787);
  const server = createAppServer();
  server.listen(port, () => {
    console.log(
      `[hsg-telangana-backend] listening on http://localhost:${port}`
    );
  });
}

import nodemailer from 'nodemailer';
import type { AlertNotifierConfig, WebhookRelayResult } from './types.js';

export interface SheetsSyncWebhookPayload {
  fromDate?: string;
  toDate?: string;
  rows?: Array<Record<string, unknown>>;
  records?: Array<Record<string, unknown>>;
}

export interface AlertNotifierWebhookPayload {
  type?: string;
  table?: string;
  test?: boolean;
  record?: {
    id?: string;
    email?: string;
    alert_type?: string;
    severity?: string;
    title?: string;
    description?: string;
    distance_meters?: number | null;
    created_at?: string;
  };
}

export interface SmtpSendParams {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export type SmtpSender = (params: SmtpSendParams) => Promise<void>;

export async function defaultSmtpSender(params: SmtpSendParams): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: params.host,
    port: params.port,
    secure: params.secure,
    connectionTimeout: 7000,
    greetingTimeout: 7000,
    socketTimeout: 12000,
    auth: {
      user: params.user,
      pass: params.pass,
    },
  });

  await transporter.sendMail({
    from: params.from,
    to: params.to,
    subject: params.subject,
    text: params.text,
    ...(params.html ? { html: params.html } : {}),
  });
}

function parsePort(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 && num <= 65535 ? num : fallback;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const val = raw.trim().toLowerCase();
  if (val === 'true' || val === '1' || val === 'yes') return true;
  if (val === 'false' || val === '0' || val === 'no') return false;
  return fallback;
}

export async function handleSheetsSyncWebhook(
  payload: SheetsSyncWebhookPayload,
  webhookUrl: string | undefined = process.env.GOOGLE_SHEETS_WEBHOOK_URL,
  fetchImpl: typeof fetch = fetch
): Promise<WebhookRelayResult> {
  const rows = Array.isArray(payload.rows)
    ? payload.rows
    : Array.isArray(payload.records)
      ? payload.records
      : [];

  const targetUrl = (webhookUrl ?? '').trim();
  if (!targetUrl) {
    return {
      ok: false,
      skipped: true,
      reason: 'GOOGLE_SHEETS_WEBHOOK_URL is not configured.',
      count: rows.length,
    };
  }

  try {
    const resp = await fetchImpl(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'hsg-telangana-backend',
        fromDate: payload.fromDate ?? null,
        toDate: payload.toDate ?? null,
        syncedAtIso: new Date().toISOString(),
        rows,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        statusCode: resp.status,
        reason: errText || `Sheets webhook returned HTTP ${resp.status}.`,
        count: rows.length,
      };
    }

    return {
      ok: true,
      statusCode: resp.status,
      deliveries: ['google_sheets'],
      count: rows.length,
    };
  } catch (err) {
    return {
      ok: false,
      reason:
        err instanceof Error ? err.message : 'Sheets webhook request failed.',
      count: rows.length,
    };
  }
}

export function resolveSmtpConfig(config: AlertNotifierConfig = {}) {
  const smtpUser = (config.smtpUser ?? process.env.SMTP_USER ?? '').trim();
  const smtpPass = (config.smtpPass ?? process.env.SMTP_PASS ?? '').trim();
  const smtpHost = (
    config.smtpHost ??
    process.env.SMTP_HOST ??
    (smtpUser ? 'smtp.gmail.com' : '')
  ).trim();
  const smtpPort = config.smtpPort ?? parsePort(process.env.SMTP_PORT, 465);
  const smtpSecure =
    config.smtpSecure ??
    parseBoolean(process.env.SMTP_SECURE, smtpPort === 465);
  const alertFromEmail = (
    config.alertFromEmail ??
    process.env.ALERT_FROM_EMAIL ??
    (smtpUser
      ? `HSG Security Alerts <${smtpUser}>`
      : 'HSG Security Alerts <alerts@hsgtelangana.in>')
  ).trim();

  return {
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    alertFromEmail,
    configured: Boolean(smtpHost && smtpUser && smtpPass),
  };
}

export async function handleAlertNotifierWebhook(
  payload: AlertNotifierWebhookPayload,
  config: AlertNotifierConfig = {},
  fetchImpl: typeof fetch = fetch,
  smtpSender: SmtpSender = defaultSmtpSender
): Promise<WebhookRelayResult> {
  const alert = payload.record ?? {
    alert_type: 'mock_gps_detected',
    severity: 'high',
    title: 'HSG Telangana Test Security Alert',
    description: 'Test security notification triggered.',
    email: 'test@hsgtelangana.in',
    created_at: new Date().toISOString(),
  };

  const severity = (alert.severity ?? 'medium').toLowerCase();
  if (!payload.test && severity !== 'critical' && severity !== 'high') {
    return {
      ok: true,
      skipped: true,
      reason: `Severity '${severity}' is below instant notification threshold.`,
      deliveries: [],
    };
  }

  const {
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    alertFromEmail,
  } = resolveSmtpConfig(config);

  const gmailWebhookUrl = (
    config.gmailAlertWebhookUrl ??
    process.env.GMAIL_ALERT_WEBHOOK_URL ??
    ''
  ).trim();
  const adminAlertEmail = (
    config.adminAlertEmail ??
    process.env.ADMIN_ALERT_EMAIL ??
    ''
  )
    .trim()
    .toLowerCase();

  const subject = `[HSG Telangana ${severity.toUpperCase()}] ${alert.title ?? alert.alert_type ?? 'Security Alert'}`;
  const textBody = [
    'Hindustan Scouts & Guides — Telangana State Headquarters',
    'Attendance Security & Anti-Cheat Alert',
    '------------------------------------------------------',
    `Severity: ${severity.toUpperCase()}`,
    `Alert Type: ${alert.alert_type ?? 'unknown'}`,
    `Staff Email: ${alert.email ?? 'unknown'}`,
    `Distance: ${alert.distance_meters != null ? `${Math.round(alert.distance_meters)} m` : 'N/A'}`,
    `Details: ${alert.description ?? ''}`,
    `Timestamp: ${alert.created_at ?? new Date().toISOString()}`,
  ].join('\n');

  const deliveries: string[] = [];
  let smtpErrorMsg: string | null = null;

  if (smtpHost && smtpUser && smtpPass && adminAlertEmail) {
    try {
      await smtpSender({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        user: smtpUser,
        pass: smtpPass,
        from: alertFromEmail,
        to: adminAlertEmail,
        subject,
        text: textBody,
      });
      deliveries.push('smtp');
    } catch (err) {
      smtpErrorMsg =
        err instanceof Error ? err.message : 'SMTP delivery failed.';
    }
  }

  if (gmailWebhookUrl) {
    try {
      const resp = await fetchImpl(gmailWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          to: adminAlertEmail || null,
          subject,
          text: textBody,
          alert,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        return {
          ok: false,
          statusCode: resp.status,
          reason: errText || `Gmail webhook returned HTTP ${resp.status}.`,
          deliveries,
        };
      }
      deliveries.push('gmail_webhook');
    } catch (err) {
      return {
        ok: false,
        reason:
          err instanceof Error ? err.message : 'Gmail webhook request failed.',
        deliveries,
      };
    }
  }

  if (deliveries.length === 0 && smtpErrorMsg) {
    return {
      ok: false,
      statusCode: 502,
      reason: smtpErrorMsg,
      deliveries,
    };
  }

  if (deliveries.length === 0) {
    return {
      ok: false,
      skipped: true,
      reason:
        'No alert delivery channel configured (set SMTP_HOST, SMTP_USER, SMTP_PASS, ADMIN_ALERT_EMAIL, or GMAIL_ALERT_WEBHOOK_URL).',
      deliveries: [],
    };
  }

  return {
    ok: true,
    deliveries,
  };
}

import crypto from 'node:crypto';

export interface ExternalAuditRecord {
  id: string;
  created_at: string;
  actor_email: string;
  action_type: string;
  target_table: string;
  target_id: string | null;
  target_label: string;
  summary: string;
  before_state?: unknown;
  after_state?: unknown;
  metadata?: unknown;
}

export interface ExternalSinkConfig {
  firestoreProjectId?: string;
  firestoreClientEmail?: string;
  firestorePrivateKey?: string;
  firestoreCollection?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  fetchImpl?: typeof fetch;
}

export interface MirrorOutcome {
  provider: 'firestore' | 'webhook' | 'none';
  status: 'mirrored' | 'skipped' | 'failed';
  remoteRef?: string;
  error?: string;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function resolveExternalSinkConfig(
  overrides: ExternalSinkConfig = {}
): {
  firestoreConfigured: boolean;
  firestoreProjectId: string;
  firestoreClientEmail: string;
  firestorePrivateKey: string;
  firestoreCollection: string;
  webhookConfigured: boolean;
  webhookUrl: string;
  webhookSecret: string;
} {
  const firestoreProjectId = (
    overrides.firestoreProjectId ??
    process.env.FIRESTORE_PROJECT_ID ??
    ''
  ).trim();
  const firestoreClientEmail = (
    overrides.firestoreClientEmail ??
    process.env.FIRESTORE_CLIENT_EMAIL ??
    ''
  ).trim();
  const rawPrivateKey = (
    overrides.firestorePrivateKey ??
    process.env.FIRESTORE_PRIVATE_KEY ??
    ''
  ).trim();
  const firestorePrivateKey = rawPrivateKey.replace(/\\n/g, '\n');
  const firestoreCollection =
    (
      overrides.firestoreCollection ??
      process.env.FIRESTORE_AUDIT_COLLECTION ??
      'hsg_admin_audit_logs'
    ).trim() || 'hsg_admin_audit_logs';

  const webhookUrl = (
    overrides.webhookUrl ??
    process.env.EXTERNAL_AUDIT_WEBHOOK_URL ??
    ''
  ).trim();
  const webhookSecret = (
    overrides.webhookSecret ??
    process.env.EXTERNAL_AUDIT_WEBHOOK_SECRET ??
    ''
  ).trim();

  return {
    firestoreConfigured: Boolean(
      firestoreProjectId && firestoreClientEmail && firestorePrivateKey
    ),
    firestoreProjectId,
    firestoreClientEmail,
    firestorePrivateKey,
    firestoreCollection,
    webhookConfigured: Boolean(webhookUrl),
    webhookUrl,
    webhookSecret,
  };
}

export function buildFirestoreAuditFields(
  record: ExternalAuditRecord
): Record<string, { stringValue: string }> {
  const str = (v: unknown) =>
    v === null || v === undefined
      ? ''
      : typeof v === 'string'
        ? v
        : JSON.stringify(v);

  return {
    id: { stringValue: str(record.id) },
    created_at: { stringValue: str(record.created_at) },
    actor_email: { stringValue: str(record.actor_email) },
    action_type: { stringValue: str(record.action_type) },
    target_table: { stringValue: str(record.target_table) },
    target_id: { stringValue: str(record.target_id) },
    target_label: { stringValue: str(record.target_label) },
    summary: { stringValue: str(record.summary) },
    before_state_json: { stringValue: str(record.before_state) },
    after_state_json: { stringValue: str(record.after_state) },
    metadata_json: { stringValue: str(record.metadata) },
  };
}

export async function mintGoogleServiceAccountToken(
  clientEmail: string,
  privateKeyPem: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKeyPem));
  const assertion = `${signingInput}.${signature}`;

  const tokenResp = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent(
      'urn:ietf:params:oauth:grant-type:jwt-bearer'
    )}&assertion=${encodeURIComponent(assertion)}`,
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text().catch(() => '');
    throw new Error(
      errText || `Google OAuth token exchange failed (${tokenResp.status}).`
    );
  }

  const parsed = (await tokenResp.json()) as { access_token?: string };
  if (!parsed.access_token) {
    throw new Error('Google OAuth token response missing access_token.');
  }
  return parsed.access_token;
}

/**
 * Dual-database non-blocking audit sink.
 * Never throws: if secondary Firestore or external webhook storage fills up,
 * hits quota, or is disabled, Supabase primary workflows continue uninterrupted.
 */
export async function mirrorRecordToExternalStore(
  record: ExternalAuditRecord,
  config: ExternalSinkConfig = {}
): Promise<MirrorOutcome> {
  const resolved = resolveExternalSinkConfig(config);
  const fetchImpl = config.fetchImpl ?? fetch;

  if (resolved.firestoreConfigured) {
    try {
      const accessToken = await mintGoogleServiceAccountToken(
        resolved.firestoreClientEmail,
        resolved.firestorePrivateKey,
        fetchImpl
      );
      const docUrl =
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          resolved.firestoreProjectId
        )}/databases/(default)/documents/${encodeURIComponent(
          resolved.firestoreCollection
        )}?documentId=${encodeURIComponent(record.id)}`;

      const resp = await fetchImpl(docUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: buildFirestoreAuditFields(record),
        }),
      });

      // Treat 409 ALREADY_EXISTS as idempotent mirrored success
      if (resp.ok || resp.status === 409) {
        return {
          provider: 'firestore',
          status: 'mirrored',
          remoteRef: `${resolved.firestoreCollection}/${record.id}`,
        };
      }

      const txt = await resp.text().catch(() => '');
      return {
        provider: 'firestore',
        status: 'failed',
        error: txt || `Firestore returned HTTP ${resp.status}`,
      };
    } catch (err) {
      return {
        provider: 'firestore',
        status: 'failed',
        error:
          err instanceof Error ? err.message : 'Firestore mirror failed.',
      };
    }
  }

  if (resolved.webhookConfigured) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (resolved.webhookSecret) {
        headers['x-hsg-webhook-secret'] = resolved.webhookSecret;
      }
      const resp = await fetchImpl(resolved.webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(record),
      });
      if (resp.ok) {
        return {
          provider: 'webhook',
          status: 'mirrored',
          remoteRef: record.id,
        };
      }
      const txt = await resp.text().catch(() => '');
      return {
        provider: 'webhook',
        status: 'failed',
        error: txt || `External webhook returned HTTP ${resp.status}`,
      };
    } catch (err) {
      return {
        provider: 'webhook',
        status: 'failed',
        error:
          err instanceof Error
            ? err.message
            : 'External audit webhook mirror failed.',
      };
    }
  }

  return {
    provider: 'none',
    status: 'skipped',
    error: 'No external secondary database (Firestore or Webhook) configured.',
  };
}

import crypto from 'node:crypto';

export interface FirebaseServiceConfig {
  projectId?: string;
  clientEmail?: string;
  privateKey?: string;
  archiveEnabled?: boolean;
  fetchImpl?: typeof fetch;
  accessTokenOverride?: string;
}

export interface FirebaseStatusResult {
  configured: boolean;
  archiveEnabled: boolean;
  projectId: string | null;
  fcmReady: boolean;
  firestoreReady: boolean;
  reason?: string;
}

export interface FcmSendResult {
  ok: boolean;
  configured: boolean;
  sentCount: number;
  failedCount: number;
  skippedReason?: string;
  errors?: string[];
}

export interface FirestoreArchiveBatchResult {
  ok: boolean;
  configured: boolean;
  collection: string;
  attemptedCount: number;
  writtenCount: number;
  skippedReason?: string;
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values: FirestoreValue[] } }
  | { mapValue: { fields: Record<string, FirestoreValue> } };

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: Number.isFinite(val) ? val : 0 };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function createFirebaseClient(config: FirebaseServiceConfig = {}) {
  const fetchImpl = config.fetchImpl ?? fetch;
  let cachedToken: { token: string; expiresAtMs: number } | null = null;

  const resolveCredentials = () => {
    const projectId = (
      config.projectId ??
      process.env.FIREBASE_PROJECT_ID ??
      ''
    ).trim();
    const clientEmail = (
      config.clientEmail ??
      process.env.FIREBASE_CLIENT_EMAIL ??
      ''
    ).trim();
    const rawKey =
      config.privateKey ?? process.env.FIREBASE_PRIVATE_KEY ?? '';
    const privateKey = rawKey.replace(/\\n/g, '\n').trim();
    const archiveEnabled =
      config.archiveEnabled ??
      process.env.FIREBASE_ARCHIVE_ENABLED !== 'false';
    return { projectId, clientEmail, privateKey, archiveEnabled };
  };

  const getStatus = (): FirebaseStatusResult => {
    const { projectId, clientEmail, privateKey, archiveEnabled } =
      resolveCredentials();
    const hasCreds = Boolean(projectId && clientEmail && privateKey);
    return {
      configured: hasCreds,
      archiveEnabled: hasCreds && archiveEnabled,
      projectId: projectId || null,
      fcmReady: hasCreds,
      firestoreReady: hasCreds && archiveEnabled,
      reason: hasCreds
        ? undefined
        : 'Firebase Admin env vars (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) are not configured on backend.',
    };
  };

  const getGoogleAccessToken = async (): Promise<string> => {
    if (config.accessTokenOverride) {
      return config.accessTokenOverride;
    }
    if (cachedToken && cachedToken.expiresAtMs - 60_000 > Date.now()) {
      return cachedToken.token;
    }

    const { clientEmail, privateKey } = resolveCredentials();
    if (!clientEmail || !privateKey) {
      throw new Error('Firebase service account credentials are missing.');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(
      JSON.stringify({ alg: 'RS256', typ: 'JWT' })
    );
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: clientEmail,
        sub: clientEmail,
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
        scope:
          'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
      })
    );
    const signingInput = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = base64UrlEncode(signer.sign(privateKey));
    const assertion = `${signingInput}.${signature}`;

    const tokenResp = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!tokenResp.ok) {
      const txt = await tokenResp.text().catch(() => '');
      throw new Error(
        txt || `Firebase OAuth token exchange failed (${tokenResp.status}).`
      );
    }
    const tokenJson = (await tokenResp.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!tokenJson.access_token) {
      throw new Error('Google OAuth did not return an access_token.');
    }
    cachedToken = {
      token: tokenJson.access_token,
      expiresAtMs: Date.now() + Number(tokenJson.expires_in ?? 3500) * 1000,
    };
    return cachedToken.token;
  };

  const sendFcmNotifications = async (input: {
    tokens: string[];
    title: string;
    body: string;
    data?: Record<string, string>;
  }): Promise<FcmSendResult> => {
    const status = getStatus();
    if (!status.configured || !status.projectId) {
      return {
        ok: true,
        configured: false,
        sentCount: 0,
        failedCount: 0,
        skippedReason: status.reason,
      };
    }

    const cleanTokens = Array.from(
      new Set(input.tokens.map((t) => t.trim()).filter((t) => t.length >= 16))
    );
    if (cleanTokens.length === 0) {
      return {
        ok: true,
        configured: true,
        sentCount: 0,
        failedCount: 0,
        skippedReason: 'No registered device push tokens found.',
      };
    }

    const accessToken = await getGoogleAccessToken();
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(status.projectId)}/messages:send`;

    let sentCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const token of cleanTokens) {
      const resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: {
              title: input.title,
              body: input.body,
            },
            data: input.data ?? {},
            android: {
              priority: 'HIGH',
              notification: {
                channel_id: 'hsg_attendance_reminders',
              },
            },
          },
        }),
      });
      if (resp.ok) {
        sentCount += 1;
      } else {
        failedCount += 1;
        const msg = await resp.text().catch(() => `HTTP ${resp.status}`);
        errors.push(msg.slice(0, 200));
      }
    }

    return {
      ok: failedCount === 0 || sentCount > 0,
      configured: true,
      sentCount,
      failedCount,
      errors: errors.length > 0 ? errors : undefined,
    };
  };

  const archiveDocumentsToFirestore = async (input: {
    collection: string;
    documents: Array<{ docId: string; payload: Record<string, unknown> }>;
  }): Promise<FirestoreArchiveBatchResult> => {
    const status = getStatus();
    if (!status.firestoreReady || !status.projectId) {
      return {
        ok: true,
        configured: false,
        collection: input.collection,
        attemptedCount: input.documents.length,
        writtenCount: 0,
        skippedReason: status.reason ?? 'Firestore archival is disabled.',
      };
    }

    if (input.documents.length === 0) {
      return {
        ok: true,
        configured: true,
        collection: input.collection,
        attemptedCount: 0,
        writtenCount: 0,
      };
    }

    const accessToken = await getGoogleAccessToken();
    let writtenCount = 0;

    for (const doc of input.documents) {
      const safeId = encodeURIComponent(doc.docId.replace(/[/\\]/g, '_'));
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(status.projectId)}/databases/(default)/documents/${encodeURIComponent(input.collection)}/${safeId}`;
      const fields: Record<string, FirestoreValue> = {};
      for (const [k, v] of Object.entries(doc.payload)) {
        if (v !== undefined) {
          fields[k] = toFirestoreValue(v);
        }
      }
      const resp = await fetchImpl(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields }),
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(
          txt ||
            `Firestore archival write failed on ${input.collection}/${doc.docId} (${resp.status}).`
        );
      }
      writtenCount += 1;
    }

    return {
      ok: true,
      configured: true,
      collection: input.collection,
      attemptedCount: input.documents.length,
      writtenCount,
    };
  };

  return {
    getStatus,
    sendFcmNotifications,
    archiveDocumentsToFirestore,
  };
}

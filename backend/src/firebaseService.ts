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

export interface ArchivedTelemetryDoc {
  id: string;
  employee_id: string | null;
  email: string;
  session_id: string;
  event_type: string;
  event_date: string;
  client_timestamp: string;
  server_timestamp: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  user_agent: string;
  platform: 'web' | 'android';
  metadata: Record<string, unknown>;
  source: 'firebase_archive';
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function translateFirestoreError(
  rawText: string,
  statusCode: number,
  projectId: string
): string {
  const safeProject = projectId || 'your-firebase-project';
  if (
    /SERVICE_DISABLED|firestore\.googleapis\.com|Cloud Firestore API has not been used|Cloud Firestore API .* disabled/i.test(
      rawText
    )
  ) {
    return `Cloud Firestore API is disabled in Firebase project "${safeProject}". Enable it at https://console.developers.google.com/apis/api/firestore.googleapis.com/overview?project=${encodeURIComponent(safeProject)} and create the "(default)" Firestore Database in Firebase Console -> Build -> Firestore Database, wait 2 minutes, then retry.`;
  }
  if (/database \(default\) does not exist|NOT_FOUND/i.test(rawText) || statusCode === 404) {
    return `Firestore "(default)" database has not been created yet in project "${safeProject}". Open Firebase Console -> Project "${safeProject}" -> Build -> Firestore Database -> Create database (Native mode), then retry.`;
  }
  if (statusCode === 403 || /PERMISSION_DENIED/i.test(rawText)) {
    return `Firestore permission denied for project "${safeProject}" (${statusCode}). Confirm your service account has Cloud Datastore/Firestore access and the Firestore API is enabled.`;
  }
  return rawText.slice(0, 350) || `Firestore API request failed (${statusCode}).`;
}

export function fromFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) {
    const n = Number(v.integerValue);
    return Number.isFinite(n) ? n : String(v.integerValue);
  }
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('timestampValue' in v) return String(v.timestampValue ?? '');
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: FirestoreValue[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map((item) => fromFirestoreValue(item)) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, FirestoreValue> } | undefined)?.fields;
    if (!fields || typeof fields !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return null;
}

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
  let cachedLiveStatus: { result: FirebaseStatusResult; checkedAtMs: number } | null = null;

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
          translateFirestoreError(txt, resp.status, status.projectId)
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

  const checkLiveStatus = async (options?: {
    bypassCache?: boolean;
  }): Promise<FirebaseStatusResult> => {
    const base = getStatus();
    if (!base.firestoreReady || !base.projectId) {
      return base;
    }
    if (
      !options?.bypassCache &&
      cachedLiveStatus &&
      Date.now() - cachedLiveStatus.checkedAtMs < 30_000
    ) {
      return cachedLiveStatus.result;
    }

    try {
      const accessToken = await getGoogleAccessToken();
      const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(base.projectId)}/databases/(default)/documents/hsg_telemetry_raw_archive?pageSize=1`;
      const resp = await fetchImpl(probeUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (resp.ok) {
        const okStatus: FirebaseStatusResult = {
          ...base,
          firestoreReady: true,
          archiveEnabled: true,
        };
        cachedLiveStatus = { result: okStatus, checkedAtMs: Date.now() };
        return okStatus;
      }
      const txt = await resp.text().catch(() => '');
      const failedStatus: FirebaseStatusResult = {
        ...base,
        firestoreReady: false,
        archiveEnabled: false,
        reason: translateFirestoreError(txt, resp.status, base.projectId),
      };
      cachedLiveStatus = { result: failedStatus, checkedAtMs: Date.now() };
      return failedStatus;
    } catch (err) {
      const errStatus: FirebaseStatusResult = {
        ...base,
        firestoreReady: false,
        archiveEnabled: false,
        reason:
          err instanceof Error
            ? err.message
            : 'Unable to verify Cloud Firestore connection.',
      };
      return errStatus;
    }
  };

  const queryArchivedTelemetryFromFirestore = async (filters?: {
    employeeId?: string;
    email?: string;
    monthPrefix?: string;
    eventDate?: string;
    limit?: number;
  }): Promise<ArchivedTelemetryDoc[]> => {
    const status = getStatus();
    if (!status.firestoreReady || !status.projectId) {
      return [];
    }

    const accessToken = await getGoogleAccessToken();
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(status.projectId)}/databases/(default)/documents:runQuery`;

    // Always use single-field filters so Firestore requires ZERO manual composite indexes.
    let whereClause: Record<string, unknown> | undefined;
    if (filters?.eventDate) {
      whereClause = {
        fieldFilter: {
          field: { fieldPath: 'event_date' },
          op: 'EQUAL',
          value: { stringValue: filters.eventDate },
        },
      };
    } else if (filters?.monthPrefix && /^\d{4}-\d{2}$/.test(filters.monthPrefix)) {
      const start = `${filters.monthPrefix}-01`;
      const end = `${filters.monthPrefix}-31`;
      whereClause = {
        compositeFilter: {
          op: 'AND',
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: 'event_date' },
                op: 'GREATER_THAN_OR_EQUAL',
                value: { stringValue: start },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'event_date' },
                op: 'LESS_THAN_OR_EQUAL',
                value: { stringValue: end },
              },
            },
          ],
        },
      };
    } else if (filters?.employeeId) {
      whereClause = {
        fieldFilter: {
          field: { fieldPath: 'employee_id' },
          op: 'EQUAL',
          value: { stringValue: filters.employeeId },
        },
      };
    }

    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: 'hsg_telemetry_raw_archive' }],
      limit: 2500,
    };
    if (whereClause) {
      structuredQuery.where = whereClause;
    }

    const resp = await fetchImpl(runQueryUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });

    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(
        translateFirestoreError(txt, resp.status, status.projectId)
      );
    }

    const rows = (await resp.json()) as Array<{
      document?: {
        name?: string;
        fields?: Record<string, FirestoreValue>;
      };
    }>;

    const cleanEmployeeId = filters?.employeeId?.trim() || '';
    const cleanEmail = filters?.email?.trim().toLowerCase() || '';
    const requestedLimit =
      typeof filters?.limit === 'number' && filters.limit > 0
        ? Math.min(2500, Math.round(filters.limit))
        : 1000;

    const mapped: ArchivedTelemetryDoc[] = [];
    for (const item of rows) {
      const fields = item.document?.fields;
      if (!fields) continue;
      const decoded: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) {
        decoded[k] = fromFirestoreValue(v);
      }
      const docNameParts = String(item.document?.name ?? '').split('/');
      const fallbackId = docNameParts[docNameParts.length - 1] || '';
      const id = String(decoded.id ?? fallbackId);
      const empId = decoded.employee_id ? String(decoded.employee_id) : null;
      const email = String(decoded.email ?? '');

      if (cleanEmployeeId || cleanEmail) {
        const matchesEmp = cleanEmployeeId && empId === cleanEmployeeId;
        const matchesEmail =
          cleanEmail && email.trim().toLowerCase() === cleanEmail;
        if (!matchesEmp && !matchesEmail) {
          continue;
        }
      }

      const rawLat = decoded.latitude;
      const rawLng = decoded.longitude;
      const rawAcc = decoded.accuracy;
      const metadataVal =
        decoded.metadata && typeof decoded.metadata === 'object'
          ? (decoded.metadata as Record<string, unknown>)
          : {};

      mapped.push({
        id,
        employee_id: empId,
        email,
        session_id: String(decoded.session_id ?? ''),
        event_type: String(decoded.event_type ?? 'app_open'),
        event_date: String(decoded.event_date ?? ''),
        client_timestamp: String(
          decoded.client_timestamp ?? decoded.server_timestamp ?? ''
        ),
        server_timestamp: String(
          decoded.server_timestamp ?? decoded.client_timestamp ?? ''
        ),
        latitude: typeof rawLat === 'number' ? rawLat : null,
        longitude: typeof rawLng === 'number' ? rawLng : null,
        accuracy: typeof rawAcc === 'number' ? rawAcc : null,
        user_agent: String(decoded.user_agent ?? ''),
        platform: decoded.platform === 'android' ? 'android' : 'web',
        metadata: metadataVal,
        source: 'firebase_archive',
      });
    }

    mapped.sort((a, b) =>
      b.server_timestamp.localeCompare(a.server_timestamp)
    );
    return mapped.slice(0, requestedLimit);
  };

  return {
    getStatus,
    checkLiveStatus,
    sendFcmNotifications,
    archiveDocumentsToFirestore,
    queryArchivedTelemetryFromFirestore,
  };
}

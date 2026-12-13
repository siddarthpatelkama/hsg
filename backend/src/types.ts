export type GeofenceMode = 'strict' | 'exception_flagged';

export type GeofenceStatus = 'inside' | 'outside_exception' | 'blocked';

export interface ServerTimeResponse {
  serverTimeIso: string;
  istDate: string;
  istTime: string;
  istWeekday: string;
  timezone: 'Asia/Kolkata';
  epochMs: number;
}

export interface GeofenceVerifyRequest {
  lat: number;
  lng: number;
  accuracy?: number | null;
  isMockGps?: boolean;
  schoolLat: number;
  schoolLng: number;
  radiusMeters?: number;
  geofenceMode?: GeofenceMode;
  maxAccuracyMeters?: number;
}

export interface GeofenceVerifyResponse {
  valid: boolean;
  allowedToSubmit: boolean;
  distanceMeters: number;
  radiusMeters: number;
  geofenceMode: GeofenceMode;
  geofenceStatus: GeofenceStatus;
  blockingReason: string | null;
  alertRequired: boolean;
  alertType:
    | 'mock_gps_detected'
    | 'security_override_attempt'
    | 'geofence_outside_exception'
    | 'unusual_accuracy'
    | null;
}

export interface WebhookRelayResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  statusCode?: number;
  deliveries?: string[];
  count?: number;
}

export interface AlertNotifierConfig {
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPass?: string;
  alertFromEmail?: string;
  gmailAlertWebhookUrl?: string;
  adminAlertEmail?: string;
}

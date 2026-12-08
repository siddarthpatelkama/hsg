export type OnboardingMode =
  | 'pre_registered_only'
  | 'auto_lock'
  | 'approval_required';

export type GeofenceMode = 'strict' | 'exception_flagged';

export type Designation =
  | 'Scout Master'
  | 'Guide Captain'
  | 'DOC Assistant'
  | 'DOC'
  | 'State Organizing Commissioner'
  | 'State Secretary';

export const DESIGNATIONS: readonly Designation[] = [
  'Scout Master',
  'Guide Captain',
  'DOC Assistant',
  'DOC',
  'State Organizing Commissioner',
  'State Secretary',
] as const;

export type ApprovalStatus = 'approved' | 'pending' | 'suspended';

export type AttendanceType = 'full_day' | 'half_day';

export type AttendanceActionType = 'checkin' | 'checkout';

export type GeofenceStatus = 'inside' | 'outside_exception' | 'blocked';

export type TelemetryEventType =
  | 'app_open'
  | 'app_close'
  | 'app_background'
  | 'app_resume'
  | 'camera_open'
  | 'camera_cancel'
  | 'photo_capture'
  | 'gps_acquire'
  | 'geofence_blocked'
  | 'mock_gps_detected'
  | 'security_override_attempt'
  | 'checkin_submit'
  | 'checkout_submit';

export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low';

export type AlertType =
  | 'mock_gps_detected'
  | 'security_override_attempt'
  | 'geofence_outside_exception'
  | 'impossible_travel'
  | 'short_shift_anomaly'
  | 'rapid_toggle_anomaly'
  | 'unusual_accuracy';

export interface Employee {
  id: string;
  auth_user_id: string | null;
  email: string;
  full_name: string;
  hsg_id: string;
  designation: Designation;
  assigned_school_id: string | null;
  approval_status: ApprovalStatus;
  profile_locked: boolean;
  is_demo_seed: boolean;
  created_at: string;
  updated_at: string;
}

export interface School {
  id: string;
  name: string;
  place_id: string | null;
  address: string;
  district: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  geofence_mode: GeofenceMode;
  is_active: boolean;
  is_demo_seed: boolean;
  created_at: string;
}

export interface AttendanceRecord {
  id: string;
  employee_id: string;
  school_id: string;
  attendance_date: string; // YYYY-MM-DD (IST)
  attendance_type: AttendanceType;
  checkin_at: string | null;
  checkin_lat: number | null;
  checkin_lng: number | null;
  checkin_accuracy: number | null;
  checkin_distance_m: number | null;
  checkin_photo_path: string | null;
  checkin_geofence_status: GeofenceStatus | null;
  checkout_at: string | null;
  checkout_lat: number | null;
  checkout_lng: number | null;
  checkout_accuracy: number | null;
  checkout_distance_m: number | null;
  checkout_photo_path: string | null;
  checkout_geofence_status: GeofenceStatus | null;
  risk_score: number;
  flags: Record<string, unknown>;
  is_demo: boolean;
}

export interface TelemetryEvent {
  id: string;
  employee_id: string | null;
  email: string;
  session_id: string;
  event_type: TelemetryEventType;
  event_date: string; // YYYY-MM-DD (IST)
  server_timestamp: string;
  client_timestamp: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  user_agent: string;
  platform: string;
  metadata: Record<string, unknown>;
}

export interface CheatAlert {
  id: string;
  employee_id: string | null;
  email: string;
  alert_type: AlertType;
  severity: AlertSeverity;
  title: string;
  description: string;
  school_id: string | null;
  distance_meters: number | null;
  metadata: Record<string, unknown>;
  resolved: boolean;
  resolved_at: string | null;
  created_at: string;
}

export interface AppConfig {
  id: string;
  admin_email: string;
  onboarding_mode: OnboardingMode;
  allow_field_profile_edit: boolean;
  default_geofence_radius_m: number;
  updated_at: string;
}

export interface Holiday {
  id: string;
  holiday_date: string; // YYYY-MM-DD
  name: string;
  created_at: string;
}

export interface MonthlyStaffSummary {
  employee_id: string;
  full_name: string;
  hsg_id: string;
  email: string;
  designation: Designation;
  working_days_in_scope: number;
  days_worked: number;
  full_days: number;
  half_days: number;
  missing_checkins_count: number;
  missing_dates: string[];
  geofence_violations_count: number;
  total_app_opens: number;
}

export interface GpsSample {
  lat: number;
  lng: number;
  accuracy: number;
  timestampMs: number;
  isMock?: boolean;
  provider?: string;
  mockSourcePackages?: string[];
}

export interface VerifiedGpsResult {
  status: 'ok' | 'mock_detected' | 'suspicious_flagged' | 'low_accuracy' | 'error';
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  samples: GpsSample[];
  isMock: boolean;
  flags: string[];
  reason: string | null;
  provider: string;
  mockSourcePackages: string[];
  acquiredAtIso: string;
}

export interface SubmitAttendanceInput {
  action: AttendanceActionType;
  schoolId: string;
  attendanceType: AttendanceType;
  lat: number;
  lng: number;
  accuracy: number;
  isMockGps: boolean;
  photoDataUrlOrBlob: Blob | string;
  antiCheatFlags?: string[];
  clientTimestamp?: string;
}

export interface SubmitAttendanceResult {
  success: boolean;
  record: AttendanceRecord | null;
  distanceMeters: number;
  geofenceStatus: GeofenceStatus;
  error: string | null;
  alertTriggered: boolean;
}

export interface AuthSession {
  userId: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  mode: 'supabase' | 'dev_preview';
}

export interface GeofenceEvaluation {
  allowedToRenderSubmit: boolean;
  geofenceStatus: GeofenceStatus;
  blockingReason: string | null;
  requiresExceptionFlag: boolean;
}

export interface DevSimulatedGpsOverride {
  preset: 'inside_200m' | 'outside_200m' | 'mock_gps' | 'custom';
  lat: number;
  lng: number;
  accuracy: number;
  isMock: boolean;
  label: string;
}

export interface EmployeeMetricsSummary {
  employeeId: string;
  dateOrMonth: string;
  appOpens: number;
  appClosesAndBackgrounds: number;
  cameraOpens: number;
  cameraCancels: number;
  gpsAcquisitions: number;
  geofenceBlocks: number;
  mockOrSuspiciousTriggers: number;
  completedShifts: number;
  events: TelemetryEvent[];
  alerts: CheatAlert[];
}

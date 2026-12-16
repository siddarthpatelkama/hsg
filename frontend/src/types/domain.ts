export type OnboardingMode =
  | 'pre_registered_only'
  | 'auto_lock'
  | 'approval_required';

export type GeofenceMode = 'strict' | 'exception_flagged';

export type WorkingDaysMode = 'mon_sat' | 'mon_fri';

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
  | 'unusual_accuracy'
  | 'clock_tamper_suspected'
  | 'ai_liveness_flagged'
  | 'offline_sync_anomaly';

export type AiLivenessStatus = 'passed' | 'flagged' | 'skipped' | 'pending';

export type LeaveType = 'casual' | 'sick' | 'official_duty' | 'earned';

export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export interface AiLivenessResult {
  status: AiLivenessStatus;
  score: number;
  faceCount: number;
  blinkDetected: boolean;
  frameVarianceOk: boolean;
  flags: string[];
  summary: string;
  modelSource: 'mediapipe_local' | 'heuristic_fallback';
}

export interface OfflineQueuedPunch {
  id: string;
  employeeId: string;
  action: AttendanceActionType;
  schoolId: string;
  attendanceType: AttendanceType;
  attendanceDateIst: string;
  lat: number;
  lng: number;
  accuracy: number;
  isMockGps: boolean;
  capturedAtDeviceIso: string;
  capturedAtDeviceMs: number;
  deviceMonotonicUptimeMs: number;
  clockTamperSuspected: boolean;
  autoTimeEnabled: boolean;
  selfieSha256: string;
  photoFileName: string;
  signatureB64: string;
  devicePubkeyB64: string;
  aiLivenessStatus?: AiLivenessStatus;
  aiLivenessScore?: number;
  aiLivenessFlagsJson?: string;
  antiCheatFlagsJson?: string;
}

export interface LeaveRequest {
  id: string;
  employee_id: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason: string;
  status: LeaveStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
}

export interface FirebaseStatus {
  configured: boolean;
  archiveEnabled: boolean;
  projectId: string | null;
  fcmReady: boolean;
  firestoreReady: boolean;
  reason?: string;
}

export interface FirebaseArchiveResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  cutoff_date: string;
  dry_run: boolean;
  archived: {
    daily_summaries: number;
    monthly_summaries: number;
    telemetry_events: number;
    audit_logs: number;
  };
  removed_from_supabase_hot?: number;
  summaries_in_supabase?: {
    daily_rows_upserted: number;
    monthly_rows_upserted: number;
  };
}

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
  dpdp_consent_at?: string | null;
  dpdp_consent_version?: string | null;
  product_tour_completed_at?: string | null;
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
  created_at: string;
}

export type DocClosureStatus = 'pending' | 'approved' | 'rejected';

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
  doc_closure_status?: DocClosureStatus | null;
  doc_request_reason?: string | null;
  doc_requested_attendance_type?: AttendanceType | null;
  doc_requested_at?: string | null;
  doc_reviewed_by?: string | null;
  doc_reviewed_at?: string | null;
  doc_review_notes?: string | null;
  is_offline_queued?: boolean;
  captured_at_device?: string | null;
  synced_at_server?: string | null;
  device_monotonic_uptime_ms?: number | null;
  clock_tamper_suspected?: boolean;
  offline_signature_b64?: string | null;
  offline_device_pubkey?: string | null;
  ai_liveness_status?: AiLivenessStatus | null;
  ai_liveness_score?: number | null;
  ai_liveness_flags?: string[];
  risk_score: number;
  flags: Record<string, unknown>;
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
  source?: 'supabase' | 'firebase_archive';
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

export interface AdminEmail {
  id: string;
  email: string;
  created_at: string;
}

export interface AppConfig {
  id: string;
  admin_email: string;
  onboarding_mode: OnboardingMode;
  allow_field_profile_edit: boolean;
  default_geofence_radius_m: number;
  checkin_cutoff_ist?: string;
  full_day_checkout_after_ist?: string;
  working_days_mode?: WorkingDaysMode;
  max_gps_accuracy_meters?: number;
  enforce_assigned_school?: boolean;
  telemetry_retention_days?: 15 | 30;
  selfie_retention_days?: 30 | 60 | 90 | 180 | 365;
  nightly_digest_enabled?: boolean;
  weekly_admin_email_enabled?: boolean;
  weekly_staff_ai_email_enabled?: boolean;
  updated_at: string;
}

export type AuditActionType =
  | 'staff_approved'
  | 'staff_suspended'
  | 'staff_updated'
  | 'staff_pre_registered'
  | 'school_created'
  | 'school_pin_changed'
  | 'school_updated'
  | 'school_force_deleted'
  | 'alert_resolved'
  | 'holiday_added'
  | 'holiday_removed'
  | 'working_override_changed'
  | 'config_updated'
  | 'admin_email_added'
  | 'admin_email_removed'
  | 'selfie_cleanup_run'
  | 'telemetry_rollup_run'
  | 'doc_closure_approved'
  | 'doc_closure_rejected'
  | 'leave_approved'
  | 'leave_rejected'
  | 'firebase_archive_run';

export interface AdminAuditLog {
  id: string;
  created_at: string;
  actor_user_id: string | null;
  actor_email: string;
  action_type: AuditActionType | string;
  target_table: string;
  target_id: string | null;
  target_label: string;
  summary: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
}

export interface Holiday {
  id: string;
  holiday_date: string; // YYYY-MM-DD
  name: string;
  created_at: string;
}

export interface WorkingDayOverride {
  id: string;
  override_date: string; // YYYY-MM-DD
  reason: string;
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
  pending_checkout_days?: number;
  missing_checkins_count: number;
  missing_dates: string[];
  geofence_violations_count: number;
  total_app_opens: number;
}

export interface DocClosureRpcResult {
  success: boolean;
  record: AttendanceRecord | null;
  error?: string | null;
}

export interface StreakMetrics {
  currentStreak: number;
  bestStreak: number;
  lastAttendedDate: string | null;
  bridgedHolidaysCount: number;
}

export interface MonthlyStaffRankEntry extends MonthlyStaffSummary {
  rank: number;
  totalInScope: number;
  score_points: number;
  attendance_pct: number;
  current_streak: number;
  best_streak: number;
}

export interface PeerComparisonRow {
  rank: number;
  is_self: boolean;
  peer_label: string;
  district: string;
  days_worked: number;
  full_days: number;
  half_days: number;
  on_time_days: number;
  attendance_pct: number;
  score_points: number;
  current_streak: number;
  best_streak: number;
  standout_tags: string[];
}

export interface EmployeeAttendanceStanding {
  available: boolean;
  month: string;
  designation: Designation;
  scope_mode: 'designation' | 'all_staff';
  scope_label: string;
  designation_peer_count: number;
  total_peers: number;
  rank: number;
  peer_avg_pct: number;
  top_peer_pct: number;
  working_days_in_scope: number;
  days_worked: number;
  full_days: number;
  half_days: number;
  attendance_pct: number;
  score_points: number;
  current_streak: number;
  best_streak: number;
  last_attended_date?: string | null;
  bridged_holidays_count?: number;
  peer_breakdown?: PeerComparisonRow[];
  error?: string;
}

export interface SelfieCleanupResult {
  ok: boolean;
  disabled?: boolean;
  message?: string;
  retention_days: number;
  cutoff_date: string;
  records_cleaned: number;
  objects_deleted: number;
}

export interface NightlyDigestResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  ist_date: string;
  recipients: string[];
  approved_staff: number;
  present_full: number;
  present_half: number;
  absent_count: number;
  unresolved_alerts: number;
}

export interface TestEmailResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  channel: 'smtp' | 'gmail_webhook' | 'brevo_api' | 'resend_api' | 'none';
  recipients: string[];
  sent_count: number;
  failed_recipients: Array<{ email: string; error: string }>;
  sent_at_ist: string;
  subject: string;
}

export interface WeeklyReportsRunResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  dry_run: boolean;
  week_start_ist: string;
  week_end_ist: string;
  approved_staff: number;
  properly_attending_count: number;
  needs_attention_count: number;
  missed_checkouts_count: number;
  average_compliance_pct: number;
  admin_recipients: string[];
  admin_email_sent: boolean;
  staff_emails_sent: number;
  staff_emails_failed: number;
  ai_gemini_count: number;
  ai_template_fallback_count: number;
  missed_checkouts_preview: Array<{
    full_name: string;
    hsg_id: string;
    date_ist: string;
    school_name: string;
  }>;
}

export type CalendarInspectMode = 'single' | 'all' | 'none';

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
  aiLiveness?: AiLivenessResult;
  offlineMeta?: {
    is_offline_queued: boolean;
    platform: 'android' | 'web';
    captured_at_device: string;
    device_monotonic_uptime_ms: number;
    clock_tamper_suspected: boolean;
    signature_b64: string;
    device_pubkey_b64: string;
  };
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
  mode: 'supabase';
}

export interface GeofenceEvaluation {
  allowedToRenderSubmit: boolean;
  geofenceStatus: GeofenceStatus;
  blockingReason: string | null;
  requiresExceptionFlag: boolean;
}

export interface DailyTelemetrySummary {
  id: string;
  employee_id: string;
  email: string;
  summary_date: string;
  app_opens: number;
  app_closes: number;
  app_resumes: number;
  app_backgrounds: number;
  camera_opens: number;
  camera_cancels: number;
  photo_captures: number;
  gps_acquisitions: number;
  geofence_blocks: number;
  mock_gps_triggers: number;
  security_override_attempts: number;
  checkin_submits: number;
  checkout_submits: number;
  first_event_at: string | null;
  last_event_at: string | null;
  updated_at: string;
}

export interface MonthlyEmployeeSummary {
  id: string;
  employee_id: string;
  email: string;
  summary_month: string;
  days_worked: number;
  full_days: number;
  half_days: number;
  geofence_exceptions: number;
  geofence_blocks: number;
  app_opens: number;
  app_closes: number;
  camera_opens: number;
  camera_cancels: number;
  gps_acquisitions: number;
  mock_gps_triggers: number;
  completed_shifts: number;
  last_refreshed_at: string;
}

export interface TelemetryRollupResult {
  success: boolean;
  retention_days: number;
  cutoff_date: string;
  target_month: string;
  daily_rows_upserted: number;
  monthly_rows_upserted: number;
  deleted_telemetry_rows: number;
  transferred_to_firebase_rows?: number;
  transfer_skipped_reason?: string;
  remaining_telemetry_rows: number;
}

export interface EmployeeMetricsSummary {
  employeeId: string;
  dateOrMonth: string;
  appOpens: number;
  appResumes?: number;
  appClosesAndBackgrounds: number;
  cameraOpens: number;
  cameraCancels: number;
  photoCaptures?: number;
  gpsAcquisitions: number;
  geofenceBlocks: number;
  actionGeofenceBlocks?: number;
  mockOrSuspiciousTriggers: number;
  completedShifts: number;
  exitCapturePct?: number | null;
  cameraCompletionPct?: number | null;
  events: TelemetryEvent[];
  alerts: CheatAlert[];
}

export interface PushCoverageSummary {
  totalDevices: number;
  distinctStaffCount: number;
  androidCount: number;
  webCount: number;
}

export interface PublicAnalyticsSummary {
  available: boolean;
  privacy_mode: 'aggregated_zero_pii' | string;
  month: string;
  generated_at_ist: string;
  working_days_mode: WorkingDaysMode;
  checkin_cutoff_ist: string;
  full_day_checkout_after_ist: string;
  telemetry_retention_days: number;
  error?: string;
  kpis: {
    approved_staff: number;
    active_schools: number;
    districts_covered: number;
    working_days_elapsed: number;
    total_checkins: number;
    completed_shifts: number;
    full_day_shifts: number;
    half_day_shifts: number;
    pending_checkout_count: number;
    approved_doc_count: number;
    on_time_checkins: number;
    on_time_rate_pct: number;
    shift_completion_rate_pct: number;
    inside_geofence_punches: number;
    outside_exception_punches: number;
    geofence_compliance_pct: number;
    offline_sealed_punches: number;
    ai_liveness_verified: number;
    median_gps_accuracy_m: number | null;
    push_enabled_devices: number;
    telemetry_hot_events: number;
    daily_summary_rows: number;
    monthly_summary_rows: number;
    open_security_alerts: number;
    resolved_security_alerts: number;
    app_opens_month: number;
    app_resumes_month: number;
    app_closes_bg_month: number;
    exit_capture_rate_pct: number;
    camera_opens_month: number;
    camera_cancels_month: number;
    camera_completion_rate_pct: number;
  };
  daily_pulse: Array<{
    date: string;
    checkins: number;
    completed_shifts: number;
    on_time: number;
    pending_checkout: number;
  }>;
  district_summary: Array<{
    district: string;
    campuses: number;
    total_punches: number;
    completed_shifts: number;
    inside_punches: number;
    compliance_pct: number | null;
  }>;
  hourly_cadence: Array<{
    hour_ist: number;
    checkins: number;
    checkouts: number;
  }>;
}
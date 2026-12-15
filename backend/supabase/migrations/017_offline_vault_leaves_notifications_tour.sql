-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 017: Android Offline Keystore Vault Metadata, On-Device AI Liveness,
--                In-App Leave & Duty Exceptions, Push Tokens & Product Tour
-- Prerequisite: Run migrations 001 through 016 first in Supabase SQL Editor.
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Offline Vault & On-Device AI Liveness audit columns on attendance_records
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS is_offline_queued boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS captured_at_device timestamptz NULL,
  ADD COLUMN IF NOT EXISTS synced_at_server timestamptz NULL,
  ADD COLUMN IF NOT EXISTS device_monotonic_uptime_ms bigint NULL,
  ADD COLUMN IF NOT EXISTS clock_tamper_suspected boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS offline_signature_b64 text NULL,
  ADD COLUMN IF NOT EXISTS offline_device_pubkey text NULL,
  ADD COLUMN IF NOT EXISTS ai_liveness_status text NULL
    CHECK (ai_liveness_status IN ('passed', 'flagged', 'skipped', 'pending')),
  ADD COLUMN IF NOT EXISTS ai_liveness_score numeric(4,3) NULL,
  ADD COLUMN IF NOT EXISTS ai_liveness_flags jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Track First-Time Guided Product Tour completion on employees
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS product_tour_completed_at timestamptz NULL;

-- 3. In-App Leave & Official Duty Exception Requests table
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type text NOT NULL CHECK (leave_type IN ('casual', 'sick', 'official_duty', 'earned')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by text NULL,
  reviewed_at timestamptz NULL,
  review_notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_leave_requests_emp_dates
  ON public.leave_requests (employee_id, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_leave_requests_status
  ON public.leave_requests (status, created_at DESC);

ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS leave_requests_select_policy ON public.leave_requests;
CREATE POLICY leave_requests_select_policy
  ON public.leave_requests FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = leave_requests.employee_id
        AND (e.auth_user_id = auth.uid() OR lower(e.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
    )
  );

-- 4. Device Push Notification Tokens (FCM / Optional Web Push)
CREATE TABLE IF NOT EXISTS public.device_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  employee_id uuid NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  email text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android', 'web')),
  fcm_token text NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user
  ON public.device_push_tokens (user_id, updated_at DESC);

ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_push_tokens_select_policy ON public.device_push_tokens;
CREATE POLICY device_push_tokens_select_policy
  ON public.device_push_tokens FOR SELECT
  TO authenticated
  USING (public.is_admin() OR user_id = auth.uid());

-- 5. Expand immutable audit log action_type constraint & record_security_alert allowlist
DO $$
BEGIN
  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'admin_audit_logs_action_type_check'
    ) THEN
      ALTER TABLE public.admin_audit_logs
        DROP CONSTRAINT admin_audit_logs_action_type_check;
    END IF;

    ALTER TABLE public.admin_audit_logs
      ADD CONSTRAINT admin_audit_logs_action_type_check
      CHECK (
        action_type IN (
          'staff_approved',
          'staff_suspended',
          'staff_updated',
          'staff_pre_registered',
          'school_created',
          'school_pin_changed',
          'school_updated',
          'school_force_deleted',
          'alert_resolved',
          'holiday_added',
          'holiday_removed',
          'working_override_changed',
          'config_updated',
          'admin_email_added',
          'admin_email_removed',
          'selfie_cleanup_run',
          'telemetry_rollup_run',
          'doc_closure_approved',
          'doc_closure_rejected',
          'leave_approved',
          'leave_rejected',
          'firebase_archive_run'
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.record_security_alert(
  p_alert_type text,
  p_severity text,
  p_title text,
  p_description text,
  p_school_id uuid DEFAULT NULL,
  p_distance_meters double precision DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.cheat_alerts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_emp_id uuid;
  v_recent_count integer := 0;
  v_alert public.cheat_alerts;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_severity NOT IN ('critical', 'high', 'medium', 'low') THEN
    RAISE EXCEPTION 'Invalid alert severity: %', p_severity;
  END IF;

  IF p_alert_type NOT IN (
    'mock_gps_detected',
    'security_override_attempt',
    'geofence_outside_exception',
    'impossible_travel',
    'short_shift_anomaly',
    'unusual_accuracy',
    'clock_tamper_suspected',
    'ai_liveness_flagged',
    'offline_sync_anomaly'
  ) THEN
    RAISE EXCEPTION 'Invalid security alert type: %', p_alert_type;
  END IF;

  SELECT id
  INTO v_emp_id
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  SELECT count(*)::integer
  INTO v_recent_count
  FROM public.cheat_alerts
  WHERE lower(email) = v_email
    AND created_at >= (now() - interval '1 hour');

  IF v_recent_count >= 20 THEN
    RAISE EXCEPTION 'Security alert rate limit exceeded for this account.';
  END IF;

  INSERT INTO public.cheat_alerts (
    employee_id, email, alert_type, severity, title, description,
    school_id, distance_meters, metadata
  )
  VALUES (
    v_emp_id,
    v_email,
    p_alert_type,
    p_severity,
    left(coalesce(nullif(trim(p_title), ''), p_alert_type), 180),
    left(coalesce(p_description, ''), 800),
    p_school_id,
    p_distance_meters,
    coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING * INTO v_alert;

  RETURN v_alert;
END;
$$;

REVOKE ALL ON FUNCTION public.record_security_alert(text, text, text, text, uuid, double precision, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_security_alert(text, text, text, text, uuid, double precision, jsonb) TO authenticated;

-- 6. Staff RPC: Mark First-Time Guided Product Tour Complete
CREATE OR REPLACE FUNCTION public.complete_my_product_tour()
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_emp public.employees;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  UPDATE public.employees
  SET product_tour_completed_at = coalesce(product_tour_completed_at, now()),
      updated_at = now()
  WHERE auth_user_id = v_uid
     OR (auth_user_id IS NULL AND lower(email) = v_email)
  RETURNING * INTO v_emp;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'Employee profile not found.';
  END IF;

  RETURN v_emp;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_my_product_tour() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_my_product_tour() TO authenticated;

-- 7. Push Token Upsert RPC (for optional Android/Web FCM delivery)
CREATE OR REPLACE FUNCTION public.upsert_my_push_token(
  p_platform text,
  p_fcm_token text
)
RETURNS public.device_push_tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_emp_id uuid;
  v_row public.device_push_tokens;
  v_clean_token text := trim(coalesce(p_fcm_token, ''));
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_platform NOT IN ('android', 'web') THEN
    RAISE EXCEPTION 'Invalid push token platform.';
  END IF;
  IF length(v_clean_token) < 16 THEN
    RAISE EXCEPTION 'Push token is invalid.';
  END IF;

  SELECT id INTO v_emp_id
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  INSERT INTO public.device_push_tokens (
    user_id, employee_id, email, platform, fcm_token, updated_at
  )
  VALUES (v_uid, v_emp_id, v_email, p_platform, v_clean_token, now())
  ON CONFLICT (fcm_token) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    employee_id = EXCLUDED.employee_id,
    email = EXCLUDED.email,
    platform = EXCLUDED.platform,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_my_push_token(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_my_push_token(text, text) TO authenticated;

-- 8. Staff & Admin Leave RPCs
CREATE OR REPLACE FUNCTION public.submit_leave_request(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_emp public.employees;
  v_clean_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_leave_type NOT IN ('casual', 'sick', 'official_duty', 'earned') THEN
    RAISE EXCEPTION 'Invalid leave type.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Leave end date must be on or after start date.';
  END IF;

  IF (p_end_date - p_start_date) > 30 THEN
    RAISE EXCEPTION 'Single leave request cannot exceed 31 days.';
  END IF;

  IF length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'Please provide a brief reason (at least 5 characters) for your leave request.';
  END IF;

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid
     OR (auth_user_id IS NULL AND lower(email) = v_email)
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  IF v_emp.id IS NULL OR v_emp.approval_status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved staff profiles can submit leave requests.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'An overlapping pending or approved leave request already exists for these dates.';
  END IF;

  INSERT INTO public.leave_requests (
    employee_id, leave_type, start_date, end_date, reason, status
  )
  VALUES (
    v_emp.id, p_leave_type, p_start_date, p_end_date, v_clean_reason, 'pending'
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_leave_request(text, date, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_leave_request(text, date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_review_notes text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_decision text := lower(trim(coalesce(p_decision, '')));
  v_clean_notes text := nullif(left(trim(coalesce(p_review_notes, '')), 500), '');
  v_row public.leave_requests;
  v_emp public.employees;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only State HQ Admins can review leave requests.';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected.';
  END IF;

  SELECT * INTO v_row FROM public.leave_requests WHERE id = p_leave_id LIMIT 1;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Leave request not found.';
  END IF;

  UPDATE public.leave_requests
  SET status = v_decision,
      reviewed_by = coalesce(nullif(v_admin_email, ''), 'state_hq_admin'),
      reviewed_at = now(),
      review_notes = v_clean_notes
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_row.employee_id LIMIT 1;

  IF to_regprocedure('public.write_admin_audit_row(text,text,text,text,text,jsonb,jsonb,jsonb)') IS NOT NULL THEN
    PERFORM public.write_admin_audit_row(
      CASE WHEN v_decision = 'approved' THEN 'leave_approved' ELSE 'leave_rejected' END,
      'leave_requests',
      v_row.id::text,
      coalesce(v_emp.full_name, v_row.employee_id::text) || ' (' || v_row.start_date::text || ' to ' || v_row.end_date::text || ')',
      format(
        '%s %s leave request (%s to %s) for %s',
        CASE WHEN v_decision = 'approved' THEN 'Approved' ELSE 'Rejected' END,
        v_row.leave_type,
        v_row.start_date::text,
        v_row.end_date::text,
        coalesce(v_emp.full_name, 'Staff')
      ),
      jsonb_build_object('status', 'pending'),
      jsonb_build_object('status', v_decision),
      jsonb_build_object('reason', v_row.reason, 'review_notes', v_clean_notes)
    );
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.review_leave_request(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_leave_request(uuid, text, text) TO authenticated;

-- 9. Update submit_attendance_action (preserves 9-param signature, reads offline & AI metadata from p_flags)
CREATE OR REPLACE FUNCTION public.submit_attendance_action(
  p_action text,
  p_school_id uuid,
  p_attendance_type text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision,
  p_is_mock_gps boolean,
  p_photo_path text,
  p_flags jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_now timestamptz := now();
  v_offline_obj jsonb := CASE WHEN jsonb_typeof(p_flags -> 'offline') = 'object' THEN p_flags -> 'offline' ELSE NULL END;
  v_is_offline boolean := coalesce((v_offline_obj ->> 'is_offline_queued')::boolean, false);
  v_offline_platform text := lower(coalesce(v_offline_obj ->> 'platform', ''));
  v_raw_device_ts text := nullif(trim(coalesce(v_offline_obj ->> 'captured_at_device', '')), '');
  v_device_ts timestamptz := NULL;
  v_clock_tamper boolean := coalesce((v_offline_obj ->> 'clock_tamper_suspected')::boolean, false);
  v_monotonic_ms bigint := NULL;
  v_sig_b64 text := nullif(trim(coalesce(v_offline_obj ->> 'signature_b64', '')), '');
  v_pubkey_b64 text := nullif(trim(coalesce(v_offline_obj ->> 'device_pubkey_b64', '')), '');
  v_punch_ts timestamptz := v_now;
  v_today date;
  v_now_ist_time time;
  v_dow integer;
  v_is_working_override boolean := false;
  v_holiday public.holidays;
  v_config public.app_config;
  v_max_accuracy integer := 150;
  v_full_day_checkout_after_ist text := '15:30';
  v_enforce_assigned_school boolean := false;
  v_emp public.employees;
  v_school public.schools;
  v_existing public.attendance_records;
  v_saved public.attendance_records;
  v_clean_photo text := trim(coalesce(p_photo_path, ''));
  v_expected_prefix text;
  v_photo_exists boolean := false;
  v_distance double precision;
  v_geofence_status text;
  v_alert_triggered boolean := false;
  v_risk_score integer := 0;
  v_prev_lat double precision;
  v_prev_lng double precision;
  v_prev_ts timestamptz;
  v_prev_distance double precision;
  v_elapsed_hours double precision;
  v_speed_kmh double precision;
  v_merged_flags jsonb;
  v_ai_obj jsonb := CASE WHEN jsonb_typeof(p_flags -> 'ai_liveness') = 'object' THEN p_flags -> 'ai_liveness' ELSE NULL END;
  v_ai_status text := coalesce(nullif(lower(trim(coalesce(v_ai_obj ->> 'status', ''))), ''), 'skipped');
  v_ai_score numeric := NULL;
  v_ai_flags jsonb := CASE WHEN jsonb_typeof(v_ai_obj -> 'flags') = 'array' THEN v_ai_obj -> 'flags' ELSE '[]'::jsonb END;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Authentication required.', 'alert_triggered', false
    );
  END IF;

  -- Restrict Offline Keystore Vault submissions strictly to native Android builds
  IF v_is_offline THEN
    IF v_offline_platform <> 'android' OR v_sig_b64 IS NULL OR v_pubkey_b64 IS NULL THEN
      RETURN jsonb_build_object(
        'success', false, 'record', null, 'distance_meters', 0,
        'geofence_status', 'blocked',
        'error', 'Signed Android Hardware Keystore proof is required for offline queued punches.',
        'alert_triggered', true
      );
    END IF;

    BEGIN
      v_device_ts := v_raw_device_ts::timestamptz;
    EXCEPTION WHEN others THEN
      v_device_ts := NULL;
    END;

    BEGIN
      v_monotonic_ms := nullif(v_offline_obj ->> 'device_monotonic_uptime_ms', '')::bigint;
    EXCEPTION WHEN others THEN
      v_monotonic_ms := NULL;
    END;

    IF v_device_ts IS NULL THEN
      v_clock_tamper := true;
    ELSIF v_device_ts > (v_now + interval '5 minutes') OR v_device_ts < (v_now - interval '72 hours') THEN
      v_clock_tamper := true;
    END IF;

    IF NOT v_clock_tamper AND v_device_ts IS NOT NULL THEN
      v_punch_ts := v_device_ts;
    ELSE
      v_punch_ts := v_now;
    END IF;
  END IF;

  IF v_ai_status NOT IN ('passed', 'flagged', 'skipped', 'pending') THEN
    v_ai_status := 'skipped';
  END IF;

  BEGIN
    IF (v_ai_obj ->> 'score') IS NOT NULL THEN
      v_ai_score := GREATEST(0, LEAST(1, (v_ai_obj ->> 'score')::numeric));
    END IF;
  EXCEPTION WHEN others THEN
    v_ai_score := NULL;
  END;

  v_today := (v_punch_ts AT TIME ZONE 'Asia/Kolkata')::date;
  v_now_ist_time := (v_punch_ts AT TIME ZONE 'Asia/Kolkata')::time;
  v_dow := EXTRACT(DOW FROM v_today)::integer;

  SELECT EXISTS (
    SELECT 1 FROM public.working_day_overrides wdo
    WHERE wdo.override_date = v_today
  ) INTO v_is_working_override;

  IF NOT v_is_working_override THEN
    SELECT * INTO v_holiday FROM public.holidays WHERE holiday_date = v_today LIMIT 1;
    IF v_holiday.id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'success', false, 'record', null, 'distance_meters', 0,
        'geofence_status', 'blocked',
        'error', format('Complete Holiday (%s): Attendance is closed today.', v_holiday.name),
        'alert_triggered', false
      );
    END IF;
    IF v_dow = 0 THEN
      RETURN jsonb_build_object(
        'success', false, 'record', null, 'distance_meters', 0,
        'geofence_status', 'blocked',
        'error', 'Sunday Holiday: Attendance is closed unless State HQ declares today a working day.',
        'alert_triggered', false
      );
    END IF;
  END IF;

  IF p_action NOT IN ('checkin', 'checkout') THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Invalid attendance action.', 'alert_triggered', false
    );
  END IF;

  IF p_attendance_type NOT IN ('full_day', 'half_day') THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Invalid attendance type.', 'alert_triggered', false
    );
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Valid WGS-84 GPS coordinates are required.', 'alert_triggered', false
    );
  END IF;

  v_expected_prefix := v_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/' || p_action || '-';
  IF v_clean_photo = ''
     OR left(v_clean_photo, length(v_expected_prefix)) <> v_expected_prefix
     OR v_clean_photo ~ '\.\.'
     OR v_clean_photo !~ '^[0-9a-f\-]{36}/[0-9]{4}-[0-9]{2}-[0-9]{2}/(checkin|checkout)-[0-9]+\.(jpg|jpeg|webp)$' THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Invalid selfie photo path ownership or format.', 'alert_triggered', false
    );
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM storage.objects so
    WHERE so.bucket_id = 'attendance-selfies'
      AND so.name = v_clean_photo
      AND (so.owner = v_uid OR (storage.foldername(so.name))[1] = v_uid::text)
  ) INTO v_photo_exists;

  IF NOT v_photo_exists THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Uploaded live selfie object was not found in private storage.', 'alert_triggered', false
    );
  END IF;

  SELECT * INTO v_config FROM public.app_config ORDER BY updated_at DESC LIMIT 1;
  v_max_accuracy := coalesce(v_config.max_gps_accuracy_meters, 150);
  v_full_day_checkout_after_ist := coalesce(v_config.full_day_checkout_after_ist, '15:30');
  v_enforce_assigned_school := coalesce(v_config.enforce_assigned_school, false);

  SELECT * INTO v_emp FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC LIMIT 1;

  IF v_emp.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Employee profile not found.', 'alert_triggered', false
    );
  END IF;

  IF v_emp.auth_user_id IS NULL THEN
    UPDATE public.employees SET auth_user_id = v_uid, updated_at = v_now WHERE id = v_emp.id RETURNING * INTO v_emp;
  END IF;

  IF v_emp.approval_status <> 'approved' THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Employee account is not approved for attendance.', 'alert_triggered', false
    );
  END IF;

  IF v_enforce_assigned_school AND v_emp.assigned_school_id IS NOT NULL AND p_school_id <> v_emp.assigned_school_id THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Attendance must be submitted at your assigned school.', 'alert_triggered', false
    );
  END IF;

  SELECT * INTO v_school FROM public.schools WHERE id = p_school_id AND is_active = true LIMIT 1;
  IF v_school.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', 0,
      'geofence_status', 'blocked', 'error', 'Selected school is inactive or does not exist.', 'alert_triggered', false
    );
  END IF;

  v_distance := public.haversine_meters(p_lat, p_lng, v_school.latitude, v_school.longitude);

  SELECT * INTO v_existing FROM public.attendance_records
  WHERE employee_id = v_emp.id AND attendance_date = v_today LIMIT 1;

  IF p_action = 'checkin' AND v_existing.id IS NOT NULL AND v_existing.checkin_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false, 'record', to_jsonb(v_existing), 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', 'Check-in has already been recorded for today.', 'alert_triggered', false
    );
  END IF;

  IF p_action = 'checkout' AND (v_existing.id IS NULL OR v_existing.checkin_at IS NULL) THEN
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', 'Cannot check out before checking in today.', 'alert_triggered', false
    );
  END IF;

  IF p_action = 'checkout' AND v_existing.checkout_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false, 'record', to_jsonb(v_existing), 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', 'Check-out has already been recorded for today.', 'alert_triggered', false
    );
  END IF;

  IF p_action = 'checkout' AND v_existing.school_id <> v_school.id THEN
    RETURN jsonb_build_object(
      'success', false, 'record', to_jsonb(v_existing), 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', 'Check-Out must be recorded at the same school as today''s Check-In.', 'alert_triggered', false
    );
  END IF;

  IF p_action = 'checkout' AND v_clean_photo = v_existing.checkin_photo_path THEN
    RETURN jsonb_build_object(
      'success', false, 'record', to_jsonb(v_existing), 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', 'A fresh Check-Out live selfie capture is required.', 'alert_triggered', false
    );
  END IF;

  IF coalesce(p_is_mock_gps, false) THEN
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'mock_gps_detected', 'critical',
      'Mock GPS Detected During Attendance Submit',
      format('Employee %s (%s) attempted %s using mock/fake GPS at %s.', v_emp.full_name, v_emp.hsg_id, p_action, v_school.name),
      v_school.id, v_distance,
      jsonb_build_object('action', p_action, 'lat', p_lat, 'lng', p_lng, 'accuracy', p_accuracy, 'flags', coalesce(p_flags, '{}'::jsonb))
    );
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', 'Mock GPS detected and logged.', 'alert_triggered', true
    );
  END IF;

  IF p_accuracy IS NULL OR p_accuracy <= 0 OR p_accuracy > v_max_accuracy THEN
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'unusual_accuracy', 'medium',
      'Coarse or Invalid GPS Accuracy Blocked',
      format('GPS accuracy %s m exceeded %s m threshold during %s.', coalesce(round(p_accuracy::numeric, 1)::text, 'null'), v_max_accuracy, p_action),
      v_school.id, v_distance,
      jsonb_build_object('action', p_action, 'accuracy', p_accuracy, 'max_accuracy_meters', v_max_accuracy)
    );
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', format('GPS accuracy must be <= %s m for attendance submission.', v_max_accuracy), 'alert_triggered', true
    );
  END IF;

  IF v_distance > v_school.radius_meters AND v_school.geofence_mode = 'strict' THEN
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'security_override_attempt', 'high',
      'Strict Geofence Bypass Attempt',
      format('Employee %s (%s) attempted %s at %s m from %s (limit %s m).', v_emp.full_name, v_emp.hsg_id, p_action, round(v_distance::numeric, 1), v_school.name, v_school.radius_meters),
      v_school.id, v_distance,
      jsonb_build_object('action', p_action, 'lat', p_lat, 'lng', p_lng, 'accuracy', p_accuracy, 'radius_meters', v_school.radius_meters)
    );
    RETURN jsonb_build_object(
      'success', false, 'record', null, 'distance_meters', v_distance,
      'geofence_status', 'blocked', 'error', format('Outside %s m strict geofence (%s m away); security override attempt logged.', v_school.radius_meters, round(v_distance::numeric)), 'alert_triggered', true
    );
  END IF;

  IF v_distance <= v_school.radius_meters THEN
    v_geofence_status := 'inside';
  ELSE
    v_geofence_status := 'outside_exception';
    v_alert_triggered := true;
    v_risk_score := v_risk_score + 25;
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'geofence_outside_exception', 'medium',
      'Attendance Recorded Outside Exception Geofence',
      format('Employee %s (%s) recorded %s %s m from %s (exception_flagged mode).', v_emp.full_name, v_emp.hsg_id, p_action, round(v_distance::numeric, 1), v_school.name),
      v_school.id, v_distance,
      jsonb_build_object('action', p_action, 'radius_meters', v_school.radius_meters)
    );
  END IF;

  IF v_is_offline AND v_clock_tamper THEN
    v_alert_triggered := true;
    v_risk_score := v_risk_score + 45;
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'clock_tamper_suspected', 'high',
      'Offline Monotonic Clock Discrepancy Detected',
      format('Offline %s from %s (%s) showed monotonic uptime or sync window mismatch; stamped using server clock.', p_action, v_emp.full_name, v_emp.hsg_id),
      v_school.id, v_distance,
      jsonb_build_object('action', p_action, 'raw_device_ts', v_raw_device_ts, 'monotonic_ms', v_monotonic_ms, 'synced_at', v_now)
    );
  END IF;

  IF v_ai_status = 'flagged' THEN
    v_alert_triggered := true;
    v_risk_score := v_risk_score + 30;
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'ai_liveness_flagged', 'medium',
      'On-Device AI Liveness Anomaly Flagged',
      format('On-device liveness scan flagged %s selfie for %s (%s). Review Live Selfies in Daily Register.', p_action, v_emp.full_name, v_emp.hsg_id),
      v_school.id, v_distance,
      jsonb_build_object('action', p_action, 'ai_score', v_ai_score, 'ai_flags', v_ai_flags)
    );
  END IF;

  IF p_action = 'checkout' AND v_existing.checkin_lat IS NOT NULL AND v_existing.checkin_lng IS NOT NULL AND v_existing.checkin_at IS NOT NULL THEN
    v_prev_lat := v_existing.checkin_lat;
    v_prev_lng := v_existing.checkin_lng;
    v_prev_ts := v_existing.checkin_at;
  ELSE
    SELECT te.latitude, te.longitude, te.server_timestamp
    INTO v_prev_lat, v_prev_lng, v_prev_ts
    FROM public.telemetry_events te
    WHERE te.employee_id = v_emp.id AND te.latitude IS NOT NULL AND te.longitude IS NOT NULL AND te.server_timestamp < v_punch_ts
    ORDER BY te.server_timestamp DESC LIMIT 1;
  END IF;

  IF v_prev_lat IS NOT NULL AND v_prev_lng IS NOT NULL AND v_prev_ts IS NOT NULL THEN
    v_prev_distance := public.haversine_meters(v_prev_lat, v_prev_lng, p_lat, p_lng);
    v_elapsed_hours := EXTRACT(EPOCH FROM (v_punch_ts - v_prev_ts)) / 3600.0;
    v_speed_kmh := CASE WHEN v_elapsed_hours <= 0 THEN (CASE WHEN v_prev_distance > 0 THEN 99999.0 ELSE 0.0 END) ELSE (v_prev_distance / 1000.0) / v_elapsed_hours END;
    IF v_prev_distance > 1000.0 AND v_speed_kmh > 120.0 THEN
      v_alert_triggered := true;
      v_risk_score := v_risk_score + 40;
      INSERT INTO public.cheat_alerts (
        employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
      ) VALUES (
        v_emp.id, v_emp.email, 'impossible_travel', 'high',
        'Impossible Travel Velocity Detected',
        format('Employee %s moved %s m at %s km/h prior to %s.', v_emp.full_name, round(v_prev_distance::numeric, 1), round(v_speed_kmh::numeric, 1), p_action),
        v_school.id, v_distance,
        jsonb_build_object('action', p_action, 'travel_meters', v_prev_distance, 'speed_kmh', round(v_speed_kmh::numeric, 2))
      );
    END IF;
  END IF;

  IF p_action = 'checkout' AND p_attendance_type = 'full_day' AND v_now_ist_time < v_full_day_checkout_after_ist::time THEN
    v_alert_triggered := true;
    v_risk_score := v_risk_score + 20;
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description, school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'short_shift_anomaly', 'medium',
      format('Early Full-Day Check-Out (Before %s IST)', to_char(v_full_day_checkout_after_ist::time, 'HH12:MI AM')),
      format('Employee %s checked out of a full_day shift at %s IST (before Full-Day cutoff %s IST).', v_emp.full_name, to_char(v_now_ist_time, 'HH12:MI AM'), to_char(v_full_day_checkout_after_ist::time, 'HH12:MI AM')),
      v_school.id, v_distance,
      jsonb_build_object('checkin_at', v_existing.checkin_at, 'checkout_at', v_punch_ts, 'full_day_checkout_after_ist', v_full_day_checkout_after_ist)
    );
  END IF;

  IF p_action = 'checkin' THEN
    INSERT INTO public.attendance_records (
      employee_id, school_id, attendance_date, attendance_type,
      checkin_at, checkin_lat, checkin_lng, checkin_accuracy,
      checkin_distance_m, checkin_photo_path, checkin_geofence_status,
      risk_score, flags,
      is_offline_queued, captured_at_device, synced_at_server,
      device_monotonic_uptime_ms, clock_tamper_suspected,
      offline_signature_b64, offline_device_pubkey,
      ai_liveness_status, ai_liveness_score, ai_liveness_flags
    )
    VALUES (
      v_emp.id, v_school.id, v_today, p_attendance_type,
      v_punch_ts, p_lat, p_lng, p_accuracy,
      v_distance, v_clean_photo, v_geofence_status,
      LEAST(100, v_risk_score), coalesce(p_flags, '{}'::jsonb),
      v_is_offline, v_device_ts, v_now,
      v_monotonic_ms, v_clock_tamper,
      v_sig_b64, v_pubkey_b64,
      v_ai_status, v_ai_score, v_ai_flags
    )
    RETURNING * INTO v_saved;
  ELSE
    v_merged_flags := coalesce(v_existing.flags, '{}'::jsonb) || coalesce(p_flags, '{}'::jsonb);
    UPDATE public.attendance_records
    SET attendance_type = p_attendance_type,
        checkout_at = v_punch_ts,
        checkout_lat = p_lat,
        checkout_lng = p_lng,
        checkout_accuracy = p_accuracy,
        checkout_distance_m = v_distance,
        checkout_photo_path = v_clean_photo,
        checkout_geofence_status = v_geofence_status,
        risk_score = LEAST(100, coalesce(v_existing.risk_score, 0) + v_risk_score),
        flags = v_merged_flags,
        is_offline_queued = coalesce(v_existing.is_offline_queued, false) OR v_is_offline,
        synced_at_server = v_now,
        clock_tamper_suspected = coalesce(v_existing.clock_tamper_suspected, false) OR v_clock_tamper,
        offline_signature_b64 = coalesce(v_sig_b64, v_existing.offline_signature_b64),
        offline_device_pubkey = coalesce(v_pubkey_b64, v_existing.offline_device_pubkey),
        ai_liveness_status = CASE WHEN v_ai_status = 'flagged' OR v_existing.ai_liveness_status = 'flagged' THEN 'flagged' ELSE v_ai_status END,
        ai_liveness_score = coalesce(v_ai_score, v_existing.ai_liveness_score),
        ai_liveness_flags = coalesce(v_existing.ai_liveness_flags, '[]'::jsonb) || v_ai_flags
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.telemetry_events (
    employee_id, email, session_id, event_type, event_date, server_timestamp,
    client_timestamp, latitude, longitude, accuracy, platform, metadata
  ) VALUES (
    v_emp.id, v_emp.email, 'rpc-server',
    CASE WHEN p_action = 'checkin' THEN 'checkin_submit' ELSE 'checkout_submit' END,
    v_today, v_now, coalesce(v_device_ts, v_now), p_lat, p_lng, p_accuracy,
    CASE WHEN v_is_offline THEN 'android_offline_vault' ELSE 'server_rpc' END,
    jsonb_build_object(
      'school_id', v_school.id, 'distance_meters', v_distance,
      'geofence_status', v_geofence_status, 'attendance_type', v_saved.attendance_type,
      'is_offline_queued', v_is_offline, 'ai_liveness_status', v_ai_status
    )
  );

  RETURN jsonb_build_object(
    'success', true, 'record', to_jsonb(v_saved), 'distance_meters', v_distance,
    'geofence_status', v_geofence_status, 'error', null, 'alert_triggered', v_alert_triggered
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_attendance_action(text, uuid, text, double precision, double precision, double precision, boolean, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_attendance_action(text, uuid, text, double precision, double precision, double precision, boolean, text, jsonb) TO authenticated;

-- 10. Align get_my_attendance_standing so Approved Leave exempts denominator and bridges streaks
CREATE OR REPLACE FUNCTION public.get_my_attendance_standing(
  p_month text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Kolkata')::date;
  v_month_str text;
  v_month_start date;
  v_month_end date;
  v_effective_cap date;
  v_working_mode text := 'mon_sat';
  v_checkin_cutoff text := '09:30';
  v_base_working_days integer := 0;
  v_emp public.employees;
  v_desig_count integer := 0;
  v_all_count integer := 0;
  v_scope_mode text := 'designation';
  v_scope_label text := '';
  v_total_peers integer := 0;
  v_rank integer := 1;
  v_peer_avg_pct numeric := 0;
  v_top_peer_pct numeric := 0;
  v_my_working_days integer := 0;
  v_my_days_worked integer := 0;
  v_my_full_days integer := 0;
  v_my_half_days integer := 0;
  v_my_pct numeric := 0;
  v_my_points integer := 0;
  v_current_streak integer := 0;
  v_best_streak integer := 0;
  v_last_attended date := NULL;
  v_bridged_holidays integer := 0;
  v_peer_breakdown jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('available', false, 'error', 'Authentication required.');
  END IF;

  SELECT * INTO v_emp FROM public.employees
  WHERE auth_user_id = v_uid OR (auth_user_id IS NULL AND lower(email) = v_email)
  ORDER BY (auth_user_id = v_uid) DESC, updated_at DESC LIMIT 1;

  IF NOT FOUND OR v_emp.approval_status <> 'approved' THEN
    RETURN jsonb_build_object('available', false, 'error', 'Approved staff profile required.');
  END IF;

  v_month_str := CASE WHEN p_month IS NOT NULL AND p_month ~ '^[0-9]{4}-[0-9]{2}$' THEN p_month ELSE to_char(v_today, 'YYYY-MM') END;
  v_month_start := to_date(v_month_str || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + interval '1 month - 1 day')::date;

  SELECT COALESCE(working_days_mode, 'mon_sat'), COALESCE(checkin_cutoff_ist, '09:30')
  INTO v_working_mode, v_checkin_cutoff FROM public.app_config ORDER BY updated_at DESC NULLS LAST LIMIT 1;

  IF v_month_start <= v_today THEN
    v_effective_cap := LEAST(v_month_end, v_today);
    SELECT COUNT(*)::integer INTO v_base_working_days
    FROM generate_series(v_month_start, v_effective_cap, interval '1 day') AS gs(d)
    WHERE EXISTS (SELECT 1 FROM public.working_day_overrides o WHERE o.override_date = gs.d::date)
       OR (
         EXTRACT(DOW FROM gs.d::date)::integer <> 0
         AND NOT (v_working_mode = 'mon_fri' AND EXTRACT(DOW FROM gs.d::date)::integer = 6)
         AND NOT EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_date = gs.d::date)
       );
  ELSE
    v_effective_cap := NULL;
    v_base_working_days := 0;
  END IF;

  SELECT COUNT(*)::integer INTO v_desig_count FROM public.employees e WHERE e.approval_status = 'approved' AND e.designation = v_emp.designation;
  SELECT COUNT(*)::integer INTO v_all_count FROM public.employees e WHERE e.approval_status = 'approved';

  IF v_desig_count >= 3 THEN
    v_scope_mode := 'designation';
    v_scope_label := v_emp.designation;
  ELSE
    v_scope_mode := 'all_staff';
    v_scope_label := 'All Active Staff';
  END IF;

  WITH cohort AS (
    SELECT
      e.id AS employee_id, e.designation, COALESCE(s.district, 'Telangana') AS district,
      GREATEST(v_today - 730, LEAST(v_today, LEAST((e.created_at AT TIME ZONE 'Asia/Kolkata')::date, COALESCE(
        (SELECT MIN(ar0.attendance_date) FROM public.attendance_records ar0
         WHERE ar0.employee_id = e.id AND ar0.checkin_at IS NOT NULL AND (ar0.checkout_at IS NOT NULL OR ar0.doc_closure_status = 'approved')),
        v_today
      )))) AS start_date
    FROM public.employees e
    LEFT JOIN public.schools s ON s.id = e.assigned_school_id
    WHERE e.approval_status = 'approved' AND (v_scope_mode = 'all_staff' OR e.designation = v_emp.designation)
  ),
  month_leave_exempt AS (
    SELECT
      c.employee_id,
      CASE WHEN v_effective_cap IS NULL THEN 0 ELSE (
        SELECT COUNT(*)::integer
        FROM generate_series(v_month_start, v_effective_cap, interval '1 day') AS gs(d)
        WHERE (
          EXISTS (SELECT 1 FROM public.working_day_overrides o WHERE o.override_date = gs.d::date)
          OR (
            EXTRACT(DOW FROM gs.d::date)::integer <> 0
            AND NOT (v_working_mode = 'mon_fri' AND EXTRACT(DOW FROM gs.d::date)::integer = 6)
            AND NOT EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_date = gs.d::date)
          )
        )
        AND EXISTS (
          SELECT 1 FROM public.leave_requests lr
          WHERE lr.employee_id = c.employee_id AND lr.status = 'approved'
            AND gs.d::date BETWEEN lr.start_date AND lr.end_date
        )
      ) END AS leave_exempt_days
    FROM cohort c
  ),
  month_stats AS (
    SELECT
      c.employee_id,
      GREATEST(0, v_base_working_days - COALESCE(mle.leave_exempt_days, 0))::integer AS emp_working_days,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved'))::integer AS days_worked,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved') AND ar.attendance_type = 'full_day')::integer AS full_days,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved') AND ar.attendance_type = 'half_day')::integer AS half_days,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved') AND (ar.checkin_at AT TIME ZONE 'Asia/Kolkata')::time <= v_checkin_cutoff::time)::integer AS on_time_days
    FROM cohort c
    LEFT JOIN month_leave_exempt mle ON mle.employee_id = c.employee_id
    LEFT JOIN public.attendance_records ar ON ar.employee_id = c.employee_id AND v_effective_cap IS NOT NULL AND ar.attendance_date BETWEEN v_month_start AND v_effective_cap
    GROUP BY c.employee_id, mle.leave_exempt_days
  ),
  streak_days AS (
    SELECT
      c.employee_id, gs.d::date AS cal_date,
      EXISTS (SELECT 1 FROM public.attendance_records ar WHERE ar.employee_id = c.employee_id AND ar.attendance_date = gs.d::date AND ar.checkin_at IS NOT NULL AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')) AS attended,
      EXISTS (SELECT 1 FROM public.working_day_overrides o WHERE o.override_date = gs.d::date) AS is_override,
      EXISTS (SELECT 1 FROM public.leave_requests lr WHERE lr.employee_id = c.employee_id AND lr.status = 'approved' AND gs.d::date BETWEEN lr.start_date AND lr.end_date) AS is_approved_leave,
      (EXTRACT(DOW FROM gs.d::date)::integer = 0 OR (v_working_mode = 'mon_fri' AND EXTRACT(DOW FROM gs.d::date)::integer = 6) OR EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_date = gs.d::date)) AS is_off_day
    FROM cohort c CROSS JOIN LATERAL generate_series(c.start_date, v_today, interval '1 day') AS gs(d)
  ),
  effective_seq_filtered AS (
    SELECT sd.employee_id, sd.cal_date, sd.attended,
      ROW_NUMBER() OVER (PARTITION BY sd.employee_id ORDER BY sd.cal_date) AS rn_all,
      ROW_NUMBER() OVER (PARTITION BY sd.employee_id, sd.attended ORDER BY sd.cal_date) AS rn_grp
    FROM streak_days sd
    WHERE sd.attended = true
       OR (sd.cal_date < v_today AND NOT sd.is_approved_leave AND (sd.is_override OR NOT sd.is_off_day))
  ),
  effective_seq AS (
    SELECT *, MAX(cal_date) OVER (PARTITION BY employee_id) AS last_effective_date FROM effective_seq_filtered
  ),
  streak_runs AS (
    SELECT employee_id, (rn_all - rn_grp) AS island_id, COUNT(*)::integer AS run_len,
      MIN(cal_date) AS run_start_date, MAX(cal_date) AS run_end_date,
      MAX(cal_date) = MAX(last_effective_date) AS is_latest_run
    FROM effective_seq WHERE attended = true GROUP BY employee_id, (rn_all - rn_grp)
  ),
  emp_streaks AS (
    SELECT c.employee_id,
      COALESCE(MAX(sr.run_len) FILTER (WHERE sr.is_latest_run), 0)::integer AS current_streak,
      COALESCE(MAX(sr.run_len), 0)::integer AS best_streak,
      MAX(sr.run_end_date) AS last_attended_date,
      MAX(sr.run_start_date) FILTER (WHERE sr.is_latest_run) AS current_run_start
    FROM cohort c LEFT JOIN streak_runs sr ON sr.employee_id = c.employee_id GROUP BY c.employee_id
  ),
  caller_bridged AS (
    SELECT COUNT(*)::integer AS bridged_cnt
    FROM streak_days sd JOIN emp_streaks es ON es.employee_id = sd.employee_id
    WHERE sd.employee_id = v_emp.id AND es.current_run_start IS NOT NULL
      AND sd.cal_date >= es.current_run_start AND sd.cal_date <= v_today
      AND NOT sd.attended AND ((NOT sd.is_override AND sd.is_off_day) OR sd.is_approved_leave)
  ),
  scored AS (
    SELECT
      c.employee_id, c.designation, c.district, ms.emp_working_days,
      ms.days_worked, ms.full_days, ms.half_days, ms.on_time_days,
      (ms.full_days * 2 + ms.half_days)::integer AS score_points,
      CASE WHEN ms.emp_working_days <= 0 THEN 0::numeric ELSE LEAST(100::numeric, ROUND((((ms.full_days + ms.half_days * 0.5) / ms.emp_working_days::numeric) * 100::numeric), 1)) END AS attendance_pct,
      es.current_streak, es.best_streak, es.last_attended_date
    FROM cohort c JOIN month_stats ms ON ms.employee_id = c.employee_id JOIN emp_streaks es ON es.employee_id = c.employee_id
  ),
  ranked AS (
    SELECT s.*,
      RANK() OVER (ORDER BY s.score_points DESC, s.current_streak DESC, s.full_days DESC, s.days_worked DESC)::integer AS computed_rank,
      ROW_NUMBER() OVER (ORDER BY s.score_points DESC, s.current_streak DESC, s.full_days DESC, s.days_worked DESC, s.employee_id)::integer AS row_ord,
      COUNT(*) OVER ()::integer AS cohort_total,
      ROUND(AVG(s.attendance_pct) OVER (), 1) AS avg_pct,
      MAX(s.attendance_pct) OVER () AS max_pct
    FROM scored s
  ),
  peer_json AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'rank', r.computed_rank, 'is_self', (r.employee_id = v_emp.id),
      'peer_label', CASE WHEN r.employee_id = v_emp.id THEN format('You (#%s)', r.computed_rank) ELSE format('%s #%s', r.designation, r.row_ord) END,
      'district', r.district, 'days_worked', r.days_worked, 'full_days', r.full_days, 'half_days', r.half_days, 'on_time_days', r.on_time_days,
      'attendance_pct', r.attendance_pct, 'score_points', r.score_points, 'current_streak', r.current_streak, 'best_streak', r.best_streak,
      'standout_tags', to_jsonb(ARRAY_REMOVE(ARRAY[
        CASE WHEN r.attendance_pct >= 95 THEN '95%+ Attendance' END,
        CASE WHEN r.days_worked > 0 AND r.half_days = 0 THEN 'All Full Days' END,
        CASE WHEN r.current_streak >= 7 THEN format('%sd Streak', r.current_streak) END,
        CASE WHEN r.days_worked > 0 AND r.on_time_days = r.days_worked THEN '100% On-Time Check-In' END
      ], NULL))
    ) ORDER BY r.row_ord), '[]'::jsonb) AS breakdown_rows
    FROM (SELECT * FROM ranked ORDER BY row_ord LIMIT 25) r
  )
  SELECT r.cohort_total, r.computed_rank, r.avg_pct, r.max_pct, r.emp_working_days, r.days_worked, r.full_days, r.half_days, r.attendance_pct, r.score_points, r.current_streak, r.best_streak, r.last_attended_date, cb.bridged_cnt, pj.breakdown_rows
  INTO v_total_peers, v_rank, v_peer_avg_pct, v_top_peer_pct, v_my_working_days, v_my_days_worked, v_my_full_days, v_my_half_days, v_my_pct, v_my_points, v_current_streak, v_best_streak, v_last_attended, v_bridged_holidays, v_peer_breakdown
  FROM ranked r CROSS JOIN caller_bridged cb CROSS JOIN peer_json pj WHERE r.employee_id = v_emp.id;

  RETURN jsonb_build_object(
    'available', true, 'month', v_month_str, 'designation', v_emp.designation, 'scope_mode', v_scope_mode,
    'scope_label', v_scope_label, 'designation_peer_count', v_desig_count, 'total_peers', COALESCE(v_total_peers, 1),
    'rank', COALESCE(v_rank, 1), 'peer_avg_pct', COALESCE(v_peer_avg_pct, 0), 'top_peer_pct', COALESCE(v_top_peer_pct, 0),
    'working_days_in_scope', COALESCE(v_my_working_days, v_base_working_days), 'days_worked', COALESCE(v_my_days_worked, 0),
    'full_days', COALESCE(v_my_full_days, 0), 'half_days', COALESCE(v_my_half_days, 0), 'attendance_pct', COALESCE(v_my_pct, 0),
    'score_points', COALESCE(v_my_points, 0), 'current_streak', COALESCE(v_current_streak, 0), 'best_streak', COALESCE(v_best_streak, 0),
    'last_attended_date', v_last_attended, 'bridged_holidays_count', COALESCE(v_bridged_holidays, 0), 'peer_breakdown', COALESCE(v_peer_breakdown, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_attendance_standing(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_attendance_standing(text) TO authenticated;

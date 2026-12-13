-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 010: Harden Attendance RPC, Storage Orphan Cleanup & Alert Quotas
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Optional strict school assignment lock on app_config (default false for roaming supervisors)
ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS enforce_assigned_school boolean NOT NULL DEFAULT false;

-- 2. Harden Selfie Storage DELETE RLS: allow users to remove ONLY unreferenced orphan
-- uploads inside their own uid folder when an attendance RPC fails before saving.
DO $$
BEGIN
  DROP POLICY IF EXISTS attendance_selfies_delete_own_orphan ON storage.objects;
  CREATE POLICY attendance_selfies_delete_own_orphan
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'attendance-selfies'
      AND (storage.foldername(name))[1] = auth.uid()::text
      AND NOT EXISTS (
        SELECT 1
        FROM public.attendance_records ar
        WHERE ar.checkin_photo_path = name
           OR ar.checkout_photo_path = name
      )
    );
END $$;

-- 3. Harden record_security_alert: restrict alert_type allowlist & per-user hourly quota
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
    'unusual_accuracy'
  ) THEN
    RAISE EXCEPTION 'Invalid security alert type: %', p_alert_type;
  END IF;

  SELECT id
  INTO v_emp_id
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  -- Prevent alert flood / SMTP spam by capping client-submitted alerts at 20/hour per account
  SELECT count(*)::integer
  INTO v_recent_count
  FROM public.cheat_alerts
  WHERE lower(email) = v_email
    AND created_at >= (now() - interval '1 hour');

  IF v_recent_count >= 20 THEN
    RAISE EXCEPTION 'Security alert rate limit exceeded for this account.';
  END IF;

  INSERT INTO public.cheat_alerts (
    employee_id,
    email,
    alert_type,
    severity,
    title,
    description,
    school_id,
    distance_meters,
    metadata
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

-- 4. Harden submit_attendance_action:
--    - Enforce selfie path format, uid/date/action prefix, storage.objects existence & non-reuse
--    - Reject coarse GPS (> max_gps_accuracy_meters) and invalid coordinates on server
--    - Enforce Check-Out at same school as Check-In (+ optional enforce_assigned_school)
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
  v_today date := (v_now AT TIME ZONE 'Asia/Kolkata')::date;
  v_config public.app_config;
  v_max_accuracy integer := 150;
  v_min_shift_minutes integer := 30;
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
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Authentication required.',
      'alert_triggered', false
    );
  END IF;

  IF p_action NOT IN ('checkin', 'checkout') THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Invalid attendance action.',
      'alert_triggered', false
    );
  END IF;

  IF p_attendance_type NOT IN ('full_day', 'half_day') THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Invalid attendance type.',
      'alert_triggered', false
    );
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat < -90 OR p_lat > 90
     OR p_lng < -180 OR p_lng > 180 THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Valid WGS-84 GPS coordinates are required.',
      'alert_triggered', false
    );
  END IF;

  -- Enforce strict owned storage path for today's IST date and action
  v_expected_prefix := v_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/' || p_action || '-';
  IF v_clean_photo = ''
     OR left(v_clean_photo, length(v_expected_prefix)) <> v_expected_prefix
     OR v_clean_photo ~ '\.\.'
     OR v_clean_photo !~ '^[0-9a-f\-]{36}/[0-9]{4}-[0-9]{2}-[0-9]{2}/(checkin|checkout)-[0-9]+\.(jpg|jpeg|webp)$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Invalid selfie photo path ownership or format.',
      'alert_triggered', false
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM storage.objects so
    WHERE so.bucket_id = 'attendance-selfies'
      AND so.name = v_clean_photo
      AND (
        so.owner = v_uid
        OR (storage.foldername(so.name))[1] = v_uid::text
      )
  ) INTO v_photo_exists;

  IF NOT v_photo_exists THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Uploaded live selfie object was not found in private storage.',
      'alert_triggered', false
    );
  END IF;

  SELECT *
  INTO v_config
  FROM public.app_config
  ORDER BY updated_at DESC
  LIMIT 1;

  v_max_accuracy := coalesce(v_config.max_gps_accuracy_meters, 150);
  v_min_shift_minutes := coalesce(v_config.min_full_day_shift_minutes, 30);
  v_enforce_assigned_school := coalesce(v_config.enforce_assigned_school, false);

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  IF v_emp.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Employee profile not found.',
      'alert_triggered', false
    );
  END IF;

  IF v_emp.auth_user_id IS NULL THEN
    UPDATE public.employees
    SET auth_user_id = v_uid, updated_at = v_now
    WHERE id = v_emp.id
    RETURNING * INTO v_emp;
  END IF;

  IF v_emp.approval_status <> 'approved' THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Employee account is not approved for attendance.',
      'alert_triggered', false
    );
  END IF;

  IF v_enforce_assigned_school
     AND v_emp.assigned_school_id IS NOT NULL
     AND p_school_id <> v_emp.assigned_school_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Attendance must be submitted at your assigned school.',
      'alert_triggered', false
    );
  END IF;

  SELECT *
  INTO v_school
  FROM public.schools
  WHERE id = p_school_id AND is_active = true
  LIMIT 1;

  IF v_school.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Selected school is inactive or does not exist.',
      'alert_triggered', false
    );
  END IF;

  v_distance := public.haversine_meters(p_lat, p_lng, v_school.latitude, v_school.longitude);

  SELECT *
  INTO v_existing
  FROM public.attendance_records
  WHERE employee_id = v_emp.id AND attendance_date = v_today
  LIMIT 1;

  IF p_action = 'checkin' AND v_existing.id IS NOT NULL AND v_existing.checkin_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', to_jsonb(v_existing),
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', 'Check-in has already been recorded for today.',
      'alert_triggered', false
    );
  END IF;

  IF p_action = 'checkout' AND (v_existing.id IS NULL OR v_existing.checkin_at IS NULL) THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', 'Cannot check out before checking in today.',
      'alert_triggered', false
    );
  END IF;

  IF p_action = 'checkout' AND v_existing.checkout_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', to_jsonb(v_existing),
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', 'Check-out has already been recorded for today.',
      'alert_triggered', false
    );
  END IF;

  -- Check-Out MUST target the exact same school recorded at Check-In
  IF p_action = 'checkout' AND v_existing.school_id <> v_school.id THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', to_jsonb(v_existing),
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', 'Check-Out must be recorded at the same school as today''s Check-In.',
      'alert_triggered', false
    );
  END IF;

  -- Reject reusing Check-In selfie path on Check-Out
  IF p_action = 'checkout' AND v_clean_photo = v_existing.checkin_photo_path THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', to_jsonb(v_existing),
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', 'A fresh Check-Out live selfie capture is required.',
      'alert_triggered', false
    );
  END IF;

  -- Check 1: Mock / Fake GPS rejection
  IF coalesce(p_is_mock_gps, false) THEN
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description,
      school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id,
      v_emp.email,
      'mock_gps_detected',
      'critical',
      'Mock GPS Detected During Attendance Submit',
      format('Employee %s (%s) attempted %s using mock/fake GPS at %s.', v_emp.full_name, v_emp.hsg_id, p_action, v_school.name),
      v_school.id,
      v_distance,
      jsonb_build_object('action', p_action, 'lat', p_lat, 'lng', p_lng, 'accuracy', p_accuracy, 'flags', coalesce(p_flags, '{}'::jsonb))
    );

    INSERT INTO public.telemetry_events (
      employee_id, email, session_id, event_type, event_date, server_timestamp,
      client_timestamp, latitude, longitude, accuracy, platform, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'rpc-server', 'mock_gps_detected', v_today, v_now,
      v_now, p_lat, p_lng, p_accuracy, 'server_rpc',
      jsonb_build_object('action', p_action, 'school_id', v_school.id, 'distance_meters', v_distance)
    );

    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', 'Mock GPS detected and logged.',
      'alert_triggered', true
    );
  END IF;

  -- Check 2: Coarse GPS Accuracy Hard Block (matches UI gate)
  IF p_accuracy IS NULL OR p_accuracy <= 0 OR p_accuracy > v_max_accuracy THEN
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description,
      school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id,
      v_emp.email,
      'unusual_accuracy',
      'medium',
      'Coarse or Invalid GPS Accuracy Blocked',
      format('GPS accuracy %s m exceeded %s m threshold during %s.', coalesce(round(p_accuracy::numeric, 1)::text, 'null'), v_max_accuracy, p_action),
      v_school.id,
      v_distance,
      jsonb_build_object('action', p_action, 'accuracy', p_accuracy, 'max_accuracy_meters', v_max_accuracy)
    );

    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', format('GPS accuracy must be <= %s m for attendance submission.', v_max_accuracy),
      'alert_triggered', true
    );
  END IF;

  -- Check 3: Strict Geofence Lock
  IF v_distance > v_school.radius_meters AND v_school.geofence_mode = 'strict' THEN
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description,
      school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id,
      v_emp.email,
      'security_override_attempt',
      'high',
      'Strict Geofence Bypass Attempt',
      format('Employee %s (%s) attempted %s at %s m from %s (limit %s m).', v_emp.full_name, v_emp.hsg_id, p_action, round(v_distance::numeric, 1), v_school.name, v_school.radius_meters),
      v_school.id,
      v_distance,
      jsonb_build_object('action', p_action, 'lat', p_lat, 'lng', p_lng, 'accuracy', p_accuracy, 'radius_meters', v_school.radius_meters)
    );

    INSERT INTO public.telemetry_events (
      employee_id, email, session_id, event_type, event_date, server_timestamp,
      client_timestamp, latitude, longitude, accuracy, platform, metadata
    ) VALUES (
      v_emp.id, v_emp.email, 'rpc-server', 'geofence_blocked', v_today, v_now,
      v_now, p_lat, p_lng, p_accuracy, 'server_rpc',
      jsonb_build_object('action', p_action, 'school_id', v_school.id, 'distance_meters', v_distance, 'radius_meters', v_school.radius_meters)
    );

    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', v_distance,
      'geofence_status', 'blocked',
      'error', format('Outside %s m strict geofence (%s m away); security override attempt logged.', v_school.radius_meters, round(v_distance::numeric)),
      'alert_triggered', true
    );
  END IF;

  IF v_distance <= v_school.radius_meters THEN
    v_geofence_status := 'inside';
  ELSE
    v_geofence_status := 'outside_exception';
    v_alert_triggered := true;
    v_risk_score := v_risk_score + 25;

    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description,
      school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id,
      v_emp.email,
      'geofence_outside_exception',
      'medium',
      'Attendance Recorded Outside Exception Geofence',
      format('Employee %s (%s) recorded %s %s m from %s (exception_flagged mode).', v_emp.full_name, v_emp.hsg_id, p_action, round(v_distance::numeric, 1), v_school.name),
      v_school.id,
      v_distance,
      jsonb_build_object('action', p_action, 'radius_meters', v_school.radius_meters)
    );
  END IF;

  -- Check 4: Impossible travel vs latest coordinate
  IF p_action = 'checkout' AND v_existing.checkin_lat IS NOT NULL AND v_existing.checkin_lng IS NOT NULL AND v_existing.checkin_at IS NOT NULL THEN
    v_prev_lat := v_existing.checkin_lat;
    v_prev_lng := v_existing.checkin_lng;
    v_prev_ts := v_existing.checkin_at;
  ELSE
    SELECT te.latitude, te.longitude, te.server_timestamp
    INTO v_prev_lat, v_prev_lng, v_prev_ts
    FROM public.telemetry_events te
    WHERE te.employee_id = v_emp.id
      AND te.latitude IS NOT NULL
      AND te.longitude IS NOT NULL
      AND te.server_timestamp < v_now
    ORDER BY te.server_timestamp DESC
    LIMIT 1;
  END IF;

  IF v_prev_lat IS NOT NULL AND v_prev_lng IS NOT NULL AND v_prev_ts IS NOT NULL THEN
    v_prev_distance := public.haversine_meters(v_prev_lat, v_prev_lng, p_lat, p_lng);
    v_elapsed_hours := EXTRACT(EPOCH FROM (v_now - v_prev_ts)) / 3600.0;
    IF v_elapsed_hours <= 0 THEN
      v_speed_kmh := CASE WHEN v_prev_distance > 0 THEN 99999.0 ELSE 0.0 END;
    ELSE
      v_speed_kmh := (v_prev_distance / 1000.0) / v_elapsed_hours;
    END IF;

    IF v_prev_distance > 1000.0 AND v_speed_kmh > 120.0 THEN
      v_alert_triggered := true;
      v_risk_score := v_risk_score + 40;

      INSERT INTO public.cheat_alerts (
        employee_id, email, alert_type, severity, title, description,
        school_id, distance_meters, metadata
      ) VALUES (
        v_emp.id,
        v_emp.email,
        'impossible_travel',
        'high',
        'Impossible Travel Velocity Detected',
        format('Employee %s moved %s m at %s km/h prior to %s.', v_emp.full_name, round(v_prev_distance::numeric, 1), round(v_speed_kmh::numeric, 1), p_action),
        v_school.id,
        v_distance,
        jsonb_build_object('action', p_action, 'travel_meters', v_prev_distance, 'speed_kmh', round(v_speed_kmh::numeric, 2))
      );
    END IF;
  END IF;

  -- Check 5: Short full-day shift anomaly
  IF p_action = 'checkout'
     AND p_attendance_type = 'full_day'
     AND (v_now - v_existing.checkin_at) < make_interval(mins => v_min_shift_minutes) THEN
    v_alert_triggered := true;
    v_risk_score := v_risk_score + 20;

    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description,
      school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id,
      v_emp.email,
      'short_shift_anomaly',
      'medium',
      'Short Full-Day Shift Anomaly',
      format('Employee %s checked out of a full_day shift after %s minutes.', v_emp.full_name, round((EXTRACT(EPOCH FROM (v_now - v_existing.checkin_at)) / 60.0)::numeric, 1)),
      v_school.id,
      v_distance,
      jsonb_build_object('checkin_at', v_existing.checkin_at, 'checkout_at', v_now, 'min_shift_minutes', v_min_shift_minutes)
    );
  END IF;

  -- Upsert attendance record
  IF p_action = 'checkin' THEN
    INSERT INTO public.attendance_records (
      employee_id,
      school_id,
      attendance_date,
      attendance_type,
      checkin_at,
      checkin_lat,
      checkin_lng,
      checkin_accuracy,
      checkin_distance_m,
      checkin_photo_path,
      checkin_geofence_status,
      risk_score,
      flags
    )
    VALUES (
      v_emp.id,
      v_school.id,
      v_today,
      p_attendance_type,
      v_now,
      p_lat,
      p_lng,
      p_accuracy,
      v_distance,
      v_clean_photo,
      v_geofence_status,
      v_risk_score,
      coalesce(p_flags, '{}'::jsonb)
    )
    RETURNING * INTO v_saved;
  ELSE
    v_merged_flags := coalesce(v_existing.flags, '{}'::jsonb) || coalesce(p_flags, '{}'::jsonb);

    UPDATE public.attendance_records
    SET attendance_type = p_attendance_type,
        checkout_at = v_now,
        checkout_lat = p_lat,
        checkout_lng = p_lng,
        checkout_accuracy = p_accuracy,
        checkout_distance_m = v_distance,
        checkout_photo_path = v_clean_photo,
        checkout_geofence_status = v_geofence_status,
        risk_score = LEAST(100, coalesce(v_existing.risk_score, 0) + v_risk_score),
        flags = v_merged_flags
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.telemetry_events (
    employee_id, email, session_id, event_type, event_date, server_timestamp,
    client_timestamp, latitude, longitude, accuracy, platform, metadata
  ) VALUES (
    v_emp.id,
    v_emp.email,
    'rpc-server',
    CASE WHEN p_action = 'checkin' THEN 'checkin_submit' ELSE 'checkout_submit' END,
    v_today,
    v_now,
    v_now,
    p_lat,
    p_lng,
    p_accuracy,
    'server_rpc',
    jsonb_build_object(
      'school_id', v_school.id,
      'distance_meters', v_distance,
      'geofence_status', v_geofence_status,
      'attendance_type', v_saved.attendance_type
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'record', to_jsonb(v_saved),
    'distance_meters', v_distance,
    'geofence_status', v_geofence_status,
    'error', null,
    'alert_triggered', v_alert_triggered
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_attendance_action(text, uuid, text, double precision, double precision, double precision, boolean, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_attendance_action(text, uuid, text, double precision, double precision, double precision, boolean, text, jsonb) TO authenticated;

-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 002: Server-Authoritative Haversine, Onboarding & Anti-Cheat RPCs
-- ============================================================================

-- 1. WGS-84 Haversine distance in meters (rounded to 0.01 m)
CREATE OR REPLACE FUNCTION public.haversine_meters(
  lat1 double precision,
  lng1 double precision,
  lat2 double precision,
  lng2 double precision
)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_r constant double precision := 6371000.0;
  v_dlat double precision;
  v_dlng double precision;
  v_a double precision;
  v_c double precision;
BEGIN
  IF lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN
    RETURN NULL;
  END IF;

  IF lat1 = lat2 AND lng1 = lng2 THEN
    RETURN 0.0;
  END IF;

  v_dlat := radians(lat2 - lat1);
  v_dlng := radians(lng2 - lng1);
  v_a := power(sin(v_dlat / 2.0), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(v_dlng / 2.0), 2);
  v_a := LEAST(1.0, GREATEST(0.0, v_a));
  v_c := 2.0 * atan2(sqrt(v_a), sqrt(1.0 - v_a));

  RETURN round((v_r * v_c)::numeric, 2)::double precision;
END;
$$;

REVOKE ALL ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) TO authenticated;

-- 2. Link authenticated user to pre-registered or existing employee row by normalized JWT email
CREATE OR REPLACE FUNCTION public.get_or_link_my_employee()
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

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid
  LIMIT 1;

  IF v_emp.id IS NOT NULL THEN
    RETURN v_emp;
  END IF;

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE lower(email) = v_email
  LIMIT 1;

  IF v_emp.id IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_emp.auth_user_id IS NULL THEN
    UPDATE public.employees
    SET auth_user_id = v_uid,
        updated_at = now()
    WHERE id = v_emp.id
    RETURNING * INTO v_emp;
  END IF;

  RETURN v_emp;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_link_my_employee() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_link_my_employee() TO authenticated;

-- 3. Controlled self-onboarding / field profile update enforcing app_config policies
CREATE OR REPLACE FUNCTION public.upsert_my_employee_profile(
  p_full_name text,
  p_hsg_id text,
  p_designation text,
  p_assigned_school_id uuid
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_config public.app_config;
  v_emp public.employees;
  v_school_exists boolean;
  v_approval_status text;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF trim(coalesce(p_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Full name is required.';
  END IF;

  IF trim(coalesce(p_hsg_id, '')) = '' THEN
    RAISE EXCEPTION 'HSG ID is required.';
  END IF;

  IF p_designation NOT IN (
    'Scout Master',
    'Guide Captain',
    'DOC Assistant',
    'DOC',
    'State Organizing Commissioner',
    'State Secretary'
  ) THEN
    RAISE EXCEPTION 'Invalid designation: %', p_designation;
  END IF;

  IF p_assigned_school_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.schools WHERE id = p_assigned_school_id
    ) INTO v_school_exists;

    IF NOT v_school_exists THEN
      RAISE EXCEPTION 'Assigned school not found.';
    END IF;
  END IF;

  SELECT *
  INTO v_config
  FROM public.app_config
  ORDER BY updated_at DESC
  LIMIT 1;

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  IF v_emp.id IS NOT NULL THEN
    IF v_emp.profile_locked AND NOT coalesce(v_config.allow_field_profile_edit, false) THEN
      RAISE EXCEPTION 'Profile is locked. Contact State HQ Admin for profile updates.';
    END IF;

    UPDATE public.employees
    SET auth_user_id = coalesce(auth_user_id, v_uid),
        full_name = trim(p_full_name),
        hsg_id = trim(p_hsg_id),
        designation = p_designation,
        assigned_school_id = p_assigned_school_id,
        updated_at = now()
    WHERE id = v_emp.id
    RETURNING * INTO v_emp;

    RETURN v_emp;
  END IF;

  IF coalesce(v_config.onboarding_mode, 'auto_lock') = 'pre_registered_only' THEN
    RAISE EXCEPTION 'Pre-registration required. Please contact HSG Telangana State Headquarters.';
  END IF;

  v_approval_status := CASE
    WHEN coalesce(v_config.onboarding_mode, 'auto_lock') = 'approval_required' THEN 'pending'
    ELSE 'approved'
  END;

  INSERT INTO public.employees (
    auth_user_id,
    email,
    full_name,
    hsg_id,
    designation,
    assigned_school_id,
    approval_status,
    profile_locked,
    is_demo_seed
  )
  VALUES (
    v_uid,
    v_email,
    trim(p_full_name),
    trim(p_hsg_id),
    p_designation,
    p_assigned_school_id,
    v_approval_status,
    true,
    false
  )
  RETURNING * INTO v_emp;

  RETURN v_emp;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_my_employee_profile(text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_my_employee_profile(text, text, text, uuid) TO authenticated;

-- 4. Record security / anti-cheat alerts from authenticated client detectors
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
  v_alert public.cheat_alerts;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_severity NOT IN ('critical', 'high', 'medium', 'low') THEN
    RAISE EXCEPTION 'Invalid alert severity: %', p_severity;
  END IF;

  IF trim(coalesce(p_alert_type, '')) = '' THEN
    RAISE EXCEPTION 'Alert type is required.';
  END IF;

  SELECT id
  INTO v_emp_id
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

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
    coalesce(nullif(trim(p_title), ''), p_alert_type),
    coalesce(nullif(trim(p_description), ''), 'Security alert triggered by client guard.'),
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

-- 5. Server-Authoritative Attendance Check-In / Check-Out with Anti-Cheat Verification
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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Kolkata')::date;
  v_emp public.employees;
  v_school public.schools;
  v_existing public.attendance_records;
  v_saved public.attendance_records;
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

  IF p_lat IS NULL OR p_lng IS NULL OR trim(coalesce(p_photo_path, '')) = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'record', null,
      'distance_meters', 0,
      'geofence_status', 'blocked',
      'error', 'Verified GPS coordinates and live camera selfie are required.',
      'alert_triggered', false
    );
  END IF;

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

  -- Two-step IST date guardrails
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

  -- Check 2: Strict Geofence Lock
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

  -- Check 3: Coarse GPS accuracy anomaly
  IF p_accuracy IS NOT NULL AND p_accuracy > 150 THEN
    v_risk_score := v_risk_score + 15;
    v_alert_triggered := true;
    INSERT INTO public.cheat_alerts (
      employee_id, email, alert_type, severity, title, description,
      school_id, distance_meters, metadata
    ) VALUES (
      v_emp.id,
      v_emp.email,
      'unusual_accuracy',
      'low',
      'Coarse GPS Accuracy Reported',
      format('GPS accuracy %s m exceeded 150 m threshold during %s.', round(p_accuracy::numeric, 1), p_action),
      v_school.id,
      v_distance,
      jsonb_build_object('action', p_action, 'accuracy', p_accuracy)
    );
  END IF;

  -- Check 4: Impossible travel vs latest coordinate (today's check-in or latest telemetry)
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

  -- Check 5: Short full-day shift anomaly (< 30 minutes)
  IF p_action = 'checkout'
     AND v_existing.attendance_type = 'full_day'
     AND (v_now - v_existing.checkin_at) < interval '30 minutes' THEN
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
      'Short Full-Day Shift Anomaly (< 30 mins)',
      format('Employee %s checked out of a full_day shift after %s minutes.', v_emp.full_name, round((EXTRACT(EPOCH FROM (v_now - v_existing.checkin_at)) / 60.0)::numeric, 1)),
      v_school.id,
      v_distance,
      jsonb_build_object('checkin_at', v_existing.checkin_at, 'checkout_at', v_now)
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
      flags,
      is_demo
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
      p_photo_path,
      v_geofence_status,
      v_risk_score,
      coalesce(p_flags, '{}'::jsonb),
      false
    )
    RETURNING * INTO v_saved;
  ELSE
    v_merged_flags := coalesce(v_existing.flags, '{}'::jsonb) || coalesce(p_flags, '{}'::jsonb);

    UPDATE public.attendance_records
    SET checkout_at = v_now,
        checkout_lat = p_lat,
        checkout_lng = p_lng,
        checkout_accuracy = p_accuracy,
        checkout_distance_m = v_distance,
        checkout_photo_path = p_photo_path,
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

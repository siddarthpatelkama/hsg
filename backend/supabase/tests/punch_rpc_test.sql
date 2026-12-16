-- ============================================================================
-- HSG Telangana — Server-Authoritative Punch RPC SQL Verification Suite
-- Prerequisite: Run migrations 001 through 015 first in Supabase SQL Editor.
-- Run inside a rollback-safe transaction:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f backend/supabase/tests/punch_rpc_test.sql
-- Covers all 6 required cases:
--   1. Pending employee blocked
--   2. Missing selfie object / invalid ownership blocked
--   3. Wrong assigned school blocked (enforce_assigned_school = true)
--   4. Mock GPS flag rejected + cheat_alerts row written
--   5. Duplicate IST day check-in blocked (+ checkout-before-check-in blocked)
--   6. Holiday / Sunday closure enforcement (+ happy-path override pass)
-- Plus 015 immutable audit log trigger + typed force_delete_school_cascade check.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_dow integer := EXTRACT(DOW FROM (now() AT TIME ZONE 'Asia/Kolkata')::date)::integer;
  v_uid uuid := gen_random_uuid();
  v_pending_uid uuid := gen_random_uuid();
  v_email text := 'sql.test.staff.' || replace(v_uid::text, '-', '') || '@example.com';
  v_pending_email text := 'sql.test.pending.' || replace(v_pending_uid::text, '-', '') || '@example.com';
  v_school_a uuid;
  v_school_b uuid;
  v_emp_id uuid;
  v_pending_emp_id uuid;
  v_valid_photo text;
  v_valid_checkout_photo text;
  v_missing_photo text;
  v_res jsonb;
  v_rpc_def text;
  v_audit_blocked boolean := false;
  v_typed_delete_blocked boolean := false;
BEGIN
  -- Seed minimal auth.users rows required by FK/storage constraints inside rollback scope
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  VALUES
    (v_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_email, 'test-hash', now(), now(), now()),
    (v_pending_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_pending_email, 'test-hash', now(), now(), now());

  INSERT INTO public.schools (name, district, latitude, longitude, radius_meters, geofence_mode, is_active)
  VALUES
    ('SQL Test Assigned Campus', 'Medchal-Malkajgiri', 17.407100, 78.604200, 200, 'strict', true)
  RETURNING id INTO v_school_a;

  INSERT INTO public.schools (name, district, latitude, longitude, radius_meters, geofence_mode, is_active)
  VALUES
    ('SQL Test Other Campus', 'Hyderabad', 17.410500, 78.510200, 200, 'strict', true)
  RETURNING id INTO v_school_b;

  INSERT INTO public.employees (
    auth_user_id, email, full_name, hsg_id, designation, assigned_school_id, approval_status, dpdp_consent_at
  )
  VALUES (
    v_uid, v_email, 'SQL Test Scout Master', 'HSG/TS/999001/2026', 'Scout Master', v_school_a, 'approved', now()
  )
  RETURNING id INTO v_emp_id;

  INSERT INTO public.employees (
    auth_user_id, email, full_name, hsg_id, designation, assigned_school_id, approval_status
  )
  VALUES (
    v_pending_uid, v_pending_email, 'SQL Pending Staff', 'HSG/TS/999002/2026', 'Guide Captain', v_school_a, 'pending'
  )
  RETURNING id INTO v_pending_emp_id;

  -- Enforce assigned school + ensure today has a working-day override during functional tests
  UPDATE public.app_config SET enforce_assigned_school = true;
  INSERT INTO public.working_day_overrides (override_date, reason)
  VALUES (v_today, 'SQL RPC verification override')
  ON CONFLICT (override_date) DO NOTHING;

  -- Valid owned selfie object + checkout selfie object
  v_valid_photo := v_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/checkin-1700000001.jpg';
  v_valid_checkout_photo := v_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/checkout-1700000002.jpg';
  v_missing_photo := v_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/checkin-9999999999.jpg';

  INSERT INTO storage.objects (bucket_id, name, owner, metadata)
  VALUES
    ('attendance-selfies', v_valid_photo, v_uid, '{"mimetype":"image/jpeg"}'::jsonb),
    ('attendance-selfies', v_valid_checkout_photo, v_uid, '{"mimetype":"image/jpeg"}'::jsonb),
    ('attendance-selfies', v_pending_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/checkin-1700000003.jpg', v_pending_uid, '{"mimetype":"image/jpeg"}'::jsonb);

  -- ------------------------------------------------------------------------
  -- TEST 1: Pending employee blocked by server RPC
  -- ------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_pending_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_pending_uid::text, 'email', v_pending_email, 'role', 'authenticated')::text, true);

  v_res := public.submit_attendance_action(
    p_action => 'checkin',
    p_school_id => v_school_a,
    p_attendance_type => 'full_day',
    p_lat => 17.407100,
    p_lng => 78.604200,
    p_accuracy => 12,
    p_is_mock_gps => false,
    p_photo_path => v_pending_uid::text || '/' || to_char(v_today, 'YYYY-MM-DD') || '/checkin-1700000003.jpg'
  );
  IF coalesce((v_res ->> 'success')::boolean, true)
     OR coalesce(v_res ->> 'error', '') <> 'Employee account is not approved for attendance.' THEN
    RAISE EXCEPTION 'TEST 1 FAILED (pending employee): got %', v_res;
  END IF;

  -- Switch JWT context to approved employee for remaining RPC tests
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', v_email, 'role', 'authenticated')::text, true);

  -- ------------------------------------------------------------------------
  -- TEST 2: Missing selfie object in private storage rejected
  -- ------------------------------------------------------------------------
  v_res := public.submit_attendance_action(
    p_action => 'checkin',
    p_school_id => v_school_a,
    p_attendance_type => 'full_day',
    p_lat => 17.407100,
    p_lng => 78.604200,
    p_accuracy => 12,
    p_is_mock_gps => false,
    p_photo_path => v_missing_photo
  );
  IF coalesce((v_res ->> 'success')::boolean, true)
     OR coalesce(v_res ->> 'error', '') <> 'Uploaded live selfie object was not found in private storage.' THEN
    RAISE EXCEPTION 'TEST 2 FAILED (missing selfie object): got %', v_res;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 3: Wrong school rejected when enforce_assigned_school = true
  -- ------------------------------------------------------------------------
  v_res := public.submit_attendance_action(
    p_action => 'checkin',
    p_school_id => v_school_b,
    p_attendance_type => 'full_day',
    p_lat => 17.410500,
    p_lng => 78.510200,
    p_accuracy => 12,
    p_is_mock_gps => false,
    p_photo_path => v_valid_photo
  );
  IF coalesce((v_res ->> 'success')::boolean, true)
     OR coalesce(v_res ->> 'error', '') <> 'Attendance must be submitted at your assigned school.' THEN
    RAISE EXCEPTION 'TEST 3 FAILED (wrong assigned school): got %', v_res;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 4: Mock GPS flag rejected + cheat_alerts row logged
  -- ------------------------------------------------------------------------
  v_res := public.submit_attendance_action(
    p_action => 'checkin',
    p_school_id => v_school_a,
    p_attendance_type => 'full_day',
    p_lat => 17.407100,
    p_lng => 78.604200,
    p_accuracy => 10,
    p_is_mock_gps => true,
    p_photo_path => v_valid_photo
  );
  IF coalesce((v_res ->> 'success')::boolean, true)
     OR coalesce(v_res ->> 'error', '') <> 'Mock GPS detected and logged.'
     OR NOT EXISTS (
       SELECT 1 FROM public.cheat_alerts
       WHERE employee_id = v_emp_id AND alert_type = 'mock_gps_detected'
     ) THEN
    RAISE EXCEPTION 'TEST 4 FAILED (mock GPS rejection): got %', v_res;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 5A: Checkout before check-in blocked
  -- ------------------------------------------------------------------------
  v_res := public.submit_attendance_action(
    p_action => 'checkout',
    p_school_id => v_school_a,
    p_attendance_type => 'full_day',
    p_lat => 17.407100,
    p_lng => 78.604200,
    p_accuracy => 10,
    p_is_mock_gps => false,
    p_photo_path => v_valid_checkout_photo
  );
  IF coalesce((v_res ->> 'success')::boolean, true)
     OR coalesce(v_res ->> 'error', '') <> 'Cannot check out before checking in today.' THEN
    RAISE EXCEPTION 'TEST 5A FAILED (checkout before checkin): got %', v_res;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 5B: Valid happy-path check-in succeeds, then duplicate check-in blocked
  -- ------------------------------------------------------------------------
  v_res := public.submit_attendance_action(
    p_action => 'checkin',
    p_school_id => v_school_a,
    p_attendance_type => 'full_day',
    p_lat => 17.407100,
    p_lng => 78.604200,
    p_accuracy => 12,
    p_is_mock_gps => false,
    p_photo_path => v_valid_photo
  );
  IF NOT coalesce((v_res ->> 'success')::boolean, false) THEN
    RAISE EXCEPTION 'TEST 5B FAILED (happy-path checkin): got %', v_res;
  END IF;

  v_res := public.submit_attendance_action(
    p_action => 'checkin',
    p_school_id => v_school_a,
    p_attendance_type => 'full_day',
    p_lat => 17.407100,
    p_lng => 78.604200,
    p_accuracy => 12,
    p_is_mock_gps => false,
    p_photo_path => v_valid_photo
  );
  IF coalesce((v_res ->> 'success')::boolean, true)
     OR coalesce(v_res ->> 'error', '') <> 'Check-in has already been recorded for today.' THEN
    RAISE EXCEPTION 'TEST 5C FAILED (duplicate IST day checkin): got %', v_res;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 6: Holiday / Sunday closure blocks check-out when override removed
  -- ------------------------------------------------------------------------
  DELETE FROM public.working_day_overrides WHERE override_date = v_today;

  IF v_dow = 0 THEN
    v_res := public.submit_attendance_action(
      p_action => 'checkout',
      p_school_id => v_school_a,
      p_attendance_type => 'full_day',
      p_lat => 17.407100,
      p_lng => 78.604200,
      p_accuracy => 12,
      p_is_mock_gps => false,
      p_photo_path => v_valid_checkout_photo
    );
    IF coalesce((v_res ->> 'success')::boolean, true)
       OR position('Sunday Holiday:' IN coalesce(v_res ->> 'error', '')) = 0 THEN
      RAISE EXCEPTION 'TEST 6 FAILED (Sunday block): got %', v_res;
    END IF;
  ELSE
    INSERT INTO public.holidays (holiday_date, name)
    VALUES (v_today, 'SQL Test Public Holiday')
    ON CONFLICT (holiday_date) DO UPDATE SET name = EXCLUDED.name;

    v_res := public.submit_attendance_action(
      p_action => 'checkout',
      p_school_id => v_school_a,
      p_attendance_type => 'full_day',
      p_lat => 17.407100,
      p_lng => 78.604200,
      p_accuracy => 12,
      p_is_mock_gps => false,
      p_photo_path => v_valid_checkout_photo
    );
    IF coalesce((v_res ->> 'success')::boolean, true)
       OR position('Complete Holiday' IN coalesce(v_res ->> 'error', '')) = 0 THEN
      RAISE EXCEPTION 'TEST 6A FAILED (declared holiday block): got %', v_res;
    END IF;

    SELECT pg_get_functiondef('public.submit_attendance_action(text, uuid, text, double precision, double precision, double precision, boolean, text, jsonb)'::regprocedure)
    INTO v_rpc_def;
    IF position('Sunday Holiday: Attendance is closed unless State HQ declares today a working day.' IN v_rpc_def) = 0 THEN
      RAISE EXCEPTION 'TEST 6B FAILED (Sunday lock missing in submit_attendance_action definition)';
    END IF;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 7: Immutable audit log blocks UPDATE/DELETE + typed DELETE required
  -- ------------------------------------------------------------------------
  INSERT INTO public.admin_audit_logs (actor_email, action_type, target_table, target_id, summary)
  VALUES ('sql.admin@example.com', 'config_updated', 'app_config', 'singleton', 'SQL test immutable audit row');

  BEGIN
    UPDATE public.admin_audit_logs SET summary = 'tampered' WHERE actor_email = 'sql.admin@example.com';
  EXCEPTION WHEN OTHERS THEN
    v_audit_blocked := true;
  END;
  IF NOT v_audit_blocked THEN
    RAISE EXCEPTION 'TEST 7A FAILED (admin_audit_logs UPDATE was not rejected)';
  END IF;

  INSERT INTO public.admin_emails (email) VALUES ('sql.admin@example.com') ON CONFLICT DO NOTHING;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', 'sql.admin@example.com', 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.force_delete_school_cascade(v_school_b, 'WRONG');
  EXCEPTION WHEN OTHERS THEN
    v_typed_delete_blocked := true;
  END;
  IF NOT v_typed_delete_blocked THEN
    RAISE EXCEPTION 'TEST 7B FAILED (force_delete_school_cascade allowed invalid confirmation phrase)';
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 8: Request DOC Checkout Closure & Admin Approval (016 Migration)
  -- ------------------------------------------------------------------------
  IF to_regprocedure('public.request_doc_checkout_closure(uuid,text,text)') IS NOT NULL THEN
    DECLARE
      v_att_id uuid;
      v_doc_row public.attendance_records;
      v_standing jsonb;
    BEGIN
      SELECT id INTO v_att_id
      FROM public.attendance_records
      WHERE employee_id = v_emp_id AND attendance_date = v_today
      LIMIT 1;

      -- Before checkout or DOC approval, standing must NOT credit v_today as worked
      PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', v_email, 'role', 'authenticated')::text, true);
      v_standing := public.get_my_attendance_standing(to_char(v_today, 'YYYY-MM'));
      IF coalesce((v_standing ->> 'days_worked')::integer, -1) <> 0 THEN
        RAISE EXCEPTION 'TEST 8A FAILED (checkin-only wrongly counted as days_worked): got %', v_standing;
      END IF;

      -- Employee submits Request DOC
      v_doc_row := public.request_doc_checkout_closure(v_att_id, 'District camp extended past school hours', 'full_day');
      IF v_doc_row.doc_closure_status <> 'pending' THEN
        RAISE EXCEPTION 'TEST 8B FAILED (Request DOC did not store pending status): got %', v_doc_row.doc_closure_status;
      END IF;

      -- Admin approves DOC closure -> standing credits Full Day cleanly
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', 'sql.admin@example.com', 'role', 'authenticated')::text, true);
      v_doc_row := public.review_doc_checkout_closure(v_att_id, 'approved', 'full_day', 'Verified with DOC');
      IF v_doc_row.doc_closure_status <> 'approved' THEN
        RAISE EXCEPTION 'TEST 8C FAILED (Admin DOC approval failed): got %', v_doc_row.doc_closure_status;
      END IF;

      PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', v_email, 'role', 'authenticated')::text, true);
      v_standing := public.get_my_attendance_standing(to_char(v_today, 'YYYY-MM'));
      IF coalesce((v_standing ->> 'full_days')::integer, 0) < 1 THEN
        RAISE EXCEPTION 'TEST 8D FAILED (DOC-approved full day not reflected in standing): got %', v_standing;
      END IF;
    END;
  END IF;

  -- ------------------------------------------------------------------------
  -- TEST 9: Leave Requests, Tour Completion & Offline Proof Gate (017)
  -- ------------------------------------------------------------------------
  IF to_regprocedure('public.submit_leave_request(text,date,date,text)') IS NOT NULL THEN
    DECLARE
      v_leave public.leave_requests;
      v_tour_emp public.employees;
      v_offline_reject jsonb;
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', v_email, 'role', 'authenticated')::text, true);

      -- 9A: Tour completion sets timestamp cleanly
      v_tour_emp := public.complete_my_product_tour();
      IF v_tour_emp.product_tour_completed_at IS NULL THEN
        RAISE EXCEPTION 'TEST 9A FAILED (product_tour_completed_at stayed null)';
      END IF;

      -- 9B: Employee submits Casual Leave for tomorrow and Admin approves it
      v_leave := public.submit_leave_request('casual', v_today + 1, v_today + 1, 'Family medical leave for SQL test');
      IF v_leave.status <> 'pending' THEN
        RAISE EXCEPTION 'TEST 9B FAILED (leave did not start pending): got %', v_leave.status;
      END IF;

      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', 'sql.admin@example.com', 'role', 'authenticated')::text, true);
      v_leave := public.review_leave_request(v_leave.id, 'approved', 'Approved by HQ test');
      IF v_leave.status <> 'approved' THEN
        RAISE EXCEPTION 'TEST 9C FAILED (admin leave approval failed): got %', v_leave.status;
      END IF;

      -- 9D: Web platform claiming is_offline_queued=true must be rejected cleanly
      PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'email', v_email, 'role', 'authenticated')::text, true);
      v_offline_reject := public.submit_attendance_action(
        p_action => 'checkin',
        p_school_id => v_school_a,
        p_attendance_type => 'full_day',
        p_lat => 17.407100,
        p_lng => 78.604200,
        p_accuracy => 12,
        p_is_mock_gps => false,
        p_photo_path => v_valid_photo,
        p_flags => jsonb_build_object(
          'offline', jsonb_build_object(
            'is_offline_queued', true,
            'platform', 'web',
            'captured_at_device', now()
          )
        )
      );
      IF coalesce((v_offline_reject ->> 'success')::boolean, true)
         OR NOT coalesce((v_offline_reject ->> 'alert_triggered')::boolean, false)
         OR position('Signed Android Hardware Keystore proof is required' IN coalesce(v_offline_reject ->> 'error', '')) = 0 THEN
        RAISE EXCEPTION 'TEST 9D FAILED (web offline claim was not rejected): got %', v_offline_reject;
      END IF;
    END;
  END IF;

  RAISE NOTICE 'All server-authoritative punch_rpc_test.sql assertions passed for IST date %.', v_today;
END $$;

ROLLBACK;

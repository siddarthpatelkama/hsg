-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 016: Strict Check-In + Check-Out Completion, Request DOC Closure,
--                Admin Review Queue & Audit Logging
-- Prerequisite: Run migrations 001 through 015 first in Supabase SQL Editor.
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Check-Out Closure Request (Request DOC) columns on attendance_records
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS doc_closure_status text NULL
    CHECK (doc_closure_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS doc_request_reason text NULL,
  ADD COLUMN IF NOT EXISTS doc_requested_attendance_type text NULL
    CHECK (doc_requested_attendance_type IN ('full_day', 'half_day')),
  ADD COLUMN IF NOT EXISTS doc_requested_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS doc_reviewed_by text NULL,
  ADD COLUMN IF NOT EXISTS doc_reviewed_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS doc_review_notes text NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_records_doc_pending
  ON public.attendance_records (doc_closure_status, attendance_date DESC)
  WHERE doc_closure_status = 'pending';

-- 2. Expand immutable audit log action_type constraint for DOC closure decisions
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
          'doc_closure_rejected'
        )
      );
  END IF;
END $$;

-- 3. Staff RPC: Request DOC Closure when Check-In succeeded but Check-Out is missing
CREATE OR REPLACE FUNCTION public.request_doc_checkout_closure(
  p_attendance_id uuid,
  p_reason text,
  p_requested_type text DEFAULT 'full_day'
)
RETURNS public.attendance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_emp public.employees;
  v_rec public.attendance_records;
  v_clean_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_req_type text := lower(trim(coalesce(p_requested_type, 'full_day')));
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF v_clean_reason = '' THEN
    RAISE EXCEPTION 'Please provide a brief reason for requesting DOC check-out closure.';
  END IF;

  IF v_req_type NOT IN ('full_day', 'half_day') THEN
    RAISE EXCEPTION 'Requested attendance type must be full_day or half_day.';
  END IF;

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid
     OR (auth_user_id IS NULL AND lower(email) = v_email)
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  IF v_emp.id IS NULL OR v_emp.approval_status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved staff profiles can submit Request DOC.';
  END IF;

  SELECT *
  INTO v_rec
  FROM public.attendance_records
  WHERE id = p_attendance_id
  LIMIT 1;

  IF v_rec.id IS NULL OR v_rec.employee_id <> v_emp.id THEN
    RAISE EXCEPTION 'Attendance record not found for your staff profile.';
  END IF;

  IF v_rec.checkin_at IS NULL THEN
    RAISE EXCEPTION 'Check-In is required before requesting check-out closure.';
  END IF;

  IF v_rec.checkout_at IS NOT NULL THEN
    RAISE EXCEPTION 'Check-Out is already recorded for this day.';
  END IF;

  IF coalesce(v_rec.doc_closure_status, '') = 'approved' THEN
    RAISE EXCEPTION 'DOC closure has already been approved for this day.';
  END IF;

  UPDATE public.attendance_records
  SET
    doc_closure_status = 'pending',
    doc_request_reason = v_clean_reason,
    doc_requested_attendance_type = v_req_type,
    doc_requested_at = now(),
    doc_reviewed_by = NULL,
    doc_reviewed_at = NULL,
    doc_review_notes = NULL
  WHERE id = v_rec.id
  RETURNING * INTO v_rec;

  RETURN v_rec;
END;
$$;

REVOKE ALL ON FUNCTION public.request_doc_checkout_closure(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_doc_checkout_closure(uuid, text, text) TO authenticated;

-- 4. Admin RPC: Approve or Reject a Pending DOC Check-Out Closure Request
CREATE OR REPLACE FUNCTION public.review_doc_checkout_closure(
  p_attendance_id uuid,
  p_decision text,
  p_approved_type text DEFAULT NULL,
  p_review_notes text DEFAULT NULL
)
RETURNS public.attendance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_decision text := lower(trim(coalesce(p_decision, '')));
  v_final_type text;
  v_clean_notes text := nullif(left(trim(coalesce(p_review_notes, '')), 500), '');
  v_rec public.attendance_records;
  v_emp public.employees;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only authorized State HQ Admins can review DOC closure requests.';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected.';
  END IF;

  SELECT *
  INTO v_rec
  FROM public.attendance_records
  WHERE id = p_attendance_id
  LIMIT 1;

  IF v_rec.id IS NULL THEN
    RAISE EXCEPTION 'Attendance record not found.';
  END IF;

  IF v_rec.checkin_at IS NULL THEN
    RAISE EXCEPTION 'Cannot approve DOC check-out without a verified Check-In.';
  END IF;

  IF v_rec.checkout_at IS NOT NULL THEN
    RAISE EXCEPTION 'Live Check-Out is already recorded on this record.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_rec.employee_id LIMIT 1;

  IF v_decision = 'approved' THEN
    v_final_type := lower(
      trim(
        coalesce(
          nullif(p_approved_type, ''),
          v_rec.doc_requested_attendance_type,
          v_rec.attendance_type,
          'full_day'
        )
      )
    );
    IF v_final_type NOT IN ('full_day', 'half_day') THEN
      v_final_type := 'full_day';
    END IF;

    UPDATE public.attendance_records
    SET
      doc_closure_status = 'approved',
      attendance_type = v_final_type,
      doc_reviewed_by = coalesce(nullif(v_admin_email, ''), 'state_hq_admin'),
      doc_reviewed_at = now(),
      doc_review_notes = v_clean_notes
    WHERE id = v_rec.id
    RETURNING * INTO v_rec;

    IF to_regprocedure('public.write_admin_audit_row(text,text,text,text,text,jsonb,jsonb,jsonb)') IS NOT NULL THEN
      PERFORM public.write_admin_audit_row(
        'doc_closure_approved',
        'attendance_records',
        v_rec.id::text,
        coalesce(v_emp.full_name, v_rec.employee_id::text) || ' (' || v_rec.attendance_date::text || ')',
        format(
          'Approved Request DOC closure (%s) for %s on %s',
          v_final_type,
          coalesce(v_emp.full_name, 'Staff'),
          v_rec.attendance_date::text
        ),
        jsonb_build_object('doc_closure_status', 'pending', 'checkout_at', v_rec.checkout_at),
        jsonb_build_object('doc_closure_status', 'approved', 'attendance_type', v_final_type),
        jsonb_build_object('reason', v_rec.doc_request_reason, 'review_notes', v_clean_notes)
      );
    END IF;
  ELSE
    UPDATE public.attendance_records
    SET
      doc_closure_status = 'rejected',
      doc_reviewed_by = coalesce(nullif(v_admin_email, ''), 'state_hq_admin'),
      doc_reviewed_at = now(),
      doc_review_notes = v_clean_notes
    WHERE id = v_rec.id
    RETURNING * INTO v_rec;

    IF to_regprocedure('public.write_admin_audit_row(text,text,text,text,text,jsonb,jsonb,jsonb)') IS NOT NULL THEN
      PERFORM public.write_admin_audit_row(
        'doc_closure_rejected',
        'attendance_records',
        v_rec.id::text,
        coalesce(v_emp.full_name, v_rec.employee_id::text) || ' (' || v_rec.attendance_date::text || ')',
        format(
          'Rejected Request DOC closure for %s on %s',
          coalesce(v_emp.full_name, 'Staff'),
          v_rec.attendance_date::text
        ),
        jsonb_build_object('doc_closure_status', 'pending'),
        jsonb_build_object('doc_closure_status', 'rejected'),
        jsonb_build_object('reason', v_rec.doc_request_reason, 'review_notes', v_clean_notes)
      );
    END IF;
  END IF;

  RETURN v_rec;
END;
$$;

REVOKE ALL ON FUNCTION public.review_doc_checkout_closure(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_doc_checkout_closure(uuid, text, text, text) TO authenticated;

-- 5. Align get_my_attendance_standing so only (Check-In + Check-Out) OR (DOC Approved) counts as worked/present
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
  v_working_days integer := 0;
  v_emp public.employees;
  v_desig_count integer := 0;
  v_all_count integer := 0;
  v_scope_mode text := 'designation';
  v_scope_label text := '';
  v_total_peers integer := 0;
  v_rank integer := 1;
  v_peer_avg_pct numeric := 0;
  v_top_peer_pct numeric := 0;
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
    RETURN jsonb_build_object(
      'available', false,
      'error', 'Authentication required.'
    );
  END IF;

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid
     OR (auth_user_id IS NULL AND lower(email) = v_email)
  ORDER BY (auth_user_id = v_uid) DESC, updated_at DESC
  LIMIT 1;

  IF NOT FOUND OR v_emp.approval_status <> 'approved' THEN
    RETURN jsonb_build_object(
      'available', false,
      'error', 'Approved staff profile required.'
    );
  END IF;

  IF p_month IS NOT NULL AND p_month ~ '^[0-9]{4}-[0-9]{2}$' THEN
    v_month_str := p_month;
  ELSE
    v_month_str := to_char(v_today, 'YYYY-MM');
  END IF;

  v_month_start := to_date(v_month_str || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + interval '1 month - 1 day')::date;

  SELECT
    COALESCE(working_days_mode, 'mon_sat'),
    COALESCE(checkin_cutoff_ist, '09:30')
  INTO v_working_mode, v_checkin_cutoff
  FROM public.app_config
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1;

  IF v_month_start <= v_today THEN
    v_effective_cap := LEAST(v_month_end, v_today);

    SELECT COUNT(*)::integer
    INTO v_working_days
    FROM generate_series(v_month_start, v_effective_cap, interval '1 day') AS gs(d)
    WHERE EXISTS (
        SELECT 1 FROM public.working_day_overrides o
        WHERE o.override_date = gs.d::date
      )
      OR (
        EXTRACT(DOW FROM gs.d::date)::integer <> 0
        AND NOT (v_working_mode = 'mon_fri' AND EXTRACT(DOW FROM gs.d::date)::integer = 6)
        AND NOT EXISTS (
          SELECT 1 FROM public.holidays h
          WHERE h.holiday_date = gs.d::date
        )
      );
  ELSE
    v_effective_cap := NULL;
    v_working_days := 0;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_desig_count
  FROM public.employees e
  WHERE e.approval_status = 'approved'
    AND e.designation = v_emp.designation;

  SELECT COUNT(*)::integer
  INTO v_all_count
  FROM public.employees e
  WHERE e.approval_status = 'approved';

  IF v_desig_count >= 3 THEN
    v_scope_mode := 'designation';
    v_scope_label := v_emp.designation;
  ELSE
    v_scope_mode := 'all_staff';
    v_scope_label := 'All Active Staff';
  END IF;

  WITH cohort AS (
    SELECT
      e.id AS employee_id,
      e.designation,
      COALESCE(s.district, 'Telangana') AS district,
      GREATEST(
        v_today - 730,
        LEAST(
          v_today,
          LEAST(
            (e.created_at AT TIME ZONE 'Asia/Kolkata')::date,
            COALESCE(
              (SELECT MIN(ar0.attendance_date)
               FROM public.attendance_records ar0
               WHERE ar0.employee_id = e.id
                 AND ar0.checkin_at IS NOT NULL
                 AND (ar0.checkout_at IS NOT NULL OR ar0.doc_closure_status = 'approved')),
              v_today
            )
          )
        )
      ) AS start_date
    FROM public.employees e
    LEFT JOIN public.schools s ON s.id = e.assigned_school_id
    WHERE e.approval_status = 'approved'
      AND (
        v_scope_mode = 'all_staff'
        OR e.designation = v_emp.designation
      )
  ),
  month_stats AS (
    SELECT
      c.employee_id,
      COUNT(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
      )::integer AS days_worked,
      COUNT(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
          AND ar.attendance_type = 'full_day'
      )::integer AS full_days,
      COUNT(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
          AND ar.attendance_type = 'half_day'
      )::integer AS half_days,
      COUNT(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
          AND (ar.checkin_at AT TIME ZONE 'Asia/Kolkata')::time <= v_checkin_cutoff::time
      )::integer AS on_time_days
    FROM cohort c
    LEFT JOIN public.attendance_records ar
      ON ar.employee_id = c.employee_id
      AND v_effective_cap IS NOT NULL
      AND ar.attendance_date BETWEEN v_month_start AND v_effective_cap
    GROUP BY c.employee_id
  ),
  streak_days AS (
    SELECT
      c.employee_id,
      gs.d::date AS cal_date,
      EXISTS (
        SELECT 1 FROM public.attendance_records ar
        WHERE ar.employee_id = c.employee_id
          AND ar.attendance_date = gs.d::date
          AND ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
      ) AS attended,
      EXISTS (
        SELECT 1 FROM public.working_day_overrides o
        WHERE o.override_date = gs.d::date
      ) AS is_override,
      (
        EXTRACT(DOW FROM gs.d::date)::integer = 0
        OR (v_working_mode = 'mon_fri' AND EXTRACT(DOW FROM gs.d::date)::integer = 6)
        OR EXISTS (
          SELECT 1 FROM public.holidays h
          WHERE h.holiday_date = gs.d::date
        )
      ) AS is_off_day
    FROM cohort c
    CROSS JOIN LATERAL generate_series(c.start_date, v_today, interval '1 day') AS gs(d)
  ),
  effective_seq_filtered AS (
    SELECT
      sd.employee_id,
      sd.cal_date,
      sd.attended,
      ROW_NUMBER() OVER (PARTITION BY sd.employee_id ORDER BY sd.cal_date) AS rn_all,
      ROW_NUMBER() OVER (PARTITION BY sd.employee_id, sd.attended ORDER BY sd.cal_date) AS rn_grp
    FROM streak_days sd
    WHERE sd.attended = true
       OR (
         sd.cal_date < v_today
         AND (sd.is_override OR NOT sd.is_off_day)
       )
  ),
  effective_seq AS (
    SELECT
      *,
      MAX(cal_date) OVER (PARTITION BY employee_id) AS last_effective_date
    FROM effective_seq_filtered
  ),
  streak_runs AS (
    SELECT
      employee_id,
      (rn_all - rn_grp) AS island_id,
      COUNT(*)::integer AS run_len,
      MIN(cal_date) AS run_start_date,
      MAX(cal_date) AS run_end_date,
      MAX(cal_date) = MAX(last_effective_date) AS is_latest_run
    FROM effective_seq
    WHERE attended = true
    GROUP BY employee_id, (rn_all - rn_grp)
  ),
  emp_streaks AS (
    SELECT
      c.employee_id,
      COALESCE(MAX(sr.run_len) FILTER (WHERE sr.is_latest_run), 0)::integer AS current_streak,
      COALESCE(MAX(sr.run_len), 0)::integer AS best_streak,
      MAX(sr.run_end_date) AS last_attended_date,
      MAX(sr.run_start_date) FILTER (WHERE sr.is_latest_run) AS current_run_start
    FROM cohort c
    LEFT JOIN streak_runs sr ON sr.employee_id = c.employee_id
    GROUP BY c.employee_id
  ),
  caller_bridged AS (
    SELECT COUNT(*)::integer AS bridged_cnt
    FROM streak_days sd
    JOIN emp_streaks es ON es.employee_id = sd.employee_id
    WHERE sd.employee_id = v_emp.id
      AND es.current_run_start IS NOT NULL
      AND sd.cal_date >= es.current_run_start
      AND sd.cal_date <= v_today
      AND NOT sd.attended
      AND NOT sd.is_override
      AND sd.is_off_day
  ),
  scored AS (
    SELECT
      c.employee_id,
      c.designation,
      c.district,
      ms.days_worked,
      ms.full_days,
      ms.half_days,
      ms.on_time_days,
      (ms.full_days * 2 + ms.half_days)::integer AS score_points,
      CASE
        WHEN v_working_days <= 0 THEN 0::numeric
        ELSE LEAST(
          100::numeric,
          ROUND((((ms.full_days + ms.half_days * 0.5) / v_working_days::numeric) * 100::numeric), 1)
        )
      END AS attendance_pct,
      es.current_streak,
      es.best_streak,
      es.last_attended_date
    FROM cohort c
    JOIN month_stats ms ON ms.employee_id = c.employee_id
    JOIN emp_streaks es ON es.employee_id = c.employee_id
  ),
  ranked AS (
    SELECT
      s.*,
      RANK() OVER (
        ORDER BY s.score_points DESC, s.current_streak DESC, s.full_days DESC, s.days_worked DESC
      )::integer AS computed_rank,
      ROW_NUMBER() OVER (
        ORDER BY s.score_points DESC, s.current_streak DESC, s.full_days DESC, s.days_worked DESC, s.employee_id
      )::integer AS row_ord,
      COUNT(*) OVER ()::integer AS cohort_total,
      ROUND(AVG(s.attendance_pct) OVER (), 1) AS avg_pct,
      MAX(s.attendance_pct) OVER () AS max_pct
    FROM scored s
  ),
  peer_json AS (
    SELECT
      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'rank', r.computed_rank,
            'is_self', (r.employee_id = v_emp.id),
            'peer_label', CASE
              WHEN r.employee_id = v_emp.id THEN format('You (#%s)', r.computed_rank)
              ELSE format('%s #%s', r.designation, r.row_ord)
            END,
            'district', r.district,
            'days_worked', r.days_worked,
            'full_days', r.full_days,
            'half_days', r.half_days,
            'on_time_days', r.on_time_days,
            'attendance_pct', r.attendance_pct,
            'score_points', r.score_points,
            'current_streak', r.current_streak,
            'best_streak', r.best_streak,
            'standout_tags', to_jsonb(ARRAY_REMOVE(ARRAY[
              CASE WHEN r.attendance_pct >= 95 THEN '95%+ Attendance' END,
              CASE WHEN r.days_worked > 0 AND r.half_days = 0 THEN 'All Full Days' END,
              CASE WHEN r.current_streak >= 7 THEN format('%sd Streak', r.current_streak) END,
              CASE WHEN r.days_worked > 0 AND r.on_time_days = r.days_worked THEN '100% On-Time Check-In' END
            ], NULL))
          )
          ORDER BY r.row_ord
        ),
        '[]'::jsonb
      ) AS breakdown_rows
    FROM (
      SELECT * FROM ranked ORDER BY row_ord LIMIT 25
    ) r
  )
  SELECT
    r.cohort_total,
    r.computed_rank,
    r.avg_pct,
    r.max_pct,
    r.days_worked,
    r.full_days,
    r.half_days,
    r.attendance_pct,
    r.score_points,
    r.current_streak,
    r.best_streak,
    r.last_attended_date,
    cb.bridged_cnt,
    pj.breakdown_rows
  INTO
    v_total_peers,
    v_rank,
    v_peer_avg_pct,
    v_top_peer_pct,
    v_my_days_worked,
    v_my_full_days,
    v_my_half_days,
    v_my_pct,
    v_my_points,
    v_current_streak,
    v_best_streak,
    v_last_attended,
    v_bridged_holidays,
    v_peer_breakdown
  FROM ranked r
  CROSS JOIN caller_bridged cb
  CROSS JOIN peer_json pj
  WHERE r.employee_id = v_emp.id;

  RETURN jsonb_build_object(
    'available', true,
    'month', v_month_str,
    'designation', v_emp.designation,
    'scope_mode', v_scope_mode,
    'scope_label', v_scope_label,
    'designation_peer_count', v_desig_count,
    'total_peers', COALESCE(v_total_peers, 1),
    'rank', COALESCE(v_rank, 1),
    'peer_avg_pct', COALESCE(v_peer_avg_pct, 0),
    'top_peer_pct', COALESCE(v_top_peer_pct, 0),
    'working_days_in_scope', v_working_days,
    'days_worked', COALESCE(v_my_days_worked, 0),
    'full_days', COALESCE(v_my_full_days, 0),
    'half_days', COALESCE(v_my_half_days, 0),
    'attendance_pct', COALESCE(v_my_pct, 0),
    'score_points', COALESCE(v_my_points, 0),
    'current_streak', COALESCE(v_current_streak, 0),
    'best_streak', COALESCE(v_best_streak, 0),
    'last_attended_date', v_last_attended,
    'bridged_holidays_count', COALESCE(v_bridged_holidays, 0),
    'peer_breakdown', COALESCE(v_peer_breakdown, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_attendance_standing(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_attendance_standing(text) TO authenticated;

-- 6. Align rollup_and_prune_telemetry so monthly summaries only credit completed/DOC-approved days
CREATE OR REPLACE FUNCTION public.rollup_and_prune_telemetry(
  p_retention_days integer DEFAULT NULL,
  p_target_month text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today_ist date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_retention_days integer;
  v_target_month text;
  v_cutoff_date date;
  v_daily_rows integer := 0;
  v_monthly_rows integer := 0;
  v_deleted_rows integer := 0;
  v_remaining_rows integer := 0;
  v_is_service boolean := (
    coalesce(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'service_role', 'supabase_admin')
  );
BEGIN
  IF NOT v_is_service AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only State HQ Admins or authorized backend service jobs may run telemetry rollup.';
  END IF;

  IF p_retention_days IS NOT NULL THEN
    v_retention_days := p_retention_days;
  ELSE
    SELECT telemetry_retention_days
    INTO v_retention_days
    FROM public.app_config
    ORDER BY updated_at DESC
    LIMIT 1;
  END IF;

  v_retention_days := GREATEST(7, LEAST(90, coalesce(v_retention_days, 30)));
  v_target_month := coalesce(
    nullif(trim(coalesce(p_target_month, '')), ''),
    to_char(v_today_ist, 'YYYY-MM')
  );

  IF v_target_month !~ '^[0-9]{4}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Invalid target month format: expected YYYY-MM.';
  END IF;

  v_cutoff_date := v_today_ist - v_retention_days;

  WITH aggregated_daily AS (
    SELECT
      coalesce(te.employee_id, e.id) AS resolved_emp_id,
      max(coalesce(nullif(te.email, ''), e.email)) AS resolved_email,
      te.event_date AS summary_date,
      count(*) FILTER (WHERE te.event_type = 'app_open')::integer AS app_opens,
      count(*) FILTER (WHERE te.event_type = 'app_close')::integer AS app_closes,
      count(*) FILTER (WHERE te.event_type = 'app_resume')::integer AS app_resumes,
      count(*) FILTER (WHERE te.event_type = 'app_background')::integer AS app_backgrounds,
      count(*) FILTER (WHERE te.event_type = 'camera_open')::integer AS camera_opens,
      count(*) FILTER (WHERE te.event_type = 'camera_cancel')::integer AS camera_cancels,
      count(*) FILTER (WHERE te.event_type = 'photo_capture')::integer AS photo_captures,
      count(*) FILTER (WHERE te.event_type = 'gps_acquire')::integer AS gps_acquisitions,
      count(*) FILTER (WHERE te.event_type = 'geofence_blocked')::integer AS geofence_blocks,
      count(*) FILTER (WHERE te.event_type = 'mock_gps_detected')::integer AS mock_gps_triggers,
      count(*) FILTER (WHERE te.event_type = 'security_override_attempt')::integer AS security_override_attempts,
      count(*) FILTER (WHERE te.event_type = 'checkin_submit')::integer AS checkin_submits,
      count(*) FILTER (WHERE te.event_type = 'checkout_submit')::integer AS checkout_submits,
      min(te.server_timestamp) AS first_event_at,
      max(te.server_timestamp) AS last_event_at
    FROM public.telemetry_events te
    LEFT JOIN public.employees e
      ON te.employee_id IS NULL AND lower(e.email) = lower(te.email)
    WHERE coalesce(te.employee_id, e.id) IS NOT NULL
    GROUP BY coalesce(te.employee_id, e.id), te.event_date
  )
  INSERT INTO public.daily_telemetry_summaries (
    employee_id, email, summary_date,
    app_opens, app_closes, app_resumes, app_backgrounds,
    camera_opens, camera_cancels, photo_captures, gps_acquisitions,
    geofence_blocks, mock_gps_triggers, security_override_attempts,
    checkin_submits, checkout_submits, first_event_at, last_event_at, updated_at
  )
  SELECT
    resolved_emp_id, resolved_email, summary_date,
    app_opens, app_closes, app_resumes, app_backgrounds,
    camera_opens, camera_cancels, photo_captures, gps_acquisitions,
    geofence_blocks, mock_gps_triggers, security_override_attempts,
    checkin_submits, checkout_submits, first_event_at, last_event_at, now()
  FROM aggregated_daily
  ON CONFLICT (employee_id, summary_date) DO UPDATE SET
    email = EXCLUDED.email,
    app_opens = GREATEST(public.daily_telemetry_summaries.app_opens, EXCLUDED.app_opens),
    app_closes = GREATEST(public.daily_telemetry_summaries.app_closes, EXCLUDED.app_closes),
    app_resumes = GREATEST(public.daily_telemetry_summaries.app_resumes, EXCLUDED.app_resumes),
    app_backgrounds = GREATEST(public.daily_telemetry_summaries.app_backgrounds, EXCLUDED.app_backgrounds),
    camera_opens = GREATEST(public.daily_telemetry_summaries.camera_opens, EXCLUDED.camera_opens),
    camera_cancels = GREATEST(public.daily_telemetry_summaries.camera_cancels, EXCLUDED.camera_cancels),
    photo_captures = GREATEST(public.daily_telemetry_summaries.photo_captures, EXCLUDED.photo_captures),
    gps_acquisitions = GREATEST(public.daily_telemetry_summaries.gps_acquisitions, EXCLUDED.gps_acquisitions),
    geofence_blocks = GREATEST(public.daily_telemetry_summaries.geofence_blocks, EXCLUDED.geofence_blocks),
    mock_gps_triggers = GREATEST(public.daily_telemetry_summaries.mock_gps_triggers, EXCLUDED.mock_gps_triggers),
    security_override_attempts = GREATEST(public.daily_telemetry_summaries.security_override_attempts, EXCLUDED.security_override_attempts),
    checkin_submits = GREATEST(public.daily_telemetry_summaries.checkin_submits, EXCLUDED.checkin_submits),
    checkout_submits = GREATEST(public.daily_telemetry_summaries.checkout_submits, EXCLUDED.checkout_submits),
    first_event_at = LEAST(
      coalesce(public.daily_telemetry_summaries.first_event_at, EXCLUDED.first_event_at),
      coalesce(EXCLUDED.first_event_at, public.daily_telemetry_summaries.first_event_at)
    ),
    last_event_at = GREATEST(
      coalesce(public.daily_telemetry_summaries.last_event_at, EXCLUDED.last_event_at),
      coalesce(EXCLUDED.last_event_at, public.daily_telemetry_summaries.last_event_at)
    ),
    updated_at = now();

  GET DIAGNOSTICS v_daily_rows = ROW_COUNT;

  WITH target_months AS (
    SELECT DISTINCT to_char(summary_date, 'YYYY-MM') AS m
    FROM public.daily_telemetry_summaries
    UNION
    SELECT v_target_month AS m
  ),
  att_agg AS (
    SELECT
      ar.employee_id,
      to_char(ar.attendance_date, 'YYYY-MM') AS m,
      count(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
      )::integer AS days_worked,
      count(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
          AND ar.attendance_type = 'full_day'
      )::integer AS full_days,
      count(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
          AND ar.attendance_type = 'half_day'
      )::integer AS half_days,
      count(*) FILTER (WHERE ar.checkin_geofence_status = 'outside_exception' OR ar.checkout_geofence_status = 'outside_exception')::integer AS geofence_exceptions,
      count(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved'))::integer AS completed_shifts
    FROM public.attendance_records ar
    JOIN target_months tm ON tm.m = to_char(ar.attendance_date, 'YYYY-MM')
    GROUP BY ar.employee_id, to_char(ar.attendance_date, 'YYYY-MM')
  ),
  tel_agg AS (
    SELECT
      ds.employee_id,
      to_char(ds.summary_date, 'YYYY-MM') AS m,
      coalesce(sum(ds.app_opens), 0)::integer AS app_opens,
      coalesce(sum(ds.app_closes + ds.app_backgrounds), 0)::integer AS app_closes,
      coalesce(sum(ds.camera_opens), 0)::integer AS camera_opens,
      coalesce(sum(ds.camera_cancels), 0)::integer AS camera_cancels,
      coalesce(sum(ds.gps_acquisitions), 0)::integer AS gps_acquisitions,
      coalesce(sum(ds.geofence_blocks), 0)::integer AS geofence_blocks,
      coalesce(sum(ds.mock_gps_triggers + ds.security_override_attempts), 0)::integer AS mock_gps_triggers
    FROM public.daily_telemetry_summaries ds
    JOIN target_months tm ON tm.m = to_char(ds.summary_date, 'YYYY-MM')
    GROUP BY ds.employee_id, to_char(ds.summary_date, 'YYYY-MM')
  )
  INSERT INTO public.monthly_employee_summaries (
    employee_id, email, summary_month,
    days_worked, full_days, half_days, geofence_exceptions, geofence_blocks,
    app_opens, app_closes, camera_opens, camera_cancels,
    gps_acquisitions, mock_gps_triggers, completed_shifts, last_refreshed_at
  )
  SELECT
    e.id,
    e.email,
    tm.m,
    coalesce(a.days_worked, 0),
    coalesce(a.full_days, 0),
    coalesce(a.half_days, 0),
    coalesce(a.geofence_exceptions, 0),
    coalesce(t.geofence_blocks, 0),
    coalesce(t.app_opens, 0),
    coalesce(t.app_closes, 0),
    coalesce(t.camera_opens, 0),
    coalesce(t.camera_cancels, 0),
    coalesce(t.gps_acquisitions, 0),
    coalesce(t.mock_gps_triggers, 0),
    coalesce(a.completed_shifts, 0),
    now()
  FROM public.employees e
  CROSS JOIN target_months tm
  LEFT JOIN att_agg a ON a.employee_id = e.id AND a.m = tm.m
  LEFT JOIN tel_agg t ON t.employee_id = e.id AND t.m = tm.m
  WHERE e.approval_status = 'approved'
    AND (tm.m = v_target_month OR a.employee_id IS NOT NULL OR t.employee_id IS NOT NULL)
  ON CONFLICT (employee_id, summary_month) DO UPDATE SET
    email = EXCLUDED.email,
    days_worked = EXCLUDED.days_worked,
    full_days = EXCLUDED.full_days,
    half_days = EXCLUDED.half_days,
    geofence_exceptions = EXCLUDED.geofence_exceptions,
    geofence_blocks = EXCLUDED.geofence_blocks,
    app_opens = EXCLUDED.app_opens,
    app_closes = EXCLUDED.app_closes,
    camera_opens = EXCLUDED.camera_opens,
    camera_cancels = EXCLUDED.camera_cancels,
    gps_acquisitions = EXCLUDED.gps_acquisitions,
    mock_gps_triggers = EXCLUDED.mock_gps_triggers,
    completed_shifts = EXCLUDED.completed_shifts,
    last_refreshed_at = now();

  GET DIAGNOSTICS v_monthly_rows = ROW_COUNT;

  DELETE FROM public.telemetry_events
  WHERE event_date < v_cutoff_date;

  GET DIAGNOSTICS v_deleted_rows = ROW_COUNT;

  SELECT count(*)::integer INTO v_remaining_rows FROM public.telemetry_events;

  RETURN jsonb_build_object(
    'success', true,
    'retention_days', v_retention_days,
    'cutoff_date', v_cutoff_date,
    'target_month', v_target_month,
    'daily_rows_upserted', v_daily_rows,
    'monthly_rows_upserted', v_monthly_rows,
    'deleted_telemetry_rows', v_deleted_rows,
    'remaining_telemetry_rows', v_remaining_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rollup_and_prune_telemetry(integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rollup_and_prune_telemetry(integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rollup_and_prune_telemetry(integer, text) TO service_role;

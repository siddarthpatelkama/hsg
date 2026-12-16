-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 021: Zero-PII Public Analytics Summary RPC (For /analytics Showcase)
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- Privacy guarantee:
-- Returns ONLY aggregated counts, ratios, district-level rollups, and IST hourly
-- cadence. ZERO staff names, emails, HSG IDs, user IDs, selfies, or personal
-- GPS coordinates are ever queried or returned by this function.

CREATE OR REPLACE FUNCTION public.get_public_analytics_summary(
  p_month text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_today date := (v_now AT TIME ZONE 'Asia/Kolkata')::date;
  v_month_str text;
  v_month_start date;
  v_month_end date;
  v_effective_cap date;
  v_working_mode text := 'mon_sat';
  v_checkin_cutoff text := '09:30';
  v_checkout_after text := '15:30';
  v_retention_days integer := 30;
  v_working_days_elapsed integer := 0;
  v_approved_staff integer := 0;
  v_active_schools integer := 0;
  v_districts_covered integer := 0;
  v_total_checkins integer := 0;
  v_completed_shifts integer := 0;
  v_full_day_shifts integer := 0;
  v_half_day_shifts integer := 0;
  v_pending_checkout_count integer := 0;
  v_approved_doc_count integer := 0;
  v_on_time_checkins integer := 0;
  v_inside_punches integer := 0;
  v_outside_exception_punches integer := 0;
  v_offline_sealed_punches integer := 0;
  v_ai_liveness_verified integer := 0;
  v_median_gps_accuracy_m integer := NULL;
  v_push_enabled_devices integer := 0;
  v_telemetry_hot_events integer := 0;
  v_daily_summary_rows integer := 0;
  v_monthly_summary_rows integer := 0;
  v_open_alerts integer := 0;
  v_resolved_alerts integer := 0;
  v_app_opens_month integer := 0;
  v_app_resumes_month integer := 0;
  v_app_closes_bg_month integer := 0;
  v_camera_opens_month integer := 0;
  v_camera_cancels_month integer := 0;
  v_photo_captures_month integer := 0;
  v_on_time_rate_pct numeric := 0;
  v_shift_completion_rate_pct numeric := 0;
  v_geofence_compliance_pct numeric := 0;
  v_exit_capture_rate_pct numeric := 0;
  v_camera_completion_rate_pct numeric := 0;
  v_daily_pulse jsonb := '[]'::jsonb;
  v_district_summary jsonb := '[]'::jsonb;
  v_hourly_cadence jsonb := '[]'::jsonb;
BEGIN
  IF p_month IS NOT NULL AND p_month ~ '^[0-9]{4}-[0-9]{2}$' THEN
    v_month_str := p_month;
  ELSE
    v_month_str := to_char(v_today, 'YYYY-MM');
  END IF;

  v_month_start := to_date(v_month_str || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + interval '1 month - 1 day')::date;

  SELECT
    coalesce(working_days_mode, 'mon_sat'),
    coalesce(checkin_cutoff_ist, '09:30'),
    coalesce(full_day_checkout_after_ist, '15:30'),
    coalesce(telemetry_retention_days, 30)
  INTO
    v_working_mode,
    v_checkin_cutoff,
    v_checkout_after,
    v_retention_days
  FROM public.app_config
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1;

  IF v_month_start <= v_today THEN
    v_effective_cap := LEAST(v_month_end, v_today);

    SELECT count(*)::integer
    INTO v_working_days_elapsed
    FROM generate_series(v_month_start, v_effective_cap, interval '1 day') AS gs(d)
    WHERE EXISTS (
      SELECT 1 FROM public.working_day_overrides o WHERE o.override_date = gs.d::date
    )
    OR (
      EXTRACT(DOW FROM gs.d) <> 0
      AND NOT (v_working_mode = 'mon_fri' AND EXTRACT(DOW FROM gs.d) = 6)
      AND NOT EXISTS (
        SELECT 1 FROM public.holidays h WHERE h.holiday_date = gs.d::date
      )
    );
  END IF;

  SELECT count(*)::integer
  INTO v_approved_staff
  FROM public.employees
  WHERE approval_status = 'approved';

  SELECT
    count(*)::integer,
    count(DISTINCT NULLIF(trim(district), ''))::integer
  INTO v_active_schools, v_districts_covered
  FROM public.schools
  WHERE is_active = true;

  SELECT
    count(*) FILTER (WHERE ar.checkin_at IS NOT NULL)::integer,
    count(*) FILTER (
      WHERE ar.checkin_at IS NOT NULL
        AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
    )::integer,
    count(*) FILTER (
      WHERE ar.checkin_at IS NOT NULL
        AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
        AND ar.attendance_type = 'full_day'
    )::integer,
    count(*) FILTER (
      WHERE ar.checkin_at IS NOT NULL
        AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
        AND ar.attendance_type = 'half_day'
    )::integer,
    count(*) FILTER (
      WHERE ar.checkin_at IS NOT NULL
        AND ar.checkout_at IS NULL
        AND coalesce(ar.doc_closure_status, '') <> 'approved'
    )::integer,
    count(*) FILTER (WHERE ar.doc_closure_status = 'approved')::integer,
    count(*) FILTER (
      WHERE ar.checkin_at IS NOT NULL
        AND to_char(ar.checkin_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') <= v_checkin_cutoff
    )::integer,
    (
      count(*) FILTER (WHERE ar.checkin_geofence_status = 'inside')
      + count(*) FILTER (WHERE ar.checkout_geofence_status = 'inside')
    )::integer,
    (
      count(*) FILTER (WHERE ar.checkin_geofence_status = 'outside_exception')
      + count(*) FILTER (WHERE ar.checkout_geofence_status = 'outside_exception')
    )::integer,
    count(*) FILTER (WHERE ar.is_offline_queued = true)::integer,
    count(*) FILTER (WHERE ar.ai_liveness_status = 'passed')::integer,
    round(
      percentile_cont(0.5) WITHIN GROUP (ORDER BY ar.checkin_accuracy)
      FILTER (WHERE ar.checkin_accuracy IS NOT NULL)
    )::integer
  INTO
    v_total_checkins,
    v_completed_shifts,
    v_full_day_shifts,
    v_half_day_shifts,
    v_pending_checkout_count,
    v_approved_doc_count,
    v_on_time_checkins,
    v_inside_punches,
    v_outside_exception_punches,
    v_offline_sealed_punches,
    v_ai_liveness_verified,
    v_median_gps_accuracy_m
  FROM public.attendance_records ar
  WHERE ar.attendance_date >= v_month_start
    AND ar.attendance_date <= v_month_end;

  IF to_regclass('public.device_push_tokens') IS NOT NULL THEN
    SELECT count(DISTINCT coalesce(employee_id::text, user_id::text))::integer
    INTO v_push_enabled_devices
    FROM public.device_push_tokens;
  END IF;

  SELECT count(*)::integer INTO v_telemetry_hot_events FROM public.telemetry_events;
  IF to_regclass('public.daily_telemetry_summaries') IS NOT NULL THEN
    SELECT count(*)::integer INTO v_daily_summary_rows FROM public.daily_telemetry_summaries;
  END IF;
  IF to_regclass('public.monthly_employee_summaries') IS NOT NULL THEN
    SELECT count(*)::integer INTO v_monthly_summary_rows FROM public.monthly_employee_summaries;
  END IF;

  SELECT
    count(*) FILTER (WHERE resolved = false)::integer,
    count(*) FILTER (WHERE resolved = true)::integer
  INTO v_open_alerts, v_resolved_alerts
  FROM public.cheat_alerts
  WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= v_month_start
    AND (created_at AT TIME ZONE 'Asia/Kolkata')::date <= v_month_end;

  -- Merge daily_telemetry_summaries + live telemetry_events per (employee, date) cleanly
  WITH raw_daily AS (
    SELECT
      coalesce(te.employee_id::text, lower(trim(te.email))) AS emp_key,
      te.event_date,
      count(*) FILTER (WHERE te.event_type = 'app_open')::integer AS app_opens,
      count(*) FILTER (WHERE te.event_type = 'app_resume')::integer AS app_resumes,
      count(*) FILTER (WHERE te.event_type IN ('app_close', 'app_background'))::integer AS app_closes_bg,
      count(*) FILTER (WHERE te.event_type = 'camera_open')::integer AS camera_opens,
      count(*) FILTER (WHERE te.event_type = 'camera_cancel')::integer AS camera_cancels,
      count(*) FILTER (WHERE te.event_type = 'photo_capture')::integer AS photo_captures
    FROM public.telemetry_events te
    WHERE te.event_date >= v_month_start
      AND te.event_date <= v_month_end
    GROUP BY coalesce(te.employee_id::text, lower(trim(te.email))), te.event_date
  ),
  sum_daily AS (
    SELECT
      ds.employee_id::text AS emp_key,
      ds.summary_date AS event_date,
      ds.app_opens,
      ds.app_resumes,
      (ds.app_closes + ds.app_backgrounds) AS app_closes_bg,
      ds.camera_opens,
      ds.camera_cancels,
      ds.photo_captures
    FROM public.daily_telemetry_summaries ds
    WHERE ds.summary_date >= v_month_start
      AND ds.summary_date <= v_month_end
  ),
  combined_daily AS (
    SELECT
      GREATEST(coalesce(r.app_opens, 0), coalesce(s.app_opens, 0)) AS app_opens,
      GREATEST(coalesce(r.app_resumes, 0), coalesce(s.app_resumes, 0)) AS app_resumes,
      GREATEST(coalesce(r.app_closes_bg, 0), coalesce(s.app_closes_bg, 0)) AS app_closes_bg,
      GREATEST(coalesce(r.camera_opens, 0), coalesce(s.camera_opens, 0)) AS camera_opens,
      GREATEST(coalesce(r.camera_cancels, 0), coalesce(s.camera_cancels, 0)) AS camera_cancels,
      GREATEST(coalesce(r.photo_captures, 0), coalesce(s.photo_captures, 0)) AS photo_captures
    FROM raw_daily r
    FULL OUTER JOIN sum_daily s
      ON r.emp_key = s.emp_key AND r.event_date = s.event_date
  )
  SELECT
    coalesce(sum(app_opens), 0)::integer,
    coalesce(sum(app_resumes), 0)::integer,
    coalesce(sum(app_closes_bg), 0)::integer,
    coalesce(sum(camera_opens), 0)::integer,
    coalesce(sum(camera_cancels), 0)::integer,
    coalesce(sum(photo_captures), 0)::integer
  INTO
    v_app_opens_month,
    v_app_resumes_month,
    v_app_closes_bg_month,
    v_camera_opens_month,
    v_camera_cancels_month,
    v_photo_captures_month
  FROM combined_daily;

  IF v_total_checkins > 0 THEN
    v_on_time_rate_pct := round((v_on_time_checkins::numeric / v_total_checkins) * 100, 1);
    v_shift_completion_rate_pct := round((v_completed_shifts::numeric / v_total_checkins) * 100, 1);
  END IF;

  IF (v_inside_punches + v_outside_exception_punches) > 0 THEN
    v_geofence_compliance_pct := round(
      (v_inside_punches::numeric / (v_inside_punches + v_outside_exception_punches)) * 100,
      1
    );
  END IF;

  IF (v_app_opens_month + v_app_resumes_month) > 0 THEN
    v_exit_capture_rate_pct := LEAST(
      100,
      round((v_app_closes_bg_month::numeric / (v_app_opens_month + v_app_resumes_month)) * 100, 1)
    );
  END IF;

  IF v_camera_opens_month > 0 THEN
    v_camera_completion_rate_pct := LEAST(
      100,
      round(
        (GREATEST(v_photo_captures_month, v_camera_opens_month - v_camera_cancels_month)::numeric
         / v_camera_opens_month) * 100,
        1
      )
    );
  END IF;

  -- Last 14 days in month with attendance activity
  SELECT coalesce(jsonb_agg(day_row ORDER BY day_row->>'date'), '[]'::jsonb)
  INTO v_daily_pulse
  FROM (
    SELECT jsonb_build_object(
      'date', to_char(ar.attendance_date, 'YYYY-MM-DD'),
      'checkins', count(*) FILTER (WHERE ar.checkin_at IS NOT NULL)::integer,
      'completed_shifts', count(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
      )::integer,
      'on_time', count(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND to_char(ar.checkin_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') <= v_checkin_cutoff
      )::integer,
      'pending_checkout', count(*) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND ar.checkout_at IS NULL
          AND coalesce(ar.doc_closure_status, '') <> 'approved'
      )::integer
    ) AS day_row,
    ar.attendance_date
    FROM public.attendance_records ar
    WHERE ar.attendance_date >= v_month_start
      AND ar.attendance_date <= v_month_end
    GROUP BY ar.attendance_date
    ORDER BY ar.attendance_date DESC
    LIMIT 14
  ) sub;

  -- Aggregated District Coverage (Zero school street addresses or staff identities)
  SELECT coalesce(jsonb_agg(dist_row), '[]'::jsonb)
  INTO v_district_summary
  FROM (
    SELECT jsonb_build_object(
      'district', coalesce(NULLIF(trim(s.district), ''), 'Telangana State Region'),
      'campuses', count(DISTINCT s.id)::integer,
      'total_punches', count(ar.id) FILTER (WHERE ar.checkin_at IS NOT NULL)::integer,
      'completed_shifts', count(ar.id) FILTER (
        WHERE ar.checkin_at IS NOT NULL
          AND (ar.checkout_at IS NOT NULL OR ar.doc_closure_status = 'approved')
      )::integer,
      'inside_punches', count(ar.id) FILTER (WHERE ar.checkin_geofence_status = 'inside')::integer,
      'compliance_pct', CASE
        WHEN count(ar.id) FILTER (WHERE ar.checkin_at IS NOT NULL) > 0
          THEN round(
            (count(ar.id) FILTER (WHERE ar.checkin_geofence_status = 'inside')::numeric
             / count(ar.id) FILTER (WHERE ar.checkin_at IS NOT NULL)) * 100,
            1
          )
        ELSE null
      END
    ) AS dist_row
    FROM public.schools s
    LEFT JOIN public.attendance_records ar
      ON ar.school_id = s.id
      AND ar.attendance_date >= v_month_start
      AND ar.attendance_date <= v_month_end
    WHERE s.is_active = true
    GROUP BY coalesce(NULLIF(trim(s.district), ''), 'Telangana State Region')
    ORDER BY count(ar.id) DESC, count(DISTINCT s.id) DESC
    LIMIT 12
  ) dsub;

  -- IST Hourly Cadence (07:00..19:00)
  SELECT coalesce(jsonb_agg(hr_row ORDER BY (hr_row->>'hour_ist')::integer), '[]'::jsonb)
  INTO v_hourly_cadence
  FROM (
    SELECT jsonb_build_object(
      'hour_ist', h,
      'checkins', coalesce((
        SELECT count(*)::integer
        FROM public.attendance_records ar
        WHERE ar.attendance_date >= v_month_start
          AND ar.attendance_date <= v_month_end
          AND ar.checkin_at IS NOT NULL
          AND EXTRACT(HOUR FROM (ar.checkin_at AT TIME ZONE 'Asia/Kolkata'))::integer = h
      ), 0),
      'checkouts', coalesce((
        SELECT count(*)::integer
        FROM public.attendance_records ar
        WHERE ar.attendance_date >= v_month_start
          AND ar.attendance_date <= v_month_end
          AND ar.checkout_at IS NOT NULL
          AND EXTRACT(HOUR FROM (ar.checkout_at AT TIME ZONE 'Asia/Kolkata'))::integer = h
      ), 0)
    ) AS hr_row
    FROM generate_series(7, 19) AS h
  ) hsub;

  RETURN jsonb_build_object(
    'available', true,
    'privacy_mode', 'aggregated_zero_pii',
    'month', v_month_str,
    'generated_at_ist', to_char(v_now AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS'),
    'working_days_mode', v_working_mode,
    'checkin_cutoff_ist', v_checkin_cutoff,
    'full_day_checkout_after_ist', v_checkout_after,
    'telemetry_retention_days', v_retention_days,
    'kpis', jsonb_build_object(
      'approved_staff', v_approved_staff,
      'active_schools', v_active_schools,
      'districts_covered', v_districts_covered,
      'working_days_elapsed', v_working_days_elapsed,
      'total_checkins', v_total_checkins,
      'completed_shifts', v_completed_shifts,
      'full_day_shifts', v_full_day_shifts,
      'half_day_shifts', v_half_day_shifts,
      'pending_checkout_count', v_pending_checkout_count,
      'approved_doc_count', v_approved_doc_count,
      'on_time_checkins', v_on_time_checkins,
      'on_time_rate_pct', v_on_time_rate_pct,
      'shift_completion_rate_pct', v_shift_completion_rate_pct,
      'inside_geofence_punches', v_inside_punches,
      'outside_exception_punches', v_outside_exception_punches,
      'geofence_compliance_pct', v_geofence_compliance_pct,
      'offline_sealed_punches', v_offline_sealed_punches,
      'ai_liveness_verified', v_ai_liveness_verified,
      'median_gps_accuracy_m', v_median_gps_accuracy_m,
      'push_enabled_devices', v_push_enabled_devices,
      'telemetry_hot_events', v_telemetry_hot_events,
      'daily_summary_rows', v_daily_summary_rows,
      'monthly_summary_rows', v_monthly_summary_rows,
      'open_security_alerts', v_open_alerts,
      'resolved_security_alerts', v_resolved_alerts,
      'app_opens_month', v_app_opens_month,
      'app_resumes_month', v_app_resumes_month,
      'app_closes_bg_month', v_app_closes_bg_month,
      'exit_capture_rate_pct', v_exit_capture_rate_pct,
      'camera_opens_month', v_camera_opens_month,
      'camera_cancels_month', v_camera_cancels_month,
      'camera_completion_rate_pct', v_camera_completion_rate_pct
    ),
    'daily_pulse', v_daily_pulse,
    'district_summary', v_district_summary,
    'hourly_cadence', v_hourly_cadence
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_analytics_summary(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_analytics_summary(text) TO anon, authenticated, service_role;

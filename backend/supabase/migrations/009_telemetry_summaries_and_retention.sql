-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 009: Telemetry Daily & Monthly Summary Rollups + Safe 15/30-Day Pruning
-- Safe & idempotent: run once in Supabase SQL Editor.
-- Note: cheat_alerts and attendance_records are NEVER deleted by telemetry pruning.
-- ============================================================================

-- 1. Configurable retention window on app_config (15 or 30 days)
ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS telemetry_retention_days integer NOT NULL DEFAULT 30;

ALTER TABLE public.app_config
  DROP CONSTRAINT IF EXISTS app_config_telemetry_retention_days_check;

ALTER TABLE public.app_config
  ADD CONSTRAINT app_config_telemetry_retention_days_check
  CHECK (telemetry_retention_days IN (15, 30));

UPDATE public.app_config
SET telemetry_retention_days = 30
WHERE telemetry_retention_days IS NULL;

-- 2. Compact Daily Telemetry Summaries per employee per IST date
CREATE TABLE IF NOT EXISTS public.daily_telemetry_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '',
  summary_date date NOT NULL,
  app_opens integer NOT NULL DEFAULT 0,
  app_closes integer NOT NULL DEFAULT 0,
  app_resumes integer NOT NULL DEFAULT 0,
  app_backgrounds integer NOT NULL DEFAULT 0,
  camera_opens integer NOT NULL DEFAULT 0,
  camera_cancels integer NOT NULL DEFAULT 0,
  photo_captures integer NOT NULL DEFAULT 0,
  gps_acquisitions integer NOT NULL DEFAULT 0,
  geofence_blocks integer NOT NULL DEFAULT 0,
  mock_gps_triggers integer NOT NULL DEFAULT 0,
  security_override_attempts integer NOT NULL DEFAULT 0,
  checkin_submits integer NOT NULL DEFAULT 0,
  checkout_submits integer NOT NULL DEFAULT 0,
  first_event_at timestamptz,
  last_event_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, summary_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_telemetry_summaries_date_emp
  ON public.daily_telemetry_summaries (summary_date DESC, employee_id);

-- 3. Monthly Employee Summaries table (refreshed daily / on demand for Monthly Reports)
CREATE TABLE IF NOT EXISTS public.monthly_employee_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '',
  summary_month text NOT NULL CHECK (summary_month ~ '^[0-9]{4}-[0-9]{2}$'),
  days_worked integer NOT NULL DEFAULT 0,
  full_days integer NOT NULL DEFAULT 0,
  half_days integer NOT NULL DEFAULT 0,
  geofence_exceptions integer NOT NULL DEFAULT 0,
  geofence_blocks integer NOT NULL DEFAULT 0,
  app_opens integer NOT NULL DEFAULT 0,
  app_closes integer NOT NULL DEFAULT 0,
  camera_opens integer NOT NULL DEFAULT 0,
  camera_cancels integer NOT NULL DEFAULT 0,
  gps_acquisitions integer NOT NULL DEFAULT 0,
  mock_gps_triggers integer NOT NULL DEFAULT 0,
  completed_shifts integer NOT NULL DEFAULT 0,
  last_refreshed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, summary_month)
);

CREATE INDEX IF NOT EXISTS idx_monthly_employee_summaries_month_emp
  ON public.monthly_employee_summaries (summary_month DESC, employee_id);

-- 4. Grants & Row Level Security (read-only for staff/admin; writes go via RPC/service_role)
REVOKE ALL ON TABLE public.daily_telemetry_summaries FROM PUBLIC;
REVOKE ALL ON TABLE public.monthly_employee_summaries FROM PUBLIC;
GRANT SELECT ON TABLE public.daily_telemetry_summaries TO authenticated;
GRANT SELECT ON TABLE public.monthly_employee_summaries TO authenticated;
GRANT ALL ON TABLE public.daily_telemetry_summaries TO service_role;
GRANT ALL ON TABLE public.monthly_employee_summaries TO service_role;

ALTER TABLE public.daily_telemetry_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_employee_summaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS daily_telemetry_summaries_select_self_or_admin ON public.daily_telemetry_summaries;
CREATE POLICY daily_telemetry_summaries_select_self_or_admin
  ON public.daily_telemetry_summaries FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS monthly_employee_summaries_select_self_or_admin ON public.monthly_employee_summaries;
CREATE POLICY monthly_employee_summaries_select_self_or_admin
  ON public.monthly_employee_summaries FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid()
    )
  );

-- 5. Summarize daily telemetry + refresh current-month table + prune expired raw telemetry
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

  -- Step A: Recompute compact daily rollups for all (employee_id, event_date) present in telemetry_events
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

  -- Step B: Refresh the monthly summary table for all months represented in daily summaries or attendance,
  -- prioritizing target month + any historical months touched before raw telemetry deletion.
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
      count(*) FILTER (WHERE ar.checkin_at IS NOT NULL)::integer AS days_worked,
      count(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND ar.attendance_type = 'full_day')::integer AS full_days,
      count(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND ar.attendance_type = 'half_day')::integer AS half_days,
      count(*) FILTER (WHERE ar.checkin_geofence_status = 'outside_exception' OR ar.checkout_geofence_status = 'outside_exception')::integer AS geofence_exceptions,
      count(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND ar.checkout_at IS NOT NULL)::integer AS completed_shifts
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

  -- Step C: Delete ONLY raw telemetry_events older than retention window (never touch cheat_alerts or attendance_records)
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

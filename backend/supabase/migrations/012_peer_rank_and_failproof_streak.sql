-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 012: Anonymized Peer Rank & Fail-Proof Retroactive-Holiday Streak
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- Privacy-preserving RPC for employees:
-- Returns caller's own monthly progress, fail-proof attendance streak
-- (which dynamically heals when Admins add holidays retroactively),
-- and anonymized peer rank (#X of N in designation, falling back to All
-- Active Staff when fewer than 3 approved peers share that designation).
-- Zero colleague names, emails, or individual records are ever returned.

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

  SELECT COALESCE(working_days_mode, 'mon_sat')
  INTO v_working_mode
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

  -- Determine comparison cohort size: peer designation if >= 3, else All Active Staff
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

  -- Compute anonymized standings across cohort with live retroactive-holiday-proof streaks
  WITH cohort AS (
    SELECT
      e.id AS employee_id,
      e.created_at,
      GREATEST(
        v_today - 730,
        LEAST(
          v_today,
          LEAST(
            (e.created_at AT TIME ZONE 'Asia/Kolkata')::date,
            COALESCE(
              (SELECT MIN(ar0.attendance_date)
               FROM public.attendance_records ar0
               WHERE ar0.employee_id = e.id AND ar0.checkin_at IS NOT NULL),
              v_today
            )
          )
        )
      ) AS start_date
    FROM public.employees e
    WHERE e.approval_status = 'approved'
      AND (
        v_scope_mode = 'all_staff'
        OR e.designation = v_emp.designation
      )
  ),
  month_stats AS (
    SELECT
      c.employee_id,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL)::integer AS days_worked,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND ar.attendance_type = 'full_day')::integer AS full_days,
      COUNT(*) FILTER (WHERE ar.checkin_at IS NOT NULL AND ar.attendance_type = 'half_day')::integer AS half_days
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
    -- Keep attended days (even on off-days) and missed working days; skip holidays/Sundays & unanswered today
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
      MAX(cal_date) = MAX(last_effective_date) AS is_latest_run
    FROM effective_seq
    WHERE attended = true
    GROUP BY employee_id, (rn_all - rn_grp)
  ),
  emp_streaks AS (
    SELECT
      c.employee_id,
      COALESCE(MAX(sr.run_len) FILTER (WHERE sr.is_latest_run), 0)::integer AS current_streak,
      COALESCE(MAX(sr.run_len), 0)::integer AS best_streak
    FROM cohort c
    LEFT JOIN streak_runs sr ON sr.employee_id = c.employee_id
    GROUP BY c.employee_id
  ),
  scored AS (
    SELECT
      c.employee_id,
      ms.days_worked,
      ms.full_days,
      ms.half_days,
      (ms.full_days * 2 + ms.half_days)::integer AS score_points,
      CASE
        WHEN v_working_days <= 0 THEN 0::numeric
        ELSE LEAST(
          100::numeric,
          ROUND((((ms.full_days + ms.half_days * 0.5) / v_working_days::numeric) * 100::numeric), 1)
        )
      END AS attendance_pct,
      es.current_streak,
      es.best_streak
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
      COUNT(*) OVER ()::integer AS cohort_total,
      ROUND(AVG(s.attendance_pct) OVER (), 1) AS avg_pct,
      MAX(s.attendance_pct) OVER () AS max_pct
    FROM scored s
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
    r.best_streak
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
    v_best_streak
  FROM ranked r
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
    'best_streak', COALESCE(v_best_streak, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_attendance_standing(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_attendance_standing(text) TO authenticated;

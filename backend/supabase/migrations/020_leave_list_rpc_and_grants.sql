-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 020: Security-Definer list_leave_requests RPC + Authenticated
--                SELECT Grants + Concise Reason Support (>= 3 chars)
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

GRANT SELECT ON public.leave_requests TO authenticated;
GRANT SELECT ON public.device_push_tokens TO authenticated;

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

  IF length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Please provide a brief reason (at least 3 characters) for your leave request.';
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

CREATE OR REPLACE FUNCTION public.list_leave_requests(
  p_employee_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 150
)
RETURNS SETOF public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_is_admin boolean := public.is_admin();
  v_clean_status text := nullif(lower(trim(coalesce(p_status, ''))), '');
  v_capped integer := LEAST(500, GREATEST(1, COALESCE(p_limit, 150)));
BEGIN
  IF v_uid IS NULL AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF v_is_admin THEN
    RETURN QUERY
    SELECT lr.*
    FROM public.leave_requests lr
    WHERE (p_employee_id IS NULL OR lr.employee_id = p_employee_id)
      AND (v_clean_status IS NULL OR lr.status = v_clean_status)
    ORDER BY lr.created_at DESC
    LIMIT v_capped;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT lr.*
  FROM public.leave_requests lr
  JOIN public.employees e ON e.id = lr.employee_id
  WHERE (
      e.auth_user_id = v_uid
      OR lower(trim(e.email)) = v_email
    )
    AND (p_employee_id IS NULL OR lr.employee_id = p_employee_id)
    AND (v_clean_status IS NULL OR lr.status = v_clean_status)
  ORDER BY lr.created_at DESC
  LIMIT v_capped;
END;
$$;

REVOKE ALL ON FUNCTION public.list_leave_requests(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_leave_requests(uuid, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_leave_requests(uuid, text, integer) TO service_role;

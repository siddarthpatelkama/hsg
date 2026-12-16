-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 018: Service Role Grants Hardening, Admin Allowlist Seed, &
--                Weekly HQ Summary / Individual AI Staff Motivation Settings
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Ensure service_role has explicit schema, table, and RPC grants
--    (Fixes 42501 permission denied errors on Render backend & telemetry rollup jobs
--     once Render uses the real Supabase service_role Secret key.)
GRANT USAGE ON SCHEMA public TO service_role;

-- Explicit table & RPC grants using verified table names (guarded by to_regclass)
DO $$
DECLARE
  v_table text;
  v_rw_tables text[] := ARRAY[
    'public.app_config',
    'public.admin_emails',
    'public.schools',
    'public.employees',
    'public.attendance_records',
    'public.cheat_alerts',
    'public.telemetry_events',
    'public.daily_telemetry_summaries',
    'public.monthly_employee_summaries',
    'public.holidays',
    'public.working_day_overrides',
    'public.leave_requests',
    'public.device_push_tokens'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_rw_tables LOOP
    IF to_regclass(v_table) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO service_role', v_table);
    END IF;
  END LOOP;

  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT ON public.admin_audit_logs TO service_role';
  END IF;

  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin() TO service_role';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated';
  END IF;

  IF to_regprocedure('public.rollup_and_prune_telemetry(integer, text)') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rollup_and_prune_telemetry(integer, text) TO service_role';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rollup_and_prune_telemetry(integer, text) TO authenticated';
  END IF;
END $$;

-- 2. Extend app_config with Weekly HQ & Individual AI Motivational Email toggles
ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS weekly_admin_email_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS weekly_staff_ai_email_enabled boolean NOT NULL DEFAULT true;

UPDATE public.app_config
SET
  weekly_admin_email_enabled = COALESCE(weekly_admin_email_enabled, true),
  weekly_staff_ai_email_enabled = COALESCE(weekly_staff_ai_email_enabled, true)
WHERE weekly_admin_email_enabled IS NULL
   OR weekly_staff_ai_email_enabled IS NULL;

-- 3. Idempotently ensure the official State HQ Admin emails exist in allowlist
INSERT INTO public.admin_emails (email)
VALUES
  ('hindustanscoutsandguidestg@gmail.com'),
  ('snehith.hindhustanscouts@gmail.com'),
  ('www.hindustanscoutsandguidestg@gmail.com')
ON CONFLICT (email) DO NOTHING;

-- 4. Helpful index for fast weekly check-out & compliance digest queries
CREATE INDEX IF NOT EXISTS idx_attendance_records_date_checkin_checkout
  ON public.attendance_records (attendance_date, checkin_at, checkout_at);

-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 018: Service Role Grants Hardening, Admin Allowlist Seed, &
--                Weekly HQ Summary / Individual AI Staff Motivation Settings
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Ensure service_role has explicit schema, table, and sequence grants
--    (Fixes 42501 permission denied errors on Render backend & telemetry rollup jobs
--     once Render uses the real Supabase service_role Secret key.)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO service_role;

-- Explicit table & RPC grants in case tables were created under restricted defaults
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.app_config,
  public.admin_emails,
  public.schools,
  public.employees,
  public.attendance_records,
  public.security_alerts,
  public.telemetry_events,
  public.telemetry_daily_user_summary,
  public.telemetry_monthly_summary
TO service_role;

DO $$
BEGIN
  IF to_regclass('public.holidays') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.holidays TO service_role';
  END IF;
  IF to_regclass('public.working_day_overrides') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.working_day_overrides TO service_role';
  END IF;
  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT ON public.admin_audit_logs TO service_role';
  END IF;
  IF to_regclass('public.leave_requests') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.leave_requests TO service_role';
  END IF;
  IF to_regclass('public.device_push_tokens') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.device_push_tokens TO service_role';
  END IF;
  IF to_regclass('public.offline_attendance_nonces') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON public.offline_attendance_nonces TO service_role';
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

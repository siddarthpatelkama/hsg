-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 001: Core Schema, RLS Policies, Storage Bucket & Initial Seeds
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Global Application Configuration
CREATE TABLE IF NOT EXISTS app_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL,
  onboarding_mode text NOT NULL DEFAULT 'auto_lock' CHECK (onboarding_mode IN ('pre_registered_only', 'auto_lock', 'approval_required')),
  allow_field_profile_edit boolean NOT NULL DEFAULT false,
  default_geofence_radius_m integer NOT NULL DEFAULT 200 CHECK (default_geofence_radius_m >= 20 AND default_geofence_radius_m <= 5000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Single-Admin / Authorized Admin Gmail Allowlist
CREATE TABLE IF NOT EXISTS admin_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Telangana Schools & Training Centers
CREATE TABLE IF NOT EXISTS schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  place_id text,
  address text NOT NULL DEFAULT '',
  district text NOT NULL DEFAULT '',
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  radius_meters integer NOT NULL DEFAULT 200 CHECK (radius_meters >= 20 AND radius_meters <= 5000),
  geofence_mode text NOT NULL DEFAULT 'strict' CHECK (geofence_mode IN ('strict', 'exception_flagged')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Staff / Employees Directory
CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  hsg_id text NOT NULL,
  designation text NOT NULL CHECK (designation IN ('Scout Master', 'Guide Captain', 'DOC Assistant', 'DOC', 'State Organizing Commissioner', 'State Secretary')),
  assigned_school_id uuid REFERENCES schools(id) ON DELETE SET NULL,
  approval_status text NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved', 'pending', 'suspended')),
  profile_locked boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Daily Attendance Records (IST authoritative date, one row per employee per day)
CREATE TABLE IF NOT EXISTS attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  attendance_date date NOT NULL,
  attendance_type text NOT NULL DEFAULT 'full_day' CHECK (attendance_type IN ('full_day', 'half_day')),
  checkin_at timestamptz,
  checkin_lat double precision,
  checkin_lng double precision,
  checkin_accuracy double precision,
  checkin_distance_m double precision,
  checkin_photo_path text,
  checkin_geofence_status text CHECK (checkin_geofence_status IN ('inside', 'outside_exception', 'blocked')),
  checkout_at timestamptz,
  checkout_lat double precision,
  checkout_lng double precision,
  checkout_accuracy double precision,
  checkout_distance_m double precision,
  checkout_photo_path text,
  checkout_geofence_status text CHECK (checkout_geofence_status IN ('inside', 'outside_exception', 'blocked')),
  risk_score integer NOT NULL DEFAULT 0,
  flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (employee_id, attendance_date)
);

-- 6. App Lifecycle, Camera & GPS Telemetry Events
CREATE TABLE IF NOT EXISTS telemetry_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  email text NOT NULL,
  session_id text NOT NULL,
  event_type text NOT NULL,
  event_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  server_timestamp timestamptz NOT NULL DEFAULT now(),
  client_timestamp timestamptz,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  user_agent text NOT NULL DEFAULT '',
  platform text NOT NULL DEFAULT 'web',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- 7. Security & Anti-Cheat Alerts
CREATE TABLE IF NOT EXISTS cheat_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,
  email text NOT NULL,
  alert_type text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  title text NOT NULL,
  description text NOT NULL,
  school_id uuid REFERENCES schools(id) ON DELETE SET NULL,
  distance_meters double precision,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Official Holidays Calendar
CREATE TABLE IF NOT EXISTS holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date date NOT NULL UNIQUE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_employees_lower_email ON public.employees (lower(email));
CREATE INDEX IF NOT EXISTS idx_employees_auth_user_id ON public.employees (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_date ON public.attendance_records (attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_records_emp_date ON public.attendance_records (employee_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_events_emp_date ON public.telemetry_events (employee_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_events_server_ts ON public.telemetry_events (server_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_cheat_alerts_created_at ON public.cheat_alerts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cheat_alerts_resolved ON public.cheat_alerts (resolved, created_at DESC);

-- Explicit Grants for authenticated clients
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.app_config,
  public.admin_emails,
  public.schools,
  public.employees,
  public.attendance_records,
  public.telemetry_events,
  public.cheat_alerts,
  public.holidays
TO authenticated;

-- Helper function for Admin authorization
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_emails ae
    WHERE lower(trim(ae.email)) = lower(trim(coalesce(
      nullif(auth.jwt() ->> 'email', ''),
      (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
      ''
    )))
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- Enable Row Level Security on all tables
ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheat_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;

-- RLS Policies: admin_emails
DROP POLICY IF EXISTS admin_emails_select_self_or_admin ON public.admin_emails;
CREATE POLICY admin_emails_select_self_or_admin
  ON public.admin_emails FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS admin_emails_insert_admin ON public.admin_emails;
CREATE POLICY admin_emails_insert_admin
  ON public.admin_emails FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS admin_emails_update_admin ON public.admin_emails;
CREATE POLICY admin_emails_update_admin
  ON public.admin_emails FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS admin_emails_delete_admin ON public.admin_emails;
CREATE POLICY admin_emails_delete_admin
  ON public.admin_emails FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: app_config
DROP POLICY IF EXISTS app_config_select_authenticated ON public.app_config;
CREATE POLICY app_config_select_authenticated
  ON public.app_config FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS app_config_insert_admin ON public.app_config;
CREATE POLICY app_config_insert_admin
  ON public.app_config FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS app_config_update_admin ON public.app_config;
CREATE POLICY app_config_update_admin
  ON public.app_config FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS app_config_delete_admin ON public.app_config;
CREATE POLICY app_config_delete_admin
  ON public.app_config FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: schools
DROP POLICY IF EXISTS schools_select_authenticated ON public.schools;
CREATE POLICY schools_select_authenticated
  ON public.schools FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS schools_insert_admin ON public.schools;
CREATE POLICY schools_insert_admin
  ON public.schools FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS schools_update_admin ON public.schools;
CREATE POLICY schools_update_admin
  ON public.schools FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS schools_delete_admin ON public.schools;
CREATE POLICY schools_delete_admin
  ON public.schools FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: holidays
DROP POLICY IF EXISTS holidays_select_authenticated ON public.holidays;
CREATE POLICY holidays_select_authenticated
  ON public.holidays FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS holidays_insert_admin ON public.holidays;
CREATE POLICY holidays_insert_admin
  ON public.holidays FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS holidays_update_admin ON public.holidays;
CREATE POLICY holidays_update_admin
  ON public.holidays FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS holidays_delete_admin ON public.holidays;
CREATE POLICY holidays_delete_admin
  ON public.holidays FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: employees (self writes must go through SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS employees_select_self_or_admin ON public.employees;
CREATE POLICY employees_select_self_or_admin
  ON public.employees FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR auth_user_id = auth.uid()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS employees_insert_admin ON public.employees;
CREATE POLICY employees_insert_admin
  ON public.employees FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS employees_update_admin ON public.employees;
CREATE POLICY employees_update_admin
  ON public.employees FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS employees_delete_admin ON public.employees;
CREATE POLICY employees_delete_admin
  ON public.employees FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: attendance_records (employee writes go through submit_attendance_action RPC)
DROP POLICY IF EXISTS attendance_records_select_self_or_admin ON public.attendance_records;
CREATE POLICY attendance_records_select_self_or_admin
  ON public.attendance_records FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS attendance_records_insert_admin ON public.attendance_records;
CREATE POLICY attendance_records_insert_admin
  ON public.attendance_records FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS attendance_records_update_admin ON public.attendance_records;
CREATE POLICY attendance_records_update_admin
  ON public.attendance_records FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS attendance_records_delete_admin ON public.attendance_records;
CREATE POLICY attendance_records_delete_admin
  ON public.attendance_records FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: telemetry_events
DROP POLICY IF EXISTS telemetry_events_select_self_or_admin ON public.telemetry_events;
CREATE POLICY telemetry_events_select_self_or_admin
  ON public.telemetry_events FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS telemetry_events_insert_self ON public.telemetry_events;
CREATE POLICY telemetry_events_insert_self
  ON public.telemetry_events FOR INSERT
  TO authenticated
  WITH CHECK (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    AND (
      employee_id IS NULL
      OR employee_id IN (
        SELECT id FROM public.employees
        WHERE auth_user_id = auth.uid()
          OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
    )
  );

-- RLS Policies: cheat_alerts (inserts go through SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS cheat_alerts_select_admin ON public.cheat_alerts;
CREATE POLICY cheat_alerts_select_admin
  ON public.cheat_alerts FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS cheat_alerts_update_admin ON public.cheat_alerts;
CREATE POLICY cheat_alerts_update_admin
  ON public.cheat_alerts FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS cheat_alerts_delete_admin ON public.cheat_alerts;
CREATE POLICY cheat_alerts_delete_admin
  ON public.cheat_alerts FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- Initial Seeds (Executed BEFORE Storage RLS so app_config always exists)
-- ============================================================================

-- IMPORTANT PRODUCTION STEP:
-- Replace 'replace-with-admin@gmail.com' below (or run an UPDATE/INSERT in Supabase SQL Editor)
-- with the designated HSG Telangana State Headquarters Admin Gmail address (lowercase),
-- and set the identical value in VITE_ADMIN_EMAIL.
INSERT INTO public.admin_emails (email)
VALUES ('replace-with-admin@gmail.com')
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.app_config (
  admin_email,
  onboarding_mode,
  allow_field_profile_edit,
  default_geofence_radius_m
)
SELECT
  'replace-with-admin@gmail.com',
  'auto_lock',
  false,
  200
WHERE NOT EXISTS (SELECT 1 FROM public.app_config);

-- HSG Telangana State Headquarters (authoritative HQ coordinate)
INSERT INTO public.schools (
  name,
  place_id,
  address,
  district,
  latitude,
  longitude,
  radius_meters,
  geofence_mode,
  is_active
)
SELECT
  'HSG Telangana State Headquarters',
  'hsg-tg-hq-adikmet',
  'Vidya Nagar, Adikmet, Hyderabad, Telangana 500044',
  'Hyderabad',
  17.4036,
  78.5144,
  200,
  'strict',
  true
WHERE NOT EXISTS (
  SELECT 1 FROM public.schools WHERE name = 'HSG Telangana State Headquarters'
);

-- ============================================================================
-- Private Storage Bucket & Policies for Live Attendance Selfies
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-selfies', 'attendance-selfies', false)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  DROP POLICY IF EXISTS attendance_selfies_insert_own_folder ON storage.objects;
  CREATE POLICY attendance_selfies_insert_own_folder
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'attendance-selfies'
      AND (storage.foldername(name))[1] = auth.uid()::text
    );

  DROP POLICY IF EXISTS attendance_selfies_select_own_or_admin ON storage.objects;
  CREATE POLICY attendance_selfies_select_own_or_admin
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'attendance-selfies'
      AND (
        public.is_admin()
        OR (storage.foldername(name))[1] = auth.uid()::text
      )
    );

  DROP POLICY IF EXISTS attendance_selfies_delete_admin ON storage.objects;
  CREATE POLICY attendance_selfies_delete_admin
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'attendance-selfies'
      AND public.is_admin()
    );
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Storage object policies require Supabase Storage Policy UI if SQL Editor role lacks ownership on storage.objects.';
END $$;

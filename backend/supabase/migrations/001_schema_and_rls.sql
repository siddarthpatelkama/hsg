-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 001: Core Schema, RLS Policies, Storage Bucket & Initial Seeds
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Global Application Configuration
CREATE TABLE app_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL,
  onboarding_mode text NOT NULL DEFAULT 'auto_lock' CHECK (onboarding_mode IN ('pre_registered_only', 'auto_lock', 'approval_required')),
  allow_field_profile_edit boolean NOT NULL DEFAULT false,
  default_geofence_radius_m integer NOT NULL DEFAULT 200 CHECK (default_geofence_radius_m >= 20 AND default_geofence_radius_m <= 5000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Single-Admin / Authorized Admin Gmail Allowlist
CREATE TABLE admin_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Telangana Schools & Training Centers
CREATE TABLE schools (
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
  is_demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Staff / Employees Directory
CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  hsg_id text NOT NULL,
  designation text NOT NULL CHECK (designation IN ('Scout Master', 'Guide Captain', 'DOC Assistant', 'DOC', 'State Organizing Commissioner', 'State Secretary')),
  assigned_school_id uuid REFERENCES schools(id) ON DELETE SET NULL,
  approval_status text NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved', 'pending', 'suspended')),
  profile_locked boolean NOT NULL DEFAULT true,
  is_demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Daily Attendance Records (IST authoritative date, one row per employee per day)
CREATE TABLE attendance_records (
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
  is_demo boolean NOT NULL DEFAULT false,
  UNIQUE (employee_id, attendance_date)
);

-- 6. App Lifecycle, Camera & GPS Telemetry Events
CREATE TABLE telemetry_events (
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
CREATE TABLE cheat_alerts (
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
CREATE TABLE holidays (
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

-- Helper function for Admin authorization
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_emails ae
    WHERE lower(ae.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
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
CREATE POLICY admin_emails_select_self_or_admin
  ON public.admin_emails FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

CREATE POLICY admin_emails_insert_admin
  ON public.admin_emails FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY admin_emails_update_admin
  ON public.admin_emails FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY admin_emails_delete_admin
  ON public.admin_emails FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: app_config
CREATE POLICY app_config_select_authenticated
  ON public.app_config FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY app_config_insert_admin
  ON public.app_config FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY app_config_update_admin
  ON public.app_config FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY app_config_delete_admin
  ON public.app_config FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: schools
CREATE POLICY schools_select_authenticated
  ON public.schools FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY schools_insert_admin
  ON public.schools FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY schools_update_admin
  ON public.schools FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY schools_delete_admin
  ON public.schools FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: holidays
CREATE POLICY holidays_select_authenticated
  ON public.holidays FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY holidays_insert_admin
  ON public.holidays FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY holidays_update_admin
  ON public.holidays FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY holidays_delete_admin
  ON public.holidays FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: employees (self writes must go through SECURITY DEFINER RPCs)
CREATE POLICY employees_select_self_or_admin
  ON public.employees FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR auth_user_id = auth.uid()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

CREATE POLICY employees_insert_admin
  ON public.employees FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY employees_update_admin
  ON public.employees FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY employees_delete_admin
  ON public.employees FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: attendance_records (employee writes go through submit_attendance_action RPC)
CREATE POLICY attendance_records_select_self_or_admin
  ON public.attendance_records FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR employee_id IN (
      SELECT id FROM public.employees WHERE auth_user_id = auth.uid()
    )
  );

CREATE POLICY attendance_records_insert_admin
  ON public.attendance_records FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY attendance_records_update_admin
  ON public.attendance_records FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY attendance_records_delete_admin
  ON public.attendance_records FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- RLS Policies: telemetry_events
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
CREATE POLICY cheat_alerts_select_admin
  ON public.cheat_alerts FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY cheat_alerts_update_admin
  ON public.cheat_alerts FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY cheat_alerts_delete_admin
  ON public.cheat_alerts FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Private Storage Bucket for Live Attendance Selfies
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-selfies', 'attendance-selfies', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY attendance_selfies_insert_own_folder
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'attendance-selfies'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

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

CREATE POLICY attendance_selfies_delete_admin
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'attendance-selfies'
    AND public.is_admin()
  );

-- ============================================================================
-- Initial Seeds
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
  is_active,
  is_demo_seed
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
  true,
  false
WHERE NOT EXISTS (
  SELECT 1 FROM public.schools WHERE name = 'HSG Telangana State Headquarters'
);

-- 4 Sample Telangana Schools (flagged is_demo_seed = true for one-click admin cleanup)
INSERT INTO public.schools (
  name,
  place_id,
  address,
  district,
  latitude,
  longitude,
  radius_meters,
  geofence_mode,
  is_active,
  is_demo_seed
)
SELECT
  v.name,
  v.place_id,
  v.address,
  v.district,
  v.latitude,
  v.longitude,
  v.radius_meters,
  v.geofence_mode,
  true,
  true
FROM (
  VALUES
    (
      'Zilla Parishad High School, Amberpet',
      'zphs-amberpet-hyd',
      'Amberpet Main Road, Amberpet, Hyderabad, Telangana 500013',
      'Hyderabad',
      17.3916,
      78.5182,
      200,
      'strict'
    ),
    (
      'Telangana State Residential School, Saroornagar',
      'tsrs-saroornagar-rr',
      'Saroornagar, Rangareddy District, Telangana 500035',
      'Rangareddy',
      17.3563,
      78.5326,
      200,
      'strict'
    ),
    (
      'Govt High School, Kazipet',
      'ghs-kazipet-hnk',
      'Station Road, Kazipet, Hanumakonda, Telangana 506003',
      'Hanumakonda',
      17.9784,
      79.5122,
      200,
      'strict'
    ),
    (
      'Kendriya Vidyalaya, Bowenpally',
      'kv-bowenpally-sec',
      'Bowenpally, Secunderabad, Telangana 500009',
      'Medchal-Malkajgiri',
      17.4685,
      78.4774,
      200,
      'strict'
    )
) AS v(name, place_id, address, district, latitude, longitude, radius_meters, geofence_mode)
WHERE NOT EXISTS (
  SELECT 1 FROM public.schools s WHERE s.name = v.name
);

-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 015: Immutable Governance Audit Log, Dual-DB Mirror Receipts,
--                Typed Force-Delete Cascade & DPDP Act 2023 Alignment
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Shorter Biometric-Adjacent Selfie Retention Default (90 days vs permanent attendance ledger)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'app_config_selfie_retention_days_check'
  ) THEN
    ALTER TABLE public.app_config DROP CONSTRAINT app_config_selfie_retention_days_check;
  END IF;
END $$;

ALTER TABLE public.app_config
  ALTER COLUMN selfie_retention_days SET DEFAULT 90;

ALTER TABLE public.app_config
  ADD CONSTRAINT app_config_selfie_retention_days_check
  CHECK (selfie_retention_days IN (30, 60, 90, 180, 365));

-- 2. DPDP Act 2023 First-Login Consent Columns + Lawful Basis Comments
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS dpdp_consent_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS dpdp_consent_version text NULL;

COMMENT ON TABLE public.attendance_records IS
  'Lawful basis (DPDP Act 2023): employment/volunteer duty verification for Hindustan Scouts & Guides (Telangana), not behavioral analytics.';
COMMENT ON TABLE public.employees IS
  'Lawful basis (DPDP Act 2023): institutional staff identity & explicit DPDP consent tracking for Hindustan Scouts & Guides (Telangana).';
COMMENT ON TABLE public.schools IS
  'Authorized Telangana school/headquarters geofence centers for duty verification.';

CREATE OR REPLACE FUNCTION public.record_my_dpdp_consent(
  p_version text DEFAULT 'dpdp-2023-v1'
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_emp public.employees;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT *
  INTO v_emp
  FROM public.employees
  WHERE auth_user_id = v_uid OR lower(email) = v_email
  ORDER BY (auth_user_id = v_uid) DESC
  LIMIT 1;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'Employee profile not found for signed-in account.';
  END IF;

  UPDATE public.employees
  SET
    dpdp_consent_at = coalesce(dpdp_consent_at, now()),
    dpdp_consent_version = coalesce(nullif(trim(p_version), ''), 'dpdp-2023-v1'),
    updated_at = now()
  WHERE id = v_emp.id
  RETURNING * INTO v_emp;

  RETURN v_emp;
END;
$$;

REVOKE ALL ON FUNCTION public.record_my_dpdp_consent(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_my_dpdp_consent(text) TO authenticated;

-- 3. Immutable Append-Only Governance Audit Table
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid NULL,
  actor_email text NOT NULL DEFAULT 'system',
  action_type text NOT NULL CHECK (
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
      'telemetry_rollup_run'
    )
  ),
  target_table text NOT NULL,
  target_id text NULL,
  target_label text NOT NULL DEFAULT '',
  summary text NOT NULL,
  before_state jsonb NULL,
  after_state jsonb NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

COMMENT ON TABLE public.admin_audit_logs IS
  'Immutable append-only institutional governance audit trail; UPDATE/DELETE blocked by trigger and mirrored optionally to external Firestore sink.';

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action_type
  ON public.admin_audit_logs (action_type, created_at DESC);

REVOKE ALL ON public.admin_audit_logs FROM PUBLIC, anon;
GRANT SELECT ON public.admin_audit_logs TO authenticated;
GRANT ALL ON public.admin_audit_logs TO service_role;

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_audit_logs_select_admin ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_select_admin
  ON public.admin_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Separate watermark receipts table so admin_audit_logs never requires UPDATE/DELETE
CREATE TABLE IF NOT EXISTS public.external_audit_mirror_receipts (
  audit_log_id uuid PRIMARY KEY REFERENCES public.admin_audit_logs(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'firestore',
  remote_ref text NULL,
  status text NOT NULL DEFAULT 'mirrored' CHECK (status IN ('mirrored', 'failed', 'skipped')),
  last_error text NULL,
  mirrored_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.external_audit_mirror_receipts FROM PUBLIC, anon;
GRANT SELECT ON public.external_audit_mirror_receipts TO authenticated;
GRANT ALL ON public.external_audit_mirror_receipts TO service_role;

ALTER TABLE public.external_audit_mirror_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS external_audit_mirror_receipts_select_admin ON public.external_audit_mirror_receipts;
CREATE POLICY external_audit_mirror_receipts_select_admin
  ON public.external_audit_mirror_receipts FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Enforce true append-only immutability on admin_audit_logs
CREATE OR REPLACE FUNCTION public.prevent_admin_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: admin_audit_logs rows cannot be edited or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_audit_mutation ON public.admin_audit_logs;
CREATE TRIGGER trg_prevent_admin_audit_mutation
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_audit_mutation();

-- Helper invoked strictly by server triggers / SECURITY DEFINER RPCs
CREATE OR REPLACE FUNCTION public.write_admin_audit_row(
  p_action_type text,
  p_target_table text,
  p_target_id text,
  p_target_label text,
  p_summary text,
  p_before_state jsonb DEFAULT NULL,
  p_after_state jsonb DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_audit_id uuid;
BEGIN
  IF v_email = '' THEN
    v_email := coalesce(nullif(current_setting('request.jwt.claim.email', true), ''), 'system_or_sql');
  END IF;

  INSERT INTO public.admin_audit_logs (
    actor_user_id,
    actor_email,
    action_type,
    target_table,
    target_id,
    target_label,
    summary,
    before_state,
    after_state,
    metadata
  )
  VALUES (
    v_uid,
    v_email,
    p_action_type,
    p_target_table,
    p_target_id,
    coalesce(p_target_label, ''),
    p_summary,
    p_before_state,
    p_after_state,
    coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_audit_id;

  RETURN v_audit_id;
END;
$$;

REVOKE ALL ON FUNCTION public.write_admin_audit_row(text, text, text, text, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

-- 4. Automatic Governance Triggers (capture Admin changes regardless of client path)
CREATE OR REPLACE FUNCTION public.audit_employees_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text;
  v_summary text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public.is_admin() THEN
      PERFORM public.write_admin_audit_row(
        'staff_pre_registered',
        'employees',
        NEW.id::text,
        NEW.full_name || ' (' || NEW.hsg_id || ')',
        format('Pre-registered %s (%s, %s)', NEW.full_name, NEW.email, NEW.approval_status),
        NULL,
        to_jsonb(NEW)
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.approval_status IS DISTINCT FROM NEW.approval_status THEN
      v_action := CASE
        WHEN NEW.approval_status = 'approved' THEN 'staff_approved'
        WHEN NEW.approval_status = 'suspended' THEN 'staff_suspended'
        ELSE 'staff_updated'
      END;
      v_summary := format(
        'Changed approval status for %s (%s) from %s to %s',
        NEW.full_name,
        NEW.hsg_id,
        OLD.approval_status,
        NEW.approval_status
      );
      PERFORM public.write_admin_audit_row(
        v_action,
        'employees',
        NEW.id::text,
        NEW.full_name || ' (' || NEW.hsg_id || ')',
        v_summary,
        jsonb_build_object('approval_status', OLD.approval_status, 'assigned_school_id', OLD.assigned_school_id),
        jsonb_build_object('approval_status', NEW.approval_status, 'assigned_school_id', NEW.assigned_school_id)
      );
    ELSIF public.is_admin() AND (
      OLD.full_name IS DISTINCT FROM NEW.full_name OR
      OLD.hsg_id IS DISTINCT FROM NEW.hsg_id OR
      OLD.designation IS DISTINCT FROM NEW.designation OR
      OLD.assigned_school_id IS DISTINCT FROM NEW.assigned_school_id OR
      OLD.profile_locked IS DISTINCT FROM NEW.profile_locked
    ) THEN
      PERFORM public.write_admin_audit_row(
        'staff_updated',
        'employees',
        NEW.id::text,
        NEW.full_name || ' (' || NEW.hsg_id || ')',
        format('Updated profile/lock settings for %s (%s)', NEW.full_name, NEW.hsg_id),
        jsonb_build_object(
          'assigned_school_id', OLD.assigned_school_id,
          'designation', OLD.designation,
          'profile_locked', OLD.profile_locked
        ),
        jsonb_build_object(
          'assigned_school_id', NEW.assigned_school_id,
          'designation', NEW.designation,
          'profile_locked', NEW.profile_locked
        )
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_employees_changes ON public.employees;
CREATE TRIGGER trg_audit_employees_changes
  AFTER INSERT OR UPDATE ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_employees_changes();

CREATE OR REPLACE FUNCTION public.audit_schools_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pin_changed boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_admin_audit_row(
      'school_created',
      'schools',
      NEW.id::text,
      NEW.name,
      format('Created school pin %s (%s, radius %sm)', NEW.name, NEW.district, NEW.radius_meters),
      NULL,
      jsonb_build_object(
        'latitude', NEW.latitude,
        'longitude', NEW.longitude,
        'radius_meters', NEW.radius_meters,
        'geofence_mode', NEW.geofence_mode
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_pin_changed := (
      OLD.latitude IS DISTINCT FROM NEW.latitude OR
      OLD.longitude IS DISTINCT FROM NEW.longitude OR
      OLD.radius_meters IS DISTINCT FROM NEW.radius_meters OR
      OLD.geofence_mode IS DISTINCT FROM NEW.geofence_mode
    );
    PERFORM public.write_admin_audit_row(
      CASE WHEN v_pin_changed THEN 'school_pin_changed' ELSE 'school_updated' END,
      'schools',
      NEW.id::text,
      NEW.name,
      CASE
        WHEN v_pin_changed THEN format(
          'Modified geofence pin for %s: (%.5f, %.5f, %sm) -> (%.5f, %.5f, %sm)',
          NEW.name, OLD.latitude, OLD.longitude, OLD.radius_meters, NEW.latitude, NEW.longitude, NEW.radius_meters
        )
        ELSE format('Updated school metadata for %s (active=%s)', NEW.name, NEW.is_active)
      END,
      jsonb_build_object(
        'latitude', OLD.latitude,
        'longitude', OLD.longitude,
        'radius_meters', OLD.radius_meters,
        'geofence_mode', OLD.geofence_mode,
        'is_active', OLD.is_active
      ),
      jsonb_build_object(
        'latitude', NEW.latitude,
        'longitude', NEW.longitude,
        'radius_meters', NEW.radius_meters,
        'geofence_mode', NEW.geofence_mode,
        'is_active', NEW.is_active
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.skip_school_delete_audit', true) IS DISTINCT FROM '1' THEN
      PERFORM public.write_admin_audit_row(
        'school_force_deleted',
        'schools',
        OLD.id::text,
        OLD.name,
        format('Deleted school %s (%s)', OLD.name, OLD.district),
        to_jsonb(OLD),
        NULL
      );
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_schools_changes ON public.schools;
CREATE TRIGGER trg_audit_schools_changes
  AFTER INSERT OR UPDATE OR DELETE ON public.schools
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_schools_changes();

CREATE OR REPLACE FUNCTION public.audit_cheat_alert_resolution()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.resolved = false AND NEW.resolved = true THEN
    PERFORM public.write_admin_audit_row(
      'alert_resolved',
      'cheat_alerts',
      NEW.id::text,
      NEW.title,
      format('Resolved %s security alert (%s) for %s', NEW.severity, NEW.alert_type, NEW.email),
      jsonb_build_object('resolved', false),
      jsonb_build_object('resolved', true, 'resolved_at', NEW.resolved_at)
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_cheat_alert_resolution ON public.cheat_alerts;
CREATE TRIGGER trg_audit_cheat_alert_resolution
  AFTER UPDATE ON public.cheat_alerts
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_cheat_alert_resolution();

CREATE OR REPLACE FUNCTION public.audit_admin_config_and_schedule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'app_config' AND TG_OP = 'UPDATE' THEN
    PERFORM public.write_admin_audit_row(
      'config_updated',
      'app_config',
      NEW.id::text,
      'State HQ Portal Policy',
      'Updated State HQ app_config settings',
      to_jsonb(OLD),
      to_jsonb(NEW)
    );
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'holidays' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.write_admin_audit_row(
        'holiday_added',
        'holidays',
        NEW.id::text,
        NEW.holiday_date::text || ' ' || NEW.name,
        format('Declared holiday %s on %s', NEW.name, NEW.holiday_date),
        NULL,
        to_jsonb(NEW)
      );
      RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
      PERFORM public.write_admin_audit_row(
        'holiday_removed',
        'holidays',
        OLD.id::text,
        OLD.holiday_date::text || ' ' || OLD.name,
        format('Removed holiday %s (%s)', OLD.name, OLD.holiday_date),
        to_jsonb(OLD),
        NULL
      );
      RETURN OLD;
    END IF;
  ELSIF TG_TABLE_NAME = 'admin_emails' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.write_admin_audit_row(
        'admin_email_added',
        'admin_emails',
        NEW.id::text,
        NEW.email,
        format('Authorized admin Gmail %s', NEW.email),
        NULL,
        to_jsonb(NEW)
      );
      RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
      PERFORM public.write_admin_audit_row(
        'admin_email_removed',
        'admin_emails',
        OLD.id::text,
        OLD.email,
        format('Revoked admin Gmail %s', OLD.email),
        to_jsonb(OLD),
        NULL
      );
      RETURN OLD;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_app_config ON public.app_config;
CREATE TRIGGER trg_audit_app_config
  AFTER UPDATE ON public.app_config
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_config_and_schedule();

DROP TRIGGER IF EXISTS trg_audit_holidays ON public.holidays;
CREATE TRIGGER trg_audit_holidays
  AFTER INSERT OR DELETE ON public.holidays
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_config_and_schedule();

DROP TRIGGER IF EXISTS trg_audit_admin_emails ON public.admin_emails;
CREATE TRIGGER trg_audit_admin_emails
  AFTER INSERT OR DELETE ON public.admin_emails
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_admin_config_and_schedule();

-- 5. Destructive School Force-Delete RPC with Server-Enforced Typed Confirmation & Audit Row
CREATE OR REPLACE FUNCTION public.force_delete_school_cascade(
  p_school_id uuid,
  p_confirm_phrase text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school public.schools;
  v_emp_count integer := 0;
  v_alert_count integer := 0;
  v_att_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only authorized State HQ Admins can force-delete schools.';
  END IF;

  IF upper(trim(coalesce(p_confirm_phrase, ''))) <> 'DELETE' THEN
    RAISE EXCEPTION 'TYPED_CONFIRMATION_REQUIRED: Type DELETE to confirm permanent deletion.';
  END IF;

  SELECT * INTO v_school FROM public.schools WHERE id = p_school_id LIMIT 1;
  IF v_school.id IS NULL THEN
    RAISE EXCEPTION 'School not found or already deleted.';
  END IF;

  UPDATE public.employees SET assigned_school_id = NULL WHERE assigned_school_id = p_school_id;
  GET DIAGNOSTICS v_emp_count = ROW_COUNT;

  UPDATE public.cheat_alerts SET school_id = NULL WHERE school_id = p_school_id;
  GET DIAGNOSTICS v_alert_count = ROW_COUNT;

  DELETE FROM public.attendance_records WHERE school_id = p_school_id;
  GET DIAGNOSTICS v_att_count = ROW_COUNT;

  PERFORM set_config('app.skip_school_delete_audit', '1', true);
  DELETE FROM public.schools WHERE id = p_school_id;
  PERFORM set_config('app.skip_school_delete_audit', '0', true);

  PERFORM public.write_admin_audit_row(
    'school_force_deleted',
    'schools',
    p_school_id::text,
    v_school.name,
    format(
      'Force-deleted school "%s": removed %s attendance record(s), unlinked %s staff and %s alert(s).',
      v_school.name, v_att_count, v_emp_count, v_alert_count
    ),
    to_jsonb(v_school),
    NULL,
    jsonb_build_object(
      'deleted_attendance_records', v_att_count,
      'unlinked_employees', v_emp_count,
      'unlinked_alerts', v_alert_count
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_school_id', p_school_id,
    'deleted_attendance_records', v_att_count,
    'unlinked_employees', v_emp_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.force_delete_school_cascade(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.force_delete_school_cascade(uuid, text) TO authenticated;

-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 004: Allow Deleting Schools Cleanly (Cascade Attendance FK)
-- Safe & idempotent: run once in Supabase SQL Editor.
-- ============================================================================

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.attendance_records'::regclass
      AND c.confrelid = 'public.schools'::regclass
      AND c.contype = 'f'
      AND a.attname = 'school_id'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS %I',
      v_conname
    );
  END LOOP;

  ALTER TABLE public.attendance_records
    ADD CONSTRAINT attendance_records_school_id_fkey
    FOREIGN KEY (school_id)
    REFERENCES public.schools(id)
    ON DELETE CASCADE;
END $$;

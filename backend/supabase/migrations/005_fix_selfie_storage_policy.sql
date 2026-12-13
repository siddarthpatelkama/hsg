-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 005: Ensure Private Selfie Storage Policies & Bucket Integrity
-- Safe & idempotent: run in Supabase SQL Editor if admin selfie preview fails.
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
END $$;

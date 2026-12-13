-- ============================================================================
-- Hindustan Scouts & Guides (Telangana) Staff Attendance Portal
-- Migration 006: Delete Deprecated rapid_toggle_anomaly Alerts
-- Safe & idempotent: run once in Supabase SQL Editor to clear old toggle alerts.
-- ============================================================================

DELETE FROM public.cheat_alerts
WHERE alert_type = 'rapid_toggle_anomaly';

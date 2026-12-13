# Data Protection & Lawful Basis Register — HSG Telangana

- **Data Fiduciary / Institution**: Hindustan Scouts & Guides — Telangana State Headquarters
- **Authorized Scope**: State HQ Admins, Scout Masters, Guide Captains, DOC Assistants, DOCs, State Organizing Commissioners, State Secretaries
- **Grievance Officer Contact**: `hindustanscoutsandguidestg@gmail.com`
- **Public Policies**: `https://hindusthanscoutsandguidestg.onvoroa.com/privacy` · `/terms`

## 1. Lawful Basis & Purpose Limitation (India DPDP Act, 2023)
All personal data processed by this system is strictly limited to **employment and volunteer duty verification for Hindustan Scouts & Guides — Telangana**, not behavioral analytics, profiling, or marketing.

## 2. Separation of Operational Records vs. Sensitive Verification Media
| Data Category | Examples | Storage & Access Control | Retention Window |
| :--- | :--- | :--- | :--- |
| **Operational Attendance Ledger** | `attendance_date` (IST), Check-In/Out timestamps, Full-Day / Half-Day status, School ID, geofence status | Supabase PostgreSQL (`attendance_records`) with strict RLS (`is_admin()` or own row) | Institutional audit / muster record longevity |
| **Biometric-Adjacent Verification Photos** | Live watermarked camera selfies | Private `attendance-selfies` storage bucket, 120-second expiring signed URLs, never logged in telemetry or console | **Shorter retention (`90 days` default; configurable `30/60/90/180/365 days`)** purged by automated cleanup job |
| **Geolocation Verification Coordinates** | Instant lat/lng + accuracy sample at punch time | Captured strictly on user Check-In/Out / Refresh action (zero continuous background tracking) | Stored only alongside attendance event |
| **App Diagnostics (`telemetry_events`)** | App open/camera/GPS error telemetry | Auto-compacted daily/monthly counts; raw trace rows deleted | **15 or 30 days** hot window |
| **Governance Trail (`admin_audit_logs`)** | Admin approvals, school pin changes, resolved alerts, typed force-deletes | Append-only PostgreSQL trigger (`UPDATE`/`DELETE` forbidden) + optional external Firestore sink | Immutable archival retention |

## 3. First-Login Notice & Consent
- Self-onboarding users check explicit DPDP consent in `ProfileSetupCard`.
- Pre-registered staff who sign in for the first time with `dpdp_consent_at IS NULL` are presented an explicit first-login DPDP consent notice calling `public.record_my_dpdp_consent`.

## 4. Dual-Database Fault Isolation (Supabase + Firebase Firestore)
Optional secondary mirroring pushes `admin_audit_logs` into Google Firebase Firestore via Service Account JWT. If secondary quota fills up or is offline, primary Supabase attendance recording and admin workflows continue completely uninterrupted.

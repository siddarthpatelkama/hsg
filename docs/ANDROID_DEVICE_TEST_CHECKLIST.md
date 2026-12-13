# Android Physical Device Verification Checklist

Complete this manual one-device pass before shipping any production APK build via `.github/workflows/release-android-version.yml`.

## Prerequisites
- USB Debugging enabled (`adb devices` returns an authorized physical device serial, not empty or `unauthorized`).
- Signed/debug APK installed from `frontend/android/app/build/outputs/apk/debug/app-debug.apk`.
- Device connected to cellular/Wi-Fi with Google Play Services available.

---

## Pass 1 — Real Device + Mock Location App Enabled
1. Enable Developer Options -> Select mock location app (e.g., Fake GPS) and start a spoofed location within a school geofence.
2. Open **Hindustan Scouts & Guides — Telangana** APK and sign in as an approved staff member.
3. Navigate to **Check-In** and tap **Refresh GPS** (or attempt Check-In).
4. **Expected**:
   - Native Android `MockLocationCheck` plugin detects `isFromMockProvider` / `isMock`.
   - Check-In / Check-Out button stays blocked client-side with a mock-GPS warning banner.
   - Server RPC (`submit_attendance_action` with `p_is_mock_gps = true`) writes a `critical` `mock_gps_detected` row in `cheat_alerts` if called directly, and refuses attendance recording.

## Pass 2 — Camera Permission Denied
1. Android Settings -> Apps -> **HSG Telangana** -> Permissions -> Camera -> **Don't allow**.
2. Open app -> tap **Check-In** -> open **Live Camera Verification**.
3. **Expected**:
   - App displays an explicit permission guidance banner asking the user to grant Camera access (never crashes or falls back to `<input type="file">`).
   - Camera flip button & capture button remain disabled until Camera permission is granted.
   - After granting permission and capturing: preview shows **Flip Camera** / **Retake**, and submission ends with **"Thank you for your coordination."**

## Pass 3 — Device Location / GPS Hardware Turned Off
1. Swipe down Android Quick Settings and turn **Location** OFF completely.
2. Tap **Check-In** -> tap **Refresh GPS**.
3. **Expected**:
   - App displays clear location-disabled prompt ("GPS signal unavailable / turn on device Location with High Accuracy").
   - Distance / coordinates do not retain stale cached coordinates after retry.
   - Submit Check-In remains blocked until valid WGS-84 coordinates (`<= max_gps_accuracy_meters`) inside `geofence_radius_meters` are acquired.

## Pass 4 — Safe-Area / Notch & Mobile Navigation Inspection
1. Verify app top header sits cleanly below the phone status bar & front-camera cutout (`safe-top-bar` inset).
2. Switch between **Scoutmaster** (`Punch`, `History`, `Calendar`, `Profile` bottom bar) and **State HQ Admin** (`Overview`, `Register`, `Metrics`, `Schools`, `Staff` bottom bar).
3. Verify both short names (`R. Sai`) and long names (`Sri Venkata Subrahmanyeshwara Rao Nadendla`) wrap cleanly inside the profile card without clipping badges or triggering horizontal scroll.

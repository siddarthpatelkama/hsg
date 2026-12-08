import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataClient } from '../dataClient';
import { devPreviewStore, isDevPreviewMode } from '../devPreviewStore';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function setWindowHost(hostname: string, storage: Storage): void {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      location: { hostname, origin: `http://${hostname}` },
      localStorage: storage,
    },
  });
}

const HQ_SCHOOL_ID = 'sch-hq-01';
const HQ_LAT = 17.4036;
const HQ_LNG = 78.5144;
const DEMO_SELFIE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

describe('attendanceFlow & devPreviewStore white-box/black-box tests', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    setWindowHost('localhost', memoryStorage);
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(globalThis, 'window');
  });

  it('activates dev_preview on localhost and misconfigured on non-localhost without Supabase env', async () => {
    expect(isDevPreviewMode()).toBe(true);
    expect(dataClient.getRuntimeMode()).toBe('dev_preview');

    setWindowHost('attendance.hsgtelangana.in', memoryStorage);
    expect(isDevPreviewMode()).toBe(false);
    expect(dataClient.getRuntimeMode()).toBe('misconfigured');
    await expect(dataClient.devSignInAs('ramesh.scout@gmail.com')).rejects.toThrow(
      /Localhost Dev Preview Mode/i
    );
  });

  it('enforces single-admin routing between non-admin staff and configured admin email', async () => {
    const staffSession = await dataClient.devSignInAs('ramesh.scout@gmail.com');
    expect(staffSession.isAdmin).toBe(false);

    const defaultAdmin = await dataClient.devSignInAs('admin@hsgtelangana.in');
    expect(defaultAdmin.isAdmin).toBe(true);

    vi.stubEnv('VITE_ADMIN_EMAIL', 'state.head@gmail.com');
    const configuredAdmin = await dataClient.devSignInAs('STATE.HEAD@GMAIL.COM');
    expect(configuredAdmin.isAdmin).toBe(true);
    expect(configuredAdmin.email).toBe('state.head@gmail.com');

    const otherUser = await dataClient.devSignInAs('random.user@gmail.com');
    expect(otherUser.isAdmin).toBe(false);
  });

  it('rejects mock GPS submission and logs a critical mock_gps_detected cheat alert', async () => {
    await dataClient.devSignInAs('ramesh.scout@gmail.com');
    const result = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'full_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 8,
      isMockGps: true,
      photoDataUrlOrBlob: DEMO_SELFIE,
      antiCheatFlags: ['native_mock_flag'],
    });

    expect(result.success).toBe(false);
    expect(result.geofenceStatus).toBe('blocked');
    expect(result.alertTriggered).toBe(true);
    expect(result.error).toMatch(/Mock GPS detected/i);

    const alerts = await dataClient.listCheatAlerts({ unresolvedOnly: true });
    const mockAlert = alerts.find(
      (a) =>
        a.email === 'ramesh.scout@gmail.com' &&
        a.alert_type === 'mock_gps_detected'
    );
    expect(mockAlert).toBeDefined();
    expect(mockAlert?.severity).toBe('critical');
  });

  it('blocks outside-200m submission on strict school and logs high security_override_attempt alert', async () => {
    await dataClient.devSignInAs('ramesh.scout@gmail.com');
    const result = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'full_day',
      lat: HQ_LAT + 0.00315, // ~350 m outside 200 m radius
      lng: HQ_LNG,
      accuracy: 12,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });

    expect(result.success).toBe(false);
    expect(result.geofenceStatus).toBe('blocked');
    expect(result.alertTriggered).toBe(true);
    expect(result.distanceMeters).toBeGreaterThan(200);
    expect(result.error).toMatch(/strict geofence/i);

    const alerts = await dataClient.listCheatAlerts({ unresolvedOnly: true });
    const overrideAlert = alerts.find(
      (a) =>
        a.email === 'ramesh.scout@gmail.com' &&
        a.alert_type === 'security_override_attempt'
    );
    expect(overrideAlert).toBeDefined();
    expect(overrideAlert?.severity).toBe('high');
  });

  it('allows outside-200m submission on exception_flagged school with geofence_outside_exception alert', async () => {
    await dataClient.devSignInAs('admin@hsgtelangana.in');
    await dataClient.updateSchool(HQ_SCHOOL_ID, {
      geofence_mode: 'exception_flagged',
    });

    await dataClient.devSignInAs('ramesh.scout@gmail.com');
    const result = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'full_day',
      lat: HQ_LAT + 0.00315, // ~350 m
      lng: HQ_LNG,
      accuracy: 12,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });

    expect(result.success).toBe(true);
    expect(result.geofenceStatus).toBe('outside_exception');
    expect(result.alertTriggered).toBe(true);
    expect(result.record?.checkin_geofence_status).toBe('outside_exception');

    const alerts = await dataClient.listCheatAlerts();
    const excAlert = alerts.find(
      (a) =>
        a.email === 'ramesh.scout@gmail.com' &&
        a.alert_type === 'geofence_outside_exception'
    );
    expect(excAlert).toBeDefined();
    expect(excAlert?.severity).toBe('medium');
  });

  it('enforces two-step check-in/check-out guardrails and preserves attendance_type', async () => {
    await dataClient.devSignInAs('ramesh.scout@gmail.com');

    // 1. Checkout before check-in -> rejected
    const earlyCheckout = await dataClient.submitAttendanceAction({
      action: 'checkout',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'half_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(earlyCheckout.success).toBe(false);
    expect(earlyCheckout.error).toMatch(/before checking in/i);

    // 2. Valid check-in (half_day) -> succeeds
    const validCheckin = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'half_day',
      lat: HQ_LAT + 0.0002,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(validCheckin.success).toBe(true);
    expect(validCheckin.geofenceStatus).toBe('inside');
    expect(validCheckin.record?.checkin_at).toBeTruthy();
    expect(validCheckin.record?.checkout_at).toBeNull();

    // 3. Duplicate check-in -> rejected
    const dupCheckin = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'half_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(dupCheckin.success).toBe(false);
    expect(dupCheckin.error).toMatch(/already been recorded/i);

    // 4. Valid check-out (even if client sends full_day, preserves half_day)
    const validCheckout = await dataClient.submitAttendanceAction({
      action: 'checkout',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'full_day',
      lat: HQ_LAT + 0.0001,
      lng: HQ_LNG,
      accuracy: 11,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(validCheckout.success).toBe(true);
    expect(validCheckout.record?.checkin_at).toBeTruthy();
    expect(validCheckout.record?.checkout_at).toBeTruthy();
    expect(validCheckout.record?.attendance_type).toBe('half_day');

    // 5. Duplicate checkout -> rejected
    const dupCheckout = await dataClient.submitAttendanceAction({
      action: 'checkout',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'half_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(dupCheckout.success).toBe(false);
    expect(dupCheckout.error).toMatch(/Check-out has already been recorded/i);
  });

  it('rejects invalid action, missing school, and unapproved employee accounts', async () => {
    await dataClient.devSignInAs('ramesh.scout@gmail.com');

    const badAction = await devPreviewStore.submitAttendanceAction({
      action: 'invalid_action' as 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'full_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(badAction.success).toBe(false);
    expect(badAction.error).toMatch(/Invalid attendance action/i);

    const missingSchool = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: 'nonexistent-school',
      attendanceType: 'full_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(missingSchool.success).toBe(false);
    expect(missingSchool.error).toMatch(/inactive or does not exist/i);

    // Pending employee cannot submit attendance
    await dataClient.devSignInAs('anitha.pending@gmail.com');
    const pendingRes = await dataClient.submitAttendanceAction({
      action: 'checkin',
      schoolId: HQ_SCHOOL_ID,
      attendanceType: 'full_day',
      lat: HQ_LAT,
      lng: HQ_LNG,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: DEMO_SELFIE,
    });
    expect(pendingRes.success).toBe(false);
    expect(pendingRes.error).toMatch(/not approved/i);
  });

  it('enforces pre_registered_only, approval_required, and auto_lock onboarding policies', async () => {
    // 1. pre_registered_only blocks unknown user
    await dataClient.devSignInAs('admin@hsgtelangana.in');
    await dataClient.updateAppConfig({ onboarding_mode: 'pre_registered_only' });

    await dataClient.devSignInAs('new.unknown@gmail.com');
    await expect(
      dataClient.upsertMyEmployeeProfile({
        full_name: 'Unknown Staff',
        hsg_id: 'HSG-TG-9001',
        designation: 'Scout Master',
        assigned_school_id: HQ_SCHOOL_ID,
      })
    ).rejects.toThrow(/Pre-registration required/i);

    // Pre-registering lets user link on getMyEmployeeProfile
    await dataClient.devSignInAs('admin@hsgtelangana.in');
    await dataClient.preRegisterEmployee({
      email: 'new.unknown@gmail.com',
      full_name: 'Pre-Registered Staff',
      hsg_id: 'HSG-TG-9001',
      designation: 'Scout Master',
      assigned_school_id: HQ_SCHOOL_ID,
    });
    await dataClient.devSignInAs('new.unknown@gmail.com');
    const linked = await dataClient.getMyEmployeeProfile();
    expect(linked?.full_name).toBe('Pre-Registered Staff');
    expect(linked?.approval_status).toBe('approved');

    // 2. approval_required creates pending & locked profile until admin approves
    await dataClient.devSignInAs('admin@hsgtelangana.in');
    await dataClient.updateAppConfig({ onboarding_mode: 'approval_required' });

    await dataClient.devSignInAs('approval.needed@gmail.com');
    const pendingProfile = await dataClient.upsertMyEmployeeProfile({
      full_name: 'Approval Needed',
      hsg_id: 'HSG-TG-9002',
      designation: 'Guide Captain',
      assigned_school_id: HQ_SCHOOL_ID,
    });
    expect(pendingProfile.approval_status).toBe('pending');
    expect(pendingProfile.profile_locked).toBe(true);

    // Locked profile blocks field edit when allow_field_profile_edit is false
    await expect(
      dataClient.upsertMyEmployeeProfile({
        full_name: 'Tamper Attempt',
        hsg_id: 'HSG-TG-9002',
        designation: 'Guide Captain',
        assigned_school_id: HQ_SCHOOL_ID,
      })
    ).rejects.toThrow(/Profile is locked/i);

    // Admin approves
    await dataClient.devSignInAs('admin@hsgtelangana.in');
    const approved = await dataClient.updateEmployee(pendingProfile.id, {
      approval_status: 'approved',
    });
    expect(approved.approval_status).toBe('approved');

    // 3. auto_lock creates immediately approved & locked profile
    await dataClient.updateAppConfig({ onboarding_mode: 'auto_lock' });
    await dataClient.devSignInAs('autolock.staff@gmail.com');
    const autoProfile = await dataClient.upsertMyEmployeeProfile({
      full_name: 'Auto Lock Staff',
      hsg_id: 'HSG-TG-9003',
      designation: 'DOC Assistant',
      assigned_school_id: HQ_SCHOOL_ID,
    });
    expect(autoProfile.approval_status).toBe('approved');
    expect(autoProfile.profile_locked).toBe(true);
  });
});

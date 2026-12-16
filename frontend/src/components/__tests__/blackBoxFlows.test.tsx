// @vitest-environment jsdom
import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminEmail,
  AppConfig,
  AttendanceRecord,
  AuthSession,
  Employee,
  LeaveRequest,
  OfflineQueuedPunch,
  School,
  VerifiedGpsResult,
} from '../../types/domain';
import { dataClient } from '../../services/dataClient';
import * as antiCheat from '../../services/antiCheatService';
import * as appUpdater from '../../services/appUpdater';
import * as firebaseClient from '../../services/firebaseClient';
import {
  isFirebaseWebConfigured,
  isFirebaseWebPushConfigured,
  registerDevicePushNotifications,
  requestStartupPushPermissions,
} from '../../services/firebaseClient';
import {
  buildMonthlyReportXlsxBytes,
  exportAuditLogsCsv,
} from '../../services/excelExport';
import { getIstDateString } from '../../services/monthlyReport';
import { App } from '../../App';
import { EmployeePortal } from '../../pages/employee/EmployeePortal';
import { ProfileSetupCard } from '../employee/ProfileSetupCard';
import { LegalPage } from '../../pages/LegalPages';
import { LoginPage } from '../../pages/LoginPage';
import { AdminPortal } from '../../pages/admin/AdminPortal';
import { AdminSettingsModal } from '../admin/AdminSettingsModal';
import { AttendanceRegisterTab } from '../admin/AttendanceRegisterTab';
import { ProfileMetricsTab } from '../admin/ProfileMetricsTab';
import { SchoolsManagerTab } from '../admin/SchoolsManagerTab';
import { AppUpdateBanner } from '../common/AppUpdateBanner';
import { NotificationCenterDrawer } from '../common/NotificationCenterDrawer';
import { ToastProvider } from '../common/ToastProvider';

vi.mock('leaflet', () => {
  const makeInstance = () => {
    const inst = {
      remove: vi.fn(),
      setView: vi.fn(),
      panTo: vi.fn(),
      fitBounds: vi.fn(),
      getZoom: vi.fn(() => 16),
      invalidateSize: vi.fn(),
      on: vi.fn(),
      addTo: vi.fn(() => inst),
      setLatLng: vi.fn(),
      setRadius: vi.fn(),
      setStyle: vi.fn(),
      bringToFront: vi.fn(),
      bindTooltip: vi.fn(),
      getBounds: vi.fn(() => ({ isValid: () => false })),
      getLatLng: vi.fn(() => ({ lat: 17.4036, lng: 78.5144 })),
    };
    return inst;
  };
  const LMock = {
    map: vi.fn(() => makeInstance()),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    marker: vi.fn(() => makeInstance()),
    circle: vi.fn(() => makeInstance()),
    geoJSON: vi.fn(() => makeInstance()),
    divIcon: vi.fn(() => ({})),
  };
  return { default: LMock, ...LMock };
});

const SAMPLE_SCHOOLS: School[] = [
  {
    id: 'sch-hq',
    name: 'HSG Telangana State Headquarters',
    place_id: 'hsg-tg-hq-adikmet',
    address: 'Vidya Nagar, Adikmet, Hyderabad',
    district: 'Hyderabad',
    latitude: 17.4036,
    longitude: 78.5144,
    radius_meters: 200,
    geofence_mode: 'strict',
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'sch-sage',
    name: 'Sage School Medipalli',
    place_id: 'kgmid-119trnf00',
    address: 'Medipally, Peerzadiguda',
    district: 'Medchal-Malkajgiri',
    latitude: 17.4071,
    longitude: 78.6042,
    radius_meters: 200,
    geofence_mode: 'strict',
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
  },
];

const STAFF_SESSION: AuthSession = {
  userId: 'uid-staff-1',
  email: 'field.scout@example.org',
  displayName: 'Arjun Rao',
  isAdmin: false,
  mode: 'supabase',
};

const ADMIN_SESSION: AuthSession = {
  userId: 'uid-admin-1',
  email: 'hindustanscoutsandguidestg@gmail.com',
  displayName: 'State HQ Admin',
  isAdmin: true,
  mode: 'supabase',
};

const APP_CONFIG: AppConfig = {
  id: 'cfg-1',
  admin_email: 'hindustanscoutsandguidestg@gmail.com',
  onboarding_mode: 'auto_lock',
  allow_field_profile_edit: false,
  default_geofence_radius_m: 200,
  checkin_cutoff_ist: '09:30',
  full_day_checkout_after_ist: '15:30',
  working_days_mode: 'mon_sat',
  max_gps_accuracy_meters: 150,
  updated_at: '2026-12-10T00:00:00.000Z',
};

const EMPLOYEE_PROFILE: Employee = {
  id: 'emp-1',
  auth_user_id: 'uid-staff-1',
  email: 'field.scout@example.org',
  full_name: 'Arjun Rao',
  hsg_id: 'HSG/TS/000213/2026',
  designation: 'Scout Master',
  assigned_school_id: 'sch-hq',
  approval_status: 'approved',
  profile_locked: true,
  product_tour_completed_at: '2026-12-01T00:00:00.000Z',
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

function makeGpsResult(
  overrides: Partial<VerifiedGpsResult> = {}
): VerifiedGpsResult {
  return {
    status: 'ok',
    lat: 17.40365,
    lng: 78.51445,
    accuracy: 12,
    samples: [
      {
        lat: 17.40365,
        lng: 78.51445,
        accuracy: 12,
        timestampMs: Date.now(),
        isMock: false,
        provider: 'android_gps',
      },
    ],
    isMock: false,
    flags: [],
    reason: null,
    provider: 'android_gps',
    mockSourcePackages: [],
    acquiredAtIso: new Date().toISOString(),
    ...overrides,
  };
}

function setupMockCanvasAndMedia() {
  const trackStop = vi.fn();
  const fakeStream = {
    getTracks: () => [{ stop: trackStop }],
  } as unknown as MediaStream;

  const getUserMediaSpy = vi.fn(async () => fakeStream);

  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: getUserMediaSpy },
  });

  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: vi.fn(async () => undefined),
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
    configurable: true,
    get: () => 640,
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
    configurable: true,
    get: () => 480,
  });

  const ctxMock = {
    fillStyle: '#000',
    font: '12px sans-serif',
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
  };

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctxMock as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    `data:image/jpeg;base64,${'A'.repeat(400)}`
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
    cb(new Blob([new Uint8Array(512)], { type: 'image/jpeg' }));
  });

  return { getUserMediaSpy, trackStop };
}

describe('Black-Box UI & End-to-End Flow Verification', () => {
  beforeEach(() => {
    const todayIst = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
    }).format(new Date());
    vi.spyOn(dataClient, 'listHolidays').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listWorkingDayOverrides').mockResolvedValue([
      {
        id: 'ovr-default',
        override_date: todayIst,
        reason: 'Test Working Day',
        created_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(dataClient, 'recordTelemetry').mockResolvedValue(undefined);
    vi.spyOn(dataClient, 'getMyAttendanceStanding').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAdminAuditLogs').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listPendingDocClosureRequests').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listLeaveRequests').mockResolvedValue([]);
    vi.spyOn(dataClient, 'completeMyProductTour').mockResolvedValue({
      ...EMPLOYEE_PROFILE,
      product_tour_completed_at: new Date().toISOString(),
    });
    vi.spyOn(dataClient, 'upsertMyPushToken').mockResolvedValue(undefined);
    vi.spyOn(dataClient, 'listArchivedTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'getBackendFirebaseStatus').mockResolvedValue({
      configured: false,
      archiveEnabled: false,
      projectId: null,
      fcmReady: false,
      firestoreReady: false,
      reason: 'FIREBASE_PROJECT_ID not configured.',
    });
    vi.spyOn(dataClient, 'triggerFirebaseArchive').mockResolvedValue({
      ok: true,
      skipped: true,
      reason: 'Firebase not configured.',
      cutoff_date: '2026-11-15',
      dry_run: false,
      archived: {
        daily_summaries: 0,
        monthly_summaries: 0,
        telemetry_events: 0,
        audit_logs: 0,
      },
    });
    vi.spyOn(dataClient, 'createCheatAlert').mockResolvedValue({
      id: 'alert-1',
      employee_id: 'emp-1',
      email: STAFF_SESSION.email,
      alert_type: 'mock_gps_detected',
      severity: 'critical',
      title: 'Alert',
      description: 'Desc',
      school_id: 'sch-hq',
      distance_meters: 500,
      metadata: {},
      resolved: false,
      resolved_at: null,
      created_at: new Date().toISOString(),
    });
  });

  afterEach(() => {
    window.sessionStorage?.clear();
    window.localStorage?.clear();
    cleanup();
    vi.restoreAllMocks();
  });

  it('EmployeePortal: renders Check-In, Check-Out, 3 History buttons, enforces strict geofence lock, Flip Camera, Retake & Submit Check-In', async () => {
    const { getUserMediaSpy } = setupMockCanvasAndMedia();
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue(
      makeGpsResult({ lat: 17.409, lng: 78.5144 }) // ~600m away (> 200m strict)
    );

    const { container } = render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    // Wait for initial portal data load
    const checkinBtn = await screen.findByTestId('staff-checkin-btn');
    const checkoutBtn = screen.getByTestId('staff-checkout-btn');
    expect(checkinBtn).toBeTruthy();
    expect(checkoutBtn).toBeTruthy();
    expect(screen.getByTestId('staff-checkin-history-btn')).toBeTruthy();
    expect(screen.getByTestId('staff-checkout-history-btn')).toBeTruthy();
    expect(screen.getByTestId('staff-full-history-btn')).toBeTruthy();

    // Ensure zero <input type="file"> or admin settings controls exist in Scoutmaster view
    expect(container.querySelectorAll('input[type="file"]').length).toBe(0);
    expect(screen.queryByTestId('admin-settings-button')).toBeNull();

    // Clicking Check-Out before Check-In must show guidance banner without opening form
    fireEvent.click(checkoutBtn);
    expect(
      await screen.findByText(/complete today's Check-In first/i)
    ).toBeTruthy();
    expect(screen.queryByTestId('open-camera-btn')).toBeNull();

    // Clicking Check-In while outside strict 200m geofence must block Submit & Camera from DOM
    fireEvent.click(checkinBtn);
    expect(await screen.findByTestId('geofence-blocking-error')).toBeTruthy();
    expect(screen.queryByTestId('submit-attendance-btn')).toBeNull();
    expect(screen.queryByTestId('open-camera-btn')).toBeNull();

    // Now move inside 200m and click Refresh GPS
    const gpsSpy = vi
      .spyOn(antiCheat, 'acquireVerifiedLocation')
      .mockResolvedValue(makeGpsResult({ lat: 17.40365, lng: 78.51445 }));

    fireEvent.click(screen.getByRole('button', { name: /Refresh GPS/i }));
    expect(await screen.findByTestId('open-camera-btn')).toBeTruthy();
    expect(screen.queryByTestId('geofence-blocking-error')).toBeNull();

    // Changing school dropdown must NOT re-trigger acquireVerifiedLocation unnecessarily,
    // and selecting an outside-200m school must lock/unmount camera & submit dynamically.
    const countBeforeSchoolSwitch = gpsSpy.mock.calls.length;
    const schoolSelect = screen.getByLabelText(/School \/ HQ Location/i);
    fireEvent.change(schoolSelect, { target: { value: 'sch-sage' } });
    expect(gpsSpy.mock.calls.length).toBe(countBeforeSchoolSwitch);
    expect(screen.getByTestId('geofence-blocking-error')).toBeTruthy();
    expect(screen.queryByTestId('open-camera-btn')).toBeNull();

    // Switch back to HSG HQ (inside 200m) and open fresh camera control
    fireEvent.change(schoolSelect, { target: { value: 'sch-hq' } });
    fireEvent.click(await screen.findByTestId('open-camera-btn'));
    const videoEl = await waitFor(() => {
      const v = container.querySelector('video');
      expect(v).toBeTruthy();
      return v as HTMLVideoElement;
    });
    fireEvent.loadedData(videoEl);

    const flipBtn = await screen.findByTestId('flip-camera-btn');
    expect(screen.getByText('Selfie (Front)')).toBeTruthy();
    fireEvent.click(flipBtn);

    await waitFor(() => {
      expect(getUserMediaSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          video: expect.objectContaining({
            facingMode: { exact: 'environment' },
          }),
        })
      );
      expect(screen.getByText('Rear Camera')).toBeTruthy();
    });

    const videoElAfterFlip = container.querySelector('video') as HTMLVideoElement;
    fireEvent.loadedMetadata(videoElAfterFlip);

    const captureBtn = await screen.findByTestId('capture-selfie-btn');
    fireEvent.click(captureBtn);

    const retakeBtn = await screen.findByTestId('retake-photo-btn');
    expect(screen.getByTestId('flip-retake-camera-btn')).toBeTruthy();
    const submitBtn = screen.getByTestId('submit-attendance-btn');
    expect(submitBtn.textContent).toMatch(/Submit Check-In/i);

    // Verify Retake reopens camera cleanly
    fireEvent.click(retakeBtn);
    const videoAfterRetake = await waitFor(
      () => container.querySelector('video') as HTMLVideoElement
    );
    fireEvent.canPlay(videoAfterRetake);
    fireEvent.click(await screen.findByTestId('capture-selfie-btn'));

    const savedCheckinRecord: AttendanceRecord = {
      id: 'att-today-1',
      employee_id: EMPLOYEE_PROFILE.id,
      school_id: 'sch-hq',
      attendance_date: '2026-12-13',
      attendance_type: 'full_day',
      checkin_at: '2026-12-13T04:00:00.000Z',
      checkin_lat: 17.40365,
      checkin_lng: 78.51445,
      checkin_accuracy: 12,
      checkin_distance_m: 8,
      checkin_photo_path: 'uid-staff-1/2026-12-13/checkin-1.jpg',
      checkin_geofence_status: 'inside',
      checkout_at: null,
      checkout_lat: null,
      checkout_lng: null,
      checkout_accuracy: null,
      checkout_distance_m: null,
      checkout_photo_path: null,
      checkout_geofence_status: null,
      risk_score: 0,
      flags: {},
    };

    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(
      savedCheckinRecord
    );
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([
      savedCheckinRecord,
    ]);
    const submitSpy = vi
      .spyOn(dataClient, 'submitAttendanceAction')
      .mockResolvedValue({
        success: true,
        record: savedCheckinRecord,
        distanceMeters: 8,
        geofenceStatus: 'inside',
        error: null,
        alertTriggered: false,
      });

    fireEvent.click(await screen.findByTestId('submit-attendance-btn'));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'checkin',
          schoolId: 'sch-hq',
          attendanceType: 'full_day',
          isMockGps: false,
        })
      );
      expect(screen.getAllByText(/Check-In recorded at/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByTestId('submit-attendance-btn')).toBeNull();
      expect(
        screen.getByTestId('attendance-coordination-success').textContent
      ).toContain('thank you for your coordination');
    });

    // Duplicate Check-In click must inform user instead of resetting form
    fireEvent.click(screen.getByTestId('staff-checkin-btn'));
    expect(
      await screen.findByText(/Today's Check-In was already recorded at/i)
    ).toBeTruthy();

    // Test 3 History buttons filter & View Photo fallback recovery
    const fullOnlyRec: AttendanceRecord = {
      ...savedCheckinRecord,
      id: 'att-old-1',
      attendance_date: '2026-12-12',
      checkout_at: '2026-12-12T11:30:00.000Z',
      checkout_photo_path: 'uid-staff-1/2026-12-12/checkout-1.jpg',
      checkout_distance_m: 15,
      checkout_geofence_status: 'inside',
    };
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([
      savedCheckinRecord,
      fullOnlyRec,
    ]);

    // Quick history shortcuts jump straight to the dedicated History tab
    // showing Today's Attendance first + filtered history panel below
    fireEvent.click(screen.getByTestId('staff-checkout-history-btn'));
    expect(screen.getByTestId('todays-attendance-box')).toBeTruthy();
    const checkoutPanel = await screen.findByTestId('staff-history-checkout');
    expect(within(checkoutPanel).getByText(/Check-Out History \(1\)/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId('history-filter-checkin'));
    const checkinPanel = await screen.findByTestId('staff-history-checkin');
    expect(within(checkinPanel).getByText(/Check-In History \(2\)/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId('history-filter-full'));
    const fullPanel = await screen.findByTestId('staff-history-full');
    expect(within(fullPanel).getByText(/Full Attendance History \(2\)/i)).toBeTruthy();

    // Test photo fallback when signed URL errors in <img>
    vi.spyOn(dataClient, 'resolveSelfieDisplayUrl').mockResolvedValue(
      'https://broken.test/signed.jpg'
    );
    const dlSpy = vi
      .spyOn(dataClient, 'downloadSelfieObjectUrl')
      .mockResolvedValue('blob:recovered-photo-url');

    const viewBtns = within(fullPanel).getAllByRole('button', {
      name: /View Photo/i,
    });
    fireEvent.click(viewBtns[0]);
    const modalImg = (await screen.findByAltText(
      'Check-in selfie'
    )) as HTMLImageElement;
    expect(modalImg.getAttribute('src')).toBe('https://broken.test/signed.jpg');
    fireEvent.error(modalImg);

    await waitFor(() => {
      expect(dlSpy).toHaveBeenCalled();
      expect(modalImg.getAttribute('src')).toBe('blob:recovered-photo-url');
    });
  }, 15_000);

  it('EmployeePortal: shows loading state before rendering ProfileSetupCard for unlinked staff and locks mock GPS submissions', async () => {
    let resolveSchools!: (rows: School[]) => void;
    vi.spyOn(dataClient, 'listSchools').mockImplementation(
      () =>
        new Promise<School[]>((resolve) => {
          resolveSchools = resolve;
        })
    );

    render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: null,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    // Must not flash empty ProfileSetupCard before schools arrive; renders Skeleton Loader
    expect(screen.getByTestId('skeleton-card')).toBeTruthy();
    expect(screen.queryByText(/Complete Staff Profile Setup/i)).toBeNull();

    resolveSchools(SAMPLE_SCHOOLS);
    expect(
      await screen.findByText(/Complete Staff Profile Setup/i)
    ).toBeTruthy();

    cleanup();

    // Verify Mock GPS detection immediately locks Submit & creates critical alert
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue(
      makeGpsResult({
        status: 'mock_detected',
        isMock: true,
        flags: ['native_mock_flag'],
        reason: 'Mock or fake GPS location detected.',
      })
    );

    render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    fireEvent.click(await screen.findByTestId('staff-checkin-btn'));
    const lockBox = await screen.findByTestId('geofence-blocking-error');
    expect(lockBox.textContent).toMatch(/Mock or fake GPS/i);
    expect(screen.queryByTestId('submit-attendance-btn')).toBeNull();
  });

  it('AdminPortal & Settings Modal: renders 6 tabs without Setup & Connectors, adds & deletes admin emails with self/last protections', async () => {
    let currentAdmins: AdminEmail[] = [
      {
        id: 'adm-self',
        email: 'hindustanscoutsandguidestg@gmail.com',
        created_at: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'adm-other',
        email: 'snehith.hindhustanscouts@gmail.com',
        created_at: '2026-12-02T00:00:00.000Z',
      },
    ];

    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([
      {
        id: 'legacy-toggle-alert',
        employee_id: EMPLOYEE_PROFILE.id,
        email: EMPLOYEE_PROFILE.email,
        alert_type: 'rapid_toggle_anomaly' as unknown as 'mock_gps_detected',
        severity: 'high',
        title: 'Rapid App / Camera Toggle Anomaly',
        description: 'Legacy toggle alert',
        school_id: null,
        distance_meters: null,
        metadata: {},
        resolved: false,
        resolved_at: null,
        created_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(dataClient, 'listHolidays').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([
      {
        id: 'daily-1',
        employee_id: EMPLOYEE_PROFILE.id,
        email: EMPLOYEE_PROFILE.email,
        summary_date: new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kolkata',
        }).format(new Date()),
        app_opens: 7,
        app_closes: 2,
        app_resumes: 0,
        app_backgrounds: 0,
        camera_opens: 1,
        camera_cancels: 0,
        photo_captures: 1,
        gps_acquisitions: 2,
        geofence_blocks: 0,
        mock_gps_triggers: 0,
        security_override_attempts: 0,
        checkin_submits: 1,
        checkout_submits: 0,
        first_event_at: new Date().toISOString(),
        last_event_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    const rollupSpy = vi
      .spyOn(dataClient, 'runTelemetryRollup')
      .mockResolvedValue({
        success: true,
        retention_days: 30,
        cutoff_date: '2026-11-13',
        target_month: '2026-12',
        daily_rows_upserted: 3,
        monthly_rows_upserted: 1,
        deleted_telemetry_rows: 18,
        remaining_telemetry_rows: 4,
      });
    vi.spyOn(dataClient, 'listAdminEmails').mockImplementation(
      async () => currentAdmins
    );
    const addAdminSpy = vi
      .spyOn(dataClient, 'addAdminEmail')
      .mockImplementation(async (raw: string) => {
        const added: AdminEmail = {
          id: 'adm-added',
          email: raw.trim().toLowerCase(),
          created_at: new Date().toISOString(),
        };
        currentAdmins = [...currentAdmins, added];
        return added;
      });
    const delAdminSpy = vi
      .spyOn(dataClient, 'deleteAdminEmail')
      .mockImplementation(async (id: string) => {
        currentAdmins = currentAdmins.filter((a) => a.id !== id);
      });

    const refreshCfgSpy = vi.fn(async () => {});
    const updateCfgSpy = vi
      .spyOn(dataClient, 'updateAppConfig')
      .mockImplementation(async (patch) => ({
        ...APP_CONFIG,
        ...patch,
      }));

    render(
      React.createElement(AdminPortal, {
        session: ADMIN_SESSION,
        appConfig: APP_CONFIG,
        onRefreshConfig: refreshCfgSpy,
        onSignOut: () => {},
      })
    );

    // Must not render Setup & Connectors or legacy rapid_toggle_anomaly anywhere
    expect(await screen.findByText(/State Headquarters Overview/i)).toBeTruthy();
    expect(screen.queryByText(/Setup & Connectors/i)).toBeNull();
    expect(screen.queryByText(/rapid_toggle_anomaly/i)).toBeNull();
    expect(screen.queryByText(/Rapid App \/ Camera Toggle Anomaly/i)).toBeNull();
    expect(screen.getByTestId('admin-tab-schools')).toBeTruthy();
    expect(screen.getByTestId('admin-tab-register')).toBeTruthy();
    expect(screen.getByTestId('admin-tab-metrics')).toBeTruthy();
    expect(screen.getByTestId('admin-tab-report')).toBeTruthy();
    expect(screen.getByTestId('admin-tab-calendar')).toBeTruthy();
    expect(screen.getByTestId('admin-tab-staff')).toBeTruthy();
    expect(screen.queryByTestId('admin-tab-monthly')).toBeNull();

    // Profile Metrics shows "All Employees" option alongside individual employee selection,
    // without Chronological Audit Timeline, Immutable Governance Audit Log, embedded Calendar, or embedded Monthly Report
    fireEvent.click(screen.getByTestId('admin-tab-metrics'));
    expect(
      await screen.findByTestId('all-employees-metrics-banner')
    ).toBeTruthy();
    expect(
      screen.getByTestId('all-employees-metrics-breakdown')
    ).toBeTruthy();
    expect(
      screen.queryByText(/Chronological Audit Timeline/i)
    ).toBeNull();
    expect(
      screen.queryByTestId('immutable-audit-log-panel')
    ).toBeNull();
    expect(
      screen.queryByTestId('profile-metrics-monthly-report')
    ).toBeNull();
    expect(
      screen.queryByTestId('attendance-calendar-panel')
    ).toBeNull();

    // Compacted daily telemetry keeps App Opens (7) intact and Refresh Daily Summary works cleanly
    expect(screen.getAllByText('7').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('refresh-daily-summary-btn'));
    await waitFor(() => {
      expect(rollupSpy).toHaveBeenCalled();
      expect(
        screen.getByText(/Supabase summaries updated \(3 daily, 1 monthly rows\)/i)
      ).toBeTruthy();
    });

    // Switch Select Employee from All Employees to single employee & verify identity bar
    const empSelect = screen.getByLabelText(/Select employee/i) as HTMLSelectElement;
    expect(
      within(empSelect).getByRole('option', { name: /All Employees/i })
    ).toBeTruthy();
    fireEvent.change(empSelect, { target: { value: EMPLOYEE_PROFILE.id } });
    await waitFor(() => {
      expect(screen.queryByTestId('all-employees-metrics-banner')).toBeNull();
    });
    expect(
      screen.getAllByText(new RegExp(EMPLOYEE_PROFILE.hsg_id)).length
    ).toBeGreaterThanOrEqual(2);
    fireEvent.change(empSelect, { target: { value: '__ALL__' } });
    expect(
      await screen.findByTestId('all-employees-metrics-banner')
    ).toBeTruthy();

    // Dedicated Monthly Report tab sits right beside Profile Metrics
    fireEvent.click(screen.getByTestId('admin-tab-report'));
    expect(
      await screen.findByText(/Monthly Working-Day Attendance Report/i)
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('admin-tab-overview'));

    // Open Admin Settings modal (defaults to Section 1: Attendance & Schedule)
    fireEvent.click(screen.getByTestId('admin-settings-button'));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Attendance & Schedule' })
    ).toBeTruthy();

    expect(
      within(dialog).queryByLabelText(/Minimum Full-Day Shift/i)
    ).toBeNull();
    fireEvent.change(
      within(dialog).getByLabelText(/Last Check-In Cutoff \(IST\)/i),
      { target: { value: '09:15' } }
    );
    fireEvent.change(
      within(dialog).getByLabelText(/Full-Day Check-Out After Timing \(IST\)/i),
      { target: { value: '16:00' } }
    );
    fireEvent.change(
      within(dialog).getByLabelText(/Working Days Schedule/i),
      { target: { value: 'mon_fri' } }
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: /Save Attendance Rules/i })
    );

    await waitFor(() => {
      expect(updateCfgSpy).toHaveBeenCalledWith({
        checkin_cutoff_ist: '09:15',
        full_day_checkout_after_ist: '16:00',
        working_days_mode: 'mon_fri',
      });
      expect(refreshCfgSpy).toHaveBeenCalled();
    });

    // Switch to Section 2: GPS & Geofence Tuning
    fireEvent.click(within(dialog).getByTestId('settings-nav-geofence'));
    expect(
      await within(dialog).findByRole('heading', { name: 'GPS & Geofence' })
    ).toBeTruthy();

    fireEvent.change(
      within(dialog).getByLabelText(/Max GPS Accuracy Limit/i),
      { target: { value: '250' } }
    );
    fireEvent.click(
      within(dialog).getByRole('switch', {
        name: /Allow Field Profile Editing/i,
      })
    );
    fireEvent.click(
      within(dialog).getByTestId('setting-enforce-assigned-school-switch')
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: /Save GPS & Geofence/i })
    );

    await waitFor(() => {
      expect(updateCfgSpy).toHaveBeenCalledWith({
        max_gps_accuracy_meters: 250,
        default_geofence_radius_m: 200,
        onboarding_mode: 'auto_lock',
        allow_field_profile_edit: true,
        enforce_assigned_school: true,
      });
    });

    // Switch to Section 3: Telemetry & Storage Archival
    fireEvent.click(within(dialog).getByTestId('settings-nav-storage'));
    expect(
      await within(dialog).findByRole('heading', {
        name: 'Telemetry & Storage',
      })
    ).toBeTruthy();

    // Verification Selfie Preservation line & option and manual cleanup/digest/weekly buttons stay removed
    expect(
      within(dialog).queryByText(/Verification Selfie Preservation/i)
    ).toBeNull();
    expect(
      within(dialog).queryByText(/Permanent · Never Expires/i)
    ).toBeNull();
    expect(
      within(dialog).queryByTestId('settings-cleanup-selfies-btn')
    ).toBeNull();
    expect(
      within(dialog).queryByTestId('settings-prune-now-btn')
    ).toBeNull();
    expect(
      within(dialog).queryByTestId('settings-send-digest-btn')
    ).toBeNull();
    expect(
      within(dialog).queryByTestId('settings-run-weekly-reports-btn')
    ).toBeNull();

    fireEvent.change(
      within(dialog).getByLabelText(/Hot Telemetry Window Before Firebase Transfer/i),
      { target: { value: '15' } }
    );
    fireEvent.click(
      within(dialog).getByTestId('setting-nightly-digest-switch')
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: /Save Storage & Mail Policy/i })
    );
    await waitFor(() => {
      expect(updateCfgSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          telemetry_retention_days: 15,
          nightly_digest_enabled: true,
        })
      );
    });

    // Switch to Section 4: Admin Access
    fireEvent.click(within(dialog).getByTestId('settings-nav-access'));
    expect(
      await within(dialog).findByRole('heading', { name: 'Admin Access' })
    ).toBeTruthy();

    // Active self row must show 'Active Self' with no delete button
    expect(within(dialog).getByText('Active Self')).toBeTruthy();

    // Add new admin email (with uppercase/whitespace normalization)
    const emailInput = within(dialog).getByLabelText(
      /Authorize New Admin Gmail ID/i
    );
    fireEvent.change(emailInput, {
      target: { value: '  Coordinator.TG@GMAIL.COM  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Add Admin/i }));

    await waitFor(() => {
      expect(addAdminSpy).toHaveBeenCalledWith('coordinator.tg@gmail.com');
      expect(
        within(dialog).getByText('coordinator.tg@gmail.com')
      ).toBeTruthy();
    });

    // Delete secondary admin cleanly via inline Confirm Delete
    fireEvent.click(
      within(dialog).getByLabelText(
        'Delete admin snehith.hindhustanscouts@gmail.com'
      )
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: /Confirm Delete/i })
    );

    await waitFor(() => {
      expect(delAdminSpy).toHaveBeenCalledWith('adm-other');
      expect(
        within(dialog).queryByText('snehith.hindhustanscouts@gmail.com')
      ).toBeNull();
    });
  });

  it('AttendanceRegisterTab: defaults to Today (IST) with All Archive & pagination controls, letterhead PDF, and recovers broken selfie URL + Retry', async () => {
    const todayRecDate = getIstDateString();
    const rec: AttendanceRecord = {
      id: 'att-reg-1',
      employee_id: EMPLOYEE_PROFILE.id,
      school_id: 'sch-hq',
      attendance_date: todayRecDate,
      attendance_type: 'full_day',
      checkin_at: `${todayRecDate}T04:15:00.000Z`,
      checkin_lat: 17.4036,
      checkin_lng: 78.5144,
      checkin_accuracy: 10,
      checkin_distance_m: 5,
      checkin_photo_path: 'uid-staff-1/checkin.jpg',
      checkin_geofence_status: 'inside',
      checkout_at: `${todayRecDate}T11:15:00.000Z`,
      checkout_lat: 17.4036,
      checkout_lng: 78.5144,
      checkout_accuracy: 11,
      checkout_distance_m: 6,
      checkout_photo_path: 'uid-staff-1/checkout.jpg',
      checkout_geofence_status: 'inside',
      risk_score: 0,
      flags: {},
    };
    const oldRec: AttendanceRecord = {
      ...rec,
      id: 'att-reg-old',
      attendance_date: '2025-01-10',
      checkin_at: '2025-01-10T04:15:00.000Z',
      checkout_at: '2025-01-10T11:15:00.000Z',
    };

    vi.spyOn(dataClient, 'resolveSelfieDisplayUrl')
      .mockResolvedValueOnce('https://broken-signed.test/checkin.jpg')
      .mockRejectedValueOnce(new Error('Storage policy denied for checkout'));

    const dlSpy = vi
      .spyOn(dataClient, 'downloadSelfieObjectUrl')
      .mockResolvedValue('blob:admin-fallback-checkin');

    render(
      React.createElement(AttendanceRegisterTab, {
        records: [rec, oldRec],
        employees: [EMPLOYEE_PROFILE],
        schools: SAMPLE_SCHOOLS,
        checkinCutoffIst: '09:30',
        onRefresh: async () => {},
      })
    );

    // Today (IST) is active by default so old 2025 record is excluded until All Archive is clicked
    expect(screen.getByText(/Showing/i).textContent).toContain('1');
    expect(
      screen.getByText(/Official Daily Staff Attendance Register/i)
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('register-window-all'));
    expect(screen.getByText(/Showing/i).textContent).toContain('2');
    fireEvent.click(screen.getByTestId('register-window-today'));
    expect(screen.getByText(/Showing/i).textContent).toContain('1');

    // 04:15 UTC is 09:45 IST (> 09:30 cutoff), so Late badge must display cleanly
    expect(screen.getByText('Late')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /View Selfies/i }));

    // Checkout error must be surfaced cleanly with Retry button without crashing Check-In
    expect(
      await screen.findByText('Storage policy denied for checkout')
    ).toBeTruthy();
    const checkinImg = screen.getByAltText(
      'Check-in live selfie'
    ) as HTMLImageElement;
    fireEvent.error(checkinImg);

    await waitFor(() => {
      expect(dlSpy).toHaveBeenCalledWith('uid-staff-1/checkin.jpg');
      expect(checkinImg.getAttribute('src')).toBe('blob:admin-fallback-checkin');
    });

    // Selecting Check-In selfie opens the Full-Page Lightbox Viewer with Close button
    fireEvent.click(screen.getByTestId('selfie-checkin-expand-trigger'));
    const fullScreenModal = await screen.findByTestId('selfie-fullscreen-modal');
    expect(
      within(fullScreenModal).getByTestId('selfie-fullscreen-img').getAttribute('src')
    ).toBe('blob:admin-fallback-checkin');
    fireEvent.click(
      within(fullScreenModal).getByTestId('selfie-fullscreen-close-btn')
    );
    await waitFor(() => {
      expect(screen.queryByTestId('selfie-fullscreen-modal')).toBeNull();
    });
  });

  it('SchoolsManagerTab: supports active search/coordinate lookup and inline Delete -> Delete + Logs cascade flow', async () => {
    const deleteSpy = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('SCHOOL_HAS_ATTENDANCE: Linked records'), {
          code: 'SCHOOL_HAS_ATTENDANCE',
        })
      )
      .mockResolvedValueOnce(undefined);

    render(
      React.createElement(SchoolsManagerTab, {
        schools: SAMPLE_SCHOOLS,
        defaultRadiusMeters: 200,
        onCreateSchool: async () => {},
        onUpdateSchool: async () => {},
        onDeleteSchool: deleteSpy,
        onRefresh: async () => {},
      })
    );

    // Search by pasted coordinates and apply suggestion
    const searchInput = screen.getByPlaceholderText(/Search school, locality/i);
    fireEvent.change(searchInput, { target: { value: '17.4092, 78.6275' } });

    const listbox = await screen.findByRole('listbox');
    const option = within(listbox).getByRole('option');
    fireEvent.click(option);

    expect(screen.getByText(/17\.409200, 78\.627500/i)).toBeTruthy();

    // First delete hits FK SCHOOL_HAS_ATTENDANCE -> offers Deactivate and Delete + Logs
    fireEvent.click(screen.getByLabelText('Delete Sage School Medipalli'));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Delete/i }));

    const forceDeleteBtn = await screen.findByRole('button', {
      name: /Delete \+ Logs/i,
    });
    expect(screen.getByRole('button', { name: /Deactivate/i })).toBeTruthy();
    expect((forceDeleteBtn as HTMLButtonElement).disabled).toBe(true);

    // Must type DELETE before force delete unlocks
    fireEvent.change(screen.getByTestId('force-delete-confirm-input'), {
      target: { value: 'DELETE' },
    });
    expect((forceDeleteBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(forceDeleteBtn);
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenNthCalledWith(1, 'sch-sage', undefined);
      expect(deleteSpy).toHaveBeenNthCalledWith(2, 'sch-sage', {
        force: true,
        confirmPhrase: 'DELETE',
      });
    });
  });

  it('AppUpdateBanner: renders centered in-app update pop-up on native Android with background download and remind-later snooze', async () => {
    window.localStorage.removeItem('hsg_app_update_snooze_v1');
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    vi.spyOn(appUpdater, 'checkForNativeAppUpdate').mockResolvedValue({
      currentVersionName: '1.2.0',
      currentVersionCode: 3,
      latestVersionName: '1.2.7',
      latestVersionCode: 10,
      downloadUrl:
        'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-telangana-latest.apk',
      releasePageUrl: 'https://github.com/siddarthpatelkama/hsg/releases',
      notes: 'Centered in-app updater and background download.',
      forceUpdate: false,
    });
    const inAppDlSpy = vi
      .spyOn(appUpdater, 'startInAppApkDownload')
      .mockResolvedValue({ started: true });
    vi.spyOn(appUpdater, 'addInAppUpdateProgressListener').mockResolvedValue(
      async () => {}
    );
    const openExtSpy = vi
      .spyOn(dataClient, 'openExternalDownloadUrl')
      .mockResolvedValue(undefined);

    render(React.createElement(AppUpdateBanner));

    const modal = await screen.findByTestId('app-update-banner');
    expect(modal.className).toContain('justify-center');
    expect(modal.textContent).toMatch(/v1\.2\.7 \(Build 10\)/);
    expect(screen.getByTestId('app-update-remind-later-btn')).toBeTruthy();

    fireEvent.click(screen.getByTestId('app-update-now-btn'));
    await waitFor(() => {
      expect(inAppDlSpy).toHaveBeenCalledWith(
        'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-telangana-latest.apk'
      );
    });
    expect(openExtSpy).not.toHaveBeenCalled();

    // Minimizes cleanly to background pill during in-app download
    expect(await screen.findByTestId('app-update-progress-box')).toBeTruthy();
    fireEvent.click(screen.getByTestId('app-update-background-btn'));
    expect(await screen.findByTestId('app-update-bg-pill')).toBeTruthy();

    // Reopen from background pill and snooze via "Update, remind me later"
    fireEvent.click(screen.getByTestId('app-update-bg-pill'));
    await waitFor(() => {
      expect(screen.getByTestId('app-update-banner')).toBeTruthy();
    });
    cleanup();

    render(React.createElement(AppUpdateBanner));
    await screen.findByTestId('app-update-banner');
    fireEvent.click(screen.getByTestId('app-update-remind-later-btn'));
    expect(screen.queryByTestId('app-update-banner')).toBeNull();
    expect(appUpdater.isAppUpdateSnoozed(10)).toBe(true);
    expect(appUpdater.isAppUpdateSnoozed(11)).toBe(false);
    window.localStorage.removeItem('hsg_app_update_snooze_v1');
  });

  it('EmployeePortal: unlocks Half-Day switching on Check-Out and persists captured selfie draft in sessionStorage until Discard or Submit', async () => {
    setupMockCanvasAndMedia();
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue(
      makeGpsResult({ lat: 17.40365, lng: 78.51445 })
    );

    const { container: c1 } = render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    const openCamAndCapture = async (root: HTMLElement) => {
      fireEvent.click(await screen.findByTestId('open-camera-btn'));
      const videoEl = await waitFor(() => {
        const v = root.querySelector('video');
        expect(v).toBeTruthy();
        return v as HTMLVideoElement;
      });
      fireEvent.loadedMetadata(videoEl);
      fireEvent.click(await screen.findByTestId('capture-selfie-btn'));
      expect(await screen.findByText(/Watermarked photo ready/i)).toBeTruthy();
    };

    fireEvent.click(await screen.findByTestId('staff-checkin-btn'));
    await openCamAndCapture(c1);

    // Close Check-In card -> saved draft badge must appear on Check-In button, and reopen restores photo
    fireEvent.click(screen.getByRole('button', { name: /^Close$/i }));
    expect(
      await screen.findByText(/Saved selfie draft ready · tap to resume/i)
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('staff-checkin-btn'));
    expect(await screen.findByText(/Watermarked photo ready/i)).toBeTruthy();

    // Simulate closing/reopening view within the same app session -> resumes mid-action with photo
    cleanup();
    const { container: c2 } = render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );
    expect(await screen.findByText(/Watermarked photo ready/i)).toBeTruthy();

    // Explicit Discard clears photo draft from sessionStorage
    fireEvent.click(screen.getByTestId('discard-photo-btn'));
    expect(screen.queryByText(/Watermarked photo ready/i)).toBeNull();
    cleanup();

    // Now verify Half-Day selection is UNLOCKED on Check-Out and submitted cleanly
    const existingCheckin: AttendanceRecord = {
      id: 'att-checked-in',
      employee_id: EMPLOYEE_PROFILE.id,
      attendance_date: new Date().toISOString().slice(0, 10),
      school_id: 'sch-hq',
      attendance_type: 'full_day',
      checkin_at: new Date(Date.now() - 45 * 60_000).toISOString(),
      checkin_lat: 17.40365,
      checkin_lng: 78.51445,
      checkin_accuracy: 10,
      checkin_distance_m: 6,
      checkin_geofence_status: 'inside',
      checkin_photo_path: 'uid-staff-1/checkin.jpg',
      checkout_at: null,
      checkout_lat: null,
      checkout_lng: null,
      checkout_accuracy: null,
      checkout_distance_m: null,
      checkout_geofence_status: null,
      checkout_photo_path: null,
      risk_score: 0,
      flags: {},
    };
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(existingCheckin);
    const submitSpy = vi
      .spyOn(dataClient, 'submitAttendanceAction')
      .mockResolvedValue({
        success: true,
        distanceMeters: 6,
        geofenceStatus: 'inside',
        error: null,
        record: {
          ...existingCheckin,
          attendance_type: 'half_day',
          checkout_at: new Date().toISOString(),
        },
        alertTriggered: false,
      });

    const { container: c3 } = render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    fireEvent.click(await screen.findByTestId('staff-checkout-btn'));
    const halfDayBtn = (await screen.findByTestId(
      'attendance-type-half_day'
    )) as HTMLButtonElement;
    expect(halfDayBtn.disabled).toBe(false);
    fireEvent.click(halfDayBtn);

    await openCamAndCapture(c3);
    void c2;
    fireEvent.click(await screen.findByTestId('submit-attendance-btn'));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'checkout',
          attendanceType: 'half_day',
        })
      );
    });
  });

  it('LoginPage & LegalPage: expose public /privacy and /terms navigation with explicit Google Sign-In data notice', () => {
    const openLegalSpy = vi.fn();
    render(
      React.createElement(LoginPage, {
        onGoogleSignIn: async () => {},
        onOpenLegal: openLegalSpy,
      })
    );

    const privacyLink = screen.getByRole('link', { name: 'Privacy Policy' });
    const termsLink = screen.getByRole('link', { name: 'Terms of Service' });
    expect(privacyLink.getAttribute('href')).toBe('/privacy');
    expect(termsLink.getAttribute('href')).toBe('/terms');

    fireEvent.click(privacyLink);
    expect(openLegalSpy).toHaveBeenCalledWith('privacy');
    cleanup();

    render(
      React.createElement(LegalPage, {
        doc: 'privacy',
        onNavigateHome: () => {},
        onSwitchDoc: () => {},
      })
    );
    expect(
      screen.getByText(/strictly for authentication and account management/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/not share or sell this data to third parties/i)
    ).toBeTruthy();
  });

  it('App /health route renders frontend health checkpoint without triggering authentication or telemetry_events', () => {
    const telemetrySpy = vi
      .spyOn(dataClient, 'recordTelemetry')
      .mockResolvedValue(undefined);
    const prevPath = window.location.pathname;
    window.history.pushState({}, '', '/health');

    try {
      render(React.createElement(App));
      expect(screen.getByTestId('frontend-health-screen')).toBeTruthy();
      expect(screen.getByText(/Service status:/i)).toBeTruthy();
      expect(telemetrySpy).not.toHaveBeenCalled();
    } finally {
      window.history.pushState({}, '', prevPath || '/');
    }
  });

  it('EmployeePortal & AdminPortal: locks attendance completely on declared holidays, renders color-coded Calendar on both pages, and declares holidays/working days', async () => {
    const todayIst = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
    }).format(new Date());
    const monthPrefix = todayIst.slice(0, 7);

    // Pick a deterministic past date in the current month for Half-Day vs Declared Holiday assertions
    const day01 = `${monthPrefix}-01`;
    const day02 = `${monthPrefix}-02`;

    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([
      {
        id: 'rec-01',
        employee_id: EMPLOYEE_PROFILE.id,
        school_id: 'sch-hq',
        attendance_date: day01,
        attendance_type: 'half_day',
        checkin_at: `${day01}T04:00:00.000Z`,
        checkin_lat: 17.4036,
        checkin_lng: 78.5144,
        checkin_accuracy: 10,
        checkin_distance_m: 5,
        checkin_photo_path: 'uid-staff-1/checkin.jpg',
        checkin_geofence_status: 'inside',
        checkout_at: `${day01}T08:00:00.000Z`,
        checkout_lat: 17.4036,
        checkout_lng: 78.5144,
        checkout_accuracy: 10,
        checkout_distance_m: 5,
        checkout_photo_path: 'uid-staff-1/checkout.jpg',
        checkout_geofence_status: 'inside',
        risk_score: 0,
        flags: {},
      },
    ]);
    vi.spyOn(dataClient, 'listHolidays').mockResolvedValue([
      {
        id: 'hol-today',
        holiday_date: todayIst,
        name: 'Telangana Formation Holiday Test',
        created_at: new Date().toISOString(),
      },
      {
        id: 'hol-02',
        holiday_date: day02,
        name: 'Regional Festival',
        created_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(dataClient, 'listWorkingDayOverrides').mockResolvedValue([]);

    render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    // 1. Declared holiday today completely disables Check-In & Check-Out
    expect(await screen.findByTestId('holiday-lock-banner')).toBeTruthy();
    expect(
      screen.getByText(/Complete Holiday Today — Telangana Formation Holiday Test/i)
    ).toBeTruthy();
    expect((screen.getByTestId('staff-checkin-btn') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('staff-checkout-btn') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('open-camera-btn')).toBeNull();

    // 2. Staff opens Calendar button and sees Green (Half Day), Gray Blank Holiday, and Day Details
    fireEvent.click(screen.getByTestId('staff-calendar-btn'));
    const staffCal = await screen.findByTestId('attendance-calendar-panel');
    const tileDay01 = within(staffCal).getByTestId(`cal-day-${day01}`);
    const tileToday = within(staffCal).getByTestId(`cal-day-${todayIst}`);
    expect(tileDay01.getAttribute('data-status')).toBe('present_half');
    expect(tileToday.getAttribute('data-status')).toBe('holiday');
    // Gray holiday tile must remain blank (no status text inside tile)
    expect(tileToday.textContent?.replace(/[^a-zA-Z]/g, '')).toBe('');

    // Selecting Day 01 displays full Half-Day attendance & school details
    fireEvent.click(tileDay01);
    const dayDetail = within(staffCal).getByTestId('calendar-day-detail');
    expect(within(dayDetail).getByText(/Present · Half Day/i)).toBeTruthy();
    expect(
      within(dayDetail).getByText(/HSG Telangana State Headquarters/i)
    ).toBeTruthy();
    expect(within(dayDetail).getByText(/09:30:00 am/i)).toBeTruthy();
    cleanup();

    // 3. Admin Portal Calendar button -> Declare Today Working Day + Declare Holiday on selected date
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([
      {
        id: 'adm-1',
        email: ADMIN_SESSION.email,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ]);
    const setWorkingSpy = vi
      .spyOn(dataClient, 'setWorkingDayOverride')
      .mockResolvedValue({
        id: 'ovr-new',
        override_date: todayIst,
        reason: 'State HQ Declared Working Day',
        created_at: new Date().toISOString(),
      });
    const addHolidaySpy = vi
      .spyOn(dataClient, 'addHoliday')
      .mockResolvedValue({
        id: 'hol-new',
        holiday_date: day02,
        name: 'Admin Camp Off',
        created_at: new Date().toISOString(),
      });

    render(
      React.createElement(AdminPortal, {
        session: ADMIN_SESSION,
        appConfig: APP_CONFIG,
        onRefreshConfig: async () => {},
        onSignOut: () => {},
      })
    );

    fireEvent.click(await screen.findByTestId('admin-tab-calendar'));
    const adminCal = await screen.findByTestId('attendance-calendar-panel');
    fireEvent.click(within(adminCal).getByTestId('declare-today-working-btn'));

    await waitFor(() => {
      expect(setWorkingSpy).toHaveBeenCalledWith({
        override_date: todayIst,
        reason: 'State HQ Declared Working Day',
      });
    });

    fireEvent.click(within(adminCal).getByTestId(`cal-day-${day02}`));
    fireEvent.change(
      within(adminCal).getByPlaceholderText(/Holiday name/i),
      { target: { value: 'Admin Camp Off' } }
    );
    fireEvent.click(within(adminCal).getByTestId('cal-declare-holiday-btn'));

    await waitFor(() => {
      expect(addHolidaySpy).toHaveBeenCalledWith({
        holiday_date: day02,
        name: 'Admin Camp Off',
      });
    });
  });

  it('EmployeePortal & AdminPortal: renders Anonymized Standing Card (#3 of 24), two-tone Full/Half greens, All/None Inspector Modes, Always-Visible Admin Buttons, and Monthly Cultural Themes', async () => {
    const todayIst = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
    }).format(new Date());
    const monthPrefix = todayIst.slice(0, 7);
    const day01 = `${monthPrefix}-01`;
    const day02 = `${monthPrefix}-02`;

    const peerEmployee: Employee = {
      ...EMPLOYEE_PROFILE,
      id: 'emp-2',
      auth_user_id: 'uid-staff-2',
      email: 'peer2@example.org',
      full_name: 'Deepa Reddy',
      hsg_id: 'HSG/TS/000299/2026',
    };

    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listWorkingDayOverrides').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([
      {
        id: 'rec-full-01',
        employee_id: EMPLOYEE_PROFILE.id,
        school_id: 'sch-hq',
        attendance_date: day01,
        attendance_type: 'full_day',
        checkin_at: `${day01}T03:30:00.000Z`,
        checkin_lat: 17.4036,
        checkin_lng: 78.5144,
        checkin_accuracy: 10,
        checkin_distance_m: 5,
        checkin_photo_path: 'uid-staff-1/checkin.jpg',
        checkin_geofence_status: 'inside',
        checkout_at: `${day01}T11:30:00.000Z`,
        checkout_lat: 17.4036,
        checkout_lng: 78.5144,
        checkout_accuracy: 10,
        checkout_distance_m: 5,
        checkout_photo_path: 'uid-staff-1/checkout.jpg',
        checkout_geofence_status: 'inside',
        risk_score: 0,
        flags: {},
      },
      {
        id: 'rec-half-02',
        employee_id: EMPLOYEE_PROFILE.id,
        school_id: 'sch-hq',
        attendance_date: day02,
        attendance_type: 'half_day',
        checkin_at: `${day02}T04:00:00.000Z`,
        checkin_lat: 17.4036,
        checkin_lng: 78.5144,
        checkin_accuracy: 10,
        checkin_distance_m: 5,
        checkin_photo_path: 'uid-staff-1/checkin2.jpg',
        checkin_geofence_status: 'inside',
        checkout_at: `${day02}T08:00:00.000Z`,
        checkout_lat: 17.4036,
        checkout_lng: 78.5144,
        checkout_accuracy: 10,
        checkout_distance_m: 5,
        checkout_photo_path: 'uid-staff-1/checkout2.jpg',
        checkout_geofence_status: 'inside',
        risk_score: 0,
        flags: {},
      },
    ]);
    vi.spyOn(dataClient, 'getMyAttendanceStanding').mockResolvedValue({
      available: true,
      month: monthPrefix,
      designation: 'Scout Master',
      scope_mode: 'designation',
      scope_label: 'Scout Master',
      designation_peer_count: 24,
      total_peers: 24,
      rank: 3,
      peer_avg_pct: 81.0,
      top_peer_pct: 94.4,
      working_days_in_scope: 18,
      days_worked: 16,
      full_days: 16,
      half_days: 0,
      attendance_pct: 88.9,
      score_points: 32,
      current_streak: 9,
      best_streak: 14,
      last_attended_date: day02,
      bridged_holidays_count: 2,
      peer_breakdown: [
        {
          rank: 1,
          is_self: false,
          peer_label: 'Peer Scout Master #1',
          district: 'Warangal',
          days_worked: 18,
          full_days: 17,
          half_days: 1,
          on_time_days: 17,
          attendance_pct: 94.4,
          score_points: 35,
          current_streak: 16,
          best_streak: 16,
          standout_tags: ['94%+ Attendance', '16d Streak'],
        },
        {
          rank: 3,
          is_self: true,
          peer_label: 'You (Arjun Rao)',
          district: 'Hyderabad',
          days_worked: 16,
          full_days: 16,
          half_days: 0,
          on_time_days: 16,
          attendance_pct: 88.9,
          score_points: 32,
          current_streak: 9,
          best_streak: 14,
          standout_tags: ['All Full Days', 'Zero Exceptions'],
        },
      ],
    });

    render(
      React.createElement(EmployeePortal, {
        session: STAFF_SESSION,
        employee: EMPLOYEE_PROFILE,
        appConfig: APP_CONFIG,
        onRefreshProfile: async () => {},
        onSignOut: () => {},
      })
    );

    // Switch to the dedicated Performance tab (Monthly Progress, Streak, Rank)
    fireEvent.click(await screen.findByTestId('scoutmaster-mobile-tab-performance'));

    // 1. Employee Standing Card uses strict "Monthly Progress", "Streak", "Rank" terminology
    const standingCard = await screen.findByTestId('employee-standing-card');
    expect(screen.queryByTestId('scoutmaster-action-box')).toBeNull();
    expect(screen.queryByTestId('todays-attendance-box')).toBeNull();
    expect(standingCard.textContent).not.toMatch(/Fail-Proof Streak/i);
    expect(standingCard.textContent).not.toMatch(/Anonymized Peer Rank/i);
    expect(within(standingCard).getByTestId('employee-progress-headline').textContent).toContain('16 / 18');
    expect(within(standingCard).getByTestId('employee-streak-headline').textContent).toContain('9');
    expect(within(standingCard).getByTestId('employee-rank-headline').textContent).toContain('#3 of 24 Scout Masters');
    // Colleague name must never appear in employee view
    expect(standingCard.textContent).not.toContain('Deepa Reddy');

    // Tapping Streak reveals Streak & Best Streak details; tapping Rank reveals peer comparison & standout tags (with mobile cards + desktop table)
    fireEvent.click(within(standingCard).getByTestId('standing-streak-btn'));
    const streakPanel = await within(standingCard).findByTestId('streak-details-panel');
    expect(streakPanel.textContent).toContain('14 days');
    expect(streakPanel.textContent).toContain('Holidays / Sundays Bridged');
    expect(streakPanel.textContent).toContain('2 days');

    fireEvent.click(within(standingCard).getByTestId('standing-rank-btn'));
    const rankPanel = await within(standingCard).findByTestId('rank-details-panel');
    expect(within(rankPanel).getByTestId('peer-ranking-mobile-cards')).toBeTruthy();
    expect(rankPanel.textContent).toContain('Peer Scout Master #1');
    expect(rankPanel.textContent).toContain('94%+ Attendance');
    expect(rankPanel.textContent).toContain('+5.5% (+1 Full)');

    // Tapping Monthly Progress automatically opens the Calendar as its own separate view
    fireEvent.click(within(standingCard).getByTestId('standing-monthly-progress-btn'));
    const openedCalFromProgress = await screen.findByTestId('attendance-calendar-panel');
    expect(openedCalFromProgress).toBeTruthy();
    expect(screen.queryByTestId('employee-standing-card')).toBeNull();

    // 2. Two-tone green styling distinguishes Full Day vs Half Day
    const fullTile = within(openedCalFromProgress).getByTestId(`cal-day-${day01}`);
    const halfTile = within(openedCalFromProgress).getByTestId(`cal-day-${day02}`);
    expect(fullTile.getAttribute('data-status')).toBe('present_full');
    expect(halfTile.getAttribute('data-status')).toBe('present_half');
    expect(fullTile.className).toContain('#BBF7D0');
    expect(halfTile.className).toContain('bg-emerald-50');
    expect(fullTile.className).not.toBe(halfTile.className);
    cleanup();

    // 3. Admin Calendar Inspector: All / None modes + All action buttons visible simultaneously + Month Themes
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE, peerEmployee]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([
      {
        id: 'adm-1',
        email: ADMIN_SESSION.email,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ]);

    render(
      React.createElement(AdminPortal, {
        session: ADMIN_SESSION,
        appConfig: APP_CONFIG,
        onRefreshConfig: async () => {},
        onSignOut: () => {},
      })
    );

    fireEvent.click(await screen.findByTestId('admin-tab-calendar'));
    const adminCal = await screen.findByTestId('attendance-calendar-panel');

    // All Admin buttons are always visible together, including bold Red Close button at top-right
    const calCloseBtn = within(adminCal).getByTestId('calendar-close-btn');
    expect(calCloseBtn.className).toContain('bg-red-600');
    expect(calCloseBtn.className).toContain('text-white');
    expect(within(adminCal).getByTestId('calendar-inspect-all-btn')).toBeTruthy();
    expect(within(adminCal).getByTestId('calendar-inspect-none-btn')).toBeTruthy();
    expect(within(adminCal).getByTestId('cal-declare-holiday-btn')).toBeTruthy();
    expect(within(adminCal).getByTestId('cal-set-working-btn')).toBeTruthy();
    expect(within(adminCal).getByTestId('cal-remove-holiday-btn')).toBeTruthy();
    expect(within(adminCal).getByTestId('cal-clear-working-btn')).toBeTruthy();
    expect(within(adminCal).getByTestId('cal-reset-default-btn')).toBeTruthy();

    // Switch to All mode -> aggregates team ratio 1/2
    fireEvent.click(within(adminCal).getByTestId('calendar-inspect-all-btn'));
    expect(within(adminCal).getByTestId(`cal-day-${day01}`).textContent).toContain('1/2');

    // Switch to None mode -> removes red/green attendance status overlays
    fireEvent.click(within(adminCal).getByTestId('calendar-inspect-none-btn'));
    expect(within(adminCal).getByTestId(`cal-day-${day01}`).getAttribute('data-status')).toBe('schedule_working');

    // Switching month changes theme badge (January -> Makar Sankranti, October -> Dasara & Bathukamma)
    const monthInput = within(adminCal).getByLabelText('Calendar month') as HTMLInputElement;
    fireEvent.change(monthInput, { target: { value: '2026-01' } });
    expect(within(adminCal).getByTestId('calendar-month-theme-badge').textContent).toContain('Makar Sankranti');
    fireEvent.change(monthInput, { target: { value: '2026-10' } });
    expect(within(adminCal).getByTestId('calendar-month-theme-badge').textContent).toContain('Dasara & Bathukamma');
  });

  it('Scoutmaster Default Order + 3-Item Hamburger + Assigned School Lock + Offline Weak-Network Retry + Official Receipt', async () => {
    setupMockCanvasAndMedia();
    const todayIst = getIstDateString();
    const lockedConfig: AppConfig = {
      ...APP_CONFIG,
      enforce_assigned_school: true,
    };

    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue(
      makeGpsResult({ lat: 17.40365, lng: 78.51445 })
    );

    const { container } = render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(EmployeePortal, {
          session: STAFF_SESSION,
          employee: EMPLOYEE_PROFILE,
          appConfig: lockedConfig,
          onRefreshProfile: async () => {},
          onSignOut: () => {},
        })
      )
    );

    // Default view is dedicated Punch page ONLY (no stacked History / Calendar / Performance / Profile)
    const actionBox = await screen.findByTestId('scoutmaster-action-box');
    expect(actionBox).toBeTruthy();
    expect(screen.queryByTestId('todays-attendance-box')).toBeNull();
    expect(screen.queryByTestId('employee-standing-card')).toBeNull();
    expect(screen.queryByTestId('scoutmaster-profile-box')).toBeNull();
    expect(screen.getByRole('button', { name: /Sign Out/i })).toBeTruthy();

    // Pressing History opens Today's Attendance FIRST, followed directly by Full Attendance History
    fireEvent.click(screen.getByTestId('scoutmaster-tab-history'));
    const todayBox = await screen.findByTestId('todays-attendance-box');
    const fullHistoryBox = await screen.findByTestId('staff-history-full');
    expect(
      todayBox.compareDocumentPosition(fullHistoryBox) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByTestId('scoutmaster-action-box')).toBeNull();

    // Pressing Performance opens ONLY Monthly Progress, Streak & Rank
    fireEvent.click(screen.getByTestId('scoutmaster-tab-performance'));
    expect(await screen.findByTestId('employee-standing-card')).toBeTruthy();
    expect(screen.queryByTestId('todays-attendance-box')).toBeNull();

    // Pressing Profile opens ONLY Profile box + details
    fireEvent.click(screen.getByTestId('scoutmaster-tab-profile'));
    const profileBox = await screen.findByTestId('scoutmaster-profile-box');
    expect(profileBox.textContent).toContain('Approved');
    expect(profileBox.textContent).toContain('Logged In');
    expect(profileBox.textContent).toContain('HSG/TS/000213/2026');
    expect(profileBox.textContent).toContain('Scout Master');

    // Switch back to Punch for Check-In action tests
    fireEvent.click(screen.getByTestId('scoutmaster-tab-punch'));
    expect(await screen.findByTestId('scoutmaster-action-box')).toBeTruthy();

    // Hamburger menu shows all 5 section items (Punch, History, Performance, Calendar, Profile)
    fireEvent.click(screen.getByTestId('header-hamburger-btn'));
    const hamburgerMenu = await screen.findByTestId('header-hamburger-menu');
    expect(within(hamburgerMenu).getAllByRole('menuitem')).toHaveLength(5);

    // Start Check-In -> assigned school must be locked
    fireEvent.click(screen.getByTestId('staff-checkin-btn'));
    expect(await screen.findByTestId('assigned-school-locked-notice')).toBeTruthy();
    const schoolSelect = screen.getByLabelText(/School \/ HQ Location/i) as HTMLSelectElement;
    expect(schoolSelect.disabled).toBe(true);

    // Capture live selfie
    fireEvent.click(await screen.findByTestId('open-camera-btn'));
    const videoEl = await waitFor(() => {
      const v = container.querySelector('video');
      expect(v).toBeTruthy();
      return v as HTMLVideoElement;
    });
    fireEvent.loadedData(videoEl);
    fireEvent.click(await screen.findByTestId('capture-selfie-btn'));

    // Simulate rural offline network error on Submit -> triggers preserved Retry Upload state
    const submitSpy = vi
      .spyOn(dataClient, 'submitAttendanceAction')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    fireEvent.click(await screen.findByTestId('submit-attendance-btn'));
    const offlineBanner = await screen.findByTestId('offline-upload-banner');
    expect(offlineBanner.textContent).toContain(
      'No internet — captured selfie & GPS saved safely, tap Retry Upload when signal returns'
    );
    expect(screen.getByTestId('submit-attendance-btn').textContent).toContain(
      'Retry Upload'
    );

    const completedRecord: AttendanceRecord = {
      id: 'att-complete-1',
      employee_id: EMPLOYEE_PROFILE.id,
      school_id: 'sch-hq',
      attendance_date: todayIst,
      attendance_type: 'full_day',
      checkin_at: `${todayIst}T03:30:00.000Z`,
      checkin_lat: 17.40365,
      checkin_lng: 78.51445,
      checkin_accuracy: 12,
      checkin_distance_m: 8,
      checkin_photo_path: 'uid-staff-1/checkin.jpg',
      checkin_geofence_status: 'inside',
      checkout_at: `${todayIst}T11:30:00.000Z`,
      checkout_lat: 17.40365,
      checkout_lng: 78.51445,
      checkout_accuracy: 11,
      checkout_distance_m: 9,
      checkout_photo_path: 'uid-staff-1/checkout.jpg',
      checkout_geofence_status: 'inside',
      risk_score: 0,
      flags: {},
    };

    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(completedRecord);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([completedRecord]);
    submitSpy.mockResolvedValueOnce({
      success: true,
      record: completedRecord,
      distanceMeters: 8,
      geofenceStatus: 'inside',
      error: null,
      alertTriggered: false,
    });

    fireEvent.click(screen.getByTestId('submit-attendance-btn'));
    expect(
      await screen.findByTestId('attendance-coordination-success')
    ).toBeTruthy();

    // Verify Official Punch Receipt renders first on History tab
    fireEvent.click(screen.getByTestId('scoutmaster-tab-history'));
    expect(
      await screen.findByTestId('attendance-completed-receipt')
    ).toBeTruthy();
  });

  it('AdminPortal: Holiday Date Range, One-Click Seed Fixed Holidays, and StaffDirectory Bulk CSV Import', async () => {
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listHolidays').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listWorkingDayOverrides').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([
      {
        id: 'adm-1',
        email: ADMIN_SESSION.email,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ]);

    const addRangeSpy = vi
      .spyOn(dataClient, 'addHolidayRange')
      .mockResolvedValue([]);
    const seedSpy = vi
      .spyOn(dataClient, 'seedAnnualFixedHolidays')
      .mockResolvedValue([]);
    const preRegSpy = vi
      .spyOn(dataClient, 'preRegisterEmployee')
      .mockResolvedValue(EMPLOYEE_PROFILE);

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AdminPortal, {
          session: ADMIN_SESSION,
          appConfig: APP_CONFIG,
          onRefreshConfig: async () => {},
          onSignOut: () => {},
        })
      )
    );

    // Monthly Report Tab (beside Profile Metrics) -> Holiday Management Range + Seed Fixed Holidays
    fireEvent.click(await screen.findByTestId('admin-tab-report'));
    fireEvent.click(await screen.findByRole('button', { name: /Manage Holidays/i }));

    const holidayForm = screen
      .getByPlaceholderText(/Bathukamma/i)
      .closest('form') as HTMLFormElement;
    fireEvent.change(within(holidayForm).getByLabelText('Holiday start date'), {
      target: { value: '2026-12-24' },
    });
    fireEvent.change(within(holidayForm).getByLabelText('Holiday end date'), {
      target: { value: '2026-12-26' },
    });
    fireEvent.change(within(holidayForm).getByPlaceholderText(/Bathukamma/i), {
      target: { value: 'Winter Break' },
    });
    fireEvent.click(
      within(holidayForm).getByRole('button', { name: /Add Holiday Range/i })
    );

    await waitFor(() => {
      expect(addRangeSpy).toHaveBeenCalledWith({
        start_date: '2026-12-24',
        end_date: '2026-12-26',
        name: 'Winter Break',
      });
    });

    fireEvent.click(screen.getByTestId('monthly-seed-holidays-btn'));
    await waitFor(() => {
      expect(seedSpy).toHaveBeenCalled();
    });

    // Staff Tab -> Bulk Import CSV Drawer
    fireEvent.click(screen.getByTestId('admin-tab-staff'));
    fireEvent.click(await screen.findByTestId('toggle-bulk-csv-btn'));
    fireEvent.change(screen.getByTestId('bulk-csv-textarea'), {
      target: {
        value:
          'full_name,email,hsg_id,designation,school\n' +
          'Meera Devi,meera@gmail.com,HSG-TG-2001,Guide Captain,Sage School',
      },
    });
    const previewTable = await screen.findByTestId('bulk-csv-preview-table');
    expect(previewTable.textContent).toContain('Meera Devi');
    expect(previewTable.textContent).toContain('Sage School Medipalli');

    fireEvent.click(screen.getByTestId('bulk-csv-import-btn'));
    await waitFor(() => {
      expect(preRegSpy).toHaveBeenCalledWith({
        email: 'meera@gmail.com',
        full_name: 'Meera Devi',
        hsg_id: 'HSG-TG-2001',
        designation: 'Guide Captain',
        assigned_school_id: 'sch-sage',
        approval_status: 'approved',
      });
    });
  });

  it('Excel & Immutable Audit Exports: builds valid multi-sheet .xlsx ZIP archive and signed audit CSV', () => {
    const xlsxBytes = buildMonthlyReportXlsxBytes({
      year: 2026,
      month1To12: 12,
      summaries: [
        {
          employee_id: EMPLOYEE_PROFILE.id,
          full_name: EMPLOYEE_PROFILE.full_name,
          hsg_id: EMPLOYEE_PROFILE.hsg_id,
          email: EMPLOYEE_PROFILE.email,
          designation: EMPLOYEE_PROFILE.designation,
          working_days_in_scope: 10,
          days_worked: 9,
          full_days: 8,
          half_days: 1,
          missing_checkins_count: 1,
          missing_dates: ['2026-12-09'],
          geofence_violations_count: 0,
          total_app_opens: 12,
          rank: 1,
          totalInScope: 5,
          score_points: 17,
          attendance_pct: 90,
          current_streak: 4,
          best_streak: 9,
        },
      ],
      holidays: [
        {
          id: 'hol-1',
          holiday_date: '2026-12-25',
          name: 'Christmas',
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      workingDayOverrides: [],
      workingDaysMode: 'mon_sat',
      generatedBy: 'admin@telangana.gov.in',
    });

    // Valid PKZIP local file header (PK\x03\x04) & workbook/worksheet OpenXML filenames
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);
    const decodedText = new TextDecoder('latin1').decode(xlsxBytes);
    expect(decodedText).toContain('xl/workbook.xml');
    expect(decodedText).toContain('xl/worksheets/sheet1.xml');
    expect(decodedText).toContain('xl/worksheets/sheet2.xml');
    expect(decodedText).toContain('Generated at');
    expect(decodedText).toContain('Christmas');

    const auditCsv = exportAuditLogsCsv(
      [
        {
          id: 'aud-1',
          actor_user_id: null,
          actor_email: 'admin@telangana.gov.in',
          action_type: 'school_force_deleted',
          target_table: 'schools',
          target_id: 'sch-old',
          target_label: 'Old Campus',
          summary: 'Force deleted inactive campus with typed confirmation',
          before_state: null,
          after_state: null,
          metadata: { confirm_phrase: 'DELETE' },
          created_at: '2026-12-13T10:00:00.000Z',
        },
      ],
      'admin@telangana.gov.in'
    );
    expect(auditCsv).toContain('school_force_deleted');
    expect(auditCsv).toContain('Generated at');
  });

  it('EmployeePortal: shows DPDP first-login consent gate when unset and aligns long Scoutmaster names with mobile nav', async () => {
    const consentSpy = vi
      .spyOn(dataClient, 'recordMyDpdpConsent')
      .mockResolvedValue({
        ...EMPLOYEE_PROFILE,
        dpdp_consent_at: '2026-12-13T10:00:00.000Z',
      });
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listHolidays').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listWorkingDayOverrides').mockResolvedValue([]);
    vi.spyOn(dataClient, 'getMyAttendanceStanding').mockResolvedValue(null);

    const refreshSpy = vi.fn(async () => {});
    const longName = 'Sri Venkata Subrahmanyeshwara Rao Nadendla';

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(EmployeePortal, {
          session: {
            userId: 'uid-staff-1',
            email: 'longname@gmail.com',
            displayName: longName,
            isAdmin: false,
            mode: 'supabase',
          },
          employee: {
            ...EMPLOYEE_PROFILE,
            full_name: longName,
            dpdp_consent_at: null,
          },
          appConfig: APP_CONFIG,
          onRefreshProfile: refreshSpy,
          onSignOut: () => {},
        })
      )
    );

    expect(
      await screen.findByTestId('dpdp-first-login-banner')
    ).toBeTruthy();
    expect(screen.getByTestId('scoutmaster-mobile-bottom-nav')).toBeTruthy();
    expect(screen.getByTestId('scoutmaster-mobile-tab-performance')).toBeTruthy();

    fireEvent.click(screen.getByTestId('dpdp-consent-accept-btn'));
    await waitFor(() => {
      expect(consentSpy).toHaveBeenCalledWith('2026-12-v1');
      expect(refreshSpy).toHaveBeenCalled();
    });

    // Dedicated Profile tab renders full wrapped Scoutmaster name cleanly
    fireEvent.click(screen.getByTestId('scoutmaster-mobile-tab-profile'));
    expect(screen.getByTestId('scoutmaster-profile-name').textContent).toBe(
      longName
    );
  });

  it('ProfileSetupCard: requires DPDP consent acknowledgment before saving initial staff profile', async () => {
    const saveSpy = vi
      .spyOn(dataClient, 'upsertMyEmployeeProfile')
      .mockResolvedValue(EMPLOYEE_PROFILE);

    render(
      React.createElement(ProfileSetupCard, {
        session: {
          userId: 'uid-new',
          email: 'new.scout@gmail.com',
          displayName: 'New Scout Master',
          isAdmin: false,
          mode: 'supabase',
        },
        employee: null,
        schools: SAMPLE_SCHOOLS,
        onboardingMode: 'auto_lock',
        onSaved: async () => {},
      })
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Kiran Kumar' },
    });
    fireEvent.change(screen.getByLabelText(/HSG ID/i), {
      target: { value: 'HSG/TS/0010/2026' },
    });
    fireEvent.change(screen.getByLabelText(/Assigned School/i), {
      target: { value: 'sch-hq' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Save & Lock Profile/i })
    );
    expect(
      await screen.findByText(/acknowledge the DPDP Act 2023/i)
    ).toBeTruthy();
    expect(saveSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('profile-dpdp-consent-checkbox'));
    fireEvent.click(
      screen.getByRole('button', { name: /Save & Lock Profile/i })
    );
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('AdminPortal: bounds initial attendance fetch to 45d window, loads immutable audit logs, and renders mobile Concept 1 nav', async () => {
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    const listRecSpy = vi
      .spyOn(dataClient, 'listAttendanceRecords')
      .mockResolvedValue([]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listHolidays').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listWorkingDayOverrides').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([]);

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AdminPortal, {
          session: ADMIN_SESSION,
          appConfig: APP_CONFIG,
          onRefreshConfig: async () => {},
          onSignOut: () => {},
        })
      )
    );

    await waitFor(() => {
      expect(listRecSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 500,
          fromDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        })
      );
    });

    expect(screen.getByTestId('admin-mobile-bottom-nav')).toBeTruthy();
    expect(screen.getByTestId('admin-mobile-tab-report')).toBeTruthy();
    expect(screen.getByTestId('admin-mobile-tab-calendar')).toBeTruthy();
    expect(screen.getByTestId('admin-mobile-overview-bento')).toBeTruthy();

    fireEvent.click(screen.getByTestId('admin-mobile-tab-metrics'));
    expect(
      await screen.findByTestId('all-employees-metrics-banner')
    ).toBeTruthy();
    expect(screen.queryByTestId('immutable-audit-log-panel')).toBeNull();
    expect(screen.queryByText(/Chronological Audit Timeline/i)).toBeNull();
    cleanup();

    // Website Terms page must not reference Immutable Governance Audit Log
    render(
      React.createElement(LegalPage, {
        doc: 'terms',
        onNavigateHome: () => {},
        onSwitchDoc: () => {},
      })
    );
    expect(
      screen.queryByText(/immutable governance audit/i)
    ).toBeNull();
  });

  it('Pending Check-Out & Request DOC Flow: shows Pending Check-Out on Calendar, submits Request DOC, Admin Notification approves Full Day, Calendar flips green', async () => {
    const todayIst = getIstDateString();
    const checkinOnlyRec: AttendanceRecord = {
      id: 'att-pending-doc-1',
      employee_id: EMPLOYEE_PROFILE.id,
      school_id: 'sch-hq',
      attendance_date: todayIst,
      attendance_type: 'full_day',
      checkin_at: `${todayIst}T04:00:00.000Z`,
      checkin_lat: 17.40365,
      checkin_lng: 78.51445,
      checkin_accuracy: 12,
      checkin_distance_m: 8,
      checkin_photo_path: 'uid-staff-1/today/checkin.jpg',
      checkin_geofence_status: 'inside',
      checkout_at: null,
      checkout_lat: null,
      checkout_lng: null,
      checkout_accuracy: null,
      checkout_distance_m: null,
      checkout_photo_path: null,
      checkout_geofence_status: null,
      doc_closure_status: null,
      risk_score: 0,
      flags: {},
    };

    let currentRec: AttendanceRecord = { ...checkinOnlyRec };

    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockImplementation(
      async () => currentRec
    );
    vi.spyOn(dataClient, 'listAttendanceRecords').mockImplementation(
      async () => [currentRec]
    );
    const reqDocSpy = vi
      .spyOn(dataClient, 'requestDocCheckoutClosure')
      .mockImplementation(async ({ reason, requestedType }) => {
        currentRec = {
          ...currentRec,
          doc_closure_status: 'pending',
          doc_request_reason: reason,
          doc_requested_attendance_type: requestedType ?? 'full_day',
          doc_requested_at: `${todayIst}T13:10:00.000Z`,
        };
        return { success: true, record: currentRec, error: null };
      });

    // 1. Scoutmaster opens portal with check-in only -> sees Pending Check-Out & Calendar amber tile
    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(EmployeePortal, {
          session: STAFF_SESSION,
          employee: EMPLOYEE_PROFILE,
          appConfig: APP_CONFIG,
          onRefreshProfile: async () => {},
          onSignOut: () => {},
        })
      )
    );

    // Switch to History tab -> sees Today's Attendance Pending Check-Out first + History
    fireEvent.click(await screen.findByTestId('scoutmaster-mobile-tab-history'));
    const todayBox = await screen.findByTestId('todays-attendance-box');
    expect(within(todayBox).getAllByText(/Pending Check-Out/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByTestId('scoutmaster-mobile-tab-calendar'));
    const staffCal = await screen.findByTestId('attendance-calendar-panel');
    const pendingTile = within(staffCal).getByTestId(`cal-day-${todayIst}`);
    expect(pendingTile.getAttribute('data-status')).toBe('pending_checkout');
    expect(pendingTile.className).toContain('bg-amber-50');
    expect(
      within(staffCal).getByTestId('calendar-summary-pending-checkout').textContent
    ).toContain('1');

    // Submit Request DOC right from Calendar Day Detail
    fireEvent.click(within(staffCal).getByTestId('calendar-request-doc-btn'));
    const docModal = await screen.findByTestId('request-doc-modal');
    fireEvent.change(within(docModal).getByTestId('doc-closure-reason-input'), {
      target: { value: 'Camp duty extended late with no battery at exit' },
    });
    fireEvent.click(within(docModal).getByTestId('submit-doc-closure-btn'));

    await waitFor(() => {
      expect(reqDocSpy).toHaveBeenCalledWith({
        attendanceId: checkinOnlyRec.id,
        reason: 'Camp duty extended late with no battery at exit',
        requestedType: 'full_day',
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId('request-doc-modal')).toBeNull();
    });
    cleanup();

    // 2. State HQ Admin opens portal -> Notification bell shows 1, approves Full Day -> Calendar becomes green
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockImplementation(
      async () => [currentRec]
    );
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([
      {
        id: 'adm-1',
        email: ADMIN_SESSION.email,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ]);
    vi.spyOn(dataClient, 'listPendingDocClosureRequests').mockImplementation(
      async () =>
        currentRec.doc_closure_status === 'pending' ? [currentRec] : []
    );
    const reviewDocSpy = vi
      .spyOn(dataClient, 'reviewDocCheckoutClosure')
      .mockImplementation(async ({ decision, approvedType, reviewNotes }) => {
        currentRec = {
          ...currentRec,
          doc_closure_status: decision,
          attendance_type: approvedType ?? currentRec.attendance_type,
          doc_reviewed_by: ADMIN_SESSION.email,
          doc_reviewed_at: `${todayIst}T14:00:00.000Z`,
          doc_review_notes: reviewNotes ?? '',
        };
        return { success: true, record: currentRec, error: null };
      });

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AdminPortal, {
          session: ADMIN_SESSION,
          appConfig: APP_CONFIG,
          onRefreshConfig: async () => {},
          onSignOut: () => {},
        })
      )
    );

    const notifBadge = await screen.findByTestId('admin-doc-notifications-badge');
    expect(notifBadge.textContent?.trim()).toBe('1');

    const docPanel = await screen.findByTestId('admin-doc-requests-panel');
    expect(docPanel.textContent).toContain('Arjun Rao');
    expect(docPanel.textContent).toContain(
      'Camp duty extended late with no battery at exit'
    );

    fireEvent.click(
      within(docPanel).getByTestId(`doc-approve-full-${checkinOnlyRec.id}`)
    );

    await waitFor(() => {
      expect(reviewDocSpy).toHaveBeenCalledWith({
        attendanceId: checkinOnlyRec.id,
        decision: 'approved',
        approvedType: 'full_day',
        reviewNotes: '',
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId('admin-doc-notifications-badge')).toBeNull();
    });

    fireEvent.click(screen.getByTestId('admin-tab-calendar'));
    const adminCal = await screen.findByTestId('attendance-calendar-panel');
    const approvedTile = within(adminCal).getByTestId(`cal-day-${todayIst}`);
    expect(approvedTile.getAttribute('data-status')).toBe('present_full');
    expect(approvedTile.className).toContain('#BBF7D0');
    expect(within(adminCal).getByText('DOC Approved')).toBeTruthy();
  }, 15_000);

  it('First-Login Product Tour: auto-opens once, keeps Step 3 Practice Selfie zero-storage, and completes cleanly', async () => {
    setupMockCanvasAndMedia();
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    const submitSpy = vi.spyOn(dataClient, 'submitAttendanceAction');
    const tourDoneSpy = vi
      .spyOn(dataClient, 'completeMyProductTour')
      .mockResolvedValue({
        ...EMPLOYEE_PROFILE,
        product_tour_completed_at: '2026-12-15T10:00:00.000Z',
      });

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(EmployeePortal, {
          session: STAFF_SESSION,
          employee: {
            ...EMPLOYEE_PROFILE,
            dpdp_consent_at: '2026-12-01T00:00:00.000Z',
            product_tour_completed_at: null,
          },
          appConfig: APP_CONFIG,
          onRefreshProfile: async () => {},
          onSignOut: () => {},
        })
      )
    );

    const tourModal = await screen.findByTestId('product-tour-modal');
    expect(tourModal).toBeTruthy();

    fireEvent.click(within(tourModal).getByTestId('tour-next-btn'));
    fireEvent.click(within(tourModal).getByTestId('tour-simulate-gps-btn'));
    expect(within(tourModal).getByTestId('tour-gps-sim-result')).toBeTruthy();

    fireEvent.click(within(tourModal).getByTestId('tour-next-btn'));
    expect(within(tourModal).getByTestId('tour-zero-storage-banner')).toBeTruthy();
    fireEvent.click(within(tourModal).getByTestId('tour-capture-sandbox-btn'));
    expect(
      await within(tourModal).findByTestId('tour-practice-preview-img')
    ).toBeTruthy();
    expect(submitSpy).not.toHaveBeenCalled();

    fireEvent.click(within(tourModal).getByTestId('tour-next-btn'));
    fireEvent.click(within(tourModal).getByTestId('tour-finish-btn'));

    await waitFor(() => {
      expect(tourDoneSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByTestId('product-tour-modal')).toBeNull();
    });
  });

  it('Leave Application & Notification Center: staff applies leave -> Admin Notification Drawer shows Checked-In count -> Approve updates calendar to on_leave', async () => {
    const todayIst = getIstDateString();
    const leaveStore: LeaveRequest[] = [];
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listLeaveRequests').mockImplementation(
      async () => [...leaveStore]
    );
    const submitLeaveSpy = vi
      .spyOn(dataClient, 'submitLeaveRequest')
      .mockImplementation(async (input) => {
        const created: LeaveRequest = {
          id: 'leave-ui-1',
          employee_id: EMPLOYEE_PROFILE.id,
          leave_type: input.leaveType,
          start_date: input.startDate,
          end_date: input.endDate,
          reason: input.reason,
          status: 'pending',
          reviewed_by: null,
          reviewed_at: null,
          review_notes: null,
          created_at: new Date().toISOString(),
        };
        leaveStore.unshift(created);
        return created;
      });

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(EmployeePortal, {
          session: STAFF_SESSION,
          employee: EMPLOYEE_PROFILE,
          appConfig: APP_CONFIG,
          onRefreshProfile: async () => {},
          onSignOut: () => {},
        })
      )
    );

    const applyLeaveBtn = await screen.findByTestId('staff-apply-leave-btn');
    fireEvent.click(applyLeaveBtn);

    const modal = await screen.findByTestId('apply-leave-modal');
    fireEvent.click(within(modal).getByTestId('leave-type-official_duty'));
    fireEvent.change(within(modal).getByTestId('leave-reason-input'), {
      target: { value: 'Deputed for State Scout Rally at Hyderabad' },
    });
    fireEvent.click(within(modal).getByTestId('submit-leave-request-btn'));

    await waitFor(() => {
      expect(submitLeaveSpy).toHaveBeenCalledWith({
        leaveType: 'official_duty',
        startDate: todayIst,
        endDate: todayIst,
        reason: 'Deputed for State Scout Rally at Hyderabad',
      });
    });
    cleanup();

    // Admin views Notification Center drawer, sees 0 / 1 Staff Checked In, and approves leave
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([
      {
        id: 'adm-1',
        email: ADMIN_SESSION.email,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ]);
    vi.spyOn(dataClient, 'listPendingDocClosureRequests').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listLeaveRequests').mockImplementation(
      async () => [...leaveStore]
    );
    const reviewLeaveSpy = vi
      .spyOn(dataClient, 'reviewLeaveRequest')
      .mockImplementation(async ({ leaveId, decision }) => {
        const target = leaveStore.find((l) => l.id === leaveId)!;
        target.status = decision;
        target.reviewed_by = ADMIN_SESSION.email;
        target.reviewed_at = new Date().toISOString();
        return target;
      });

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AdminPortal, {
          session: ADMIN_SESSION,
          appConfig: APP_CONFIG,
          onRefreshConfig: async () => {},
          onSignOut: () => {},
        })
      )
    );

    const notifBtn = await screen.findByTestId('admin-doc-notifications-btn');
    fireEvent.click(notifBtn);

    const drawer = await screen.findByTestId('notification-center-drawer');
    expect(
      within(drawer).getByTestId('admin-checkin-fraction-text').textContent
    ).toBe('0 / 1');
    fireEvent.click(within(drawer).getByTestId('approve-leave-leave-ui-1'));

    await waitFor(() => {
      expect(reviewLeaveSpy).toHaveBeenCalledWith({
        leaveId: 'leave-ui-1',
        decision: 'approved',
      });
    });

    fireEvent.click(within(drawer).getByTestId('notification-center-close-btn'));
    fireEvent.click(screen.getByTestId('admin-tab-calendar'));
    const cal = await screen.findByTestId('attendance-calendar-panel');
    expect(
      within(cal).getByTestId(`cal-day-${todayIst}`).getAttribute('data-status')
    ).toBe('on_leave');
  });

  it('Android Offline Vault & AI Liveness Appreciation: queues BOTH Check-In and Check-Out offline on APK and replays them sequentially online', async () => {
    setupMockCanvasAndMedia();

    const g = globalThis as Record<string, unknown>;
    const vaultQueue: OfflineQueuedPunch[] = [];
    const photoMap: Record<string, string> = {};
    const prevNavigatorOnLine = navigator.onLine;
    const prevVaultPlugin = g.__hsgOfflineVaultPlugin;
    const prevAlarmPlugin = g.__hsgReminderAlarmPlugin;

    try {
      vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
      vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
      Object.defineProperty(globalThis.navigator, 'onLine', {
        configurable: true,
        get: () => currentOnlineState,
      });
      let currentOnlineState = false;

      g.__hsgReminderAlarmPlugin = {
        requestPermissionAndSchedule: vi.fn(async () => ({
          scheduled: true,
          permissionGranted: true,
        })),
        markTodayCompleted: vi.fn(async () => ({ updated: true })),
        showInstantNotification: vi.fn(async () => ({ dispatched: true })),
      };

      g.__hsgOfflineVaultPlugin = {
        anchorServerTime: vi.fn(async () => ({
          anchored: true,
          serverUtcMs: Date.now(),
          elapsedMs: 120000,
        })),
        saveOfflineCache: vi.fn(async () => ({ saved: true })),
        loadOfflineCache: vi.fn(async () => ({ payloadJson: null })),
        sealAndQueuePunch: vi.fn(
          async (opts: Record<string, unknown>): Promise<OfflineQueuedPunch> => {
            const id = String(opts.id);
            photoMap[id] = String(opts.photoBase64);
            const item: OfflineQueuedPunch = {
              id,
              employeeId: String(opts.employeeId),
              action: opts.action as 'checkin' | 'checkout',
              schoolId: String(opts.schoolId),
              attendanceType: opts.attendanceType as 'full_day' | 'half_day',
              attendanceDateIst: String(opts.attendanceDateIst),
              lat: Number(opts.lat),
              lng: Number(opts.lng),
              accuracy: Number(opts.accuracy),
              isMockGps: Boolean(opts.isMockGps),
              capturedAtDeviceIso: new Date().toISOString(),
              capturedAtDeviceMs: Date.now(),
              deviceMonotonicUptimeMs: 125000 + vaultQueue.length * 5000,
              clockTamperSuspected: false,
              autoTimeEnabled: true,
              selfieSha256: 'abc123sha256',
              photoFileName: `${id}.jpg`,
              signatureB64: 'c2lnbmF0dXJl',
              devicePubkeyB64: 'cHVia2V5',
              aiLivenessStatus: 'passed',
              aiLivenessScore: 0.92,
              aiLivenessFlagsJson: '[]',
              antiCheatFlagsJson: '[]',
            };
            vaultQueue.push(item);
            return item;
          }
        ),
        listQueuedPunches: vi.fn(async () => ({
          punches: [...vaultQueue],
          devicePubkeyB64: 'cHVia2V5',
          autoTimeEnabled: true,
        })),
        getQueuedPunchPhoto: vi.fn(async ({ id }: { id: string }) => ({
          photoDataUrl: photoMap[id] ?? '',
        })),
        removeQueuedPunch: vi.fn(async ({ id }: { id: string }) => {
          const idx = vaultQueue.findIndex((p) => p.id === id);
          if (idx >= 0) vaultQueue.splice(idx, 1);
          return { removed: true, remaining: vaultQueue.length };
        }),
      };

      vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
      vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
      vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
      vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue(
        makeGpsResult({ lat: 17.40365, lng: 78.51445 })
      );
      const submitSpy = vi
        .spyOn(dataClient, 'submitAttendanceAction')
        .mockResolvedValue({
          success: true,
          record: null,
          distanceMeters: 6,
          geofenceStatus: 'inside',
          error: null,
          alertTriggered: false,
        });

      const { container: offlineContainer } = render(
        React.createElement(
          ToastProvider,
          null,
          React.createElement(EmployeePortal, {
            session: STAFF_SESSION,
            employee: EMPLOYEE_PROFILE,
            appConfig: APP_CONFIG,
            onRefreshProfile: async () => {},
            onSignOut: () => {},
          })
        )
      );

      const triggerVideoReadyAndCapture = async () => {
        fireEvent.click(await screen.findByTestId('open-camera-btn'));
        const videoEl = await waitFor(() => {
          const v = offlineContainer.querySelector('video');
          expect(v).toBeTruthy();
          return v as HTMLVideoElement;
        });
        fireEvent.loadedMetadata(videoEl);
        fireEvent.click(await screen.findByTestId('capture-selfie-btn'));
      };

      // 1. Seal Check-In offline
      fireEvent.click(await screen.findByTestId('staff-checkin-btn'));
      await triggerVideoReadyAndCapture();
      expect(await screen.findByTestId('ai-liveness-summary')).toBeTruthy();

      const sealCheckinBtn = await screen.findByTestId('submit-attendance-btn');
      expect(sealCheckinBtn.textContent).toContain('Seal Check-In Offline');
      fireEvent.click(sealCheckinBtn);

      expect(await screen.findByTestId('staff-offline-vault-status')).toBeTruthy();
      expect(vaultQueue).toHaveLength(1);
      expect(vaultQueue[0].action).toBe('checkin');

      // 2. Now offline Check-Out unlocks immediately -> seal Check-Out offline too!
      fireEvent.click(screen.getByTestId('staff-checkout-btn'));
      await triggerVideoReadyAndCapture();

      const sealCheckoutBtn = await screen.findByTestId('submit-attendance-btn');
      expect(sealCheckoutBtn.textContent).toContain('Seal Check-Out Offline');
      fireEvent.click(sealCheckoutBtn);

      await waitFor(() => {
        expect(vaultQueue).toHaveLength(2);
      });
      expect(vaultQueue[1].action).toBe('checkout');
      expect(submitSpy).not.toHaveBeenCalled();

      // History tab reflects Offline Vault Check-In + Check-Out completion card
      fireEvent.click(screen.getByTestId('scoutmaster-mobile-tab-history'));
      expect(
        await screen.findByTestId('offline-vault-completed-card')
      ).toBeTruthy();

      // 3. Return to Punch tab -> Network returns -> click Sync Vault Now -> uploads checkin then checkout with offlineMeta
      fireEvent.click(screen.getByTestId('scoutmaster-mobile-tab-punch'));
      currentOnlineState = true;
      fireEvent.click(await screen.findByTestId('sync-offline-vault-btn'));

      await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledTimes(2);
      });
      expect(submitSpy.mock.calls[0][0].action).toBe('checkin');
      expect(submitSpy.mock.calls[0][0].offlineMeta?.platform).toBe('android');
      expect(submitSpy.mock.calls[1][0].action).toBe('checkout');
      expect(vaultQueue).toHaveLength(0);
    } finally {
      Object.defineProperty(globalThis.navigator, 'onLine', {
        configurable: true,
        value: prevNavigatorOnLine,
      });
      g.__hsgOfflineVaultPlugin = prevVaultPlugin;
      g.__hsgReminderAlarmPlugin = prevAlarmPlugin;
    }
  });

  it('AdminSettingsModal supports Weekly HQ & AI Staff toggles and Test Mail dispatch without manual report trigger clutter', async () => {
    const updateSpy = vi.fn(async (_patch: Partial<AppConfig>) => {});

    const sendTestEmailSpy = vi.fn(async (recipients?: string[]) => ({
      ok: true,
      channel: 'smtp' as const,
      recipients: recipients ?? [],
      sent_count: (recipients ?? []).length,
      failed_recipients: [],
      sent_at_ist: '16 Dec 2026, 10:30 am IST',
      subject: '[HSG Telangana Attendance] SMTP & Automated Email Verification Test',
    }));

    render(
      React.createElement(AdminSettingsModal, {
        isOpen: true,
        onClose: () => {},
        currentUserEmail: 'hindustanscoutsandguidestg@gmail.com',
        appConfig: {
          id: 'cfg-1',
          admin_email: 'hindustanscoutsandguidestg@gmail.com',
          onboarding_mode: 'auto_lock',
          allow_field_profile_edit: false,
          default_geofence_radius_m: 200,
          telemetry_retention_days: 30,
          selfie_retention_days: 90,
          nightly_digest_enabled: false,
          weekly_admin_email_enabled: true,
          weekly_staff_ai_email_enabled: true,
          updated_at: '2026-12-15T00:00:00Z',
        },
        adminEmails: [
          {
            id: 'a1',
            email: 'hindustanscoutsandguidestg@gmail.com',
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
        onUpdateAppConfig: updateSpy,
        onSendTestEmail: sendTestEmailSpy,
        onAddAdminEmail: async () => {},
        onDeleteAdminEmail: async () => {},
        onRefresh: async () => {},
      })
    );

    fireEvent.click(screen.getByTestId('settings-nav-storage'));

    expect(
      screen.getByTestId('setting-weekly-admin-email-switch')
    ).toBeTruthy();
    expect(
      screen.getByTestId('setting-weekly-staff-ai-switch')
    ).toBeTruthy();
    expect(screen.queryByTestId('settings-cleanup-selfies-btn')).toBeNull();
    expect(screen.queryByTestId('settings-send-digest-btn')).toBeNull();
    expect(screen.queryByTestId('settings-run-weekly-reports-btn')).toBeNull();

    fireEvent.click(screen.getByTestId('settings-send-test-email-btn'));
    await waitFor(() => {
      expect(sendTestEmailSpy).toHaveBeenCalledTimes(1);
    });
    expect(sendTestEmailSpy.mock.calls[0][0]).toEqual([
      'snehith.hindhustanscouts@gmail.com',
      'www.hindustanscoutsandguidestg@gmail.com',
      'siddarthpatelkama9@gmail.com',
    ]);
    expect(
      await screen.findByText(/Test email delivered via smtp to 3 address/i)
    ).toBeTruthy();

    // Save toggled weekly config
    fireEvent.click(screen.getByTestId('setting-weekly-staff-ai-switch'));
    fireEvent.click(screen.getByRole('button', { name: /Save Storage & Mail Policy/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          weekly_admin_email_enabled: true,
          weekly_staff_ai_email_enabled: false,
        })
      );
    });
  });

  it('Firebase Web & Push client reports unconfigured cleanly without throwing in browser/jsdom environments', async () => {
    expect(
      isFirebaseWebConfigured({
        apiKey: '',
        authDomain: '',
        projectId: '',
        storageBucket: '',
        messagingSenderId: '',
        appId: '',
        measurementId: '',
        vapidKey: '',
      })
    ).toBe(false);

    expect(
      isFirebaseWebPushConfigured({
        apiKey: 'demo-key',
        authDomain: 'hsgtg-a5c04.firebaseapp.com',
        projectId: 'hsgtg-a5c04',
        storageBucket: 'hsgtg-a5c04.firebasestorage.app',
        messagingSenderId: '870806832976',
        appId: '1:870806832976:web:demo',
        measurementId: '',
        vapidKey: 'demo-vapid',
      })
    ).toBe(true);

    try {
      vi.stubEnv('VITE_FIREBASE_API_KEY', '');
      vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
      vi.stubEnv('VITE_FIREBASE_MESSAGING_SENDER_ID', '');
      vi.stubEnv('VITE_FIREBASE_APP_ID', '');
      vi.stubEnv('VITE_FIREBASE_VAPID_KEY', '');
      const unconfiguredOutcome = await registerDevicePushNotifications();
      expect(unconfiguredOutcome.platform).toBe('web');
      expect(unconfiguredOutcome.status).toBe('unconfigured');

      vi.stubEnv('VITE_FIREBASE_API_KEY', 'demo-key');
      vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'hsgtg-a5c04');
      vi.stubEnv('VITE_FIREBASE_MESSAGING_SENDER_ID', '870806832976');
      vi.stubEnv('VITE_FIREBASE_APP_ID', '1:870806832976:web:demo');
      vi.stubEnv('VITE_FIREBASE_VAPID_KEY', 'demo-vapid');
      const unsupportedOutcome = await registerDevicePushNotifications();
      expect(unsupportedOutcome.platform).toBe('web');
      expect(unsupportedOutcome.status).toBe('unsupported');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('ProfileMetricsTab retrieves archived Firebase traces seamlessly and merges them without duplicates into the audit timeline', async () => {
    const todayIst = getIstDateString();
    const currentMonth = todayIst.slice(0, 7);
    const archivedSpy = vi
      .spyOn(dataClient, 'listArchivedTelemetryEvents')
      .mockResolvedValue([
        {
          id: 'te-fb-only-1',
          employee_id: EMPLOYEE_PROFILE.id,
          email: EMPLOYEE_PROFILE.email,
          session_id: 'sess-fb-archived',
          event_type: 'gps_acquire',
          event_date: `${currentMonth}-02`,
          client_timestamp: `${currentMonth}-02T04:15:00.000Z`,
          server_timestamp: `${currentMonth}-02T04:15:01.000Z`,
          latitude: 17.4036,
          longitude: 78.5144,
          accuracy: 11,
          user_agent: 'Android App',
          platform: 'android',
          metadata: { stage: 'checkin' },
          source: 'firebase_archive',
        },
        {
          // Duplicate ID with hot telemetry row below — must deduplicate cleanly
          id: 'te-hot-1',
          employee_id: EMPLOYEE_PROFILE.id,
          email: EMPLOYEE_PROFILE.email,
          session_id: 'sess-hot-1',
          event_type: 'app_open',
          event_date: todayIst,
          client_timestamp: `${todayIst}T04:00:00.000Z`,
          server_timestamp: `${todayIst}T04:00:01.000Z`,
          latitude: null,
          longitude: null,
          accuracy: null,
          user_agent: 'Android App',
          platform: 'android',
          metadata: {},
          source: 'firebase_archive',
        },
      ]);

    render(
      <ProfileMetricsTab
        employees={[EMPLOYEE_PROFILE]}
        records={[]}
        schools={SAMPLE_SCHOOLS}
        telemetryEvents={[
          {
            id: 'te-hot-1',
            employee_id: EMPLOYEE_PROFILE.id,
            email: EMPLOYEE_PROFILE.email,
            session_id: 'sess-hot-1',
            event_type: 'app_open',
            event_date: todayIst,
            client_timestamp: `${todayIst}T04:00:00.000Z`,
            server_timestamp: `${todayIst}T04:00:01.000Z`,
            latitude: null,
            longitude: null,
            accuracy: null,
            user_agent: 'Android App',
            platform: 'android',
            metadata: {},
          },
        ]}
        alerts={[]}
        firebaseStatus={{
          configured: true,
          archiveEnabled: true,
          projectId: 'hsgtg-a5c04',
          fcmReady: true,
          firestoreReady: true,
        }}
        onArchiveToFirebase={async () => ({
          ok: true,
          cutoff_date: `${currentMonth}-01`,
          dry_run: false,
          archived: {
            daily_summaries: 0,
            monthly_summaries: 0,
            telemetry_events: 1,
            audit_logs: 0,
          },
        })}
        onRefresh={async () => {}}
      />
    );

    await waitFor(() => {
      expect(archivedSpy).toHaveBeenCalledWith({
        monthPrefix: currentMonth,
        limit: 2000,
      });
    });

    // Deduplicated Firebase archived trace (te-fb-only-1 gps_acquire) + hot trace (te-hot-1 app_open)
    // must aggregate cleanly into GPS Fixes (1) and App Opens (1) without Chronological Audit Timeline UI
    expect(screen.queryByText(/Chronological Audit Timeline/i)).toBeNull();
    expect(screen.queryByTestId('immutable-audit-log-panel')).toBeNull();
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(2);
  });

  it('requestStartupPushPermissions prompts browser notification permission at startup cleanly without crashing', async () => {
    const reqPermSpy = vi.fn().mockResolvedValue('granted');
    const origNotification = (globalThis as { Notification?: unknown }).Notification;
    try {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        writable: true,
        value: {
          permission: 'default',
          requestPermission: reqPermSpy,
        },
      });
      const res = await requestStartupPushPermissions();
      expect(reqPermSpy).toHaveBeenCalledTimes(1);
      expect(res.platform).toBe('web');
      expect(['registered', 'unconfigured', 'unsupported']).toContain(res.status);
    } finally {
      if (origNotification === undefined) {
        delete (globalThis as { Notification?: unknown }).Notification;
      } else {
        Object.defineProperty(globalThis, 'Notification', {
          configurable: true,
          writable: true,
          value: origNotification,
        });
      }
    }
  });

  it('NotificationCenterDrawer renders as a large centered Firebase modal (like Admin Settings) and closes cleanly', () => {
    const closeSpy = vi.fn();
    render(
      React.createElement(NotificationCenterDrawer, {
        isOpen: true,
        onClose: closeSpy,
        mode: 'staff',
        staffReminders: [
          {
            id: 'rem-1',
            title: 'Check-In Reminder',
            description: 'This is a reminder to check in.',
            severity: 'warning',
          },
        ],
      })
    );

    const backdrop = screen.getByTestId('notification-center-drawer');
    expect(backdrop.className).toContain('justify-center');
    expect(backdrop.className).toContain('items-center');
    expect(backdrop.innerHTML).toContain('max-w-4xl');
    expect(
      screen.getByText(/Delivered via Firebase Cloud Messaging/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('notification-center-close-btn'));
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('NotificationCenterDrawer displays "Enabled" instead of "Enable Push" once FCM permissions are granted and after clicking Enable Push', async () => {
    const statusSpy = vi
      .spyOn(firebaseClient, 'getDevicePushStatus')
      .mockResolvedValueOnce('enabled')
      .mockResolvedValueOnce('prompt');
    const regSpy = vi
      .spyOn(firebaseClient, 'registerDevicePushNotifications')
      .mockResolvedValue({ status: 'registered', platform: 'android' });
    const platformSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);

    try {
      const { rerender } = render(
        React.createElement(NotificationCenterDrawer, {
          isOpen: true,
          onClose: () => {},
          mode: 'staff',
        })
      );

      expect(await screen.findByTestId('device-push-enabled-badge')).toBeTruthy();
      expect(screen.queryByTestId('enable-device-push-btn')).toBeNull();
      expect(statusSpy).toHaveBeenCalledTimes(1);

      cleanup();

      render(
        React.createElement(NotificationCenterDrawer, {
          isOpen: true,
          onClose: () => {},
          mode: 'admin',
        })
      );

      const enableBtn = await screen.findByTestId('enable-device-push-btn');
      fireEvent.click(enableBtn);
      await waitFor(() => {
        expect(regSpy).toHaveBeenCalledWith({ requestPermission: true });
      });
      expect(await screen.findByTestId('device-push-enabled-badge')).toBeTruthy();
      expect(screen.queryByTestId('enable-device-push-btn')).toBeNull();
      void rerender;
    } finally {
      platformSpy.mockRestore();
    }
  });

  it('ApplyLeaveModal allows concise 3+ char reasons ("Test"), pins Submit outside scroll body, and AdminOverview renders Pending Leaves prominently at top', async () => {
    const todayIst = getIstDateString();
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'getTodayAttendance').mockResolvedValue(null);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listLeaveRequests').mockResolvedValue([]);
    const submitLeaveSpy = vi
      .spyOn(dataClient, 'submitLeaveRequest')
      .mockResolvedValue({
        id: 'leave-short-1',
        employee_id: EMPLOYEE_PROFILE.id,
        leave_type: 'casual',
        start_date: todayIst,
        end_date: todayIst,
        reason: 'Test',
        status: 'pending',
        reviewed_by: null,
        reviewed_at: null,
        review_notes: null,
        created_at: new Date().toISOString(),
      });

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(EmployeePortal, {
          session: STAFF_SESSION,
          employee: EMPLOYEE_PROFILE,
          appConfig: APP_CONFIG,
          onRefreshProfile: async () => {},
          onSignOut: () => {},
        })
      )
    );

    fireEvent.click(await screen.findByTestId('staff-apply-leave-btn'));
    const modal = await screen.findByTestId('apply-leave-modal');
    expect(modal.className).toContain('items-center');
    fireEvent.change(within(modal).getByTestId('leave-reason-input'), {
      target: { value: 'Test' },
    });
    fireEvent.click(within(modal).getByTestId('submit-leave-request-btn'));

    await waitFor(() => {
      expect(submitLeaveSpy).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'Test' })
      );
    });
  });

  it('AdminPortal: Leaves Approval History button opens modal with Approved Leaves & Declined Leaves filters and AppUpdateBanner triggers instant web_ota update', async () => {
    vi.spyOn(dataClient, 'listEmployees').mockResolvedValue([EMPLOYEE_PROFILE]);
    vi.spyOn(dataClient, 'listSchools').mockResolvedValue(SAMPLE_SCHOOLS);
    vi.spyOn(dataClient, 'listAttendanceRecords').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listCheatAlerts').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listTelemetryEvents').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listDailyTelemetrySummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listMonthlyEmployeeSummaries').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listAdminEmails').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listPendingDocClosureRequests').mockResolvedValue([]);
    vi.spyOn(dataClient, 'listLeaveRequests').mockResolvedValue([
      {
        id: 'lr-app-1',
        employee_id: EMPLOYEE_PROFILE.id,
        leave_type: 'official_duty',
        start_date: '2026-12-10',
        end_date: '2026-12-11',
        reason: 'District Scout Camp Duty',
        status: 'approved',
        reviewed_by: 'admin@telangana.gov.in',
        reviewed_at: '2026-12-10T06:00:00Z',
        review_notes: null,
        created_at: '2026-12-09T12:00:00Z',
      },
      {
        id: 'lr-dec-1',
        employee_id: EMPLOYEE_PROFILE.id,
        leave_type: 'casual',
        start_date: '2026-12-12',
        end_date: '2026-12-12',
        reason: 'Personal errand test',
        status: 'rejected',
        reviewed_by: 'admin@telangana.gov.in',
        reviewed_at: '2026-12-11T09:00:00Z',
        review_notes: 'Camp day attendance mandatory',
        created_at: '2026-12-11T05:00:00Z',
      },
    ]);

    render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AdminPortal, {
          session: ADMIN_SESSION,
          appConfig: APP_CONFIG,
          onRefreshConfig: async () => {},
          onSignOut: () => {},
        })
      )
    );

    const historyBtn = await screen.findByTestId('leaves-approval-history-btn');
    expect(historyBtn.textContent).toContain('Leaves Approval History');
    expect(historyBtn.textContent).toContain('2');
    fireEvent.click(historyBtn);

    const historyModal = await screen.findByTestId('leaves-approval-history-modal');
    expect(within(historyModal).getByTestId('leaves-history-item-lr-app-1')).toBeTruthy();
    expect(within(historyModal).getByTestId('leaves-history-item-lr-dec-1')).toBeTruthy();

    fireEvent.click(within(historyModal).getByTestId('leaves-history-filter-approved'));
    expect(within(historyModal).getByTestId('leaves-history-item-lr-app-1')).toBeTruthy();
    expect(within(historyModal).queryByTestId('leaves-history-item-lr-dec-1')).toBeNull();

    fireEvent.click(within(historyModal).getByTestId('leaves-history-filter-declined'));
    expect(within(historyModal).getByTestId('leaves-history-item-lr-dec-1')).toBeTruthy();
    expect(within(historyModal).queryByTestId('leaves-history-item-lr-app-1')).toBeNull();

    fireEvent.click(within(historyModal).getByTestId('leaves-approval-history-close-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('leaves-approval-history-modal')).toBeNull();
    });
    cleanup();

    // AppUpdateBanner fast web_ota path (~1.5 MB zip, zero Android PackageInstaller)
    window.localStorage.removeItem('hsg_app_update_snooze_v1');
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    vi.spyOn(appUpdater, 'checkForNativeAppUpdate').mockResolvedValue({
      currentVersionName: '1.3.0',
      currentVersionCode: 14,
      latestVersionName: '1.3.1',
      latestVersionCode: 15,
      updateKind: 'web_ota',
      downloadUrl:
        'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-web-bundle-latest.zip',
      webBundleUrl:
        'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-web-bundle-latest.zip',
      releasePageUrl: 'https://github.com/siddarthpatelkama/hsg/releases',
      notes: 'Instant live web update.',
      forceUpdate: false,
    });
    vi.spyOn(appUpdater, 'addInAppUpdateProgressListener').mockResolvedValue(
      async () => {}
    );
    const webOtaSpy = vi
      .spyOn(appUpdater, 'startWebOtaUpdate')
      .mockResolvedValue({ started: true });
    const apkDlSpy = vi
      .spyOn(appUpdater, 'startInAppApkDownload')
      .mockResolvedValue({ started: true });

    render(React.createElement(AppUpdateBanner));
    const otaBanner = await screen.findByTestId('app-update-banner');
    expect(otaBanner.textContent).toContain('Instant Update');
    fireEvent.click(within(otaBanner).getByTestId('app-update-now-btn'));

    await waitFor(() => {
      expect(webOtaSpy).toHaveBeenCalledWith({
        bundleUrl:
          'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-web-bundle-latest.zip',
        versionCode: 15,
        versionName: '1.3.1',
      });
    });
    expect(apkDlSpy).not.toHaveBeenCalled();
  });
});

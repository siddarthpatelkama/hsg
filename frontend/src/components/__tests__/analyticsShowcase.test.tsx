// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AttendanceRecord,
  AuthSession,
  CheatAlert,
  DailyTelemetrySummary,
  Employee,
  PublicAnalyticsSummary,
  School,
} from '../../types/domain';
import * as antiCheat from '../../services/antiCheatService';
import { dataClient } from '../../services/dataClient';
import { getIstDateString } from '../../services/monthlyReport';
import { useAppTelemetry } from '../../hooks/useAppTelemetry';
import { App } from '../../App';
import { ProfileMetricsTab } from '../admin/ProfileMetricsTab';
import { AttendanceActionCard } from '../employee/AttendanceActionCard';
import { PublicAnalyticsPage } from '../../pages/PublicAnalyticsPage';

const REAL_TELANGANA_GEOJSON = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../public/data/telangana-districts.geojson'),
    'utf8'
  )
) as { type: string; features: Array<{ properties: Record<string, unknown> }> };

vi.mock('leaflet', () => {
  const makeInstance = () => {
    const inst = {
      remove: vi.fn(),
      setView: vi.fn(),
      panTo: vi.fn(),
      fitBounds: vi.fn(),
      getZoom: vi.fn(() => 7),
      invalidateSize: vi.fn(),
      on: vi.fn(),
      addTo: vi.fn(() => inst),
      setStyle: vi.fn(),
      bringToFront: vi.fn(),
      bindTooltip: vi.fn(),
      getBounds: vi.fn(() => ({ isValid: () => true })),
    };
    return inst;
  };
  const LMock = {
    map: vi.fn(() => makeInstance()),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    geoJSON: vi.fn(() => makeInstance()),
  };
  return { default: LMock, ...LMock };
});

const TEST_SCHOOL: School = {
  id: 'sch-analytics-1',
  name: 'ZPHS Siddipet Central',
  place_id: null,
  address: 'Siddipet, Telangana',
  district: 'Siddipet',
  latitude: 18.1018,
  longitude: 78.852,
  radius_meters: 200,
  geofence_mode: 'strict',
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
};

const TEST_EMPLOYEE: Employee = {
  id: 'emp-analytics-1',
  auth_user_id: 'auth-analytics-1',
  email: 'staff.analytics@example.com',
  full_name: 'K. Maheshwari',
  hsg_id: 'HSG/TS/701/2026',
  designation: 'Scout Master',
  assigned_school_id: TEST_SCHOOL.id,
  approval_status: 'approved',
  profile_locked: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const STAFF_SESSION: AuthSession = {
  userId: 'auth-analytics-1',
  email: TEST_EMPLOYEE.email,
  displayName: TEST_EMPLOYEE.full_name,
  isAdmin: false,
  mode: 'supabase',
};

describe('Telemetry accuracy, Admin Analytics continuation & /analytics LinkedIn showcase', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('ProfileMetricsTab aligns App Opens + Resumes, deduplicates Mock/Suspicious alerts, and renders AdminOperationsAnalytics cleanly below existing content', () => {
    const todayIst = getIstDateString();
    const yesterdayDate = `${todayIst.slice(0, 7)}-02`;

    const dailySummaries: DailyTelemetrySummary[] = [
      {
        id: 'ds-1',
        employee_id: TEST_EMPLOYEE.id,
        email: TEST_EMPLOYEE.email,
        summary_date: yesterdayDate,
        app_opens: 2,
        app_resumes: 3,
        app_closes: 2,
        app_backgrounds: 2,
        camera_opens: 2,
        camera_cancels: 0,
        photo_captures: 2,
        gps_acquisitions: 4,
        geofence_blocks: 0,
        mock_gps_triggers: 1,
        security_override_attempts: 0,
        checkin_submits: 1,
        checkout_submits: 1,
        first_event_at: `${yesterdayDate}T03:30:00.000Z`,
        last_event_at: `${yesterdayDate}T10:30:00.000Z`,
        updated_at: `${yesterdayDate}T11:00:00.000Z`,
      },
    ];

    const records: AttendanceRecord[] = [
      {
        id: 'att-1',
        employee_id: TEST_EMPLOYEE.id,
        school_id: TEST_SCHOOL.id,
        attendance_date: yesterdayDate,
        attendance_type: 'full_day',
        checkin_at: `${yesterdayDate}T03:45:00.000Z`, // 09:15 IST
        checkin_lat: TEST_SCHOOL.latitude,
        checkin_lng: TEST_SCHOOL.longitude,
        checkin_accuracy: 12,
        checkin_distance_m: 14,
        checkin_photo_path: 'emp/in.jpg',
        checkin_geofence_status: 'inside',
        checkout_at: `${yesterdayDate}T10:15:00.000Z`, // 15:45 IST
        checkout_lat: TEST_SCHOOL.latitude,
        checkout_lng: TEST_SCHOOL.longitude,
        checkout_accuracy: 10,
        checkout_distance_m: 16,
        checkout_photo_path: 'emp/out.jpg',
        checkout_geofence_status: 'inside',
        ai_liveness_status: 'passed',
        risk_score: 0,
        flags: {},
      },
    ];

    // Simultaneous telemetry mock trigger (1 in dailySummaries) + cheat_alerts row (1)
    // must NOT double-count as 2!
    const alerts: CheatAlert[] = [
      {
        id: 'al-1',
        employee_id: TEST_EMPLOYEE.id,
        email: TEST_EMPLOYEE.email,
        alert_type: 'mock_gps_detected',
        severity: 'critical',
        title: 'Mock GPS Detected',
        description: 'Spoofer active',
        school_id: TEST_SCHOOL.id,
        distance_meters: 0,
        metadata: {},
        resolved: false,
        resolved_at: null,
        created_at: `${yesterdayDate}T04:00:00.000Z`,
      },
    ];

    const openPublicSpy = vi.fn();

    render(
      <ProfileMetricsTab
        employees={[TEST_EMPLOYEE]}
        records={records}
        schools={[TEST_SCHOOL]}
        telemetryEvents={[]}
        alerts={alerts}
        dailyTelemetrySummaries={dailySummaries}
        pushCoverage={{
          totalDevices: 1,
          distinctStaffCount: 1,
          androidCount: 1,
          webCount: 0,
        }}
        onOpenPublicAnalytics={openPublicSpy}
        onRefresh={async () => {}}
      />
    );

    // Existing top-page Admin sections remain untouched
    expect(screen.getByTestId('all-employees-metrics-banner')).toBeTruthy();
    expect(screen.getByTestId('all-employees-metrics-breakdown')).toBeTruthy();

    // App Opens shows 2 + transparent resume reconciliation (+3 resumes · 5 entries)
    expect(screen.getByText(/\+3 resumes · 5 entries/i)).toBeTruthy();
    // Exit capture: 4 closes+bg / 5 entries = 80%
    expect(screen.getByText(/80% exit capture/i)).toBeTruthy();
    // Mock/suspicious deduplicated to 1 (not 2) — verify card explicitly
    const mockCard = screen
      .getByText(/Mock \/ Suspicious/i)
      .closest('div')
      ?.parentElement;
    expect(mockCard?.textContent).toContain('1');

    // Admin Operations Analytics continuation renders directly below existing UI
    const continuation = screen.getByTestId('admin-operations-analytics');
    expect(continuation).toBeTruthy();
    expect(
      screen.getByTestId('ops-shift-completion-pct').textContent
    ).toBe('100%');
    expect(screen.getByTestId('ops-ontime-pct').textContent).toBe('100%');
    expect(screen.getByText(/Roll-Call Compliance Funnel/i)).toBeTruthy();
    expect(screen.getByText(/Hourly Punch Cadence \(IST\)/i)).toBeTruthy();
    expect(screen.getAllByText(TEST_SCHOOL.name).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('open-public-analytics-link'));
    expect(openPublicSpy).toHaveBeenCalledTimes(1);
  });

  it('useAppTelemetry ignores auth token refreshes (same userId) and fires keepalive app_close on pagehide', async () => {
    const recordSpy = vi
      .spyOn(dataClient, 'recordTelemetry')
      .mockResolvedValue(undefined);
    const unloadSpy = vi
      .spyOn(dataClient, 'recordTelemetryOnUnload')
      .mockImplementation(() => {});

    const Probe: React.FC<{ session: AuthSession }> = ({ session }) => {
      const { sessionId } = useAppTelemetry(session);
      return <span data-testid="probe-sid">{sessionId}</span>;
    };

    const { rerender } = render(<Probe session={STAFF_SESSION} />);
    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledTimes(1);
      expect(recordSpy.mock.calls[0][0].event_type).toBe('app_open');
    });

    // Simulate Supabase TOKEN_REFRESHED producing a brand new session object for same user
    rerender(
      <Probe
        session={{
          ...STAFF_SESSION,
          displayName: 'K. Maheshwari',
        }}
      />
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(recordSpy).toHaveBeenCalledTimes(1);

    fireEvent(window, new Event('pagehide'));
    expect(unloadSpy).toHaveBeenCalledTimes(1);
    expect(unloadSpy.mock.calls[0][0].event_type).toBe('app_close');
  });

  it('AttendanceActionCard avoids passive geofence_blocked spam on mount and only logs on manual Refresh GPS', async () => {
    const farGps = {
      status: 'ok' as const,
      lat: 17.385,
      lng: 78.4867,
      accuracy: 15,
      samples: [],
      isMock: false,
      flags: [],
      reason: null,
      provider: 'browser-gps',
      mockSourcePackages: [],
      acquiredAtIso: '2026-12-16T03:45:00.000Z',
    };
    vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue(farGps);

    const trackSpy = vi.fn().mockResolvedValue(undefined);

    render(
      <AttendanceActionCard
        employee={TEST_EMPLOYEE}
        session={STAFF_SESSION}
        schools={[TEST_SCHOOL]}
        todayRecord={null}
        onTrackEvent={trackSpy}
        onAttendanceUpdated={async () => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('geofence-blocking-error')).toBeTruthy();
    });

    // Must NOT emit passive geofence_blocked on mount
    expect(
      trackSpy.mock.calls.filter((c) => c[0] === 'geofence_blocked').length
    ).toBe(0);

    // Explicit Refresh GPS while outside triggers manual_gps_refresh geofence_blocked
    vi.spyOn(antiCheat, 'acquireVerifiedLocation').mockResolvedValue({
      ...farGps,
      acquiredAtIso: '2026-12-16T03:46:00.000Z',
    });
    fireEvent.click(screen.getByRole('button', { name: /Refresh GPS/i }));

    await waitFor(() => {
      const blocks = trackSpy.mock.calls.filter(
        (c) => c[0] === 'geofence_blocked'
      );
      expect(blocks.length).toBe(1);
      expect(blocks[0][1]?.trigger).toBe('manual_gps_refresh');
    });
  });

  it('PublicAnalyticsPage & /analytics route render zero-PII telemetry showcase with Clean View screenshot toggle', async () => {
    const summaryFixture: PublicAnalyticsSummary = {
      available: true,
      privacy_mode: 'aggregated_zero_pii',
      month: '2026-12',
      generated_at_ist: '2026-12-16 18:00:00',
      working_days_mode: 'mon_sat',
      checkin_cutoff_ist: '09:30',
      full_day_checkout_after_ist: '15:30',
      telemetry_retention_days: 30,
      kpis: {
        approved_staff: 14,
        active_schools: 11,
        districts_covered: 4,
        working_days_elapsed: 14,
        total_checkins: 120,
        completed_shifts: 114,
        full_day_shifts: 108,
        half_day_shifts: 6,
        pending_checkout_count: 6,
        approved_doc_count: 3,
        on_time_checkins: 105,
        on_time_rate_pct: 87.5,
        shift_completion_rate_pct: 95.0,
        inside_geofence_punches: 228,
        outside_exception_punches: 6,
        geofence_compliance_pct: 97.4,
        offline_sealed_punches: 12,
        ai_liveness_verified: 210,
        median_gps_accuracy_m: 11,
        push_enabled_devices: 13,
        telemetry_hot_events: 480,
        daily_summary_rows: 112,
        monthly_summary_rows: 14,
        open_security_alerts: 0,
        resolved_security_alerts: 4,
        app_opens_month: 290,
        app_resumes_month: 140,
        app_closes_bg_month: 398,
        exit_capture_rate_pct: 92.6,
        camera_opens_month: 245,
        camera_cancels_month: 9,
        camera_completion_rate_pct: 96.3,
      },
      daily_pulse: [
        {
          date: '2026-12-15',
          checkins: 12,
          completed_shifts: 11,
          on_time: 10,
          pending_checkout: 1,
        },
        {
          date: '2026-12-16',
          checkins: 14,
          completed_shifts: 13,
          on_time: 12,
          pending_checkout: 1,
        },
      ],
      district_summary: [
        {
          district: 'Medchal-Malkajgiri',
          campuses: 5,
          total_punches: 58,
          completed_shifts: 56,
          inside_punches: 57,
          compliance_pct: 98.3,
        },
        {
          district: 'Hyderabad',
          campuses: 4,
          total_punches: 42,
          completed_shifts: 41,
          inside_punches: 42,
          compliance_pct: 100,
        },
        {
          district: 'Tiruvallur',
          campuses: 1,
          total_punches: 0,
          completed_shifts: 0,
          inside_punches: 0,
          compliance_pct: null,
        },
      ],
      hourly_cadence: [
        { hour_ist: 9, checkins: 88, checkouts: 0 },
        { hour_ist: 16, checkins: 2, checkouts: 91 },
      ],
    };

    const rpcSpy = vi
      .spyOn(dataClient, 'getPublicAnalyticsSummary')
      .mockResolvedValue(summaryFixture);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String((input as Request).url);
      if (url.includes('telangana-districts.geojson')) {
        return {
          ok: true,
          json: async () => REAL_TELANGANA_GEOJSON,
        } as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    });
    const navHome = vi.fn();

    render(<PublicAnalyticsPage onNavigateHome={navHome} />);

    expect(
      await screen.findByText(/Telangana Operations & App Usage Analytics/i)
    ).toBeTruthy();
    expect(rpcSpy).toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalled();
    expect(REAL_TELANGANA_GEOJSON.features).toHaveLength(33);
    expect(screen.getByTestId('public-kpi-campuses').textContent).toBe('11');
    expect(
      screen.getByTestId('public-kpi-shift-completion').textContent
    ).toBe('95%');
    expect(screen.getByTestId('public-kpi-geofence').textContent).toBe('97.4%');
    expect(screen.getByTestId('public-kpi-app-usage').textContent).toBe('430');
    expect(screen.getByTestId('app-usage-metrics-grid').textContent).toContain('290');
    expect(screen.getByTestId('app-usage-metrics-grid').textContent).toContain('245');

    // No promotional quotations or LinkedIn quote drawer rendered
    expect(screen.queryByTestId('copy-linkedin-post-btn')).toBeNull();
    expect(screen.queryByTestId('linkedin-post-draft-panel')).toBeNull();

    // Interactive Telangana 33-district GeoJSON map + synchronized table
    expect(screen.getByTestId('telangana-district-map-card')).toBeTruthy();
    const hyderabadBtn = await screen.findByTestId('district-row-hyderabad');
    expect(
      (await screen.findByTestId('map-selected-district-impact')).textContent
    ).toContain('Medchal Malkajgiri');
    fireEvent.click(hyderabadBtn);
    expect(screen.getByTestId('map-selected-district-impact').textContent).toContain(
      'Hyderabad'
    );
    expect(screen.getByTestId('map-selected-district-impact').textContent).toContain(
      '100%'
    );
    // Unmapped locality / outstation entries appear separately without guessing polygons
    expect(
      screen.getByTestId('unmapped-locality-clusters').textContent
    ).toContain('Tiruvallur');

    // Zero PII leaks on public showcase
    expect(document.body.textContent).not.toMatch(/staff\.analytics@example\.com/);
    expect(document.body.textContent).not.toMatch(/HSG\/TS\/701\/2026/);

    // Clean View toggle hides header navigation controls cleanly
    fireEvent.click(screen.getByTestId('toggle-screenshot-mode-btn'));
    expect(screen.queryByTestId('public-analytics-portal-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('exit-screenshot-mode-btn'));
    expect(screen.getByTestId('public-analytics-portal-btn')).toBeTruthy();

    fireEvent.click(screen.getByTestId('public-analytics-portal-btn'));
    expect(navHome).toHaveBeenCalledTimes(1);
    cleanup();

    // Full App routing test for /analytics directly
    window.history.pushState({}, '', '/analytics');
    render(<App />);
    expect(await screen.findByTestId('public-analytics-page')).toBeTruthy();

    // Verify Firebase Performance Monitoring SDK wiring in Web client + Android Gradle
    const appBuildGradle = readFileSync(
      resolve(__dirname, '../../../android/app/build.gradle'),
      'utf8'
    );
    const rootBuildGradle = readFileSync(
      resolve(__dirname, '../../../android/build.gradle'),
      'utf8'
    );
    expect(rootBuildGradle).toContain("com.google.firebase:perf-plugin:2.0.2");
    expect(appBuildGradle).toContain("com.google.firebase:firebase-perf");
    expect(appBuildGradle).toContain("com.google.firebase.firebase-perf");

    // Static check on migration 021 SQL: grants anon + excludes PII columns
    const sql021 = readFileSync(
      resolve(
        __dirname,
        '../../../../backend/supabase/migrations/021_public_analytics_summary.sql'
      ),
      'utf8'
    );
    expect(sql021).toContain('CREATE OR REPLACE FUNCTION public.get_public_analytics_summary');
    expect(sql021).toContain('TO anon, authenticated, service_role');
    expect(sql021).not.toMatch(/\bfull_name\b|\bhsg_id\b|\bcheckin_photo_path\b/);
  });
});

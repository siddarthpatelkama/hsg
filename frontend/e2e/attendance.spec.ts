import { test, expect, type Page } from '@playwright/test';

const SUPABASE_URL = 'https://e2e-mock.supabase.co';
const AUTH_STORAGE_KEY = 'sb-e2e-mock-auth-token';

function getTodayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

interface MockScenarioOptions {
  role: 'admin' | 'approved_staff' | 'pending_staff';
  fullName?: string;
  email?: string;
  dpdpConsentAt?: string | null;
  productTourCompletedAt?: string | null;
  workingDayOverrideToday?: boolean;
  sharedRecordHolder?: { record: Record<string, unknown> | null };
  sharedLeaveHolder?: { leaves: Array<Record<string, unknown>> };
}

async function setupMockSessionAndRoutes(
  page: Page,
  opts: MockScenarioOptions
): Promise<{
  submittedActions: Array<Record<string, unknown>>;
  consentCalls: number[];
}> {
  const userId =
    opts.role === 'admin'
      ? '00000000-0000-0000-0000-000000000001'
      : opts.role === 'pending_staff'
        ? '00000000-0000-0000-0000-000000000002'
        : '00000000-0000-0000-0000-000000000003';
  const email =
    opts.email ??
    (opts.role === 'admin'
      ? 'hsg.admin@telangana.gov.in'
      : opts.role === 'pending_staff'
        ? 'pending.staff@example.com'
        : 'approved.scout@example.com');
  const fullName =
    opts.fullName ??
    (opts.role === 'admin'
      ? 'State HQ Administrator'
      : opts.role === 'pending_staff'
        ? 'Pending Guide Captain'
        : 'R. Sai');

  const todayIst = getTodayIstDate();
  const schoolRow = {
    id: 'sch-e2e-1',
    name: 'Sage School Medipalli',
    district: 'Medchal-Malkajgiri',
    address: 'Medipally, Peerzadiguda',
    latitude: 17.4071,
    longitude: 78.6042,
    geofence_radius_meters: 200,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  let currentEmployee =
    opts.role === 'admin'
      ? null
      : {
        id: 'emp-e2e-1',
        auth_user_id: userId,
        email,
        full_name: fullName,
        hsg_id: opts.role === 'pending_staff' ? 'HSG/TS/9002/2026' : 'HSG/TS/9001/2026',
        designation: 'Scout Master',
        assigned_school_id: schoolRow.id,
        approval_status: opts.role === 'pending_staff' ? 'pending' : 'approved',
        profile_locked: true,
        dpdp_consent_at: opts.dpdpConsentAt !== undefined ? opts.dpdpConsentAt : null,
        dpdp_consent_version: '2026-12-v1',
        product_tour_completed_at:
          opts.productTourCompletedAt !== undefined
            ? opts.productTourCompletedAt
            : '2026-12-01T00:00:00Z',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      };

  let todayAttendance: Record<string, unknown> | null =
    opts.sharedRecordHolder?.record ?? null;
  const setTodayAttendance = (next: Record<string, unknown> | null) => {
    todayAttendance = next;
    if (opts.sharedRecordHolder) {
      opts.sharedRecordHolder.record = next;
    }
  };
  const submittedActions: Array<Record<string, unknown>> = [];
  const consentCalls: number[] = [];

  await page.addInitScript(
    ({ key, uid, userEmail, name }) => {
      window.localStorage.setItem(
        key,
        JSON.stringify({
          access_token: 'e2e-mock-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: 'e2e-mock-refresh-token',
          user: {
            id: uid,
            aud: 'authenticated',
            role: 'authenticated',
            email: userEmail,
            user_metadata: { full_name: name },
          },
        })
      );
    },
    {
      key: AUTH_STORAGE_KEY,
      uid: userId,
      userEmail: email,
      name: fullName,
    }
  );

  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const acceptHeader = req.headers()['accept'] ?? '';
    const wantsSingleObject = acceptHeader.includes('application/vnd.pgrst.object+json');

    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    if (pathname === '/auth/v1/user') {
      return json({
        id: userId,
        aud: 'authenticated',
        role: 'authenticated',
        email,
        user_metadata: { full_name: fullName },
      });
    }

    if (pathname === '/rest/v1/rpc/is_admin') {
      return json(opts.role === 'admin');
    }

    if (pathname === '/rest/v1/admin_emails') {
      const rows = [
        {
          id: 'adm-1',
          email: 'hsg.admin@telangana.gov.in',
          added_by: 'system',
          created_at: '2026-01-01T00:00:00Z',
        },
      ];
      if (opts.role !== 'admin') {
        return json(wantsSingleObject ? { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } : [], wantsSingleObject ? 406 : 200);
      }
      return json(wantsSingleObject ? rows[0] : rows);
    }

    if (pathname === '/rest/v1/app_config') {
      const cfg = {
        id: 'cfg-1',
        admin_email: 'hsg.admin@telangana.gov.in',
        onboarding_mode: 'approval_required',
        allow_field_profile_edit: false,
        default_geofence_radius_m: 200,
        checkin_cutoff_ist: '09:30',
        full_day_checkout_after_ist: '15:30',
        working_days_mode: 'mon_sat',
        max_gps_accuracy_meters: 150,
        enforce_assigned_school: true,
        telemetry_retention_days: 30,
        selfie_retention_days: 90,
        nightly_digest_enabled: false,
        updated_at: '2026-12-01T00:00:00Z',
      };
      return json(wantsSingleObject ? cfg : [cfg]);
    }

    if (pathname === '/rest/v1/rpc/get_or_link_my_employee') {
      return json(currentEmployee);
    }

    if (pathname === '/rest/v1/rpc/record_my_dpdp_consent') {
      consentCalls.push(Date.now());
      if (currentEmployee) {
        currentEmployee = {
          ...currentEmployee,
          dpdp_consent_at: new Date().toISOString(),
          dpdp_consent_version: '2026-12-v1',
        };
      }
      return json(currentEmployee);
    }

    if (pathname === '/rest/v1/rpc/complete_my_product_tour') {
      if (currentEmployee) {
        currentEmployee = {
          ...currentEmployee,
          product_tour_completed_at: new Date().toISOString(),
        };
      }
      return json(currentEmployee);
    }

    if (pathname === '/rest/v1/leave_requests') {
      return json(opts.sharedLeaveHolder?.leaves ?? []);
    }

    if (pathname === '/rest/v1/rpc/submit_leave_request') {
      const payload = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      const row = {
        id: 'leave-e2e-1',
        employee_id: 'emp-e2e-1',
        leave_type: payload.p_leave_type ?? 'casual',
        start_date: payload.p_start_date ?? todayIst,
        end_date: payload.p_end_date ?? todayIst,
        reason: payload.p_reason ?? 'Official Leave',
        status: 'pending',
        reviewed_by: null,
        reviewed_at: null,
        review_notes: null,
        created_at: new Date().toISOString(),
      };
      if (opts.sharedLeaveHolder) {
        opts.sharedLeaveHolder.leaves = [row, ...opts.sharedLeaveHolder.leaves];
      }
      return json(row);
    }

    if (pathname === '/rest/v1/rpc/review_leave_request') {
      const payload = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      const list = opts.sharedLeaveHolder?.leaves ?? [];
      let updated: Record<string, unknown> | null = null;
      const next = list.map((l) => {
        if (l.id === payload.p_leave_id) {
          updated = {
            ...l,
            status: payload.p_decision ?? 'approved',
            reviewed_by: 'hsg.admin@telangana.gov.in',
            reviewed_at: new Date().toISOString(),
            review_notes: payload.p_review_notes ?? null,
          };
          return updated;
        }
        return l;
      });
      if (opts.sharedLeaveHolder) {
        opts.sharedLeaveHolder.leaves = next;
      }
      return json(updated);
    }

    if (pathname === '/rest/v1/schools') {
      return json([schoolRow]);
    }

    if (pathname === '/rest/v1/employees') {
      if (currentEmployee) {
        return json([currentEmployee]);
      }
      if (opts.sharedRecordHolder || opts.sharedLeaveHolder) {
        return json([
          {
            id: 'emp-e2e-1',
            auth_user_id: '00000000-0000-0000-0000-000000000003',
            email: 'approved.scout@example.com',
            full_name: 'R. Sai',
            hsg_id: 'HSG/TS/9001/2026',
            designation: 'Scout Master',
            assigned_school_id: schoolRow.id,
            approval_status: 'approved',
            profile_locked: true,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ]);
      }
      return json([
        {
          id: 'emp-e2e-99',
          auth_user_id: '00000000-0000-0000-0000-000000000099',
          email: 'staff@example.com',
          full_name: 'Sri Venkata Subrahmanyeshwara Rao Nadendla',
          hsg_id: 'HSG/TS/0001/2026',
          designation: 'Scout Master',
          assigned_school_id: schoolRow.id,
          approval_status: 'approved',
          profile_locked: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ]);
    }

    if (pathname === '/rest/v1/holidays') {
      return json([]);
    }

    if (pathname === '/rest/v1/working_day_overrides') {
      return json(
        opts.workingDayOverrideToday !== false
          ? [
            {
              id: 'wdo-today',
              override_date: todayIst,
              reason: 'State HQ E2E Active Day',
              created_by: 'hsg.admin@telangana.gov.in',
              created_at: '2026-12-01T00:00:00Z',
            },
          ]
          : []
      );
    }

    if (pathname === '/rest/v1/attendance_records') {
      const latestRecord = opts.sharedRecordHolder
        ? opts.sharedRecordHolder.record
        : todayAttendance;
      const docStatusFilter = url.searchParams.get('doc_closure_status');
      let rows = latestRecord ? [latestRecord] : [];
      if (docStatusFilter === 'eq.pending') {
        rows = rows.filter(
          (r) => r.doc_closure_status === 'pending' && r.checkout_at === null
        );
      }
      if (wantsSingleObject) {
        return json(rows[0] ?? null);
      }
      return json(rows);
    }

    if (pathname === '/rest/v1/rpc/get_employee_attendance_standing') {
      return json({
        available: true,
        month: todayIst.slice(0, 7),
        scope_mode: 'designation',
        scope_label: 'Scout Master',
        designation: 'Scout Master',
        rank: 1,
        total_peers: 3,
        working_days_in_scope: 10,
        days_worked: todayAttendance ? 1 : 0,
        full_days: todayAttendance ? 1 : 0,
        half_days: 0,
        attendance_pct: todayAttendance ? 10 : 0,
        peer_avg_pct: 50,
        top_peer_pct: 90,
        current_streak: todayAttendance ? 1 : 0,
        best_streak: 5,
        last_attended_date: todayAttendance ? todayIst : null,
        bridged_holidays_count: 0,
        peers_rows: [],
      });
    }

    if (pathname === '/rest/v1/rpc/get_public_analytics_summary') {
      return json({
        available: true,
        privacy_mode: 'aggregated_zero_pii',
        month: todayIst.slice(0, 7),
        generated_at_ist: `${todayIst} 18:00:00`,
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
            date: todayIst,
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
        ],
        hourly_cadence: [
          { hour_ist: 9, checkins: 88, checkouts: 0 },
          { hour_ist: 16, checkins: 2, checkouts: 91 },
        ],
      });
    }

    if (pathname === '/rest/v1/device_push_tokens') {
      return json([{ employee_id: 'emp-e2e-1', user_id: userId, platform: 'android' }]);
    }

    if (pathname === '/rest/v1/cheat_alerts' || pathname === '/rest/v1/telemetry_events' || pathname === '/rest/v1/daily_telemetry_summaries' || pathname === '/rest/v1/monthly_employee_summaries' || pathname === '/rest/v1/admin_audit_logs') {
      return json([]);
    }

    if (pathname.startsWith('/storage/v1/object/attendance-selfies/')) {
      return json({ Key: pathname.replace('/storage/v1/object/', '') });
    }

    if (pathname === '/rest/v1/rpc/request_doc_checkout_closure') {
      const payload = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      const latestRecord = opts.sharedRecordHolder
        ? opts.sharedRecordHolder.record
        : todayAttendance;
      if (!latestRecord || latestRecord.id !== payload.p_attendance_id) {
        return json({ success: false, error: 'Attendance record not found.' });
      }
      const updated = {
        ...latestRecord,
        doc_closure_status: 'pending',
        doc_request_reason: payload.p_reason,
        doc_requested_attendance_type: payload.p_requested_type ?? 'full_day',
        doc_requested_at: new Date().toISOString(),
      };
      setTodayAttendance(updated);
      return json({ success: true, record: updated, error: null });
    }

    if (pathname === '/rest/v1/rpc/review_doc_checkout_closure') {
      const payload = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      const latestRecord = opts.sharedRecordHolder
        ? opts.sharedRecordHolder.record
        : todayAttendance;
      if (!latestRecord || latestRecord.id !== payload.p_attendance_id) {
        return json({ success: false, error: 'Attendance record not found.' });
      }
      const decision = String(payload.p_decision ?? 'approved');
      const updated = {
        ...latestRecord,
        doc_closure_status: decision,
        attendance_type:
          decision === 'approved'
            ? (payload.p_approved_type ?? latestRecord.attendance_type)
            : latestRecord.attendance_type,
        doc_reviewed_by: 'hsg.admin@telangana.gov.in',
        doc_reviewed_at: new Date().toISOString(),
        doc_review_notes: payload.p_review_notes ?? '',
      };
      setTodayAttendance(updated);
      return json({ success: true, record: updated, error: null });
    }

    if (pathname === '/rest/v1/rpc/submit_attendance_action') {
      const payload = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      submittedActions.push(payload);
      const nowIso = new Date().toISOString();
      if (payload.p_action === 'checkin') {
        setTodayAttendance({
          id: 'att-e2e-1',
          employee_id: 'emp-e2e-1',
          school_id: payload.p_school_id,
          attendance_date: todayIst,
          attendance_type: payload.p_attendance_type,
          checkin_at: nowIso,
          checkin_lat: payload.p_lat,
          checkin_lng: payload.p_lng,
          checkin_accuracy: payload.p_accuracy,
          checkin_distance_m: 12,
          checkin_geofence_status: 'inside',
          checkin_photo_path: payload.p_photo_path,
          checkout_at: null,
          checkout_lat: null,
          checkout_lng: null,
          checkout_accuracy: null,
          checkout_distance_m: null,
          checkout_geofence_status: null,
          checkout_photo_path: null,
          doc_closure_status: null,
          is_mock_gps_flagged: false,
          risk_score: 0,
          anti_cheat_flags: [],
          submitted_by_email: email,
          created_at: nowIso,
          updated_at: nowIso,
        });
      }
      return json({
        success: true,
        record: todayAttendance,
        distance_meters: 12,
        geofence_status: 'inside',
        error: null,
        alert_triggered: false,
      });
    }

    return json({});
  });

  return { submittedActions, consentCalls };
}

test.describe('HSG Telangana E2E Flows', () => {
  test('1. Login gate renders Google Sign-In cleanly without top dark bar', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByText('HINDUSTAN SCOUTS & GUIDES — TELANGANA')
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Sign in with Google/i })
    ).toBeVisible();
    // Verify Privacy & Terms links are reachable
    await expect(page.getByRole('link', { name: /Privacy/i }).first()).toBeVisible();
  });

  test('2. Pending staff sees AccessPendingPage gate and cannot access check-in', async ({
    page,
  }) => {
    await setupMockSessionAndRoutes(page, { role: 'pending_staff' });
    await page.goto('/');

    await expect(
      page.getByText(/Approval Pending|Pending State HQ Review/i).first()
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('staff-checkin-btn')).toHaveCount(0);
  });

  test('3. Approved staff: DPDP consent -> checkout-before-check-in blocked -> Check-In punch happy path', async ({
    page,
    context,
  }) => {
    await context.setGeolocation({
      latitude: 17.4071,
      longitude: 78.6042,
      accuracy: 12,
    });

    const { submittedActions, consentCalls } = await setupMockSessionAndRoutes(
      page,
      {
        role: 'approved_staff',
        fullName: 'R. Sai',
        dpdpConsentAt: null,
      }
    );

    await page.goto('/');

    // DPDP first-login consent prompt shows and persists
    await expect(page.getByTestId('dpdp-first-login-banner')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId('dpdp-consent-accept-btn').click();
    await expect.poll(() => consentCalls.length).toBeGreaterThan(0);
    await expect(page.getByTestId('dpdp-first-login-banner')).toBeHidden();

    // Checkout before Check-In is cleanly blocked
    await page.getByTestId('staff-checkout-btn').click();
    await expect(
      page.getByText(/Please complete today's Check-In first/i)
    ).toBeVisible();
    expect(submittedActions).toHaveLength(0);

    // Check-In happy path: open camera -> capture synthetic video frame -> submit punch
    await page.getByTestId('staff-checkin-btn').click();
    await expect(page.getByTestId('geofence-blocking-error')).toHaveCount(0);

    await page.getByTestId('open-camera-btn').click();
    await expect(page.getByTestId('capture-selfie-btn')).toBeEnabled({
      timeout: 15_000,
    });
    await page.getByTestId('capture-selfie-btn').click();

    await expect(page.getByTestId('submit-attendance-btn')).toBeEnabled({
      timeout: 10_000,
    });
    await page.getByTestId('submit-attendance-btn').click();

    await expect(
      page.getByText(/Thank you for your coordination\./i).first()
    ).toBeVisible({ timeout: 15_000 });
    expect(submittedActions).toHaveLength(1);
    expect(submittedActions[0].p_action).toBe('checkin');
  });

  test('4. Mobile viewports: Admin Concept 1 & Scoutmaster Concept A stay aligned without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const longName = 'Sri Venkata Subrahmanyeshwara Rao Nadendla';
    await setupMockSessionAndRoutes(page, {
      role: 'approved_staff',
      fullName: longName,
      dpdpConsentAt: '2026-12-01T00:00:00Z',
    });

    await page.goto('/');
    await expect(page.getByTestId('scoutmaster-mobile-bottom-nav')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId('scoutmaster-mobile-tab-performance')).toBeVisible();
    // Sign Out replaces Exit cleanly on mobile
    await expect(page.getByRole('button', { name: /Sign Out/i })).toBeVisible();

    // Separate tabs: Punch is clean, Profile opens Profile view
    await expect(page.getByTestId('scoutmaster-profile-box')).toHaveCount(0);
    await page.getByTestId('scoutmaster-mobile-tab-profile').click();
    await expect(page.getByTestId('scoutmaster-profile-name')).toContainText(
      longName
    );
    const staffOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(staffOverflow).toBe(false);

    // Performance tab renders Monthly Progress, Streak, Rank without horizontal overflow
    await page.getByTestId('scoutmaster-mobile-tab-performance').click();
    await expect(page.getByTestId('employee-standing-card')).toBeVisible();
    const perfOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(perfOverflow).toBe(false);

    // Verify Admin mobile layout + Today (IST) Register default
    await setupMockSessionAndRoutes(page, { role: 'admin' });
    await page.goto('/');
    await expect(page.getByTestId('admin-mobile-bottom-nav')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId('admin-mobile-tab-report')).toBeVisible();
    await expect(page.getByTestId('admin-mobile-tab-calendar')).toBeVisible();
    await expect(page.getByTestId('admin-mobile-overview-bento')).toBeVisible();
    await page.getByTestId('admin-mobile-tab-register').click();
    await expect(page.getByTestId('register-window-today')).toHaveClass(
      /bg-hsg-navy/
    );
    const adminOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(adminOverflow).toBe(false);
  });

  test('5. Pending Check-Out & Request DOC workflow: Calendar shows amber pending_checkout, Admin approves DOC notification, Calendar turns green Full Day (Desktop + Mobile)', async ({
    page,
  }) => {
    const todayIst = getTodayIstDate();
    const sharedRecordHolder: { record: Record<string, unknown> | null } = {
      record: {
        id: 'att-e2e-doc-1',
        employee_id: 'emp-e2e-1',
        school_id: 'sch-e2e-1',
        attendance_date: todayIst,
        attendance_type: 'full_day',
        checkin_at: `${todayIst}T04:00:00.000Z`,
        checkin_lat: 17.4071,
        checkin_lng: 78.6042,
        checkin_accuracy: 10,
        checkin_distance_m: 9,
        checkin_geofence_status: 'inside',
        checkin_photo_path: '00000000-0000-0000-0000-000000000003/checkin.jpg',
        checkout_at: null,
        checkout_lat: null,
        checkout_lng: null,
        checkout_accuracy: null,
        checkout_distance_m: null,
        checkout_geofence_status: null,
        checkout_photo_path: null,
        doc_closure_status: null,
        risk_score: 0,
        flags: {},
      },
    };

    // Scoutmaster sees Pending Check-Out (not green Full Day) on Calendar and submits Request DOC
    await page.setViewportSize({ width: 390, height: 844 });
    await setupMockSessionAndRoutes(page, {
      role: 'approved_staff',
      fullName: 'R. Sai',
      dpdpConsentAt: '2026-12-01T00:00:00Z',
      sharedRecordHolder,
    });
    await page.goto('/');

    // Dedicated History tab displays Today's Attendance FIRST, followed by Full Attendance History
    await page.getByTestId('scoutmaster-mobile-tab-history').click();
    await expect(page.getByTestId('todays-attendance-box')).toContainText(
      /Pending Check-Out/i,
      { timeout: 15_000 }
    );
    await expect(page.getByTestId('staff-history-full')).toBeVisible();

    // Dedicated Calendar tab opens cleanly on mobile
    await page.getByTestId('scoutmaster-mobile-tab-calendar').click();
    const calTile = page.getByTestId(`cal-day-${todayIst}`);
    await expect(calTile).toHaveAttribute('data-status', 'pending_checkout');

    // Back to History to trigger Request DOC from Today's Attendance
    await page.getByTestId('scoutmaster-mobile-tab-history').click();
    await page.getByTestId('todays-request-doc-btn').click();
    await expect(page.getByTestId('request-doc-modal')).toBeVisible();
    await page
      .getByTestId('doc-closure-reason-input')
      .fill('Field camp ran late; phone battery drained before Check-Out');
    await page.getByTestId('submit-doc-closure-btn').click();
    await expect(page.getByTestId('request-doc-modal')).toBeHidden();
    await expect(page.getByTestId('todays-doc-pending-note')).toBeVisible();

    const mobileStaffOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileStaffOverflow).toBe(false);

    // State HQ Admin reviews DOC Request notification on Desktop, approves Full Day, verifies Green Calendar
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await setupMockSessionAndRoutes(page, {
      role: 'admin',
      sharedRecordHolder,
    });
    await page.goto('/');

    await expect(
      page.getByTestId('admin-doc-notifications-badge')
    ).toHaveText('1', { timeout: 15_000 });
    const panel = page.getByTestId('admin-doc-requests-panel');
    await expect(panel).toContainText(
      'Field camp ran late; phone battery drained before Check-Out'
    );

    await page.getByTestId('doc-approve-full-att-e2e-doc-1').click();
    await expect(
      page.getByTestId('admin-doc-notifications-badge')
    ).toHaveCount(0);

    await expect(page.getByTestId('admin-calendar-btn')).toHaveCount(0);
    await page.getByTestId('admin-tab-calendar').click();
    await expect(page.getByTestId(`cal-day-${todayIst}`)).toHaveAttribute(
      'data-status',
      'present_full'
    );
  });

  test('6. Guided Product Tour Zero-Storage Sandbox -> Apply Leave -> Admin Notification Center (Checked-In Fraction + Leave Approve) -> On-Leave Calendar', async ({
    page,
  }) => {
    const todayIst = getTodayIstDate();
    const sharedLeaveHolder: { leaves: Array<Record<string, unknown>> } = {
      leaves: [],
    };

    await page.setViewportSize({ width: 390, height: 844 });
    const { submittedActions } = await setupMockSessionAndRoutes(page, {
      role: 'approved_staff',
      fullName: 'R. Sai',
      dpdpConsentAt: '2026-12-01T00:00:00Z',
      productTourCompletedAt: null,
      sharedLeaveHolder,
    });
    await page.goto('/');

    // 1. First-login Guided Tour opens automatically + Step 3 Zero-Storage Practice Selfie never triggers punch upload
    const tourModal = page.getByTestId('product-tour-modal');
    await expect(tourModal).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('tour-next-btn').click();
    await page.getByTestId('tour-simulate-gps-btn').click();
    await expect(page.getByTestId('tour-gps-sim-result')).toBeVisible();
    await page.getByTestId('tour-next-btn').click();

    await expect(page.getByTestId('tour-zero-storage-banner')).toBeVisible();
    await page.getByTestId('tour-capture-sandbox-btn').click();
    await expect(page.getByTestId('tour-practice-preview-img')).toBeVisible();
    expect(submittedActions).toHaveLength(0);

    await page.getByTestId('tour-next-btn').click();
    await page.getByTestId('tour-finish-btn').click();
    await expect(tourModal).toBeHidden();

    // 2. Staff applies for Casual Leave from the in-app modal
    await page.getByTestId('staff-apply-leave-btn').click();
    await expect(page.getByTestId('apply-leave-modal')).toBeVisible();
    await page
      .getByTestId('leave-reason-input')
      .fill('Attending State Scout District Planning Workshop');
    await page.getByTestId('submit-leave-request-btn').click();
    await expect(page.getByTestId('apply-leave-modal')).toBeHidden();

    // 3. State HQ Admin opens Notification Center drawer, reviews X/Y Checked-In fraction, approves Leave -> Calendar flips to on_leave
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await setupMockSessionAndRoutes(page, {
      role: 'admin',
      sharedLeaveHolder,
    });
    await page.goto('/');

    await expect(
      page.getByTestId('admin-doc-notifications-badge')
    ).toHaveText('1', { timeout: 15_000 });
    await page.getByTestId('admin-doc-notifications-btn').click();

    const drawer = page.getByTestId('notification-center-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId('admin-checkin-fraction-text')).toHaveText(
      '0 / 1'
    );
    await drawer.getByTestId('approve-leave-leave-e2e-1').click();
    await expect(drawer.getByTestId('approve-leave-leave-e2e-1')).toHaveCount(
      0,
      { timeout: 10_000 }
    );
    await drawer.getByTestId('notification-center-close-btn').click();

    await expect(page.getByTestId('admin-calendar-btn')).toHaveCount(0);
    await page.getByTestId('admin-tab-calendar').click();
    await expect(page.getByTestId(`cal-day-${todayIst}`)).toHaveAttribute(
      'data-status',
      'on_leave'
    );
  });

  test('7. Admin Profile Metrics Continuation & Public Minimalist /analytics LinkedIn Showcase', async ({
    page,
  }) => {
    await setupMockSessionAndRoutes(page, { role: 'admin' });
    await page.goto('/');

    await page.getByTestId('admin-tab-metrics').click();
    await expect(page.getByTestId('all-employees-metrics-banner')).toBeVisible({
      timeout: 15_000,
    });
    const continuation = page.getByTestId('admin-operations-analytics');
    await expect(continuation).toBeVisible();
    await expect(continuation.getByTestId('ops-shift-completion-pct')).toBeVisible();

    await continuation.getByTestId('open-public-analytics-link').click();
    await expect(page.getByTestId('public-analytics-page')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId('public-kpi-campuses')).toHaveText('11');
    await expect(page.getByTestId('public-kpi-shift-completion')).toHaveText(
      '95%'
    );
    await expect(page.getByTestId('public-kpi-geofence')).toHaveText('97.4%');
    await expect(page.getByTestId('public-kpi-app-usage')).toHaveText('430');
    await expect(page.getByTestId('telangana-district-map-card')).toBeVisible();
    await expect(page.getByTestId('app-usage-metrics-grid')).toBeVisible();

    // Verify authentic 33 Telangana GeoJSON polygons render in Leaflet
    await expect(
      page.locator('[data-testid="telangana-leaflet-map"] .leaflet-overlay-pane path')
    ).toHaveCount(33, { timeout: 15_000 });
    await page.getByTestId('district-row-hyderabad').click();
    await expect(page.getByTestId('map-selected-district-impact')).toContainText(
      'Hyderabad'
    );
    await expect(page.getByTestId('map-selected-district-impact')).toContainText(
      '100%'
    );
    await expect(page.getByTestId('copy-linkedin-post-btn')).toHaveCount(0);
    await expect(page.getByTestId('linkedin-post-draft-panel')).toHaveCount(0);

    await page.getByTestId('toggle-screenshot-mode-btn').click();
    await expect(page.getByTestId('public-analytics-portal-btn')).toHaveCount(0);
    await page.getByTestId('exit-screenshot-mode-btn').click();
    await expect(page.getByTestId('public-analytics-portal-btn')).toBeVisible();
  });
});

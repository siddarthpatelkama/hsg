import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadClientsWithEnv(url: string, anonKey: string) {
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', url);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', anonKey);
  const [dataMod, supaMod] = await Promise.all([
    import('../dataClient'),
    import('../supabaseClient'),
  ]);
  return {
    client: dataMod.dataClient,
    redirectUrl: dataMod.NATIVE_OAUTH_REDIRECT_URL,
    supaMod,
  };
}

describe('dataClient real Supabase configuration & white-box/black-box guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('reports misconfigured mode and blocks auth/DB calls cleanly when Supabase env vars are missing', async () => {
    const { client } = await loadClientsWithEnv('', '');
    expect(client.getRuntimeMode()).toBe('misconfigured');
    expect(await client.getSession()).toBeNull();
    await expect(client.signInWithGoogle()).rejects.toThrow(
      /Supabase client is not configured/i
    );
    await expect(client.getAppConfig()).rejects.toThrow(
      /Supabase client is not configured/i
    );
    await expect(client.listSchools()).rejects.toThrow(
      /Supabase client is not configured/i
    );
  });

  it('activates supabase runtime mode when URL and publishable/anon key are configured and guards unauthenticated submissions', async () => {
    const { client: unconfigured } = await loadClientsWithEnv('', '');
    await expect(
      unconfigured.submitAttendanceAction({
        action: 'checkin',
        schoolId: 'sch-1',
        attendanceType: 'full_day',
        lat: 17.4036,
        lng: 78.5144,
        accuracy: 10,
        isMockGps: false,
        photoDataUrlOrBlob: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      })
    ).rejects.toThrow(/Supabase client is not configured/i);

    const { client: configured, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    expect(configured.getRuntimeMode()).toBe('supabase');
    expect(supaMod.supabase).not.toBeNull();
    const unauthResult = await configured.submitAttendanceAction({
      action: 'checkin',
      schoolId: 'sch-1',
      attendanceType: 'full_day',
      lat: 17.4036,
      lng: 78.5144,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    });
    expect(unauthResult).toMatchObject({
      success: false,
      geofenceStatus: 'blocked',
      error: 'Authentication required.',
    });
  });

  it('initializes Supabase client cleanly even when globalThis.WebSocket is undefined', async () => {
    vi.stubGlobal('WebSocket', undefined);
    try {
      const { client, supaMod } = await loadClientsWithEnv(
        'https://example-project.supabase.co',
        'sb_publishable_test_key'
      );
      expect(client.getRuntimeMode()).toBe('supabase');
      expect(supaMod.supabase).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns empty string for blank photo path and passes through http/data URLs without hitting storage', async () => {
    const { client } = await loadClientsWithEnv('', '');
    expect(await client.getSelfieSignedUrl('')).toBe('');
    expect(await client.getSelfieSignedUrl('https://example.com/a.jpg')).toBe(
      'https://example.com/a.jpg'
    );
    expect(
      await client.getSelfieSignedUrl('data:image/jpeg;base64,abc')
    ).toBe('data:image/jpeg;base64,abc');
  });

  it('onAuthStateChange returns a safe no-op unsubscribe when Supabase is unconfigured', async () => {
    const { client, supaMod } = await loadClientsWithEnv('', '');
    expect(supaMod.supabase).toBeNull();
    const unsub = client.onAuthStateChange(() => {});
    expect(typeof unsub).toBe('function');
    expect(() => unsub()).not.toThrow();
  });

  it('recordTelemetry exits quietly without throwing when Supabase client is not configured', async () => {
    const { client } = await loadClientsWithEnv('', '');
    await expect(
      client.recordTelemetry({
        event_type: 'app_open',
        session_id: 'sess-test',
      })
    ).resolves.toBeUndefined();
  });

  it('parses single or comma-separated VITE_ADMIN_EMAIL and VITE_GOOGLE_WEB_CLIENT_ID cleanly', async () => {
    const { supaMod } = await loadClientsWithEnv('', '');
    vi.stubEnv(
      'VITE_ADMIN_EMAIL',
      ' BrotherInLaw@Gmail.com , hindustanscoutsandguidestg@gmail.com '
    );
    vi.stubEnv('VITE_GOOGLE_WEB_CLIENT_ID', ' 12345.apps.googleusercontent.com ');
    expect(supaMod.getConfiguredAdminEmails()).toEqual([
      'brotherinlaw@gmail.com',
      'hindustanscoutsandguidestg@gmail.com',
    ]);
    expect(supaMod.getGoogleWebClientId()).toBe('12345.apps.googleusercontent.com');
  });

  it('ignores non-auth deep links and enforces OAuth error/Supabase checks on native callback URLs', async () => {
    const { client, redirectUrl } = await loadClientsWithEnv('', '');
    expect(redirectUrl).toBe('in.hsgtelangana.attendance://auth/callback');
    expect(
      await client.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://other/path'
      )
    ).toBe(false);
    await expect(
      client.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://#error_description=Cancelled'
      )
    ).rejects.toThrow(/Cancelled/i);
    await expect(
      client.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://auth/callback?error_description=Access+denied'
      )
    ).rejects.toThrow(/Access denied/i);
    await expect(
      client.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://auth/callback?code=pkce_test_code'
      )
    ).rejects.toThrow(/Supabase client is not configured/i);
  });

  it('throws clear errors on deleteSchool for FK 23503 or RLS zero-row rejection and unlinks dependencies when forced', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;

    // 1. Foreign key violation (23503) surfaces SCHOOL_HAS_ATTENDANCE
    vi.spyOn(supa, 'from').mockImplementation(() => ({
      delete: () => ({
        eq: () => ({
          select: async () => ({
            data: null,
            error: {
              code: '23503',
              message: 'violates foreign key constraint "attendance_records_school_id_fkey"',
            },
          }),
        }),
      }),
    }) as never);
    await expect(client.deleteSchool('sch-1')).rejects.toThrow(
      /SCHOOL_HAS_ATTENDANCE/i
    );

    // 2. RLS 0-row delete throws an explicit error instead of succeeding silently
    vi.spyOn(supa, 'from').mockImplementation(() => ({
      delete: () => ({
        eq: () => ({
          select: async () => ({ data: [], error: null }),
        }),
      }),
    }) as never);
    await expect(client.deleteSchool('sch-1')).rejects.toThrow(
      /School could not be deleted/i
    );

    // 3. Force delete invokes force_delete_school_cascade RPC with typed phrase, and falls back to multi-table unlink/cascade on SQL 42883
    const rpcSpy = vi
      .spyOn(supa, 'rpc')
      .mockResolvedValueOnce({ data: null, error: null } as never)
      .mockResolvedValueOnce({
        data: null,
        error: { code: '42883', message: 'function does not exist' },
      } as never);

    await expect(
      client.deleteSchool('sch-1', { force: true, confirmPhrase: 'DELETE' })
    ).resolves.toBeUndefined();
    expect(rpcSpy).toHaveBeenCalledWith('force_delete_school_cascade', {
      p_school_id: 'sch-1',
      p_confirm_phrase: 'DELETE',
    });

    const calls: string[] = [];
    vi.spyOn(supa, 'from').mockImplementation(((table: string) => {
      calls.push(table);
      if (table === 'employees' || table === 'cheat_alerts') {
        return {
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'attendance_records') {
        return {
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      return {
        delete: () => ({
          eq: () => ({
            select: async () => ({ data: [{ id: 'sch-1' }], error: null }),
          }),
        }),
      };
    }) as never);

    await expect(
      client.deleteSchool('sch-1', { force: true })
    ).resolves.toBeUndefined();
    expect(calls).toEqual([
      'employees',
      'cheat_alerts',
      'attendance_records',
      'schools',
    ]);
  });

  it('validates, adds, handles duplicate 23505, and deletes admin emails cleanly', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;

    await expect(client.addAdminEmail('not-an-email')).rejects.toThrow(
      /valid Gmail or email/i
    );

    vi.spyOn(supa, 'from').mockImplementation(() => ({
      insert: (row: { email: string }) => ({
        select: () => ({
          single: async () => ({
            data: {
              id: 'adm-1',
              email: row.email,
              created_at: '2026-12-13T00:00:00Z',
            },
            error: null,
          }),
        }),
      }),
    }) as never);

    const added = await client.addAdminEmail('  NewAdmin@Gmail.com ');
    expect(added.email).toBe('newadmin@gmail.com');

    vi.spyOn(supa, 'from').mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { code: '23505', message: 'duplicate key value' },
          }),
        }),
      }),
    }) as never);

    await expect(client.addAdminEmail('newadmin@gmail.com')).rejects.toThrow(
      /already an authorized admin/i
    );

    vi.spyOn(supa, 'from').mockImplementation(() => ({
      delete: () => ({
        eq: () => ({
          select: async () => ({ data: [], error: null }),
        }),
      }),
    }) as never);

    await expect(client.deleteAdminEmail('adm-1')).rejects.toThrow(
      /Admin email could not be deleted/i
    );
  });

  it('rejects empty or tiny selfie payloads before storage upload', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;
    vi.spyOn(supa.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'user-1', email: 'staff@example.com' } },
      error: null,
    } as never);
    const storageSpy = vi.spyOn(supa.storage, 'from');

    const result = await client.submitAttendanceAction({
      action: 'checkin',
      schoolId: 'sch-1',
      attendanceType: 'full_day',
      lat: 17.4036,
      lng: 78.5144,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: new Blob(['tiny'], { type: 'image/jpeg' }),
    });

    expect(result).toMatchObject({
      success: false,
      geofenceStatus: 'blocked',
      error: 'Captured selfie photo was empty or incomplete. Please retake the photo.',
    });
    expect(storageSpy).not.toHaveBeenCalled();
  });

  it('normalizes relative signed selfie URLs against VITE_SUPABASE_URL', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;
    vi.spyOn(supa.storage, 'from').mockImplementation(
      () =>
        ({
          createSignedUrl: async () => ({
            data: {
              signedUrl:
                '/storage/v1/object/sign/attendance-selfies/u1/2026-12-13_checkin.jpg?token=tok',
            },
            error: null,
          }),
        }) as never
    );

    const signed = await client.getSelfieSignedUrl('u1/2026-12-13_checkin.jpg');
    expect(signed).toBe(
      'https://example-project.supabase.co/storage/v1/object/sign/attendance-selfies/u1/2026-12-13_checkin.jpg?token=tok'
    );
  });

  it('normalizes leading slashes and redundant bucket prefix before signedUrl and download', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;
    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `/storage/v1/object/sign/attendance-selfies/${path}?t=1` },
      error: null,
    }));
    const download = vi.fn(async () => ({
      data: new Blob(['ok'], { type: 'image/jpeg' }),
      error: null,
    }));
    vi.spyOn(supa.storage, 'from').mockImplementation(
      () => ({ createSignedUrl, download }) as never
    );

    await client.getSelfieSignedUrl('/attendance-selfies/u1/2026-12-13/ci.jpg');
    expect(createSignedUrl).toHaveBeenCalledWith('u1/2026-12-13/ci.jpg', 120);

    const createObjMock = vi.fn(() => 'blob:test');
    const urlCtor = URL as unknown as {
      createObjectURL?: (b: Blob) => string;
    };
    const prevCreateObj = urlCtor.createObjectURL;
    urlCtor.createObjectURL = createObjMock;
    try {
      await client.downloadSelfieObjectUrl(
        '/attendance-selfies/u1/2026-12-13/co.jpg'
      );
      expect(download).toHaveBeenCalledWith('u1/2026-12-13/co.jpg');
      expect(createObjMock).toHaveBeenCalled();
    } finally {
      urlCtor.createObjectURL = prevCreateObj;
    }
  });

  it('removes uploaded selfie object if submit_attendance_action RPC rejects attendance', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;
    vi.spyOn(supa.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'uid-99', email: 'staff@example.org' } },
      error: null,
    } as never);

    const removeSpy = vi.fn(async (_paths: string[]) => ({
      data: [],
      error: null,
    }));
    vi.spyOn(supa.storage, 'from').mockImplementation(
      () =>
        ({
          upload: async () => ({ data: { path: 'ok' }, error: null }),
          remove: removeSpy,
        }) as never
    );
    vi.spyOn(supa, 'rpc').mockResolvedValue({
      data: {
        success: false,
        record: null,
        distance_meters: 450,
        geofence_status: 'blocked',
        error: 'Outside 200 m strict geofence',
        alert_triggered: true,
      },
      error: null,
    } as never);

    const res = await client.submitAttendanceAction({
      action: 'checkin',
      schoolId: 'sch-hq',
      attendanceType: 'full_day',
      lat: 17.408,
      lng: 78.5144,
      accuracy: 10,
      isMockGps: false,
      photoDataUrlOrBlob: new Blob([new Uint8Array(400)], { type: 'image/jpeg' }),
    });

    expect(res.success).toBe(false);
    expect(removeSpy).toHaveBeenCalledTimes(1);
    const removedPaths = removeSpy.mock.calls[0]?.[0];
    expect(removedPaths?.[0]).toMatch(/^uid-99\/\d{4}-\d{2}-\d{2}\/checkin-/);
  });

  it('SQL migrations preserve required RPCs, designations, cascades, storage RLS, and zero demo artifacts', () => {
    const migDir = resolve(__dirname, '../../../../backend/supabase/migrations');
    const sql1 = readFileSync(resolve(migDir, '001_schema_and_rls.sql'), 'utf8');
    const sql2 = readFileSync(resolve(migDir, '002_rpc_anti_cheat.sql'), 'utf8');
    const sql3 = readFileSync(resolve(migDir, '003_seed_schools_and_admin.sql'), 'utf8');
    const sql4 = readFileSync(resolve(migDir, '004_allow_school_delete_cascade.sql'), 'utf8');
    const sql5 = readFileSync(resolve(migDir, '005_fix_selfie_storage_policy.sql'), 'utf8');
    const sql7 = readFileSync(
      resolve(migDir, '007_settings_attendance_and_geofence.sql'),
      'utf8'
    );
    const sql8 = readFileSync(
      resolve(migDir, '008_checkout_attendance_type_and_cutoff.sql'),
      'utf8'
    );
    const sql9 = readFileSync(
      resolve(migDir, '009_telemetry_summaries_and_retention.sql'),
      'utf8'
    );
    const sql10 = readFileSync(
      resolve(migDir, '010_security_hardening_rpc_and_alerts.sql'),
      'utf8'
    );
    const sql11 = readFileSync(
      resolve(migDir, '011_holiday_lockdown_and_working_overrides.sql'),
      'utf8'
    );

    expect(sql1).toContain('public.is_admin()');
    for (const role of [
      'Scout Master',
      'Guide Captain',
      'DOC Assistant',
      'DOC',
      'State Organizing Commissioner',
      'State Secretary',
    ]) {
      expect(sql1).toContain(`'${role}'`);
      expect(sql2).toContain(`'${role}'`);
    }
    expect(sql1).not.toMatch(/\bis_demo\b/i);
    expect(sql2).toContain('CREATE OR REPLACE FUNCTION public.submit_attendance_action');
    expect(sql3).toContain('hindustanscoutsandguidestg@gmail.com');
    expect(sql3).toContain('snehith.hindhustanscouts@gmail.com');
    expect(sql3).toContain('www.hindustanscoutsandguidestg@gmail.com');
    expect(sql4).toContain('ON DELETE CASCADE');
    expect(sql5).toContain('attendance_selfies_select_own_or_admin');
    expect(sql5).toContain('attendance_selfies_insert_own_folder');
    expect(sql7).toContain('checkin_cutoff_ist');
    expect(sql7).toContain('working_days_mode');
    expect(sql7).toContain('min_full_day_shift_minutes');
    expect(sql7).toContain('max_gps_accuracy_meters');
    expect(sql8).toContain('CREATE OR REPLACE FUNCTION public.submit_attendance_action');
    expect(sql8).toContain("p_attendance_type = 'full_day'");
    expect(sql8).toContain('attendance_type = p_attendance_type');
    expect(sql9).toContain('daily_telemetry_summaries');
    expect(sql9).toContain('monthly_employee_summaries');
    expect(sql9).toContain('telemetry_retention_days');
    expect(sql9).toContain('CREATE OR REPLACE FUNCTION public.rollup_and_prune_telemetry');
    expect(sql9).toContain('DELETE FROM public.telemetry_events');
    expect(sql9).not.toMatch(/DELETE FROM public\.cheat_alerts/i);
    expect(sql10).toContain('attendance_selfies_delete_own_orphan');
    expect(sql10).toContain('storage.objects');
    expect(sql10).toContain('v_existing.school_id <> v_school.id');
    expect(sql10).toContain('v_recent_count >= 20');
    expect(sql11).toContain('working_day_overrides');
    expect(sql11).toContain('v_dow = 0');
    expect(sql11).toContain('v_is_working_override');
    expect(sql11).toContain('Complete Holiday');

    const sql12 = readFileSync(
      resolve(migDir, '012_peer_rank_and_failproof_streak.sql'),
      'utf8'
    );
    expect(sql12).toContain('CREATE OR REPLACE FUNCTION public.get_my_attendance_standing');
    expect(sql12).toContain('REVOKE ALL ON FUNCTION public.get_my_attendance_standing');
    expect(sql12).toContain('designation_peer_count');
    expect(sql12).toContain('all_staff');
    expect(sql12).not.toMatch(/\bDROP TABLE\b/i);

    const sql13 = readFileSync(
      resolve(migDir, '013_checkout_after_timing.sql'),
      'utf8'
    );
    expect(sql13).toContain('full_day_checkout_after_ist');
    expect(sql13).toContain('v_now_ist_time < v_full_day_checkout_after_ist::time');
    expect(sql13).not.toContain('min_full_day_shift_minutes');
    expect(sql13).not.toMatch(/\bDROP TABLE\b/i);
  });

  it('normalizes legacy app_config rows cleanly and surfaces helpful migration error if 007 is not yet applied', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;

    const baseRow = {
      id: 'cfg-1',
      admin_email: 'hindustanscoutsandguidestg@gmail.com',
      onboarding_mode: 'auto_lock',
      allow_field_profile_edit: false,
      default_geofence_radius_m: 200,
      updated_at: '2026-12-10T00:00:00.000Z',
    };

    vi.spyOn(supa, 'from').mockImplementation(() => ({
      select: () => ({
        order: () => ({
          limit: () => ({
            maybeSingle: async () => ({ data: baseRow, error: null }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: {
                code: 'PGRST204',
                message: "Could not find the 'checkin_cutoff_ist' column of 'app_config'",
              },
            }),
          }),
        }),
      }),
    }) as never);

    const cfg = await client.getAppConfig();
    expect(cfg.checkin_cutoff_ist).toBe('09:30');
    expect(cfg.full_day_checkout_after_ist).toBe('15:30');
    expect(cfg.working_days_mode).toBe('mon_sat');
    expect((cfg as unknown as Record<string, unknown>).min_full_day_shift_minutes).toBeUndefined();
    expect(cfg.max_gps_accuracy_meters).toBe(150);
    expect(cfg.telemetry_retention_days).toBe(30);

    await expect(
      client.updateAppConfig({ checkin_cutoff_ist: '09:15' })
    ).rejects.toThrow(/007_settings_attendance_and_geofence\.sql/i);
  });

  it('invokes telemetry rollup RPC cleanly and surfaces 009 guidance if missing', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;

    const rpcSpy = vi
      .spyOn(supa, 'rpc')
      .mockResolvedValueOnce({
        data: {
          success: true,
          retention_days: 15,
          cutoff_date: '2026-11-28',
          target_month: '2026-12',
          daily_rows_upserted: 5,
          monthly_rows_upserted: 3,
          deleted_telemetry_rows: 42,
          remaining_telemetry_rows: 10,
        },
        error: null,
      } as never)
      .mockResolvedValueOnce({
        data: null,
        error: {
          code: 'PGRST202',
          message: 'Could not find function public.rollup_and_prune_telemetry',
        },
      } as never);

    const res = await client.runTelemetryRollup({ retentionDays: 15 });
    expect(res.deleted_telemetry_rows).toBe(42);
    expect(rpcSpy).toHaveBeenCalledWith('rollup_and_prune_telemetry', {
      p_retention_days: 15,
      p_target_month: null,
    });

    await expect(client.runTelemetryRollup()).rejects.toThrow(
      /009_telemetry_summaries_and_retention\.sql/i
    );
  });

  it('skips recordTelemetry completely on /health and /health.json and uses PKCE auth flow', async () => {
    const supaSrc = readFileSync(
      resolve(__dirname, '../supabaseClient.ts'),
      'utf8'
    );
    expect(supaSrc).toContain("flowType: 'pkce'");
    expect(supaSrc).not.toMatch(/flowType:\s*[^,\n]*implicit/);

    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;
    const fromSpy = vi.spyOn(supa, 'from');
    const getUserSpy = vi.spyOn(supa.auth, 'getUser');

    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { pathname: '/health' } },
    });

    try {
      await client.recordTelemetry({
        event_type: 'app_open',
        session_id: 'sess-health-probe',
      });
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { location: { pathname: '/health.json' } },
      });
      await client.recordTelemetry({
        event_type: 'app_open',
        session_id: 'sess-health-json',
      });

      expect(getUserSpy).not.toHaveBeenCalled();
      expect(fromSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
    }
  });

  it('calls get_my_attendance_standing RPC and degrades cleanly when migration 012 is not installed', async () => {
    const { client, supaMod } = await loadClientsWithEnv(
      'https://example-project.supabase.co',
      'sb_publishable_test_key'
    );
    const supa = supaMod.supabase!;
    const rpcSpy = vi.spyOn(supa, 'rpc').mockResolvedValueOnce({
      data: null,
      error: {
        code: '42883',
        message: 'function public.get_my_attendance_standing(text) does not exist',
        details: '',
        hint: '',
        name: 'PostgrestError',
      },
      count: null,
      status: 404,
      statusText: 'Not Found',
    } as never);

    expect(await client.getMyAttendanceStanding('2026-12')).toBeNull();

    rpcSpy.mockResolvedValueOnce({
      data: {
        available: true,
        month: '2026-12',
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
      },
      error: null,
      count: null,
      status: 200,
      statusText: 'OK',
    } as never);

    const standing = await client.getMyAttendanceStanding('2026-12');
    expect(standing).toMatchObject({
      available: true,
      rank: 3,
      total_peers: 24,
      scope_mode: 'designation',
      current_streak: 9,
      best_streak: 14,
    });
  });

  it('normalizes peer_breakdown and migration 014 columns and guards schema invariants', () => {
    const sql014Path = resolve(
      __dirname,
      '../../../../backend/supabase/migrations/014_settings_digest_selfie_retention_and_peer_rows.sql'
    );
    const sql014 = readFileSync(sql014Path, 'utf8');
    expect(sql014).toMatch(/selfie_retention_days/i);
    expect(sql014).toMatch(/nightly_digest_enabled/i);
    expect(sql014).toMatch(/peer_breakdown/i);
    expect(sql014).toMatch(/bridged_holidays_count/i);
    expect(sql014).toMatch(/last_attended_date/i);
    expect(sql014).toMatch(/SECURITY DEFINER/i);

    const sql019Path = resolve(
      __dirname,
      '../../../../backend/supabase/migrations/019_permanent_selfies_and_transfer_telemetry.sql'
    );
    const sql019 = readFileSync(sql019Path, 'utf8');
    expect(sql019).toContain('CREATE OR REPLACE FUNCTION public.rollup_and_prune_telemetry');
    expect(sql019).not.toMatch(/DELETE FROM public\.telemetry_events/i);
    expect(sql019).toContain("'deleted_telemetry_rows', 0");
  });
});

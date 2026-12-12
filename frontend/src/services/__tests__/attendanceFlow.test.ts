import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataClient, NATIVE_OAUTH_REDIRECT_URL } from '../dataClient';
import { getConfiguredAdminEmails, supabase } from '../supabaseClient';

describe('dataClient real Supabase configuration & white-box/black-box guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('reports misconfigured mode and blocks auth/DB calls cleanly when Supabase env vars are missing', async () => {
    expect(dataClient.getRuntimeMode()).toBe('misconfigured');
    expect(await dataClient.getSession()).toBeNull();
    await expect(dataClient.signInWithGoogle()).rejects.toThrow(
      /Supabase client is not configured/i
    );
    await expect(dataClient.getAppConfig()).rejects.toThrow(
      /Supabase client is not configured/i
    );
    await expect(dataClient.listSchools()).rejects.toThrow(
      /Supabase client is not configured/i
    );
  });

  it('verifies dataUrl/photo conversion & submitAttendanceAction rejects missing Supabase client gracefully', async () => {
    await expect(
      dataClient.submitAttendanceAction({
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
  });

  it('returns empty string for blank photo path and passes through http/data URLs without hitting storage', async () => {
    expect(await dataClient.getSelfieSignedUrl('')).toBe('');
    expect(await dataClient.getSelfieSignedUrl('https://example.com/a.jpg')).toBe(
      'https://example.com/a.jpg'
    );
    expect(
      await dataClient.getSelfieSignedUrl('data:image/jpeg;base64,abc')
    ).toBe('data:image/jpeg;base64,abc');
  });

  it('onAuthStateChange returns a safe no-op unsubscribe when Supabase is unconfigured', () => {
    expect(supabase).toBeNull();
    const unsub = dataClient.onAuthStateChange(() => {});
    expect(typeof unsub).toBe('function');
    expect(() => unsub()).not.toThrow();
  });

  it('recordTelemetry exits quietly without throwing when Supabase client is not configured', async () => {
    await expect(
      dataClient.recordTelemetry({
        event_type: 'app_open',
        session_id: 'sess-test',
      })
    ).resolves.toBeUndefined();
  });

  it('parses single or comma-separated VITE_ADMIN_EMAIL values cleanly', () => {
    vi.stubEnv(
      'VITE_ADMIN_EMAIL',
      ' BrotherInLaw@Gmail.com , hindustanscoutsandguidestg@gmail.com '
    );
    expect(getConfiguredAdminEmails()).toEqual([
      'brotherinlaw@gmail.com',
      'hindustanscoutsandguidestg@gmail.com',
    ]);
  });

  it('ignores non-auth deep links and enforces OAuth error/Supabase checks on native callback URLs', async () => {
    expect(NATIVE_OAUTH_REDIRECT_URL).toBe(
      'in.hsgtelangana.attendance://auth/callback'
    );
    expect(
      await dataClient.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://other/path'
      )
    ).toBe(false);
    await expect(
      dataClient.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://auth/callback?error_description=Access+denied'
      )
    ).rejects.toThrow(/Access denied/i);
    await expect(
      dataClient.handleOAuthCallbackUrl(
        'in.hsgtelangana.attendance://auth/callback?code=pkce_test_code'
      )
    ).rejects.toThrow(/Supabase client is not configured/i);
  });
});

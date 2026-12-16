import type { Session } from '@supabase/supabase-js';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import type {
  AdminAuditLog,
  AdminEmail,
  AppConfig,
  ApprovalStatus,
  AttendanceRecord,
  AttendanceType,
  AuthSession,
  CheatAlert,
  DailyTelemetrySummary,
  Designation,
  DocClosureRpcResult,
  Employee,
  EmployeeAttendanceStanding,
  FirebaseArchiveResult,
  FirebaseStatus,
  Holiday,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  MonthlyEmployeeSummary,
  NightlyDigestResult,
  PeerComparisonRow,
  PublicAnalyticsSummary,
  PushCoverageSummary,
  School,
  SelfieCleanupResult,
  SubmitAttendanceInput,
  SubmitAttendanceResult,
  TelemetryEvent,
  TelemetryEventType,
  TelemetryRollupResult,
  TestEmailResult,
  WeeklyReportsRunResult,
  WorkingDayOverride,
} from '../types/domain';
import {
  getDateRangeInclusive,
  getFixedHolidaysForYear,
  getIstDateString,
} from './monthlyReport';
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseConfigured,
  supabase,
} from './supabaseClient';

interface NativeGoogleAuthPlugin {
  openAuthBox(options: { url: string }): Promise<void>;
  openExternalUrl(options: { url: string }): Promise<void>;
  signIn(options: {
    serverClientId: string;
    nonce?: string;
  }): Promise<{
    idToken: string;
    email?: string;
    displayName?: string;
  }>;
  signOut(): Promise<void>;
}

let nativeGoogleAuthInstance: NativeGoogleAuthPlugin | null = null;

function getNativeGoogleAuth(): NativeGoogleAuthPlugin {
  if (!nativeGoogleAuthInstance) {
    const cacheKey = '__hsgNativeGoogleAuthPlugin';
    const globalObj = globalThis as Record<string, unknown>;
    if (!globalObj[cacheKey]) {
      globalObj[cacheKey] = registerPlugin<NativeGoogleAuthPlugin>(
        'NativeGoogleAuth'
      );
    }
    nativeGoogleAuthInstance = globalObj[cacheKey] as NativeGoogleAuthPlugin;
  }
  return nativeGoogleAuthInstance;
}

export const NATIVE_OAUTH_REDIRECT_URL =
  'in.hsgtelangana.attendance://auth/callback';

function extractAuthParams(callbackUrl: string): URLSearchParams {
  const parsed = new URL(callbackUrl);
  const merged = new URLSearchParams(parsed.search);
  if (parsed.hash && parsed.hash.length > 1) {
    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    hashParams.forEach((value, key) => {
      if (!merged.has(key)) {
        merged.set(key, value);
      }
    });
  }
  return merged;
}

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.'
    );
  }
  return supabase;
}

function toError(err: unknown, fallback = 'Database request failed.'): Error {
  if (err instanceof Error) return err;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const parts = [rec.code, rec.message, rec.details, rec.hint]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (parts.length > 0) {
      return new Error(parts.join(' — '));
    }
  }
  return new Error(fallback);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch?.[1] || 'image/jpeg';
  const base64 = parts[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function getMonthDateRange(monthPrefix: string): { start: string; end: string } {
  const normalized = monthPrefix.replace(/-$/, '');
  const [yStr, mStr] = normalized.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: `${yStr}-${mStr}-01`,
    end: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

let cachedTelemetryContext: {
  userId: string;
  email: string;
  accessToken: string;
  employeeId: string | null;
} | null = null;

async function resolveAuthSession(
  rawSession: Session | null
): Promise<AuthSession | null> {
  if (!supabase || !rawSession?.user) {
    cachedTelemetryContext = null;
    return null;
  }

  const user = rawSession.user;
  const email = (user.email ?? '').trim().toLowerCase();
  if (rawSession.access_token && email) {
    cachedTelemetryContext = {
      userId: user.id,
      email,
      accessToken: rawSession.access_token,
      employeeId:
        cachedTelemetryContext?.userId === user.id
          ? cachedTelemetryContext.employeeId
          : null,
    };
  }

  const { data: rpcIsAdmin, error: adminErr } = await supabase.rpc('is_admin');
  let isAdmin = !adminErr && rpcIsAdmin === true;

  // Fallback RLS-protected direct check against admin_emails (allowed for self email)
  if (!isAdmin && email) {
    const { data: selfAdminRow } = await supabase
      .from('admin_emails')
      .select('email')
      .ilike('email', email)
      .maybeSingle();
    if (selfAdminRow?.email) {
      isAdmin = true;
    }
  }

  const metadata = user.user_metadata as Record<string, unknown> | undefined;
  const displayName =
    (typeof metadata?.full_name === 'string' && metadata.full_name) ||
    (typeof metadata?.name === 'string' && metadata.name) ||
    email.split('@')[0] ||
    'HSG Staff';

  return {
    userId: user.id,
    email,
    displayName,
    isAdmin,
    mode: 'supabase',
  };
}

function normalizeAppConfig(raw: Record<string, unknown>): AppConfig {
  const mode = raw.onboarding_mode;
  const onboardingMode =
    mode === 'pre_registered_only' || mode === 'approval_required'
      ? mode
      : 'auto_lock';
  const workingDays = raw.working_days_mode === 'mon_fri' ? 'mon_fri' : 'mon_sat';
  const cutoffRaw =
    typeof raw.checkin_cutoff_ist === 'string' &&
    /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(raw.checkin_cutoff_ist.trim())
      ? raw.checkin_cutoff_ist.trim()
      : '09:30';
  const checkoutAfterRaw =
    typeof raw.full_day_checkout_after_ist === 'string' &&
    /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(
      raw.full_day_checkout_after_ist.trim()
    )
      ? raw.full_day_checkout_after_ist.trim()
      : '15:30';
  const maxAccRaw = Number(raw.max_gps_accuracy_meters);
  const retentionRaw = Number(raw.telemetry_retention_days);
  const selfieRetentionRaw = Number(raw.selfie_retention_days);

  return {
    id: String(raw.id ?? ''),
    admin_email: String(raw.admin_email ?? ''),
    onboarding_mode: onboardingMode,
    allow_field_profile_edit: Boolean(raw.allow_field_profile_edit),
    default_geofence_radius_m: Number(raw.default_geofence_radius_m) || 200,
    checkin_cutoff_ist: cutoffRaw,
    full_day_checkout_after_ist: checkoutAfterRaw,
    working_days_mode: workingDays,
    max_gps_accuracy_meters:
      Number.isFinite(maxAccRaw) && maxAccRaw >= 30 && maxAccRaw <= 1000
        ? Math.round(maxAccRaw)
        : 150,
    enforce_assigned_school: Boolean(raw.enforce_assigned_school),
    telemetry_retention_days: retentionRaw === 15 ? 15 : 30,
    selfie_retention_days:
      selfieRetentionRaw === 30 ||
      selfieRetentionRaw === 60 ||
      selfieRetentionRaw === 90 ||
      selfieRetentionRaw === 180 ||
      selfieRetentionRaw === 365
        ? selfieRetentionRaw
        : 90,
    nightly_digest_enabled: Boolean(raw.nightly_digest_enabled),
    weekly_admin_email_enabled:
      raw.weekly_admin_email_enabled === undefined
        ? true
        : Boolean(raw.weekly_admin_email_enabled),
    weekly_staff_ai_email_enabled:
      raw.weekly_staff_ai_email_enabled === undefined
        ? true
        : Boolean(raw.weekly_staff_ai_email_enabled),
    updated_at: String(raw.updated_at ?? new Date().toISOString()),
  };
}

function formatBackendNetworkError(
  backendUrl: string,
  path: string,
  err: unknown
): Error {
  const raw = err instanceof Error ? err.message : 'Network error';
  const clientOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'your frontend domain';
  return new Error(
    `Unable to reach backend (${backendUrl}${path}): ${raw}. Check that VITE_BACKEND_URL is live on Render (wait ~20s if waking from sleep) and CORS_ORIGIN on Render includes ${clientOrigin}.`
  );
}

async function postBackendAdminJob<T>(
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  const client = requireSupabase();
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    throw new Error(
      'Backend URL (VITE_BACKEND_URL) is not configured for this server job. Add VITE_BACKEND_URL in Voroa Build-time Environment Variables and redeploy.'
    );
  }
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Admin session token is required.');
  }
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 35000);
  let resp: Response;
  try {
    resp = await fetch(`${backendUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    throw formatBackendNetworkError(backendUrl, path, err);
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
  const payload = (await resp.json().catch(() => ({}))) as T & {
    error?: string;
    reason?: string;
    ok?: boolean;
  };
  if (!resp.ok || payload.ok === false) {
    throw new Error(
      payload.error ||
        payload.reason ||
        `Backend job request failed (HTTP ${resp.status}).`
    );
  }
  return payload;
}

async function getBackendAdminJson<T>(path: string): Promise<T> {
  const client = requireSupabase();
  const backendUrl = getBackendUrl();
  if (!backendUrl) {
    throw new Error(
      'Backend URL (VITE_BACKEND_URL) is not configured for this server endpoint. Add VITE_BACKEND_URL in Voroa Build-time Environment Variables and redeploy.'
    );
  }
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Admin session token is required.');
  }
  let resp: Response;
  try {
    resp = await fetch(`${backendUrl}${path}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (err) {
    throw formatBackendNetworkError(backendUrl, path, err);
  }
  const payload = (await resp.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(
      payload.error || `Backend GET request failed (HTTP ${resp.status}).`
    );
  }
  return payload;
}

export function isHealthCheckPath(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\/health(\.json|\/|$)/i.test(window.location.pathname || '/');
}

export function getBackendUrl(): string {
  return (import.meta.env.VITE_BACKEND_URL?.trim() || '').replace(/\/+$/, '');
}

export const dataClient = {
  getRuntimeMode(): 'supabase' | 'misconfigured' {
    return isSupabaseConfigured() && supabase ? 'supabase' : 'misconfigured';
  },

  async getSession(): Promise<AuthSession | null> {
    if (!isSupabaseConfigured() || !supabase) {
      return null;
    }

    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) {
      return null;
    }

    return resolveAuthSession(data.session);
  },

  async signInWithGoogle(): Promise<void> {
    const client = requireSupabase();
    const isNative = Capacitor.isNativePlatform();

    const redirectTo = isNative
      ? NATIVE_OAUTH_REDIRECT_URL
      : typeof window !== 'undefined'
        ? window.location.origin
        : undefined;

    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: isNative,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      throw toError(error);
    }

    if (isNative) {
      if (!data?.url) {
        throw new Error('Could not obtain Google OAuth URL for mobile sign-in.');
      }
      try {
        await getNativeGoogleAuth().openAuthBox({ url: data.url });
      } catch {
        await Browser.open({
          url: data.url,
          presentationStyle: 'popover',
        });
      }
    }
  },

  async handleOAuthCallbackUrl(callbackUrl: string): Promise<boolean> {
    if (!callbackUrl || !callbackUrl.startsWith('in.hsgtelangana.attendance://')) {
      return false;
    }

    const params = extractAuthParams(callbackUrl);
    const hasAuthPayload =
      params.has('code') ||
      params.has('access_token') ||
      params.has('error') ||
      params.has('error_description');
    if (!hasAuthPayload) {
      return false;
    }

    if (Capacitor.isNativePlatform()) {
      await Browser.close().catch(() => {});
    }

    const errorDesc =
      params.get('error_description') || params.get('error');
    if (errorDesc) {
      throw new Error(errorDesc);
    }

    const client = requireSupabase();
    const code = params.get('code');
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) {
        throw toError(error);
      }
      return true;
    }

    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (accessToken && refreshToken) {
      const { error } = await client.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) {
        throw toError(error);
      }
      return true;
    }

    return false;
  },

  async signOut(): Promise<void> {
    cachedTelemetryContext = null;
    if (Capacitor.isNativePlatform()) {
      await getNativeGoogleAuth().signOut().catch(() => {});
    }
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw toError(error);
    }
  },

  onAuthStateChange(
    listener: (session: AuthSession | null) => void
  ): () => void {
    if (!isSupabaseConfigured() || !supabase) {
      return () => {};
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextRawSession) => {
      if (
        nextRawSession?.user &&
        typeof window !== 'undefined' &&
        !Capacitor.isNativePlatform() &&
        (window.location.search.includes('code=') ||
          window.location.hash.includes('access_token='))
      ) {
        try {
          window.history.replaceState({}, '', window.location.pathname || '/');
        } catch {
          // Ignore restricted history contexts
        }
      }
      // Defer async PostgREST RPC outside Supabase's auth lock callback
      setTimeout(() => {
        void resolveAuthSession(nextRawSession)
          .then(listener)
          .catch(() => listener(null));
      }, 0);
    });

    return () => {
      subscription.unsubscribe();
    };
  },

  async getAppConfig(): Promise<AppConfig> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('app_config')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw toError(error, 'Failed to read app_config.');
    }
    if (!data) {
      throw new Error(
        'No configuration row found in public.app_config. Run backend/supabase/migrations/001_schema_and_rls.sql in Supabase SQL Editor.'
      );
    }
    return normalizeAppConfig(data as Record<string, unknown>);
  },

  async updateAppConfig(
    patch: Partial<
      Pick<
        AppConfig,
        | 'onboarding_mode'
        | 'allow_field_profile_edit'
        | 'default_geofence_radius_m'
        | 'admin_email'
        | 'checkin_cutoff_ist'
        | 'full_day_checkout_after_ist'
        | 'working_days_mode'
        | 'max_gps_accuracy_meters'
        | 'enforce_assigned_school'
        | 'telemetry_retention_days'
        | 'selfie_retention_days'
        | 'nightly_digest_enabled'
        | 'weekly_admin_email_enabled'
        | 'weekly_staff_ai_email_enabled'
      >
    >
  ): Promise<AppConfig> {
    const client = requireSupabase();
    const current = await dataClient.getAppConfig();
    const normalizedPatch: Record<string, unknown> = {
      ...patch,
      ...(patch.admin_email
        ? { admin_email: patch.admin_email.trim().toLowerCase() }
        : {}),
      ...(patch.checkin_cutoff_ist
        ? { checkin_cutoff_ist: patch.checkin_cutoff_ist.trim() }
        : {}),
      ...(patch.full_day_checkout_after_ist
        ? {
            full_day_checkout_after_ist:
              patch.full_day_checkout_after_ist.trim(),
          }
        : {}),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await client
      .from('app_config')
      .update(normalizedPatch)
      .eq('id', current.id)
      .select('*')
      .single();

    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''} ${error.details ?? ''}`;
      if (/weekly_admin_email_enabled|weekly_staff_ai_email_enabled/i.test(msg)) {
        throw new Error(
          'Weekly email digest settings columns are not yet in Supabase. Run backend/supabase/migrations/018_fix_grants_and_weekly_digest.sql first.'
        );
      }
      if (/selfie_retention_days|nightly_digest_enabled/i.test(msg)) {
        throw new Error(
          'Selfie retention / nightly digest settings are not yet in Supabase. Run backend/supabase/migrations/014_settings_digest_selfie_retention_and_peer_rows.sql first.'
        );
      }
      if (/enforce_assigned_school/i.test(msg)) {
        throw new Error(
          'enforce_assigned_school column is missing in Supabase. Run backend/supabase/migrations/010_security_hardening_rpc_and_alerts.sql or 014 first.'
        );
      }
      if (/full_day_checkout_after_ist/i.test(msg)) {
        throw new Error(
          'Full-Day check-out timing column is not yet in Supabase. Run backend/supabase/migrations/013_checkout_after_timing.sql in Supabase SQL Editor first.'
        );
      }
      if (/telemetry_retention_days/i.test(msg)) {
        throw new Error(
          'Telemetry retention settings column is not yet in Supabase. Run backend/supabase/migrations/009_telemetry_summaries_and_retention.sql in Supabase SQL Editor first.'
        );
      }
      if (
        error.code === 'PGRST204' ||
        error.code === '42703' ||
        /checkin_cutoff_ist|working_days_mode|max_gps_accuracy_meters/i.test(
          msg
        )
      ) {
        throw new Error(
          'Attendance & GPS settings columns are not yet in Supabase. Run backend/supabase/migrations/007_settings_attendance_and_geofence.sql in Supabase SQL Editor first.'
        );
      }
      throw toError(error, 'Failed to update portal configuration.');
    }
    return normalizeAppConfig(data as Record<string, unknown>);
  },

  async getMyEmployeeProfile(): Promise<Employee | null> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_or_link_my_employee');
    if (error) {
      throw toError(error, 'Failed to call get_or_link_my_employee RPC.');
    }
    const emp = data as Employee | null;
    if (!emp || !emp.id) {
      return null;
    }
    return emp;
  },

  async upsertMyEmployeeProfile(input: {
    full_name: string;
    hsg_id: string;
    designation: Designation;
    assigned_school_id: string;
  }): Promise<Employee> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('upsert_my_employee_profile', {
      p_full_name: input.full_name,
      p_hsg_id: input.hsg_id,
      p_designation: input.designation,
      p_assigned_school_id: input.assigned_school_id,
    });
    if (error) {
      throw toError(error, 'Failed to save staff profile.');
    }
    return data as Employee;
  },

  async recordMyDpdpConsent(version = 'dpdp-2023-v1'): Promise<Employee> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('record_my_dpdp_consent', {
      p_version: version,
    });
    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (
        error.code === '42883' ||
        error.code === 'PGRST202' ||
        /record_my_dpdp_consent/i.test(msg)
      ) {
        const current = await dataClient.getMyEmployeeProfile();
        if (!current) {
          throw new Error('Employee profile not found.');
        }
        return {
          ...current,
          dpdp_consent_at: new Date().toISOString(),
          dpdp_consent_version: version,
        };
      }
      throw toError(error, 'Failed to record DPDP data protection consent.');
    }
    return data as Employee;
  },

  async listEmployees(): Promise<Employee[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('employees')
      .select('*')
      .order('full_name', { ascending: true });
    if (error) {
      throw toError(error);
    }
    return (data ?? []) as Employee[];
  },

  async preRegisterEmployee(input: {
    email: string;
    full_name: string;
    hsg_id: string;
    designation: Designation;
    assigned_school_id: string | null;
    approval_status?: ApprovalStatus;
  }): Promise<Employee> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('employees')
      .insert({
        email: input.email.trim().toLowerCase(),
        full_name: input.full_name.trim(),
        hsg_id: input.hsg_id.trim(),
        designation: input.designation,
        assigned_school_id: input.assigned_school_id,
        approval_status: input.approval_status ?? 'approved',
        profile_locked: true,
      })
      .select('*')
      .single();
    if (error) {
      throw toError(error);
    }
    return data as Employee;
  },

  async updateEmployee(
    id: string,
    patch: Partial<
      Pick<
        Employee,
        | 'full_name'
        | 'hsg_id'
        | 'designation'
        | 'assigned_school_id'
        | 'approval_status'
        | 'profile_locked'
      >
    >
  ): Promise<Employee> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('employees')
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      throw toError(error);
    }
    return data as Employee;
  },

  async listSchools(includeInactive = false): Promise<School[]> {
    const client = requireSupabase();
    let query = client
      .from('schools')
      .select('*')
      .order('name', { ascending: true });
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query;
    if (error) {
      throw toError(error);
    }
    return (data ?? []) as School[];
  },

  async createSchool(input: Omit<School, 'id' | 'created_at'>): Promise<School> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('schools')
      .insert(input)
      .select('*')
      .single();
    if (error) {
      throw toError(error);
    }
    return data as School;
  },

  async updateSchool(
    id: string,
    patch: Partial<Omit<School, 'id' | 'created_at'>>
  ): Promise<School> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('schools')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      throw toError(error);
    }
    return data as School;
  },

  async deleteSchool(
    id: string,
    options?: { force?: boolean; confirmPhrase?: string }
  ): Promise<void> {
    const client = requireSupabase();

    if (options?.force) {
      const phrase = (options.confirmPhrase ?? 'DELETE').trim().toUpperCase();
      if (phrase !== 'DELETE') {
        throw new Error('Typed confirmation "DELETE" is required to permanently remove a school and its attendance records.');
      }
      const { error: rpcErr } = await client.rpc('force_delete_school_cascade', {
        p_school_id: id,
        p_confirm_phrase: phrase,
      });
      if (!rpcErr) {
        return;
      }
      const msg = `${rpcErr.code ?? ''} ${rpcErr.message ?? ''}`;
      if (
        rpcErr.code !== '42883' &&
        rpcErr.code !== 'PGRST202' &&
        !/force_delete_school_cascade/i.test(msg)
      ) {
        throw toError(rpcErr, 'Failed to force-delete school and linked attendance logs.');
      }

      const { error: empErr } = await client
        .from('employees')
        .update({ assigned_school_id: null })
        .eq('assigned_school_id', id);
      if (empErr) {
        throw toError(empErr, 'Failed to unlink staff assigned to this school.');
      }

      const { error: alertErr } = await client
        .from('cheat_alerts')
        .update({ school_id: null })
        .eq('school_id', id);
      if (alertErr) {
        throw toError(alertErr, 'Failed to unlink security alerts for this school.');
      }

      const { error: attErr } = await client
        .from('attendance_records')
        .delete()
        .eq('school_id', id);
      if (attErr) {
        throw toError(
          attErr,
          'Failed to remove attendance records linked to this school.'
        );
      }
    }

    const { data, error } = await client
      .from('schools')
      .delete()
      .eq('id', id)
      .select('id');

    if (error) {
      if (
        error.code === '23503' ||
        /foreign key|attendance_records_school_id_fkey/i.test(
          `${error.message ?? ''} ${error.details ?? ''}`
        )
      ) {
        const fkErr = new Error(
          'SCHOOL_HAS_ATTENDANCE: This school already has attendance records linked to it. Deactivate it to preserve history, or choose Force Delete to remove the school and its linked logs.'
        ) as Error & { code?: string };
        fkErr.code = 'SCHOOL_HAS_ATTENDANCE';
        throw fkErr;
      }
      throw toError(error, 'Failed to delete school.');
    }

    if (!data || data.length === 0) {
      throw new Error(
        'School could not be deleted. Ensure your Gmail is authorized as State HQ Admin (RLS) or refresh the directory.'
      );
    }
  },

  async getTodayAttendance(employeeId: string): Promise<AttendanceRecord | null> {
    const client = requireSupabase();
    const todayIst = getIstDateString();
    const { data, error } = await client
      .from('attendance_records')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', todayIst)
      .maybeSingle();
    if (error) {
      throw toError(error);
    }
    return (data as AttendanceRecord | null) ?? null;
  },

  async submitAttendanceAction(
    input: SubmitAttendanceInput
  ): Promise<SubmitAttendanceResult> {
    const client = requireSupabase();
    const {
      data: { user },
      error: userErr,
    } = await client.auth.getUser();
    if (userErr || !user) {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Authentication required.',
        alertTriggered: false,
      };
    }

    const blob =
      typeof input.photoDataUrlOrBlob === 'string'
        ? dataUrlToBlob(input.photoDataUrlOrBlob)
        : input.photoDataUrlOrBlob;

    if (!blob || blob.size < 200) {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Captured selfie photo was empty or incomplete. Please retake the photo.',
        alertTriggered: false,
      };
    }

    const targetCaptureDt = input.offlineMeta?.captured_at_device
      ? new Date(input.offlineMeta.captured_at_device)
      : new Date();
    const istDate = Number.isNaN(targetCaptureDt.getTime())
      ? getIstDateString()
      : getIstDateString(targetCaptureDt);
    const storagePath = `${user.id}/${istDate}/${input.action}-${Date.now()}.jpg`;

    const { error: uploadErr } = await client.storage
      .from('attendance-selfies')
      .upload(storagePath, blob, {
        contentType: 'image/jpeg',
        upsert: false,
      });

    if (uploadErr) {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: `Failed to upload live selfie: ${uploadErr.message}`,
        alertTriggered: false,
      };
    }

    const pFlags: Record<string, unknown> = {
      client_flags: input.antiCheatFlags ?? [],
    };
    if (input.offlineMeta) {
      pFlags.offline = input.offlineMeta;
    }
    if (input.aiLiveness) {
      pFlags.ai_liveness = {
        status: input.aiLiveness.status,
        score: input.aiLiveness.score,
        flags: input.aiLiveness.flags,
      };
    }

    const { data, error } = await client.rpc('submit_attendance_action', {
      p_action: input.action,
      p_school_id: input.schoolId,
      p_attendance_type: input.attendanceType,
      p_lat: input.lat,
      p_lng: input.lng,
      p_accuracy: input.accuracy,
      p_is_mock_gps: input.isMockGps,
      p_photo_path: storagePath,
      p_flags: pFlags,
    });

    if (error) {
      await client.storage
        .from('attendance-selfies')
        .remove([storagePath])
        .catch(() => {});
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: error.message,
        alertTriggered: false,
      };
    }

    const res = (data ?? {}) as Record<string, unknown>;
    if (!res.success) {
      await client.storage
        .from('attendance-selfies')
        .remove([storagePath])
        .catch(() => {});
    }
    return {
      success: Boolean(res.success),
      record: (res.record as AttendanceRecord | null) ?? null,
      distanceMeters: Number(res.distance_meters ?? 0),
      geofenceStatus:
        (res.geofence_status as SubmitAttendanceResult['geofenceStatus']) ??
        'blocked',
      error: (res.error as string | null) ?? null,
      alertTriggered: Boolean(res.alert_triggered),
    };
  },

  async listAttendanceRecords(filters?: {
    fromDate?: string;
    toDate?: string;
    schoolId?: string;
    employeeId?: string;
    limit?: number;
    offset?: number;
  }): Promise<AttendanceRecord[]> {
    const client = requireSupabase();
    const limit =
      typeof filters?.limit === 'number' && filters.limit > 0
        ? Math.min(5000, Math.round(filters.limit))
        : 1000;
    const offset =
      typeof filters?.offset === 'number' && filters.offset >= 0
        ? Math.round(filters.offset)
        : 0;
    let query = client
      .from('attendance_records')
      .select('*')
      .order('attendance_date', { ascending: false })
      .range(offset, offset + limit - 1);

    if (filters?.fromDate) {
      query = query.gte('attendance_date', filters.fromDate);
    }
    if (filters?.toDate) {
      query = query.lte('attendance_date', filters.toDate);
    }
    if (filters?.schoolId) {
      query = query.eq('school_id', filters.schoolId);
    }
    if (filters?.employeeId) {
      query = query.eq('employee_id', filters.employeeId);
    }

    const { data, error } = await query;
    if (error) {
      throw toError(error);
    }
    return (data ?? []) as AttendanceRecord[];
  },

  async getSelfieSignedUrl(photoPath: string): Promise<string> {
    if (!photoPath) return '';
    if (photoPath.startsWith('data:') || photoPath.startsWith('http')) {
      return photoPath;
    }
    const cleanPath = photoPath
      .trim()
      .replace(/^\/+/, '')
      .replace(/^attendance-selfies\//, '');
    if (!cleanPath) return '';
    const client = requireSupabase();
    // Strictly short 120s signed URL TTL for sensitive live selfie evidence; never logged.
    const { data, error } = await client.storage
      .from('attendance-selfies')
      .createSignedUrl(cleanPath, 120);
    if (error) {
      throw toError(error);
    }
    const rawSigned = data?.signedUrl ?? '';
    if (!rawSigned) {
      throw new Error('Supabase did not return a signed selfie URL.');
    }
    if (rawSigned.startsWith('/')) {
      const base = getSupabaseUrl();
      return base ? `${base}${rawSigned}` : rawSigned;
    }
    return rawSigned;
  },

  async downloadSelfieObjectUrl(photoPath: string): Promise<string> {
    if (!photoPath) return '';
    if (photoPath.startsWith('data:') || photoPath.startsWith('http')) {
      return photoPath;
    }
    const cleanPath = photoPath
      .trim()
      .replace(/^\/+/, '')
      .replace(/^attendance-selfies\//, '');
    if (!cleanPath) return '';
    const client = requireSupabase();
    const { data, error } = await client.storage
      .from('attendance-selfies')
      .download(cleanPath);
    if (error || !data) {
      throw toError(error ?? new Error('Unable to download selfie photo.'));
    }
    return URL.createObjectURL(data);
  },

  async resolveSelfieDisplayUrl(photoPath: string): Promise<string> {
    if (!photoPath) return '';
    try {
      return await dataClient.getSelfieSignedUrl(photoPath);
    } catch {
      return dataClient.downloadSelfieObjectUrl(photoPath);
    }
  },

  async openExternalDownloadUrl(url: string): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      try {
        await getNativeGoogleAuth().openExternalUrl({ url });
        return;
      } catch {
        // Fallback below
      }
    }
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  },

  async recordTelemetry(event: {
    event_type: TelemetryEventType;
    session_id: string;
    latitude?: number | null;
    longitude?: number | null;
    accuracy?: number | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (!supabase || isHealthCheckPath()) return;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.email) return;

    const normalizedEmail = user.email.trim().toLowerCase();
    // Parameterized lookups (no PostgREST string interpolation on email characters)
    let empRow: { id: string } | null = null;
    const byUid = await supabase
      .from('employees')
      .select('id')
      .eq('auth_user_id', user.id)
      .limit(1)
      .maybeSingle();
    empRow = (byUid.data as { id: string } | null) ?? null;

    if (!empRow) {
      const byEmail = await supabase
        .from('employees')
        .select('id')
        .eq('email', normalizedEmail)
        .limit(1)
        .maybeSingle();
      empRow = (byEmail.data as { id: string } | null) ?? null;
    }

    const nowIso = new Date().toISOString();
    if (cachedTelemetryContext?.userId === user.id) {
      cachedTelemetryContext.employeeId = empRow?.id ?? cachedTelemetryContext.employeeId;
    }
    await supabase.from('telemetry_events').insert({
      employee_id: empRow?.id ?? null,
      email: normalizedEmail,
      session_id: event.session_id,
      event_type: event.event_type,
      event_date: getIstDateString(),
      client_timestamp: nowIso,
      latitude: event.latitude ?? null,
      longitude: event.longitude ?? null,
      accuracy: event.accuracy ?? null,
      user_agent:
        typeof navigator !== 'undefined' ? navigator.userAgent : '',
      platform: Capacitor.isNativePlatform() ? 'android' : 'web',
      metadata: event.metadata ?? {},
    });
  },

  recordTelemetryOnUnload(event: {
    event_type: TelemetryEventType;
    session_id: string;
    metadata?: Record<string, unknown>;
  }): void {
    if (!supabase || isHealthCheckPath()) return;

    const supabaseUrl = getSupabaseUrl();
    const anonKey = getSupabaseAnonKey();
    const ctx = cachedTelemetryContext;

    if (
      supabaseUrl &&
      anonKey &&
      ctx?.accessToken &&
      ctx.email &&
      typeof fetch === 'function'
    ) {
      const nowIso = new Date().toISOString();
      const payload = JSON.stringify({
        employee_id: ctx.employeeId,
        email: ctx.email,
        session_id: event.session_id,
        event_type: event.event_type,
        event_date: getIstDateString(),
        client_timestamp: nowIso,
        latitude: null,
        longitude: null,
        accuracy: null,
        user_agent:
          typeof navigator !== 'undefined' ? navigator.userAgent : '',
        platform: Capacitor.isNativePlatform() ? 'android' : 'web',
        metadata: event.metadata ?? {},
      });
      void fetch(`${supabaseUrl}/rest/v1/telemetry_events`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
          Authorization: `Bearer ${ctx.accessToken}`,
          Prefer: 'return=minimal',
        },
        body: payload,
      }).catch(() => {});
      return;
    }

    void this.recordTelemetry(event).catch(() => {});
  },

  async listTelemetryEvents(filters?: {
    employeeId?: string;
    eventDate?: string;
    monthPrefix?: string;
    limit?: number;
    offset?: number;
  }): Promise<TelemetryEvent[]> {
    const client = requireSupabase();
    const limit =
      typeof filters?.limit === 'number' && filters.limit > 0
        ? Math.min(10000, Math.round(filters.limit))
        : 5000;
    const baseOffset =
      typeof filters?.offset === 'number' && filters.offset >= 0
        ? Math.round(filters.offset)
        : 0;
    const pageSize = 1000;
    const collected: TelemetryEvent[] = [];

    while (collected.length < limit) {
      const batchOffset = baseOffset + collected.length;
      const batchLimit = Math.min(pageSize, limit - collected.length);
      let query = client
        .from('telemetry_events')
        .select('*')
        .order('server_timestamp', { ascending: false })
        .range(batchOffset, batchOffset + batchLimit - 1);

      if (filters?.employeeId) {
        query = query.eq('employee_id', filters.employeeId);
      }
      if (filters?.eventDate) {
        query = query.eq('event_date', filters.eventDate);
      }
      if (filters?.monthPrefix) {
        const { start, end } = getMonthDateRange(filters.monthPrefix);
        query = query.gte('event_date', start).lte('event_date', end);
      }

      const { data, error } = await query;
      if (error) {
        throw toError(error);
      }
      const batch = (data ?? []) as TelemetryEvent[];
      collected.push(...batch);
      if (batch.length < pageSize || batch.length < batchLimit) {
        break;
      }
    }

    return collected;
  },

  async listArchivedTelemetryEvents(filters?: {
    employeeId?: string;
    email?: string;
    monthPrefix?: string;
    eventDate?: string;
    limit?: number;
  }): Promise<TelemetryEvent[]> {
    if (!getBackendUrl()) {
      return [];
    }
    const params = new URLSearchParams();
    if (filters?.employeeId) params.set('employeeId', filters.employeeId);
    if (filters?.email) params.set('email', filters.email);
    if (filters?.monthPrefix) params.set('month', filters.monthPrefix);
    if (filters?.eventDate) params.set('date', filters.eventDate);
    if (typeof filters?.limit === 'number' && filters.limit > 0) {
      params.set('limit', String(Math.round(filters.limit)));
    }
    const qs = params.toString();
    const res = await getBackendAdminJson<{
      ok: boolean;
      events: TelemetryEvent[];
      count: number;
    }>(`/api/admin/archived-telemetry${qs ? `?${qs}` : ''}`);
    return Array.isArray(res.events) ? res.events : [];
  },

  async listDailyTelemetrySummaries(filters?: {
    employeeId?: string;
    monthPrefix?: string;
  }): Promise<DailyTelemetrySummary[]> {
    const client = requireSupabase();
    let query = client
      .from('daily_telemetry_summaries')
      .select('*')
      .order('summary_date', { ascending: false });

    if (filters?.employeeId) {
      query = query.eq('employee_id', filters.employeeId);
    }
    if (filters?.monthPrefix) {
      const { start, end } = getMonthDateRange(filters.monthPrefix);
      query = query.gte('summary_date', start).lte('summary_date', end);
    }

    const { data, error } = await query;
    if (error) {
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /daily_telemetry_summaries/i.test(error.message ?? '')
      ) {
        return [];
      }
      throw toError(error);
    }
    return (data ?? []) as DailyTelemetrySummary[];
  },

  async listMonthlyEmployeeSummaries(
    monthKey?: string
  ): Promise<MonthlyEmployeeSummary[]> {
    const client = requireSupabase();
    let query = client
      .from('monthly_employee_summaries')
      .select('*')
      .order('summary_month', { ascending: false });

    if (monthKey) {
      query = query.eq('summary_month', monthKey.replace(/-$/, ''));
    }

    const { data, error } = await query;
    if (error) {
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /monthly_employee_summaries/i.test(error.message ?? '')
      ) {
        return [];
      }
      throw toError(error);
    }
    return (data ?? []) as MonthlyEmployeeSummary[];
  },

  async runTelemetryRollup(options?: {
    retentionDays?: number;
    targetMonth?: string;
  }): Promise<TelemetryRollupResult> {
    const client = requireSupabase();
    const backendUrl = getBackendUrl();

    if (backendUrl) {
      const { data: sessionData } = await client.auth.getSession();
      if (sessionData.session?.access_token) {
        const payload = await postBackendAdminJob<{
          ok: boolean;
          summary: TelemetryRollupResult;
        }>('/api/jobs/telemetry-rollup', {
          retentionDays: options?.retentionDays,
          targetMonth: options?.targetMonth,
        });
        return payload.summary;
      }
    }

    const { data, error } = await client.rpc('rollup_and_prune_telemetry', {
      p_retention_days: options?.retentionDays ?? null,
      p_target_month: options?.targetMonth ?? null,
    });
    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (/rollup_and_prune_telemetry|PGRST202/i.test(msg)) {
        throw new Error(
          'Telemetry rollup RPC is not yet installed. Run backend/supabase/migrations/009_telemetry_summaries_and_retention.sql in Supabase SQL Editor.'
        );
      }
      throw toError(error, 'Failed to summarize and prune telemetry.');
    }
    return data as TelemetryRollupResult;
  },

  async triggerSelfieCleanup(
    retentionDays?: number
  ): Promise<SelfieCleanupResult> {
    return postBackendAdminJob<SelfieCleanupResult>('/api/jobs/selfie-cleanup', {
      retentionDays,
    });
  },

  async triggerNightlyDigest(options?: {
    force?: boolean;
  }): Promise<NightlyDigestResult> {
    return postBackendAdminJob<NightlyDigestResult>('/api/jobs/nightly-digest', {
      force: Boolean(options?.force),
    });
  },

  async createCheatAlert(
    input: Omit<CheatAlert, 'id' | 'resolved' | 'resolved_at' | 'created_at'>
  ): Promise<CheatAlert> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('record_security_alert', {
      p_alert_type: input.alert_type,
      p_severity: input.severity,
      p_title: input.title,
      p_description: input.description,
      p_school_id: input.school_id,
      p_distance_meters: input.distance_meters,
      p_metadata: input.metadata,
    });
    if (error) {
      throw toError(error);
    }
    return data as CheatAlert;
  },

  async listCheatAlerts(filters?: {
    employeeId?: string;
    unresolvedOnly?: boolean;
  }): Promise<CheatAlert[]> {
    const client = requireSupabase();
    let query = client
      .from('cheat_alerts')
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.employeeId) {
      query = query.eq('employee_id', filters.employeeId);
    }
    if (filters?.unresolvedOnly) {
      query = query.eq('resolved', false);
    }

    const { data, error } = await query;
    if (error) {
      throw toError(error);
    }
    return (data ?? []) as CheatAlert[];
  },

  async resolveCheatAlert(id: string): Promise<CheatAlert> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('cheat_alerts')
      .update({
        resolved: true,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      throw toError(error);
    }
    return data as CheatAlert;
  },

  async listHolidays(): Promise<Holiday[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('holidays')
      .select('*')
      .order('holiday_date', { ascending: true });
    if (error) {
      throw toError(error);
    }
    return (data ?? []) as Holiday[];
  },

  async addHoliday(input: {
    holiday_date: string;
    name: string;
  }): Promise<Holiday> {
    const rows = await dataClient.addHolidayRange({
      start_date: input.holiday_date,
      end_date: input.holiday_date,
      name: input.name,
    });
    return rows[0]!;
  },

  async addHolidayRange(input: {
    start_date: string;
    end_date?: string;
    name: string;
  }): Promise<Holiday[]> {
    const client = requireSupabase();
    const dates = getDateRangeInclusive(
      input.start_date,
      input.end_date || input.start_date
    );
    if (dates.length === 0) {
      throw new Error(
        'Please select a valid Start Date and End Date (max 62 days).'
      );
    }
    const cleanName = input.name.trim() || 'State HQ Holiday';

    await client
      .from('working_day_overrides')
      .delete()
      .in('override_date', dates);

    const payload = dates.map((d) => ({
      holiday_date: d,
      name: cleanName,
    }));

    const { data, error } = await client
      .from('holidays')
      .upsert(payload, { onConflict: 'holiday_date' })
      .select('*');
    if (error) {
      throw toError(error);
    }
    return (data ?? []) as Holiday[];
  },

  async seedAnnualFixedHolidays(year: number): Promise<Holiday[]> {
    const client = requireSupabase();
    const fixedRows = getFixedHolidaysForYear(year);
    const dates = fixedRows.map((r) => r.holiday_date);
    await client
      .from('working_day_overrides')
      .delete()
      .in('override_date', dates);

    const { data, error } = await client
      .from('holidays')
      .upsert(fixedRows, { onConflict: 'holiday_date' })
      .select('*');
    if (error) {
      throw toError(error, 'Failed to seed annual fixed holidays.');
    }
    return (data ?? []) as Holiday[];
  },

  async removeHoliday(id: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.from('holidays').delete().eq('id', id);
    if (error) {
      throw toError(error);
    }
  },

  async listWorkingDayOverrides(): Promise<WorkingDayOverride[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('working_day_overrides')
      .select('*')
      .order('override_date', { ascending: true });
    if (error) {
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /working_day_overrides/i.test(error.message ?? '')
      ) {
        return [];
      }
      throw toError(error);
    }
    return (data ?? []) as WorkingDayOverride[];
  },

  async setWorkingDayOverride(input: {
    override_date: string;
    reason: string;
  }): Promise<WorkingDayOverride> {
    const client = requireSupabase();
    // Remove any holiday declared on that same date first so states stay exclusive
    await client
      .from('holidays')
      .delete()
      .eq('holiday_date', input.override_date);

    const { data, error } = await client
      .from('working_day_overrides')
      .upsert(
        {
          override_date: input.override_date,
          reason: input.reason.trim() || 'State HQ Declared Working Day',
        },
        { onConflict: 'override_date' }
      )
      .select('*')
      .single();
    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (/working_day_overrides|42P01|PGRST205/i.test(msg)) {
        throw new Error(
          'Working-day overrides table is not yet in Supabase. Run backend/supabase/migrations/011_holiday_lockdown_and_working_overrides.sql first.'
        );
      }
      throw toError(error, 'Failed to declare working day.');
    }
    return data as WorkingDayOverride;
  },

  async removeWorkingDayOverride(id: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client
      .from('working_day_overrides')
      .delete()
      .eq('id', id);
    if (error) {
      throw toError(error);
    }
  },

  async listAdminEmails(): Promise<AdminEmail[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('admin_emails')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) {
      throw toError(error, 'Failed to load authorized admin emails.');
    }
    return (data ?? []) as AdminEmail[];
  },

  async addAdminEmail(rawEmail: string): Promise<AdminEmail> {
    const normalized = rawEmail.trim().toLowerCase();
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new Error('Please enter a valid Gmail or email address.');
    }

    const client = requireSupabase();
    const { data, error } = await client
      .from('admin_emails')
      .insert({ email: normalized })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error(`${normalized} is already an authorized admin.`);
      }
      throw toError(error, 'Failed to add admin email.');
    }
    return data as AdminEmail;
  },

  async deleteAdminEmail(id: string): Promise<void> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('admin_emails')
      .delete()
      .eq('id', id)
      .select('id');

    if (error) {
      throw toError(error, 'Failed to delete admin email.');
    }
    if (!data || data.length === 0) {
      throw new Error(
        'Admin email could not be deleted. Confirm your account has Admin RLS permission or refresh the list.'
      );
    }
  },

  async getMyAttendanceStanding(
    month?: string
  ): Promise<EmployeeAttendanceStanding | null> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_my_attendance_standing', {
      p_month: month ?? null,
    });

    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (
        error.code === '42883' ||
        error.code === 'PGRST202' ||
        /get_my_attendance_standing/i.test(msg)
      ) {
        return null;
      }
      throw toError(error, 'Failed to load attendance rank standing.');
    }

    if (!data || typeof data !== 'object') {
      return null;
    }

    const row = data as Record<string, unknown>;
    const rawPeers = Array.isArray(row.peer_breakdown)
      ? (row.peer_breakdown as Array<Record<string, unknown>>)
      : [];
    const peer_breakdown: PeerComparisonRow[] = rawPeers.map((p) => ({
      rank: Number(p.rank ?? 1),
      is_self: Boolean(p.is_self),
      peer_label: String(p.peer_label ?? ''),
      district: String(p.district ?? ''),
      days_worked: Number(p.days_worked ?? 0),
      full_days: Number(p.full_days ?? 0),
      half_days: Number(p.half_days ?? 0),
      on_time_days: Number(p.on_time_days ?? 0),
      attendance_pct: Number(p.attendance_pct ?? 0),
      score_points: Number(p.score_points ?? 0),
      current_streak: Number(p.current_streak ?? 0),
      best_streak: Number(p.best_streak ?? 0),
      standout_tags: Array.isArray(p.standout_tags)
        ? p.standout_tags.map(String)
        : [],
    }));

    return {
      available: Boolean(row.available),
      month: String(row.month ?? month ?? getIstDateString().slice(0, 7)),
      designation: (row.designation as Designation) ?? 'Scout Master',
      scope_mode:
        row.scope_mode === 'all_staff' ? 'all_staff' : 'designation',
      scope_label: String(row.scope_label ?? ''),
      designation_peer_count: Number(row.designation_peer_count ?? 0),
      total_peers: Number(row.total_peers ?? 0),
      rank: Number(row.rank ?? 1),
      peer_avg_pct: Number(row.peer_avg_pct ?? 0),
      top_peer_pct: Number(row.top_peer_pct ?? 0),
      working_days_in_scope: Number(row.working_days_in_scope ?? 0),
      days_worked: Number(row.days_worked ?? 0),
      full_days: Number(row.full_days ?? 0),
      half_days: Number(row.half_days ?? 0),
      attendance_pct: Number(row.attendance_pct ?? 0),
      score_points: Number(row.score_points ?? 0),
      current_streak: Number(row.current_streak ?? 0),
      best_streak: Number(row.best_streak ?? 0),
      last_attended_date:
        typeof row.last_attended_date === 'string'
          ? row.last_attended_date
          : null,
      bridged_holidays_count: Number(row.bridged_holidays_count ?? 0),
      peer_breakdown,
      error: typeof row.error === 'string' ? row.error : undefined,
    };
  },

  async listAdminAuditLogs(options?: {
    limit?: number;
    offset?: number;
    actionType?: string;
  }): Promise<AdminAuditLog[]> {
    const client = requireSupabase();
    const limit = Math.min(500, Math.max(1, options?.limit ?? 100));
    const offset = Math.max(0, options?.offset ?? 0);
    let query = client
      .from('admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (options?.actionType && options.actionType !== 'all') {
      query = query.eq('action_type', options.actionType);
    }

    const { data, error } = await query;
    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /admin_audit_logs/i.test(msg)
      ) {
        return [];
      }
      throw toError(error, 'Failed to load immutable admin audit log.');
    }
    return (data ?? []) as AdminAuditLog[];
  },

  async requestDocCheckoutClosure(input: {
    attendanceId: string;
    reason: string;
    requestedType?: AttendanceType;
  }): Promise<DocClosureRpcResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('request_doc_checkout_closure', {
      p_attendance_id: input.attendanceId,
      p_reason: input.reason.trim(),
      p_requested_type: input.requestedType ?? 'full_day',
    });
    if (error) {
      return {
        success: false,
        record: null,
        error: error.message,
      };
    }
    const res = (data ?? {}) as Record<string, unknown>;
    if ('id' in res && !('success' in res)) {
      return {
        success: true,
        record: res as unknown as AttendanceRecord,
        error: null,
      };
    }
    return {
      success: Boolean(res.success),
      record: (res.record as AttendanceRecord | null) ?? null,
      error: (res.error as string | null) ?? null,
    };
  },

  async reviewDocCheckoutClosure(input: {
    attendanceId: string;
    decision: 'approved' | 'rejected';
    approvedType?: AttendanceType;
    reviewNotes?: string;
  }): Promise<DocClosureRpcResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('review_doc_checkout_closure', {
      p_attendance_id: input.attendanceId,
      p_decision: input.decision,
      p_approved_type: input.approvedType ?? null,
      p_review_notes: (input.reviewNotes ?? '').trim(),
    });
    if (error) {
      return {
        success: false,
        record: null,
        error: error.message,
      };
    }
    const res = (data ?? {}) as Record<string, unknown>;
    if ('id' in res && !('success' in res)) {
      return {
        success: true,
        record: res as unknown as AttendanceRecord,
        error: null,
      };
    }
    return {
      success: Boolean(res.success),
      record: (res.record as AttendanceRecord | null) ?? null,
      error: (res.error as string | null) ?? null,
    };
  },

  async listPendingDocClosureRequests(
    limit = 100
  ): Promise<AttendanceRecord[]> {
    const client = requireSupabase();
    const capped = Math.min(500, Math.max(1, Math.round(limit)));
    const { data, error } = await client
      .from('attendance_records')
      .select('*')
      .eq('doc_closure_status', 'pending')
      .is('checkout_at', null)
      .order('doc_requested_at', { ascending: true })
      .limit(capped);

    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        /doc_closure_status/i.test(msg)
      ) {
        return [];
      }
      throw toError(error, 'Failed to load pending Request DOC notifications.');
    }
    return (data ?? []) as AttendanceRecord[];
  },

  async listLeaveRequests(filters?: {
    employeeId?: string;
    status?: LeaveStatus;
    limit?: number;
  }): Promise<LeaveRequest[]> {
    const client = requireSupabase();
    const cappedLimit = Math.min(500, Math.max(1, filters?.limit ?? 150));
    let query = client
      .from('leave_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(cappedLimit);
    if (filters?.employeeId) {
      query = query.eq('employee_id', filters.employeeId);
    }
    if (filters?.status) {
      query = query.eq('status', filters.status);
    }
    const { data, error } = await query;
    if (!error) {
      return (data ?? []) as LeaveRequest[];
    }

    const msg = `${error.code ?? ''} ${error.message ?? ''}`;
    if (
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      /relation .*leave_requests.* does not exist/i.test(msg) ||
      /could not find the table .*leave_requests/i.test(msg)
    ) {
      return [];
    }

    // Fallback 1: SECURITY DEFINER RPC (handles setups where authenticated SELECT table grant was missed)
    try {
      const { data: rpcData, error: rpcError } = await client.rpc(
        'list_leave_requests',
        {
          p_employee_id: filters?.employeeId ?? null,
          p_status: filters?.status ?? null,
          p_limit: cappedLimit,
        }
      );
      if (!rpcError && Array.isArray(rpcData)) {
        return rpcData as LeaveRequest[];
      }
    } catch {
      // Continue to backend service_role fallback for admins
    }

    // Fallback 2: Authenticated Admin Backend endpoint (service_role)
    const backendUrl = getBackendUrl();
    if (!filters?.employeeId && backendUrl) {
      try {
        const { data: sessionData } = await client.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (accessToken) {
          const qs = new URLSearchParams();
          qs.set('limit', String(cappedLimit));
          if (filters?.status) qs.set('status', filters.status);
          const resp = await fetch(
            `${backendUrl}/api/admin/leave-requests?${qs.toString()}`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
            }
          );
          if (resp.ok) {
            const payload = (await resp.json()) as {
              rows?: LeaveRequest[];
            };
            if (Array.isArray(payload.rows)) {
              return payload.rows;
            }
          }
        }
      } catch {
        // Fall through to explicit actionable error below
      }
    }

    throw toError(error, 'Failed to load leave requests.');
  },

  async submitLeaveRequest(input: {
    leaveType: LeaveType;
    startDate: string;
    endDate: string;
    reason: string;
  }): Promise<LeaveRequest> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('submit_leave_request', {
      p_leave_type: input.leaveType,
      p_start_date: input.startDate,
      p_end_date: input.endDate,
      p_reason: input.reason.trim(),
    });
    if (error) {
      throw toError(error, 'Failed to submit leave request.');
    }
    return data as LeaveRequest;
  },

  async reviewLeaveRequest(input: {
    leaveId: string;
    decision: 'approved' | 'rejected';
    reviewNotes?: string;
  }): Promise<LeaveRequest> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('review_leave_request', {
      p_leave_id: input.leaveId,
      p_decision: input.decision,
      p_review_notes: (input.reviewNotes ?? '').trim(),
    });
    if (error) {
      throw toError(error, 'Failed to review leave request.');
    }
    return data as LeaveRequest;
  },

  async completeMyProductTour(): Promise<Employee | null> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('complete_my_product_tour');
    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (/complete_my_product_tour|PGRST202/i.test(msg)) {
        return null;
      }
      throw toError(error, 'Failed to save product tour completion.');
    }
    return (data as Employee | null) ?? null;
  },

  async upsertMyPushToken(
    platform: 'android' | 'web',
    fcmToken: string
  ): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.rpc('upsert_my_push_token', {
      p_platform: platform,
      p_fcm_token: fcmToken,
    });
    if (error) {
      const msg = `${error.code ?? ''} ${error.message ?? ''}`;
      if (/upsert_my_push_token|PGRST202/i.test(msg)) {
        return;
      }
      throw toError(error, 'Failed to register push token.');
    }
  },

  async getBackendFirebaseStatus(): Promise<FirebaseStatus> {
    if (!getBackendUrl()) {
      return {
        configured: false,
        archiveEnabled: false,
        projectId: null,
        fcmReady: false,
        firestoreReady: false,
        reason: 'VITE_BACKEND_URL is not configured in frontend build.',
      };
    }
    return getBackendAdminJson<FirebaseStatus>('/api/admin/firebase-status');
  },

  async triggerFirebaseArchive(options?: {
    retentionDays?: number;
    includeAuditLogs?: boolean;
    dryRun?: boolean;
  }): Promise<FirebaseArchiveResult> {
    return postBackendAdminJob<FirebaseArchiveResult>(
      '/api/jobs/archive-to-firebase',
      {
        retentionDays: options?.retentionDays,
        includeAuditLogs: options?.includeAuditLogs,
        dryRun: options?.dryRun,
      }
    );
  },

  async triggerPushReminderJob(options: {
    targetRole: 'admin' | 'staff';
    slot?:
      | 'auto'
      | 'checkin_830'
      | 'checkin_900'
      | 'checkin_915'
      | 'checkin_928'
      | 'checkout_1530'
      | 'checkout_1630'
      | 'admin_progress';
    title?: string;
    body?: string;
  }): Promise<{ ok: boolean; configured: boolean; target_tokens: number }> {
    return postBackendAdminJob('/api/jobs/send-push-reminder', {
      targetRole: options.targetRole,
      slot: options.slot,
      title: options.title,
      body: options.body,
    });
  },

  async getSessionAccessToken(): Promise<string | null> {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },

  async triggerCheckoutProximityAlert(options: {
    distanceMeters: number;
    schoolName?: string;
  }): Promise<{
    ok: boolean;
    configured: boolean;
    skipped?: boolean;
    reason?: string;
    target_tokens: number;
    distance_meters: number;
  }> {
    const backendUrl = getBackendUrl();
    const token = await this.getSessionAccessToken().catch(() => null);
    if (!backendUrl || !token) {
      return {
        ok: false,
        configured: false,
        skipped: true,
        reason: 'Missing backend URL or session token.',
        target_tokens: 0,
        distance_meters: options.distanceMeters,
      };
    }
    const resp = await fetch(`${backendUrl}/api/staff/checkout-proximity-alert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        distanceMeters: options.distanceMeters,
        schoolName: options.schoolName,
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      configured?: boolean;
      skipped?: boolean;
      reason?: string;
      target_tokens?: number;
      distance_meters?: number;
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(
        payload.error ||
          payload.reason ||
          `Proximity push failed (HTTP ${resp.status}).`
      );
    }
    return {
      ok: Boolean(payload.ok),
      configured: Boolean(payload.configured),
      skipped: payload.skipped,
      reason: payload.reason,
      target_tokens: Number(payload.target_tokens ?? 0),
      distance_meters: Number(payload.distance_meters ?? options.distanceMeters),
    };
  },

  async sendTestEmail(options?: {
    recipients?: string[];
  }): Promise<TestEmailResult> {
    return postBackendAdminJob<TestEmailResult>('/api/admin/send-test-email', {
      recipients: options?.recipients,
    });
  },

  async triggerWeeklyReports(options?: {
    weekEndIst?: string;
    dryRun?: boolean;
    force?: boolean;
  }): Promise<WeeklyReportsRunResult> {
    return postBackendAdminJob<WeeklyReportsRunResult>(
      '/api/jobs/weekly-reports',
      {
        weekEndIst: options?.weekEndIst,
        dryRun: options?.dryRun,
        force: options?.force ?? true,
      }
    );
  },

  async getPushCoverageSummary(): Promise<PushCoverageSummary> {
    if (!isSupabaseConfigured() || !supabase) {
      return {
        totalDevices: 0,
        distinctStaffCount: 0,
        androidCount: 0,
        webCount: 0,
      };
    }
    const { data, error } = await supabase
      .from('device_push_tokens')
      .select('employee_id, user_id, platform');
    if (error) {
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /device_push_tokens/i.test(error.message ?? '')
      ) {
        return {
          totalDevices: 0,
          distinctStaffCount: 0,
          androidCount: 0,
          webCount: 0,
        };
      }
      throw toError(error);
    }
    const rows = (data ?? []) as Array<{
      employee_id: string | null;
      user_id: string | null;
      platform: string | null;
    }>;
    const distinctIds = new Set<string>();
    let androidCount = 0;
    let webCount = 0;
    rows.forEach((r) => {
      const key = r.employee_id || r.user_id;
      if (key) distinctIds.add(key);
      if (r.platform === 'android') androidCount += 1;
      else if (r.platform === 'web') webCount += 1;
    });
    return {
      totalDevices: rows.length,
      distinctStaffCount: distinctIds.size,
      androidCount,
      webCount,
    };
  },

  async getPublicAnalyticsSummary(
    monthKey?: string
  ): Promise<PublicAnalyticsSummary> {
    const cleanMonth =
      monthKey && /^\d{4}-\d{2}$/.test(monthKey)
        ? monthKey
        : getIstDateString().slice(0, 7);

    const fetchFromBackendFallback =
      async (): Promise<PublicAnalyticsSummary | null> => {
        const backendUrl = getBackendUrl();
        if (!backendUrl || typeof fetch !== 'function') return null;
        try {
          const resp = await fetch(
            `${backendUrl}/api/public/analytics?month=${encodeURIComponent(cleanMonth)}`
          );
          if (!resp.ok) return null;
          const payload = (await resp.json()) as PublicAnalyticsSummary;
          if (payload && payload.available && payload.kpis) {
            return payload;
          }
          return null;
        } catch {
          return null;
        }
      };

    if (isSupabaseConfigured() && supabase) {
      const { data, error } = await supabase.rpc(
        'get_public_analytics_summary',
        {
          p_month: cleanMonth,
        }
      );
      if (!error && data && (data as PublicAnalyticsSummary).available) {
        return data as PublicAnalyticsSummary;
      }
      const backendPayload = await fetchFromBackendFallback();
      if (backendPayload) {
        return backendPayload;
      }
      if (error) {
        const msg = `${error.code ?? ''} ${error.message ?? ''}`;
        if (!/get_public_analytics_summary|PGRST202/i.test(msg)) {
          throw toError(error, 'Failed to load public analytics summary.');
        }
      }
    } else {
      const backendPayload = await fetchFromBackendFallback();
      if (backendPayload) {
        return backendPayload;
      }
    }

    return {
      available: false,
      privacy_mode: 'aggregated_zero_pii',
      month: cleanMonth,
      generated_at_ist: '',
      working_days_mode: 'mon_sat',
      checkin_cutoff_ist: '09:30',
      full_day_checkout_after_ist: '15:30',
      telemetry_retention_days: 30,
      error:
        'Run backend/supabase/migrations/021_public_analytics_summary.sql in Supabase SQL Editor to enable live public analytics.',
      kpis: {
        approved_staff: 0,
        active_schools: 0,
        districts_covered: 0,
        working_days_elapsed: 0,
        total_checkins: 0,
        completed_shifts: 0,
        full_day_shifts: 0,
        half_day_shifts: 0,
        pending_checkout_count: 0,
        approved_doc_count: 0,
        on_time_checkins: 0,
        on_time_rate_pct: 0,
        shift_completion_rate_pct: 0,
        inside_geofence_punches: 0,
        outside_exception_punches: 0,
        geofence_compliance_pct: 0,
        offline_sealed_punches: 0,
        ai_liveness_verified: 0,
        median_gps_accuracy_m: null,
        push_enabled_devices: 0,
        telemetry_hot_events: 0,
        daily_summary_rows: 0,
        monthly_summary_rows: 0,
        open_security_alerts: 0,
        resolved_security_alerts: 0,
        app_opens_month: 0,
        app_resumes_month: 0,
        app_closes_bg_month: 0,
        exit_capture_rate_pct: 0,
        camera_opens_month: 0,
        camera_cancels_month: 0,
        camera_completion_rate_pct: 0,
      },
      daily_pulse: [],
      district_summary: [],
      hourly_cadence: [],
    };
  },
};

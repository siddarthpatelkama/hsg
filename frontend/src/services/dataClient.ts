import { Capacitor } from '@capacitor/core';
import type {
  AppConfig,
  ApprovalStatus,
  AttendanceRecord,
  AuthSession,
  CheatAlert,
  Designation,
  DevSimulatedGpsOverride,
  Employee,
  Holiday,
  School,
  SubmitAttendanceInput,
  SubmitAttendanceResult,
  TelemetryEvent,
  TelemetryEventType,
} from '../types/domain';
import {
  devPreviewStore,
  getRuntimeMode as resolveRuntimeMode,
  isDevPreviewMode,
} from './devPreviewStore';
import { getIstDateString } from './monthlyReport';
import { getConfiguredAdminEmail, supabase } from './supabaseClient';

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }
  return supabase;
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

export const dataClient = {
  getRuntimeMode(): 'supabase' | 'dev_preview' | 'misconfigured' {
    return resolveRuntimeMode();
  },

  async getSession(): Promise<AuthSession | null> {
    const mode = resolveRuntimeMode();
    if (mode === 'dev_preview') {
      return devPreviewStore.getSession();
    }
    if (mode === 'misconfigured' || !supabase) {
      return null;
    }

    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) {
      return null;
    }

    const user = data.session.user;
    const email = (user.email ?? '').trim().toLowerCase();
    const { data: rpcIsAdmin, error: adminErr } = await supabase.rpc('is_admin');
    const configuredAdmin = getConfiguredAdminEmail();

    const isAdmin =
      !adminErr &&
      rpcIsAdmin === true &&
      (!configuredAdmin || email === configuredAdmin);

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
  },

  async signInWithGoogle(): Promise<void> {
    const mode = resolveRuntimeMode();
    if (mode === 'dev_preview') {
      throw new Error(
        'Use devSignInAs() when running in Localhost Dev Preview Mode.'
      );
    }
    const client = requireSupabase();
    const redirectTo =
      typeof window !== 'undefined' ? window.location.origin : undefined;

    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      throw error;
    }
  },

  async signOut(): Promise<void> {
    if (isDevPreviewMode()) {
      devPreviewStore.signOut();
      return;
    }
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw error;
    }
  },

  onAuthStateChange(
    listener: (session: AuthSession | null) => void
  ): () => void {
    const mode = resolveRuntimeMode();
    if (mode === 'dev_preview') {
      return devPreviewStore.onAuthStateChange(listener);
    }
    if (mode === 'misconfigured' || !supabase) {
      return () => {};
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void dataClient.getSession().then(listener).catch(() => listener(null));
    });

    return () => {
      subscription.unsubscribe();
    };
  },

  async devSignInAs(email: string, displayName?: string): Promise<AuthSession> {
    if (!isDevPreviewMode()) {
      throw new Error(
        'devSignInAs is only allowed in Localhost Dev Preview Mode.'
      );
    }
    return devPreviewStore.signInAs(email, displayName);
  },

  getDevSimulatedGps(): DevSimulatedGpsOverride | null {
    if (!isDevPreviewMode()) {
      return null;
    }
    return devPreviewStore.getSimulatedGps();
  },

  setDevSimulatedGps(override: DevSimulatedGpsOverride | null): void {
    if (!isDevPreviewMode()) {
      return;
    }
    devPreviewStore.setSimulatedGps(override);
  },

  async getAppConfig(): Promise<AppConfig> {
    if (isDevPreviewMode()) {
      return devPreviewStore.getAppConfig();
    }
    const client = requireSupabase();
    const { data, error } = await client
      .from('app_config')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .single();

    if (error) {
      throw error;
    }
    return data as AppConfig;
  },

  async updateAppConfig(
    patch: Partial<
      Pick<
        AppConfig,
        | 'onboarding_mode'
        | 'allow_field_profile_edit'
        | 'default_geofence_radius_m'
        | 'admin_email'
      >
    >
  ): Promise<AppConfig> {
    if (isDevPreviewMode()) {
      return devPreviewStore.updateAppConfig(patch);
    }
    const client = requireSupabase();
    const current = await dataClient.getAppConfig();
    const normalizedPatch = {
      ...patch,
      ...(patch.admin_email
        ? { admin_email: patch.admin_email.trim().toLowerCase() }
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
      throw error;
    }
    return data as AppConfig;
  },

  async getMyEmployeeProfile(): Promise<Employee | null> {
    if (isDevPreviewMode()) {
      return devPreviewStore.getMyEmployeeProfile();
    }
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_or_link_my_employee');
    if (error) {
      throw error;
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
    if (isDevPreviewMode()) {
      return devPreviewStore.upsertMyEmployeeProfile(input);
    }
    const client = requireSupabase();
    const { data, error } = await client.rpc('upsert_my_employee_profile', {
      p_full_name: input.full_name,
      p_hsg_id: input.hsg_id,
      p_designation: input.designation,
      p_assigned_school_id: input.assigned_school_id,
    });
    if (error) {
      throw error;
    }
    return data as Employee;
  },

  async listEmployees(): Promise<Employee[]> {
    if (isDevPreviewMode()) {
      return devPreviewStore.listEmployees();
    }
    const client = requireSupabase();
    const { data, error } = await client
      .from('employees')
      .select('*')
      .order('full_name', { ascending: true });
    if (error) {
      throw error;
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
    if (isDevPreviewMode()) {
      return devPreviewStore.preRegisterEmployee(input);
    }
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
        is_demo_seed: false,
      })
      .select('*')
      .single();
    if (error) {
      throw error;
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
    if (isDevPreviewMode()) {
      return devPreviewStore.updateEmployee(id, patch);
    }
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
      throw error;
    }
    return data as Employee;
  },

  async deleteDemoSeeds(): Promise<void> {
    if (isDevPreviewMode()) {
      devPreviewStore.deleteDemoSeeds();
      return;
    }
    const client = requireSupabase();
    const { error: attErr } = await client
      .from('attendance_records')
      .delete()
      .eq('is_demo', true);
    if (attErr) throw attErr;

    const { error: empErr } = await client
      .from('employees')
      .delete()
      .eq('is_demo_seed', true);
    if (empErr) throw empErr;

    const { error: schErr } = await client
      .from('schools')
      .delete()
      .eq('is_demo_seed', true);
    if (schErr) throw schErr;
  },

  async listSchools(includeInactive = false): Promise<School[]> {
    if (isDevPreviewMode()) {
      return devPreviewStore.listSchools(includeInactive);
    }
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
      throw error;
    }
    return (data ?? []) as School[];
  },

  async createSchool(input: Omit<School, 'id' | 'created_at'>): Promise<School> {
    if (isDevPreviewMode()) {
      return devPreviewStore.createSchool(input);
    }
    const client = requireSupabase();
    const { data, error } = await client
      .from('schools')
      .insert(input)
      .select('*')
      .single();
    if (error) {
      throw error;
    }
    return data as School;
  },

  async updateSchool(
    id: string,
    patch: Partial<Omit<School, 'id' | 'created_at'>>
  ): Promise<School> {
    if (isDevPreviewMode()) {
      return devPreviewStore.updateSchool(id, patch);
    }
    const client = requireSupabase();
    const { data, error } = await client
      .from('schools')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      throw error;
    }
    return data as School;
  },

  async deleteSchool(id: string): Promise<void> {
    if (isDevPreviewMode()) {
      devPreviewStore.deleteSchool(id);
      return;
    }
    const client = requireSupabase();
    const { error } = await client.from('schools').delete().eq('id', id);
    if (error) {
      throw error;
    }
  },

  async getTodayAttendance(employeeId: string): Promise<AttendanceRecord | null> {
    if (isDevPreviewMode()) {
      return devPreviewStore.getTodayAttendance(employeeId);
    }
    const client = requireSupabase();
    const todayIst = getIstDateString();
    const { data, error } = await client
      .from('attendance_records')
      .select('*')
      .eq('employee_id', employeeId)
      .eq('attendance_date', todayIst)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return (data as AttendanceRecord | null) ?? null;
  },

  async submitAttendanceAction(
    input: SubmitAttendanceInput
  ): Promise<SubmitAttendanceResult> {
    if (isDevPreviewMode()) {
      return devPreviewStore.submitAttendanceAction(input);
    }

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

    const istDate = getIstDateString();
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

    const { data, error } = await client.rpc('submit_attendance_action', {
      p_action: input.action,
      p_school_id: input.schoolId,
      p_attendance_type: input.attendanceType,
      p_lat: input.lat,
      p_lng: input.lng,
      p_accuracy: input.accuracy,
      p_is_mock_gps: input.isMockGps,
      p_photo_path: storagePath,
      p_flags: { client_flags: input.antiCheatFlags ?? [] },
    });

    if (error) {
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
  }): Promise<AttendanceRecord[]> {
    if (isDevPreviewMode()) {
      return devPreviewStore.listAttendanceRecords(filters);
    }
    const client = requireSupabase();
    let query = client
      .from('attendance_records')
      .select('*')
      .order('attendance_date', { ascending: false });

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
      throw error;
    }
    return (data ?? []) as AttendanceRecord[];
  },

  async getSelfieSignedUrl(photoPath: string): Promise<string> {
    if (!photoPath) return '';
    if (photoPath.startsWith('data:') || photoPath.startsWith('http')) {
      return photoPath;
    }
    const client = requireSupabase();
    const { data, error } = await client.storage
      .from('attendance-selfies')
      .createSignedUrl(photoPath, 300);
    if (error) {
      throw error;
    }
    return data.signedUrl;
  },

  async recordTelemetry(event: {
    event_type: TelemetryEventType;
    session_id: string;
    latitude?: number | null;
    longitude?: number | null;
    accuracy?: number | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (isDevPreviewMode()) {
      devPreviewStore.recordTelemetry(event);
      return;
    }
    if (!supabase) return;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.email) return;

    const normalizedEmail = user.email.trim().toLowerCase();
    const { data: empRow } = await supabase
      .from('employees')
      .select('id')
      .or(`auth_user_id.eq.${user.id},email.eq.${normalizedEmail}`)
      .limit(1)
      .maybeSingle();

    const nowIso = new Date().toISOString();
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

  async listTelemetryEvents(filters?: {
    employeeId?: string;
    eventDate?: string;
    monthPrefix?: string;
  }): Promise<TelemetryEvent[]> {
    if (isDevPreviewMode()) {
      return devPreviewStore.listTelemetryEvents(filters);
    }
    const client = requireSupabase();
    let query = client
      .from('telemetry_events')
      .select('*')
      .order('server_timestamp', { ascending: false });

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
      throw error;
    }
    return (data ?? []) as TelemetryEvent[];
  },

  async createCheatAlert(
    input: Omit<CheatAlert, 'id' | 'resolved' | 'resolved_at' | 'created_at'>
  ): Promise<CheatAlert> {
    if (isDevPreviewMode()) {
      return devPreviewStore.createCheatAlert(input);
    }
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
      throw error;
    }
    return data as CheatAlert;
  },

  async listCheatAlerts(filters?: {
    employeeId?: string;
    unresolvedOnly?: boolean;
  }): Promise<CheatAlert[]> {
    if (isDevPreviewMode()) {
      return devPreviewStore.listCheatAlerts(filters);
    }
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
      throw error;
    }
    return (data ?? []) as CheatAlert[];
  },

  async resolveCheatAlert(id: string): Promise<CheatAlert> {
    if (isDevPreviewMode()) {
      return devPreviewStore.resolveCheatAlert(id);
    }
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
      throw error;
    }
    return data as CheatAlert;
  },

  async listHolidays(): Promise<Holiday[]> {
    if (isDevPreviewMode()) {
      return devPreviewStore.listHolidays();
    }
    const client = requireSupabase();
    const { data, error } = await client
      .from('holidays')
      .select('*')
      .order('holiday_date', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []) as Holiday[];
  },

  async addHoliday(input: {
    holiday_date: string;
    name: string;
  }): Promise<Holiday> {
    if (isDevPreviewMode()) {
      return devPreviewStore.addHoliday(input);
    }
    const client = requireSupabase();
    const { data, error } = await client
      .from('holidays')
      .insert({
        holiday_date: input.holiday_date,
        name: input.name.trim(),
      })
      .select('*')
      .single();
    if (error) {
      throw error;
    }
    return data as Holiday;
  },

  async removeHoliday(id: string): Promise<void> {
    if (isDevPreviewMode()) {
      devPreviewStore.removeHoliday(id);
      return;
    }
    const client = requireSupabase();
    const { error } = await client.from('holidays').delete().eq('id', id);
    if (error) {
      throw error;
    }
  },
};

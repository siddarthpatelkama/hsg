import type {
  AlertSeverity,
  AlertType,
  AppConfig,
  ApprovalStatus,
  AttendanceRecord,
  AuthSession,
  CheatAlert,
  Designation,
  DevSimulatedGpsOverride,
  Employee,
  GeofenceStatus,
  Holiday,
  School,
  SubmitAttendanceInput,
  SubmitAttendanceResult,
  TelemetryEvent,
  TelemetryEventType,
} from '../types/domain';
import { detectImpossibleTravel } from './antiCheatService';
import { computeHaversineMeters } from './geofence';
import { computeMonthlyWorkingDays, getIstDateString } from './monthlyReport';
import { getConfiguredAdminEmail, isSupabaseConfigured } from './supabaseClient';

const STORAGE_KEY = 'hsg_telangana_dev_preview_v1';

export interface DevPreviewState {
  session: AuthSession | null;
  simulatedGps: DevSimulatedGpsOverride | null;
  app_config: AppConfig;
  admin_emails: string[];
  schools: School[];
  employees: Employee[];
  attendance_records: AttendanceRecord[];
  telemetry_events: TelemetryEvent[];
  cheat_alerts: CheatAlert[];
  holidays: Holiday[];
}

export function isDevPreviewMode(): boolean {
  if (isSupabaseConfigured()) {
    return false;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function getRuntimeMode(): 'supabase' | 'dev_preview' | 'misconfigured' {
  if (isSupabaseConfigured()) {
    return 'supabase';
  }
  if (isDevPreviewMode()) {
    return 'dev_preview';
  }
  return 'misconfigured';
}

let inMemoryFallback: DevPreviewState | null = null;
const authListeners = new Set<(session: AuthSession | null) => void>();

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function makeDemoSelfieSvgDataUrl(
  name: string,
  hsgId: string,
  schoolName: string,
  dateStr: string,
  label: string
): string {
  const safe = (v: string) =>
    v.replace(/[<>&"']/g, (ch) =>
      ch === '<'
        ? '&lt;'
        : ch === '>'
        ? '&gt;'
        : ch === '&'
        ? '&amp;'
        : ch === '"'
        ? '&quot;'
        : '&#39;'
    );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
  <rect width="480" height="360" fill="#0B2545"/>
  <circle cx="240" cy="135" r="56" fill="#1E3A5F" stroke="#F97316" stroke-width="4"/>
  <circle cx="240" cy="122" r="22" fill="#E2E8F0"/>
  <path d="M196 182c8-22 24-32 44-32s36 10 44 32" fill="#CBD5E1"/>
  <rect x="0" y="258" width="480" height="102" fill="#071931" opacity="0.95"/>
  <rect x="0" y="258" width="480" height="4" fill="#F97316"/>
  <text x="18" y="284" fill="#F97316" font-family="Arial, sans-serif" font-size="13" font-weight="bold">HSG TELANGANA — DEMO ${safe(label)}</text>
  <text x="18" y="306" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="14" font-weight="bold">${safe(name)} (${safe(hsgId)})</text>
  <text x="18" y="326" fill="#CBD5E1" font-family="Arial, sans-serif" font-size="12">${safe(schoolName)}</text>
  <text x="18" y="346" fill="#86EFAC" font-family="Arial, sans-serif" font-size="11">IST ${safe(dateStr)} • Verified Geofence Demo</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function createInitialState(): DevPreviewState {
  const adminEmail = getConfiguredAdminEmail() || 'admin@hsgtelangana.in';
  const nowIso = new Date().toISOString();
  const todayIst = getIstDateString();
  const [yearStr, monthStr] = todayIst.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);

  const schools: School[] = [
    {
      id: 'sch-hq-01',
      name: 'HSG Telangana State Headquarters',
      place_id: 'hsg-tg-hq-adikmet',
      address: 'Vidya Nagar, Adikmet, Hyderabad, Telangana 500044',
      district: 'Hyderabad',
      latitude: 17.4036,
      longitude: 78.5144,
      radius_meters: 200,
      geofence_mode: 'strict',
      is_active: true,
      is_demo_seed: false,
      created_at: nowIso,
    },
    {
      id: 'sch-amberpet-02',
      name: 'Zilla Parishad High School, Amberpet',
      place_id: 'zphs-amberpet-hyd',
      address: 'Amberpet Main Road, Amberpet, Hyderabad, Telangana 500013',
      district: 'Hyderabad',
      latitude: 17.3916,
      longitude: 78.5182,
      radius_meters: 200,
      geofence_mode: 'strict',
      is_active: true,
      is_demo_seed: true,
      created_at: nowIso,
    },
    {
      id: 'sch-saroornagar-03',
      name: 'Telangana State Residential School, Saroornagar',
      place_id: 'tsrs-saroornagar-rr',
      address: 'Saroornagar, Rangareddy District, Telangana 500035',
      district: 'Rangareddy',
      latitude: 17.3563,
      longitude: 78.5326,
      radius_meters: 200,
      geofence_mode: 'strict',
      is_active: true,
      is_demo_seed: true,
      created_at: nowIso,
    },
    {
      id: 'sch-kazipet-04',
      name: 'Govt High School, Kazipet',
      place_id: 'ghs-kazipet-hnk',
      address: 'Station Road, Kazipet, Hanumakonda, Telangana 506003',
      district: 'Hanumakonda',
      latitude: 17.9784,
      longitude: 79.5122,
      radius_meters: 200,
      geofence_mode: 'strict',
      is_active: true,
      is_demo_seed: true,
      created_at: nowIso,
    },
    {
      id: 'sch-bowenpally-05',
      name: 'Kendriya Vidyalaya, Bowenpally',
      place_id: 'kv-bowenpally-sec',
      address: 'Bowenpally, Secunderabad, Telangana 500009',
      district: 'Medchal-Malkajgiri',
      latitude: 17.4685,
      longitude: 78.4774,
      radius_meters: 200,
      geofence_mode: 'strict',
      is_active: true,
      is_demo_seed: true,
      created_at: nowIso,
    },
  ];

  const employees: Employee[] = [
    {
      id: 'emp-ramesh-01',
      auth_user_id: 'dev-user-ramesh',
      email: 'ramesh.scout@gmail.com',
      full_name: 'Ramesh Kumar',
      hsg_id: 'HSG-TG-1001',
      designation: 'Scout Master',
      assigned_school_id: 'sch-hq-01',
      approval_status: 'approved',
      profile_locked: true,
      is_demo_seed: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'emp-lakshmi-02',
      auth_user_id: 'dev-user-lakshmi',
      email: 'lakshmi.guide@gmail.com',
      full_name: 'Lakshmi Devi',
      hsg_id: 'HSG-TG-1002',
      designation: 'Guide Captain',
      assigned_school_id: 'sch-amberpet-02',
      approval_status: 'approved',
      profile_locked: true,
      is_demo_seed: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'emp-srinivas-03',
      auth_user_id: 'dev-user-srinivas',
      email: 'srinivas.doc@gmail.com',
      full_name: 'Srinivas Rao',
      hsg_id: 'HSG-TG-1003',
      designation: 'DOC',
      assigned_school_id: 'sch-kazipet-04',
      approval_status: 'approved',
      profile_locked: true,
      is_demo_seed: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'emp-anitha-04',
      auth_user_id: 'dev-user-anitha',
      email: 'anitha.pending@gmail.com',
      full_name: 'Anitha Reddy',
      hsg_id: 'HSG-TG-1004',
      designation: 'Guide Captain',
      assigned_school_id: 'sch-bowenpally-05',
      approval_status: 'pending',
      profile_locked: false,
      is_demo_seed: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const holidays: Holiday[] = [
    {
      id: 'hol-tg-formation',
      holiday_date: `${year}-06-02`,
      name: 'Telangana Formation Day',
      created_at: nowIso,
    },
    {
      id: 'hol-independence',
      holiday_date: `${year}-08-15`,
      name: 'Independence Day',
      created_at: nowIso,
    },
    {
      id: 'hol-gandhi-jayanti',
      holiday_date: `${year}-10-02`,
      name: 'Gandhi Jayanti',
      created_at: nowIso,
    },
  ];

  const workingDays = computeMonthlyWorkingDays(year, month, holidays, todayIst);
  const pastWorkingDays = workingDays.filter((d) => d < todayIst);

  const attendanceRecords: AttendanceRecord[] = [];
  const telemetryEvents: TelemetryEvent[] = [];

  const schoolsById = Object.fromEntries(schools.map((s) => [s.id, s]));
  const approvedStaff = employees.filter((e) => e.approval_status === 'approved');

  pastWorkingDays.slice(-6).forEach((dateStr, idx) => {
    approvedStaff.forEach((emp, empIdx) => {
      // Leave one intentional missing day for Ramesh and Srinivas so Monthly Report highlights missing check-ins
      if (idx === 1 && empIdx === 0) return;
      if (idx === 3 && empIdx === 2) return;

      const school = schoolsById[emp.assigned_school_id ?? 'sch-hq-01'];
      const checkinIso = `${dateStr}T03:45:00.000Z`; // 09:15 IST
      const checkoutIso = `${dateStr}T11:30:00.000Z`; // 17:00 IST
      const attType = idx === 2 && empIdx === 1 ? 'half_day' : 'full_day';

      attendanceRecords.push({
        id: `att-seed-${emp.id}-${dateStr}`,
        employee_id: emp.id,
        school_id: school.id,
        attendance_date: dateStr,
        attendance_type: attType,
        checkin_at: checkinIso,
        checkin_lat: school.latitude + 0.0002,
        checkin_lng: school.longitude + 0.0001,
        checkin_accuracy: 11,
        checkin_distance_m: 24.6,
        checkin_photo_path: makeDemoSelfieSvgDataUrl(
          emp.full_name,
          emp.hsg_id,
          school.name,
          dateStr,
          'CHECK-IN'
        ),
        checkin_geofence_status: 'inside',
        checkout_at: checkoutIso,
        checkout_lat: school.latitude - 0.0001,
        checkout_lng: school.longitude + 0.0002,
        checkout_accuracy: 12,
        checkout_distance_m: 23.8,
        checkout_photo_path: makeDemoSelfieSvgDataUrl(
          emp.full_name,
          emp.hsg_id,
          school.name,
          dateStr,
          'CHECK-OUT'
        ),
        checkout_geofence_status: 'inside',
        risk_score: 0,
        flags: { seeded: true },
        is_demo: true,
      });

      telemetryEvents.push(
        {
          id: `tel-seed-open-${emp.id}-${dateStr}`,
          employee_id: emp.id,
          email: emp.email,
          session_id: `seed-sess-${dateStr}-${emp.id}`,
          event_type: 'app_open',
          event_date: dateStr,
          server_timestamp: `${dateStr}T03:40:00.000Z`,
          client_timestamp: `${dateStr}T03:40:00.000Z`,
          latitude: school.latitude,
          longitude: school.longitude,
          accuracy: 12,
          user_agent: 'HSG-Telangana-PWA/1.0',
          platform: 'web',
          metadata: { seeded: true },
        },
        {
          id: `tel-seed-gps-${emp.id}-${dateStr}`,
          employee_id: emp.id,
          email: emp.email,
          session_id: `seed-sess-${dateStr}-${emp.id}`,
          event_type: 'gps_acquire',
          event_date: dateStr,
          server_timestamp: `${dateStr}T03:42:00.000Z`,
          client_timestamp: `${dateStr}T03:42:00.000Z`,
          latitude: school.latitude + 0.0002,
          longitude: school.longitude + 0.0001,
          accuracy: 11,
          user_agent: 'HSG-Telangana-PWA/1.0',
          platform: 'web',
          metadata: { status: 'ok', seeded: true },
        },
        {
          id: `tel-seed-cam-${emp.id}-${dateStr}`,
          employee_id: emp.id,
          email: emp.email,
          session_id: `seed-sess-${dateStr}-${emp.id}`,
          event_type: 'camera_open',
          event_date: dateStr,
          server_timestamp: `${dateStr}T03:44:00.000Z`,
          client_timestamp: `${dateStr}T03:44:00.000Z`,
          latitude: school.latitude + 0.0002,
          longitude: school.longitude + 0.0001,
          accuracy: 11,
          user_agent: 'HSG-Telangana-PWA/1.0',
          platform: 'web',
          metadata: { seeded: true },
        },
        {
          id: `tel-seed-in-${emp.id}-${dateStr}`,
          employee_id: emp.id,
          email: emp.email,
          session_id: `seed-sess-${dateStr}-${emp.id}`,
          event_type: 'checkin_submit',
          event_date: dateStr,
          server_timestamp: checkinIso,
          client_timestamp: checkinIso,
          latitude: school.latitude + 0.0002,
          longitude: school.longitude + 0.0001,
          accuracy: 11,
          user_agent: 'HSG-Telangana-PWA/1.0',
          platform: 'web',
          metadata: { distance_meters: 24.6, school_id: school.id },
        },
        {
          id: `tel-seed-close-${emp.id}-${dateStr}`,
          employee_id: emp.id,
          email: emp.email,
          session_id: `seed-sess-${dateStr}-${emp.id}`,
          event_type: 'app_close',
          event_date: dateStr,
          server_timestamp: `${dateStr}T11:32:00.000Z`,
          client_timestamp: `${dateStr}T11:32:00.000Z`,
          latitude: null,
          longitude: null,
          accuracy: null,
          user_agent: 'HSG-Telangana-PWA/1.0',
          platform: 'web',
          metadata: { seeded: true },
        }
      );
    });
  });

  // Today's live demo attendance for Lakshmi & Srinivas (Ramesh remains ready to check in)
  const lakshmiSchool = schoolsById['sch-amberpet-02'];
  attendanceRecords.push({
    id: `att-seed-today-lakshmi-${todayIst}`,
    employee_id: 'emp-lakshmi-02',
    school_id: lakshmiSchool.id,
    attendance_date: todayIst,
    attendance_type: 'full_day',
    checkin_at: `${todayIst}T03:50:00.000Z`,
    checkin_lat: lakshmiSchool.latitude + 0.00015,
    checkin_lng: lakshmiSchool.longitude + 0.00015,
    checkin_accuracy: 10,
    checkin_distance_m: 23.1,
    checkin_photo_path: makeDemoSelfieSvgDataUrl(
      'Lakshmi Devi',
      'HSG-TG-1002',
      lakshmiSchool.name,
      todayIst,
      'CHECK-IN'
    ),
    checkin_geofence_status: 'inside',
    checkout_at: null,
    checkout_lat: null,
    checkout_lng: null,
    checkout_accuracy: null,
    checkout_distance_m: null,
    checkout_photo_path: null,
    checkout_geofence_status: null,
    risk_score: 0,
    flags: { seeded: true },
    is_demo: true,
  });

  const srinivasSchool = schoolsById['sch-kazipet-04'];
  attendanceRecords.push({
    id: `att-seed-today-srinivas-${todayIst}`,
    employee_id: 'emp-srinivas-03',
    school_id: srinivasSchool.id,
    attendance_date: todayIst,
    attendance_type: 'half_day',
    checkin_at: `${todayIst}T04:05:00.000Z`,
    checkin_lat: srinivasSchool.latitude + 0.00025,
    checkin_lng: srinivasSchool.longitude - 0.0001,
    checkin_accuracy: 14,
    checkin_distance_m: 29.7,
    checkin_photo_path: makeDemoSelfieSvgDataUrl(
      'Srinivas Rao',
      'HSG-TG-1003',
      srinivasSchool.name,
      todayIst,
      'CHECK-IN'
    ),
    checkin_geofence_status: 'inside',
    checkout_at: `${todayIst}T08:15:00.000Z`,
    checkout_lat: srinivasSchool.latitude + 0.0001,
    checkout_lng: srinivasSchool.longitude + 0.0001,
    checkout_accuracy: 12,
    checkout_distance_m: 15.4,
    checkout_photo_path: makeDemoSelfieSvgDataUrl(
      'Srinivas Rao',
      'HSG-TG-1003',
      srinivasSchool.name,
      todayIst,
      'CHECK-OUT'
    ),
    checkout_geofence_status: 'inside',
    risk_score: 0,
    flags: { seeded: true },
    is_demo: true,
  });

  telemetryEvents.push(
    {
      id: `tel-today-lakshmi-open`,
      employee_id: 'emp-lakshmi-02',
      email: 'lakshmi.guide@gmail.com',
      session_id: 'seed-today-lakshmi',
      event_type: 'app_open',
      event_date: todayIst,
      server_timestamp: `${todayIst}T03:48:00.000Z`,
      client_timestamp: `${todayIst}T03:48:00.000Z`,
      latitude: lakshmiSchool.latitude,
      longitude: lakshmiSchool.longitude,
      accuracy: 10,
      user_agent: 'HSG-Telangana-PWA/1.0',
      platform: 'web',
      metadata: { seeded: true },
    },
    {
      id: `tel-today-lakshmi-in`,
      employee_id: 'emp-lakshmi-02',
      email: 'lakshmi.guide@gmail.com',
      session_id: 'seed-today-lakshmi',
      event_type: 'checkin_submit',
      event_date: todayIst,
      server_timestamp: `${todayIst}T03:50:00.000Z`,
      client_timestamp: `${todayIst}T03:50:00.000Z`,
      latitude: lakshmiSchool.latitude + 0.00015,
      longitude: lakshmiSchool.longitude + 0.00015,
      accuracy: 10,
      user_agent: 'HSG-Telangana-PWA/1.0',
      platform: 'web',
      metadata: { distance_meters: 23.1, school_id: lakshmiSchool.id },
    }
  );

  const cheatAlerts: CheatAlert[] = [
    {
      id: 'alert-seed-01',
      employee_id: 'emp-srinivas-03',
      email: 'srinivas.doc@gmail.com',
      alert_type: 'security_override_attempt',
      severity: 'high',
      title: 'Strict Geofence Bypass Attempt (Demo Seed)',
      description:
        'Srinivas Rao (HSG-TG-1003) attempted check-in at 540 m from Govt High School, Kazipet (limit 200 m).',
      school_id: 'sch-kazipet-04',
      distance_meters: 540,
      metadata: { seeded: true, action: 'checkin' },
      resolved: false,
      resolved_at: null,
      created_at: nowIso,
    },
    {
      id: 'alert-seed-02',
      employee_id: 'emp-lakshmi-02',
      email: 'lakshmi.guide@gmail.com',
      alert_type: 'short_shift_anomaly',
      severity: 'medium',
      title: 'Short Full-Day Shift Anomaly (Demo Seed)',
      description:
        'Verified test alert marked resolved by State HQ Admin.',
      school_id: 'sch-amberpet-02',
      distance_meters: 24,
      metadata: { seeded: true },
      resolved: true,
      resolved_at: nowIso,
      created_at: nowIso,
    },
  ];

  return {
    session: null,
    simulatedGps: null,
    app_config: {
      id: 'cfg-hsg-tg-001',
      admin_email: adminEmail,
      onboarding_mode: 'auto_lock',
      allow_field_profile_edit: false,
      default_geofence_radius_m: 200,
      updated_at: nowIso,
    },
    admin_emails: [adminEmail],
    schools,
    employees,
    attendance_records: attendanceRecords,
    telemetry_events: telemetryEvents,
    cheat_alerts: cheatAlerts,
    holidays,
  };
}

function loadState(): DevPreviewState {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DevPreviewState;
        if (parsed && parsed.app_config && Array.isArray(parsed.schools)) {
          return parsed;
        }
      }
    } catch {
      // Ignore corrupt storage and re-seed below
    }
  } else if (inMemoryFallback) {
    return inMemoryFallback;
  }

  const seeded = createInitialState();
  saveState(seeded);
  return seeded;
}

function saveState(state: DevPreviewState): void {
  inMemoryFallback = state;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota exceeded; inMemoryFallback preserves current session
    }
  }
}

function notifyAuthListeners(session: AuthSession | null): void {
  authListeners.forEach((listener) => {
    try {
      listener(session);
    } catch {
      // Ignore listener errors
    }
  });
}

async function photoToDataUrl(photo: Blob | string): Promise<string> {
  if (typeof photo === 'string') {
    return photo;
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : '');
      };
      reader.onerror = () => resolve('data:image/jpeg;base64,');
      reader.readAsDataURL(photo);
    });
  }
  return 'data:image/jpeg;base64,';
}

export const devPreviewStore = {
  getSession(): AuthSession | null {
    return loadState().session;
  },

  onAuthStateChange(listener: (session: AuthSession | null) => void): () => void {
    authListeners.add(listener);
    return () => {
      authListeners.delete(listener);
    };
  },

  signInAs(email: string, displayName?: string): AuthSession {
    const state = loadState();
    const normalized = email.trim().toLowerCase();
    const configuredAdmin = getConfiguredAdminEmail();
    const adminList = new Set([
      ...state.admin_emails.map((e) => e.toLowerCase()),
      ...(configuredAdmin ? [configuredAdmin] : []),
    ]);
    const isAdmin = adminList.has(normalized);
    const matchingEmp = state.employees.find(
      (e) => e.email.toLowerCase() === normalized
    );

    const session: AuthSession = {
      userId: matchingEmp?.auth_user_id || `dev-uid-${normalized}`,
      email: normalized,
      displayName:
        displayName?.trim() ||
        matchingEmp?.full_name ||
        (isAdmin ? 'HSG State HQ Admin' : normalized.split('@')[0]),
      isAdmin,
      mode: 'dev_preview',
    };

    state.session = session;
    saveState(state);
    notifyAuthListeners(session);
    return session;
  },

  signOut(): void {
    const state = loadState();
    state.session = null;
    saveState(state);
    notifyAuthListeners(null);
  },

  getSimulatedGps(): DevSimulatedGpsOverride | null {
    return loadState().simulatedGps;
  },

  setSimulatedGps(override: DevSimulatedGpsOverride | null): void {
    const state = loadState();
    state.simulatedGps = override;
    saveState(state);
  },

  getAppConfig(): AppConfig {
    return loadState().app_config;
  },

  updateAppConfig(
    patch: Partial<
      Pick<
        AppConfig,
        | 'onboarding_mode'
        | 'allow_field_profile_edit'
        | 'default_geofence_radius_m'
        | 'admin_email'
      >
    >
  ): AppConfig {
    const state = loadState();
    const nextAdmin = patch.admin_email
      ? patch.admin_email.trim().toLowerCase()
      : state.app_config.admin_email;

    state.app_config = {
      ...state.app_config,
      ...patch,
      admin_email: nextAdmin,
      updated_at: new Date().toISOString(),
    };

    if (patch.admin_email && !state.admin_emails.includes(nextAdmin)) {
      state.admin_emails = [nextAdmin];
    }

    saveState(state);
    return state.app_config;
  },

  getMyEmployeeProfile(): Employee | null {
    const state = loadState();
    const session = state.session;
    if (!session) return null;

    const normalized = session.email.toLowerCase();
    const emp = state.employees.find(
      (e) => e.auth_user_id === session.userId || e.email.toLowerCase() === normalized
    );
    if (!emp) return null;

    if (!emp.auth_user_id) {
      emp.auth_user_id = session.userId;
      emp.updated_at = new Date().toISOString();
      saveState(state);
    }

    return emp;
  },

  upsertMyEmployeeProfile(input: {
    full_name: string;
    hsg_id: string;
    designation: Designation;
    assigned_school_id: string;
  }): Employee {
    const state = loadState();
    const session = state.session;
    if (!session) {
      throw new Error('Authentication required.');
    }

    const normalized = session.email.toLowerCase();
    const existingIdx = state.employees.findIndex(
      (e) => e.auth_user_id === session.userId || e.email.toLowerCase() === normalized
    );
    const nowIso = new Date().toISOString();

    if (existingIdx >= 0) {
      const existing = state.employees[existingIdx];
      if (existing.profile_locked && !state.app_config.allow_field_profile_edit) {
        throw new Error(
          'Profile is locked. Contact State HQ Admin for profile updates.'
        );
      }
      const updated: Employee = {
        ...existing,
        auth_user_id: existing.auth_user_id || session.userId,
        full_name: input.full_name.trim(),
        hsg_id: input.hsg_id.trim(),
        designation: input.designation,
        assigned_school_id: input.assigned_school_id,
        updated_at: nowIso,
      };
      state.employees[existingIdx] = updated;
      saveState(state);
      return updated;
    }

    if (state.app_config.onboarding_mode === 'pre_registered_only') {
      throw new Error(
        'Pre-registration required. Please contact HSG Telangana State Headquarters.'
      );
    }

    const approvalStatus: ApprovalStatus =
      state.app_config.onboarding_mode === 'approval_required'
        ? 'pending'
        : 'approved';

    const created: Employee = {
      id: makeId('emp'),
      auth_user_id: session.userId,
      email: normalized,
      full_name: input.full_name.trim(),
      hsg_id: input.hsg_id.trim(),
      designation: input.designation,
      assigned_school_id: input.assigned_school_id,
      approval_status: approvalStatus,
      profile_locked: true,
      is_demo_seed: false,
      created_at: nowIso,
      updated_at: nowIso,
    };

    state.employees.push(created);
    saveState(state);
    return created;
  },

  listEmployees(): Employee[] {
    return [...loadState().employees].sort((a, b) =>
      a.full_name.localeCompare(b.full_name)
    );
  },

  preRegisterEmployee(input: {
    email: string;
    full_name: string;
    hsg_id: string;
    designation: Designation;
    assigned_school_id: string | null;
    approval_status?: ApprovalStatus;
  }): Employee {
    const state = loadState();
    const normalized = input.email.trim().toLowerCase();
    if (state.employees.some((e) => e.email.toLowerCase() === normalized)) {
      throw new Error(`Employee with email ${normalized} already exists.`);
    }
    const nowIso = new Date().toISOString();
    const emp: Employee = {
      id: makeId('emp'),
      auth_user_id: null,
      email: normalized,
      full_name: input.full_name.trim(),
      hsg_id: input.hsg_id.trim(),
      designation: input.designation,
      assigned_school_id: input.assigned_school_id,
      approval_status: input.approval_status ?? 'approved',
      profile_locked: true,
      is_demo_seed: false,
      created_at: nowIso,
      updated_at: nowIso,
    };
    state.employees.push(emp);
    saveState(state);
    return emp;
  },

  updateEmployee(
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
  ): Employee {
    const state = loadState();
    const idx = state.employees.findIndex((e) => e.id === id);
    if (idx < 0) {
      throw new Error('Employee not found.');
    }
    const updated: Employee = {
      ...state.employees[idx],
      ...patch,
      updated_at: new Date().toISOString(),
    };
    state.employees[idx] = updated;
    saveState(state);
    return updated;
  },

  deleteDemoSeeds(): void {
    const state = loadState();
    const demoEmpIds = new Set(
      state.employees.filter((e) => e.is_demo_seed).map((e) => e.id)
    );
    state.employees = state.employees.filter((e) => !e.is_demo_seed);
    state.schools = state.schools.filter((s) => !s.is_demo_seed);
    state.attendance_records = state.attendance_records.filter(
      (r) => !r.is_demo && !demoEmpIds.has(r.employee_id)
    );
    state.telemetry_events = state.telemetry_events.filter(
      (t) =>
        !(t.metadata && t.metadata.seeded === true) &&
        !(t.employee_id && demoEmpIds.has(t.employee_id))
    );
    state.cheat_alerts = state.cheat_alerts.filter(
      (a) => !(a.metadata && a.metadata.seeded === true)
    );
    saveState(state);
  },

  listSchools(includeInactive = false): School[] {
    const schools = loadState().schools;
    return includeInactive ? [...schools] : schools.filter((s) => s.is_active);
  },

  createSchool(input: Omit<School, 'id' | 'created_at'>): School {
    const state = loadState();
    const created: School = {
      ...input,
      id: makeId('sch'),
      created_at: new Date().toISOString(),
    };
    state.schools.push(created);
    saveState(state);
    return created;
  },

  updateSchool(
    id: string,
    patch: Partial<Omit<School, 'id' | 'created_at'>>
  ): School {
    const state = loadState();
    const idx = state.schools.findIndex((s) => s.id === id);
    if (idx < 0) {
      throw new Error('School not found.');
    }
    const updated: School = { ...state.schools[idx], ...patch };
    state.schools[idx] = updated;
    saveState(state);
    return updated;
  },

  deleteSchool(id: string): void {
    const state = loadState();
    state.schools = state.schools.filter((s) => s.id !== id);
    saveState(state);
  },

  getTodayAttendance(employeeId: string): AttendanceRecord | null {
    const todayIst = getIstDateString();
    return (
      loadState().attendance_records.find(
        (r) => r.employee_id === employeeId && r.attendance_date === todayIst
      ) ?? null
    );
  },

  async submitAttendanceAction(
    input: SubmitAttendanceInput
  ): Promise<SubmitAttendanceResult> {
    const state = loadState();
    const session = state.session;
    if (!session) {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Authentication required.',
        alertTriggered: false,
      };
    }

    const emp = state.employees.find(
      (e) =>
        e.auth_user_id === session.userId ||
        e.email.toLowerCase() === session.email.toLowerCase()
    );
    if (!emp) {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Employee profile not found.',
        alertTriggered: false,
      };
    }

    if (emp.approval_status !== 'approved') {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Employee account is not approved for attendance.',
        alertTriggered: false,
      };
    }

    if (input.action !== 'checkin' && input.action !== 'checkout') {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Invalid attendance action.',
        alertTriggered: false,
      };
    }

    const school = state.schools.find(
      (s) => s.id === input.schoolId && s.is_active
    );
    if (!school) {
      return {
        success: false,
        record: null,
        distanceMeters: 0,
        geofenceStatus: 'blocked',
        error: 'Selected school is inactive or does not exist.',
        alertTriggered: false,
      };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const todayIst = getIstDateString(new Date(nowMs));
    const distanceMeters = computeHaversineMeters(
      input.lat,
      input.lng,
      school.latitude,
      school.longitude
    );

    const existingIdx = state.attendance_records.findIndex(
      (r) => r.employee_id === emp.id && r.attendance_date === todayIst
    );
    const existing = existingIdx >= 0 ? state.attendance_records[existingIdx] : null;

    if (input.action === 'checkin' && existing && existing.checkin_at) {
      return {
        success: false,
        record: existing,
        distanceMeters,
        geofenceStatus: 'blocked',
        error: 'Check-in has already been recorded for today.',
        alertTriggered: false,
      };
    }

    if (input.action === 'checkout' && (!existing || !existing.checkin_at)) {
      return {
        success: false,
        record: null,
        distanceMeters,
        geofenceStatus: 'blocked',
        error: 'Cannot check out before checking in today.',
        alertTriggered: false,
      };
    }

    if (input.action === 'checkout' && existing && existing.checkout_at) {
      return {
        success: false,
        record: existing,
        distanceMeters,
        geofenceStatus: 'blocked',
        error: 'Check-out has already been recorded for today.',
        alertTriggered: false,
      };
    }

    const appendAlert = (params: {
      alert_type: AlertType;
      severity: AlertSeverity;
      title: string;
      description: string;
      metadata?: Record<string, unknown>;
    }) => {
      state.cheat_alerts.unshift({
        id: makeId('alert'),
        employee_id: emp.id,
        email: emp.email,
        alert_type: params.alert_type,
        severity: params.severity,
        title: params.title,
        description: params.description,
        school_id: school.id,
        distance_meters: distanceMeters,
        metadata: params.metadata ?? {},
        resolved: false,
        resolved_at: null,
        created_at: nowIso,
      });
    };

    const appendTelemetry = (
      event_type: TelemetryEventType,
      metadata: Record<string, unknown> = {}
    ) => {
      state.telemetry_events.unshift({
        id: makeId('tel'),
        employee_id: emp.id,
        email: emp.email,
        session_id: 'dev-preview-session',
        event_type,
        event_date: todayIst,
        server_timestamp: nowIso,
        client_timestamp: input.clientTimestamp ?? nowIso,
        latitude: input.lat,
        longitude: input.lng,
        accuracy: input.accuracy,
        user_agent:
          typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
        platform: 'dev_preview',
        metadata,
      });
    };

    // Check 1: Mock GPS
    if (input.isMockGps) {
      appendAlert({
        alert_type: 'mock_gps_detected',
        severity: 'critical',
        title: 'Mock GPS Detected During Attendance Submit',
        description: `Employee ${emp.full_name} (${emp.hsg_id}) attempted ${input.action} using mock/fake GPS at ${school.name}.`,
        metadata: {
          action: input.action,
          lat: input.lat,
          lng: input.lng,
          accuracy: input.accuracy,
          client_flags: input.antiCheatFlags ?? [],
        },
      });
      appendTelemetry('mock_gps_detected', {
        action: input.action,
        school_id: school.id,
        distance_meters: distanceMeters,
      });
      saveState(state);
      return {
        success: false,
        record: null,
        distanceMeters,
        geofenceStatus: 'blocked',
        error: 'Mock GPS detected and logged.',
        alertTriggered: true,
      };
    }

    // Check 2: Strict geofence lock
    if (
      distanceMeters > school.radius_meters &&
      school.geofence_mode === 'strict'
    ) {
      appendAlert({
        alert_type: 'security_override_attempt',
        severity: 'high',
        title: 'Strict Geofence Bypass Attempt',
        description: `Employee ${emp.full_name} (${emp.hsg_id}) attempted ${input.action} at ${Math.round(distanceMeters)} m from ${school.name} (limit ${school.radius_meters} m).`,
        metadata: {
          action: input.action,
          lat: input.lat,
          lng: input.lng,
          radius_meters: school.radius_meters,
        },
      });
      appendTelemetry('geofence_blocked', {
        action: input.action,
        school_id: school.id,
        distance_meters: distanceMeters,
      });
      saveState(state);
      return {
        success: false,
        record: null,
        distanceMeters,
        geofenceStatus: 'blocked',
        error: `Outside ${school.radius_meters} m strict geofence (${Math.round(distanceMeters)} m away); security override attempt logged.`,
        alertTriggered: true,
      };
    }

    let alertTriggered = false;
    let riskScore = 0;
    const geofenceStatus: GeofenceStatus =
      distanceMeters <= school.radius_meters ? 'inside' : 'outside_exception';

    if (geofenceStatus === 'outside_exception') {
      alertTriggered = true;
      riskScore += 25;
      appendAlert({
        alert_type: 'geofence_outside_exception',
        severity: 'medium',
        title: 'Attendance Recorded Outside Exception Geofence',
        description: `Employee ${emp.full_name} (${emp.hsg_id}) recorded ${input.action} ${Math.round(distanceMeters)} m from ${school.name} (exception_flagged mode).`,
        metadata: { action: input.action, radius_meters: school.radius_meters },
      });
    }

    if (input.accuracy > 150) {
      alertTriggered = true;
      riskScore += 15;
      appendAlert({
        alert_type: 'unusual_accuracy',
        severity: 'low',
        title: 'Coarse GPS Accuracy Reported',
        description: `GPS accuracy ${Math.round(input.accuracy)} m exceeded 150 m threshold during ${input.action}.`,
        metadata: { action: input.action, accuracy: input.accuracy },
      });
    }

    // Check 3: Impossible travel vs previous coordinate
    let prevAnchor: { lat: number; lng: number; timestampMs: number } | null = null;
    if (
      input.action === 'checkout' &&
      existing &&
      existing.checkin_lat !== null &&
      existing.checkin_lng !== null &&
      existing.checkin_at
    ) {
      prevAnchor = {
        lat: existing.checkin_lat,
        lng: existing.checkin_lng,
        timestampMs: Date.parse(existing.checkin_at),
      };
    } else {
      const latestGeoEvent = state.telemetry_events.find(
        (ev) =>
          ev.employee_id === emp.id &&
          ev.latitude !== null &&
          ev.longitude !== null
      );
      if (
        latestGeoEvent &&
        latestGeoEvent.latitude !== null &&
        latestGeoEvent.longitude !== null
      ) {
        prevAnchor = {
          lat: latestGeoEvent.latitude,
          lng: latestGeoEvent.longitude,
          timestampMs: Date.parse(latestGeoEvent.server_timestamp),
        };
      }
    }

    if (prevAnchor && !Number.isNaN(prevAnchor.timestampMs)) {
      const travel = detectImpossibleTravel(prevAnchor, {
        lat: input.lat,
        lng: input.lng,
        timestampMs: nowMs,
      });
      if (travel.isImpossible) {
        alertTriggered = true;
        riskScore += 40;
        appendAlert({
          alert_type: 'impossible_travel',
          severity: 'high',
          title: 'Impossible Travel Velocity Detected',
          description: `Employee ${emp.full_name} moved ${Math.round(travel.distanceMeters)} m at ${Math.round(travel.speedKmh)} km/h prior to ${input.action}.`,
          metadata: {
            action: input.action,
            travel_meters: travel.distanceMeters,
            speed_kmh: Math.round(travel.speedKmh * 100) / 100,
          },
        });
      }
    }

    // Check 4: Short full-day shift (< 30 mins)
    if (
      input.action === 'checkout' &&
      existing &&
      existing.attendance_type === 'full_day' &&
      existing.checkin_at
    ) {
      const elapsedMinutes = (nowMs - Date.parse(existing.checkin_at)) / 60000;
      if (elapsedMinutes < 30) {
        alertTriggered = true;
        riskScore += 20;
        appendAlert({
          alert_type: 'short_shift_anomaly',
          severity: 'medium',
          title: 'Short Full-Day Shift Anomaly (< 30 mins)',
          description: `Employee ${emp.full_name} checked out of a full_day shift after ${elapsedMinutes.toFixed(1)} minutes.`,
          metadata: {
            checkin_at: existing.checkin_at,
            checkout_at: nowIso,
          },
        });
      }
    }

    const photoDataUrl = await photoToDataUrl(input.photoDataUrlOrBlob);

    let savedRecord: AttendanceRecord;
    if (input.action === 'checkin') {
      savedRecord = {
        id: makeId('att'),
        employee_id: emp.id,
        school_id: school.id,
        attendance_date: todayIst,
        attendance_type: input.attendanceType,
        checkin_at: nowIso,
        checkin_lat: input.lat,
        checkin_lng: input.lng,
        checkin_accuracy: input.accuracy,
        checkin_distance_m: distanceMeters,
        checkin_photo_path: photoDataUrl,
        checkin_geofence_status: geofenceStatus,
        checkout_at: null,
        checkout_lat: null,
        checkout_lng: null,
        checkout_accuracy: null,
        checkout_distance_m: null,
        checkout_photo_path: null,
        checkout_geofence_status: null,
        risk_score: riskScore,
        flags: { client_flags: input.antiCheatFlags ?? [] },
        is_demo: false,
      };
      state.attendance_records.unshift(savedRecord);
    } else {
      const prev = existing!;
      savedRecord = {
        ...prev,
        checkout_at: nowIso,
        checkout_lat: input.lat,
        checkout_lng: input.lng,
        checkout_accuracy: input.accuracy,
        checkout_distance_m: distanceMeters,
        checkout_photo_path: photoDataUrl,
        checkout_geofence_status: geofenceStatus,
        risk_score: Math.min(100, (prev.risk_score || 0) + riskScore),
        flags: {
          ...(prev.flags || {}),
          client_flags: input.antiCheatFlags ?? [],
        },
      };
      state.attendance_records[existingIdx] = savedRecord;
    }

    appendTelemetry(
      input.action === 'checkin' ? 'checkin_submit' : 'checkout_submit',
      {
        school_id: school.id,
        distance_meters: distanceMeters,
        geofence_status: geofenceStatus,
        attendance_type: savedRecord.attendance_type,
      }
    );

    saveState(state);

    return {
      success: true,
      record: savedRecord,
      distanceMeters,
      geofenceStatus,
      error: null,
      alertTriggered,
    };
  },

  listAttendanceRecords(filters?: {
    fromDate?: string;
    toDate?: string;
    schoolId?: string;
    employeeId?: string;
  }): AttendanceRecord[] {
    let list = [...loadState().attendance_records];
    if (filters?.fromDate) {
      list = list.filter((r) => r.attendance_date >= filters.fromDate!);
    }
    if (filters?.toDate) {
      list = list.filter((r) => r.attendance_date <= filters.toDate!);
    }
    if (filters?.schoolId) {
      list = list.filter((r) => r.school_id === filters.schoolId);
    }
    if (filters?.employeeId) {
      list = list.filter((r) => r.employee_id === filters.employeeId);
    }
    return list.sort((a, b) =>
      b.attendance_date.localeCompare(a.attendance_date)
    );
  },

  recordTelemetry(event: {
    event_type: TelemetryEventType;
    session_id: string;
    latitude?: number | null;
    longitude?: number | null;
    accuracy?: number | null;
    metadata?: Record<string, unknown>;
  }): void {
    const state = loadState();
    const session = state.session;
    if (!session) return;

    const emp = state.employees.find(
      (e) =>
        e.auth_user_id === session.userId ||
        e.email.toLowerCase() === session.email.toLowerCase()
    );
    const nowIso = new Date().toISOString();
    const todayIst = getIstDateString();

    state.telemetry_events.unshift({
      id: makeId('tel'),
      employee_id: emp?.id ?? null,
      email: session.email,
      session_id: event.session_id,
      event_type: event.event_type,
      event_date: todayIst,
      server_timestamp: nowIso,
      client_timestamp: nowIso,
      latitude: event.latitude ?? null,
      longitude: event.longitude ?? null,
      accuracy: event.accuracy ?? null,
      user_agent:
        typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
      platform: 'dev_preview',
      metadata: event.metadata ?? {},
    });

    // Keep localStorage bounded in long dev sessions
    if (state.telemetry_events.length > 500) {
      state.telemetry_events = state.telemetry_events.slice(0, 500);
    }
    saveState(state);
  },

  listTelemetryEvents(filters?: {
    employeeId?: string;
    eventDate?: string;
    monthPrefix?: string;
  }): TelemetryEvent[] {
    let list = [...loadState().telemetry_events];
    if (filters?.employeeId) {
      list = list.filter((e) => e.employee_id === filters.employeeId);
    }
    if (filters?.eventDate) {
      list = list.filter((e) => e.event_date === filters.eventDate);
    }
    if (filters?.monthPrefix) {
      list = list.filter((e) => e.event_date.startsWith(filters.monthPrefix!));
    }
    return list.sort((a, b) =>
      b.server_timestamp.localeCompare(a.server_timestamp)
    );
  },

  createCheatAlert(
    input: Omit<CheatAlert, 'id' | 'resolved' | 'resolved_at' | 'created_at'>
  ): CheatAlert {
    const state = loadState();
    const alert: CheatAlert = {
      ...input,
      id: makeId('alert'),
      resolved: false,
      resolved_at: null,
      created_at: new Date().toISOString(),
    };
    state.cheat_alerts.unshift(alert);
    saveState(state);
    return alert;
  },

  listCheatAlerts(filters?: {
    employeeId?: string;
    unresolvedOnly?: boolean;
  }): CheatAlert[] {
    let list = [...loadState().cheat_alerts];
    if (filters?.employeeId) {
      list = list.filter((a) => a.employee_id === filters.employeeId);
    }
    if (filters?.unresolvedOnly) {
      list = list.filter((a) => !a.resolved);
    }
    return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  resolveCheatAlert(id: string): CheatAlert {
    const state = loadState();
    const idx = state.cheat_alerts.findIndex((a) => a.id === id);
    if (idx < 0) {
      throw new Error('Alert not found.');
    }
    const updated: CheatAlert = {
      ...state.cheat_alerts[idx],
      resolved: true,
      resolved_at: new Date().toISOString(),
    };
    state.cheat_alerts[idx] = updated;
    saveState(state);
    return updated;
  },

  listHolidays(): Holiday[] {
    return [...loadState().holidays].sort((a, b) =>
      a.holiday_date.localeCompare(b.holiday_date)
    );
  },

  addHoliday(input: { holiday_date: string; name: string }): Holiday {
    const state = loadState();
    const existing = state.holidays.find(
      (h) => h.holiday_date === input.holiday_date
    );
    if (existing) {
      throw new Error(`Holiday already exists for ${input.holiday_date}.`);
    }
    const created: Holiday = {
      id: makeId('hol'),
      holiday_date: input.holiday_date,
      name: input.name.trim(),
      created_at: new Date().toISOString(),
    };
    state.holidays.push(created);
    saveState(state);
    return created;
  },

  removeHoliday(id: string): void {
    const state = loadState();
    state.holidays = state.holidays.filter((h) => h.id !== id);
    saveState(state);
  },
};

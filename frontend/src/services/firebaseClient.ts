import { Capacitor } from '@capacitor/core';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import type {
  FirebasePerformance,
  PerformanceTrace,
} from 'firebase/performance';
import { dataClient } from './dataClient';

export interface FirebaseWebEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
  vapidKey: string;
}

export interface PushRegistrationOutcome {
  status:
    | 'registered'
    | 'permission_required'
    | 'denied'
    | 'unconfigured'
    | 'unsupported'
    | 'error';
  platform: 'android' | 'web';
  reason?: string;
}

export type DevicePushStatus =
  | 'enabled'
  | 'denied'
  | 'prompt'
  | 'unconfigured'
  | 'unsupported';

const PUSH_ENABLED_STORAGE_KEY = 'hsg_fcm_push_enabled_v1';

function readStoredPushEnabledFlag(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage?.getItem(PUSH_ENABLED_STORAGE_KEY) === 'true'
    );
  } catch {
    return false;
  }
}

function writeStoredPushEnabledFlag(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (enabled) {
      window.localStorage.setItem(PUSH_ENABLED_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(PUSH_ENABLED_STORAGE_KEY);
    }
  } catch {
    // Non-fatal in private browsing / jsdom
  }
}

export async function getDevicePushStatus(): Promise<DevicePushStatus> {
  if (typeof window === 'undefined') {
    return 'unsupported';
  }

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'granted') {
        writeStoredPushEnabledFlag(true);
        return 'enabled';
      }
      if (perm.receive === 'denied') {
        writeStoredPushEnabledFlag(false);
        return 'denied';
      }
      if (lastNativeFcmToken) {
        return 'enabled';
      }
      return 'prompt';
    } catch {
      return readStoredPushEnabledFlag() ? 'enabled' : 'prompt';
    }
  }

  const cfg = getFirebaseWebEnvConfig();
  if (!isFirebaseWebPushConfigured(cfg)) {
    return 'unconfigured';
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    writeStoredPushEnabledFlag(true);
    return 'enabled';
  }
  if (Notification.permission === 'denied') {
    writeStoredPushEnabledFlag(false);
    return 'denied';
  }
  return 'prompt';
}

let cachedApp: FirebaseApp | null = null;
let analyticsInitialized = false;
let performanceInitialized = false;
let cachedPerformance: FirebasePerformance | null = null;
let cachedTraceFactory:
  | ((perf: FirebasePerformance, name: string) => PerformanceTrace)
  | null = null;
let androidListenersBound = false;
let webMessageListenerBound = false;
let lastNativeFcmToken: string | null = null;
let foregroundHandler: ((title: string, body: string) => void) | null = null;

export function getFirebaseWebEnvConfig(): FirebaseWebEnvConfig {
  const env = import.meta.env ?? {};
  return {
    apiKey: String(env.VITE_FIREBASE_API_KEY ?? '').trim(),
    authDomain: String(env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
    projectId: String(env.VITE_FIREBASE_PROJECT_ID ?? '').trim(),
    storageBucket: String(env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
    messagingSenderId: String(env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
    appId: String(env.VITE_FIREBASE_APP_ID ?? '').trim(),
    measurementId: String(env.VITE_FIREBASE_MEASUREMENT_ID ?? '').trim(),
    vapidKey: String(env.VITE_FIREBASE_VAPID_KEY ?? '').trim(),
  };
}

export function isFirebaseWebConfigured(
  cfg: FirebaseWebEnvConfig = getFirebaseWebEnvConfig()
): boolean {
  return Boolean(cfg.apiKey && cfg.projectId && cfg.appId);
}

export function isFirebaseWebPushConfigured(
  cfg: FirebaseWebEnvConfig = getFirebaseWebEnvConfig()
): boolean {
  return Boolean(
    isFirebaseWebConfigured(cfg) && cfg.messagingSenderId && cfg.vapidKey
  );
}

export async function initFirebaseWebApp(): Promise<FirebaseApp | null> {
  if (typeof window === 'undefined') return null;

  const cfg = getFirebaseWebEnvConfig();
  if (!isFirebaseWebConfigured(cfg)) {
    return null;
  }

  try {
    if (!cachedApp) {
      cachedApp =
        getApps().length > 0
          ? getApp()
          : initializeApp({
              apiKey: cfg.apiKey,
              authDomain: cfg.authDomain || `${cfg.projectId}.firebaseapp.com`,
              projectId: cfg.projectId,
              storageBucket:
                cfg.storageBucket || `${cfg.projectId}.firebasestorage.app`,
              messagingSenderId: cfg.messagingSenderId,
              appId: cfg.appId,
              ...(cfg.measurementId ? { measurementId: cfg.measurementId } : {}),
            });
    }

    if (!analyticsInitialized && !Capacitor.isNativePlatform()) {
      analyticsInitialized = true;
      try {
        const analyticsMod = await import('firebase/analytics');
        if (await analyticsMod.isSupported()) {
          analyticsMod.getAnalytics(cachedApp);
        }
      } catch {
        // Ignore analytics restriction in private windows or strict CSP
      }
    }

    if (!performanceInitialized && typeof PerformanceObserver !== 'undefined') {
      performanceInitialized = true;
      try {
        const perfMod = await import('firebase/performance');
        cachedPerformance = perfMod.getPerformance(cachedApp);
        cachedTraceFactory = perfMod.trace;
      } catch {
        // Ignore Performance Monitoring failures in restricted WebViews or jsdom
      }
    }

    return cachedApp;
  } catch {
    return null;
  }
}

export function isFirebasePerformanceActive(): boolean {
  return Boolean(cachedPerformance);
}

export function startFirebasePerfTrace(traceName: string): {
  stop: () => void;
} {
  if (!cachedPerformance || !cachedTraceFactory) {
    return { stop: () => {} };
  }
  try {
    const perfTrace = cachedTraceFactory(cachedPerformance, traceName);
    perfTrace.start();
    return {
      stop: () => {
        try {
          perfTrace.stop();
        } catch {
          // Non-fatal
        }
      },
    };
  } catch {
    return { stop: () => {} };
  }
}

export async function requestStartupPushPermissions(): Promise<PushRegistrationOutcome> {
  if (typeof window === 'undefined') {
    return { status: 'unsupported', platform: 'web' };
  }

  void initFirebaseWebApp();

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    return registerDevicePushNotifications({
      requestPermission: true,
      upsertToken: false,
    });
  }

  if (!('Notification' in window)) {
    return { status: 'unsupported', platform: 'web' };
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default' && typeof Notification.requestPermission === 'function') {
      permission = await Notification.requestPermission();
    }
    if (permission === 'granted') {
      if (isFirebaseWebPushConfigured()) {
        return registerDevicePushNotifications({
          requestPermission: true,
          upsertToken: false,
        });
      }
      writeStoredPushEnabledFlag(true);
    return { status: 'registered', platform: 'web' };
    }
    if (permission === 'denied') {
      return {
        status: 'denied',
        platform: 'web',
        reason: 'Browser notification permission was blocked.',
      };
    }
    return {
      status: 'permission_required',
      platform: 'web',
      reason: 'Browser requires user interaction to show the notification prompt.',
    };
  } catch {
    return { status: 'permission_required', platform: 'web' };
  }
}

export async function registerDevicePushNotifications(options?: {
  requestPermission?: boolean;
  upsertToken?: boolean;
  onForegroundMessage?: (title: string, body: string) => void;
}): Promise<PushRegistrationOutcome> {
  if (options?.onForegroundMessage) {
    foregroundHandler = options.onForegroundMessage;
  }

  if (typeof window === 'undefined') {
    return { status: 'unsupported', platform: 'web' };
  }

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      let perm = await PushNotifications.checkPermissions();
      if (
        perm.receive === 'prompt' ||
        perm.receive === 'prompt-with-rationale'
      ) {
        if (options?.requestPermission === false) {
          return {
            status: 'permission_required',
            platform: 'android',
            reason: 'Tap Enable Push Alerts to grant Android notification permission.',
          };
        }
        perm = await PushNotifications.requestPermissions();
      }
      if (perm.receive !== 'granted') {
        return {
          status: 'denied',
          platform: 'android',
          reason: 'Android notification permission denied.',
        };
      }

      if (!androidListenersBound) {
        androidListenersBound = true;
        await PushNotifications.addListener('registration', (token) => {
          if (token?.value) {
            lastNativeFcmToken = token.value;
            if (options?.upsertToken !== false) {
              void dataClient.upsertMyPushToken('android', token.value).catch(() => undefined);
            }
          }
        });
        await PushNotifications.addListener('registrationError', () => {
          // Non-fatal: Android local alarms remain active via ReminderAlarmPlugin
        });
        await PushNotifications.addListener(
          'pushNotificationReceived',
          (notification) => {
            const title = notification.title || 'HSG Telangana Portal';
            const body = notification.body || '';
            foregroundHandler?.(title, body);
          }
        );
      }

      if (lastNativeFcmToken && options?.upsertToken !== false) {
        await dataClient.upsertMyPushToken('android', lastNativeFcmToken).catch(() => undefined);
      }
      await PushNotifications.register();
      writeStoredPushEnabledFlag(true);
      return { status: 'registered', platform: 'android' };
    } catch (err) {
      return {
        status: 'error',
        platform: 'android',
        reason:
          err instanceof Error
            ? err.message
            : 'Android FCM registration unavailable.',
      };
    }
  }

  // Web / PWA path
  const cfg = getFirebaseWebEnvConfig();
  if (!isFirebaseWebPushConfigured(cfg)) {
    return {
      status: 'unconfigured',
      platform: 'web',
      reason:
        'Firebase Web Push env vars (VITE_FIREBASE_* & VITE_FIREBASE_VAPID_KEY) are not configured in this build.',
    };
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return { status: 'unsupported', platform: 'web' };
  }

  try {
    const messagingMod = await import('firebase/messaging');
    if (!(await messagingMod.isSupported())) {
      return { status: 'unsupported', platform: 'web' };
    }

    let permission = Notification.permission;
    if (permission === 'default') {
      if (!options?.requestPermission) {
        return {
          status: 'permission_required',
          platform: 'web',
          reason: 'Click Enable Push Alerts to receive browser notifications.',
        };
      }
      permission = await Notification.requestPermission();
    }

    if (permission !== 'granted') {
      return {
        status: 'denied',
        platform: 'web',
        reason: 'Browser notification permission was blocked.',
      };
    }

    const app = await initFirebaseWebApp();
    if (!app) {
      return {
        status: 'error',
        platform: 'web',
        reason: 'Failed to initialize Firebase Web App.',
      };
    }

    const registration = await navigator.serviceWorker.register(
      '/firebase-messaging-sw.js',
      { scope: '/firebase-cloud-messaging-push-scope/' }
    );

    const messaging = messagingMod.getMessaging(app);
    const token = await messagingMod.getToken(messaging, {
      vapidKey: cfg.vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return {
        status: 'error',
        platform: 'web',
        reason: 'Browser returned an empty FCM registration token.',
      };
    }

    if (options?.upsertToken !== false) {
      await dataClient.upsertMyPushToken('web', token);
    }

    if (!webMessageListenerBound) {
      webMessageListenerBound = true;
      messagingMod.onMessage(messaging, (payload) => {
        const title = payload.notification?.title || 'HSG Telangana Portal';
        const body = payload.notification?.body || '';
        foregroundHandler?.(title, body);
      });
    }

    writeStoredPushEnabledFlag(true);
    return { status: 'registered', platform: 'web' };
  } catch (err) {
    return {
      status: 'error',
      platform: 'web',
      reason:
        err instanceof Error
          ? err.message
          : 'Web Push registration failed.',
    };
  }
}

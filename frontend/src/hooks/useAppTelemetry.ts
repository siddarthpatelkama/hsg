import { useCallback, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { detectRapidToggleBurst } from '../services/antiCheatService';
import { dataClient } from '../services/dataClient';
import type {
  AuthSession,
  TelemetryEvent,
  TelemetryEventType,
} from '../types/domain';

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess-${crypto.randomUUID()}`;
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

const TOGGLE_EVENTS = new Set<TelemetryEventType>([
  'app_open',
  'app_close',
  'app_background',
  'app_resume',
  'camera_open',
  'camera_cancel',
]);

export interface UseAppTelemetryResult {
  sessionId: string;
  trackEvent: (
    eventType: TelemetryEventType,
    metadata?: Record<string, unknown>,
    coords?: { lat?: number | null; lng?: number | null; accuracy?: number | null }
  ) => Promise<void>;
}

export function useAppTelemetry(
  session: AuthSession | null
): UseAppTelemetryResult {
  const sessionIdRef = useRef<string>(createSessionId());
  const activeUserKeyRef = useRef<string | null>(null);
  const recentToggleEventsRef = useRef<
    Array<
      Pick<
        TelemetryEvent,
        'event_type' | 'server_timestamp' | 'client_timestamp'
      >
    >
  >([]);
  const burstAlertedRef = useRef<boolean>(false);
  const closeLoggedRef = useRef<boolean>(false);

  const sessionKey = session ? `${session.mode}:${session.userId}` : null;
  if (sessionKey !== activeUserKeyRef.current) {
    activeUserKeyRef.current = sessionKey;
    sessionIdRef.current = createSessionId();
    recentToggleEventsRef.current = [];
    burstAlertedRef.current = false;
    closeLoggedRef.current = false;
  }

  const trackEvent = useCallback(
    async (
      eventType: TelemetryEventType,
      metadata?: Record<string, unknown>,
      coords?: {
        lat?: number | null;
        lng?: number | null;
        accuracy?: number | null;
      }
    ) => {
      if (!session) return;

      const nowIso = new Date().toISOString();

      if (TOGGLE_EVENTS.has(eventType)) {
        recentToggleEventsRef.current.push({
          event_type: eventType,
          server_timestamp: nowIso,
          client_timestamp: nowIso,
        });
        if (recentToggleEventsRef.current.length > 60) {
          recentToggleEventsRef.current =
            recentToggleEventsRef.current.slice(-60);
        }

        const burst = detectRapidToggleBurst(recentToggleEventsRef.current);
        if (burst.isBurst && !burstAlertedRef.current) {
          burstAlertedRef.current = true;
          void dataClient
            .createCheatAlert({
              employee_id: null,
              email: session.email,
              alert_type: 'rapid_toggle_anomaly',
              severity: 'high',
              title: 'Rapid App / Camera Toggle Anomaly',
              description: `Detected ${burst.count} rapid app/camera toggle events within 3 minutes for ${session.email}.`,
              school_id: null,
              distance_meters: null,
              metadata: {
                session_id: sessionIdRef.current,
                toggle_count: burst.count,
                trigger_event: eventType,
              },
            })
            .catch(() => {
              // Non-blocking alert recording
            });
        } else if (!burst.isBurst) {
          burstAlertedRef.current = false;
        }
      }

      try {
        await dataClient.recordTelemetry({
          event_type: eventType,
          session_id: sessionIdRef.current,
          latitude: coords?.lat ?? null,
          longitude: coords?.lng ?? null,
          accuracy: coords?.accuracy ?? null,
          metadata: {
            ...(metadata ?? {}),
            platform: Capacitor.isNativePlatform() ? 'android' : 'web',
          },
        });
      } catch {
        // Telemetry must never block primary user workflow
      }
    },
    [session]
  );

  useEffect(() => {
    if (!session) return;

    closeLoggedRef.current = false;
    void trackEvent('app_open', {
      route:
        typeof window !== 'undefined' ? window.location.pathname : '/',
    });

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        void trackEvent('app_background');
      } else if (document.visibilityState === 'visible') {
        void trackEvent('app_resume');
      }
    };

    const handleClose = () => {
      if (closeLoggedRef.current) return;
      closeLoggedRef.current = true;
      void trackEvent('app_close');
    };

    const isNative = Capacitor.isNativePlatform();
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    let activeListenerRemoved = false;

    if (isNative) {
      void App.addListener('appStateChange', ({ isActive }) => {
        void trackEvent(isActive ? 'app_resume' : 'app_background');
      })
        .then((handle) => {
          if (activeListenerRemoved) {
            void handle.remove().catch(() => {});
          } else {
            appStateHandle = handle;
          }
        })
        .catch(() => {});
    } else if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handleClose);
      window.addEventListener('beforeunload', handleClose);
    }

    return () => {
      activeListenerRemoved = true;
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
      }
      if (!isNative && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handleClose);
        window.removeEventListener('beforeunload', handleClose);
      }
    };
  }, [session, trackEvent]);

  return {
    sessionId: sessionIdRef.current,
    trackEvent,
  };
}

import { useCallback, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { dataClient } from '../services/dataClient';
import type {
  AuthSession,
  TelemetryEventType,
} from '../types/domain';

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess-${crypto.randomUUID()}`;
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface UseAppTelemetryResult {
  sessionId: string;
  trackEvent: (
    eventType: TelemetryEventType,
    metadata?: Record<string, unknown>,
    coords?: { lat?: number | null; lng?: number | null; accuracy?: number | null }
  ) => Promise<void>;
}

function isHealthCheckRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\/health(\.json|\/|$)/i.test(window.location.pathname || '/');
}

function approxDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = (lat2 - lat1) * 111_139;
  const dLng = (lng2 - lng1) * 111_139 * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

export function useAppTelemetry(
  session: AuthSession | null
): UseAppTelemetryResult {
  const sessionIdRef = useRef<string>(createSessionId());
  const activeUserKeyRef = useRef<string | null>(null);
  const closeLoggedRef = useRef<boolean>(false);
  const lastEventSentAtRef = useRef<Map<string, number>>(new Map());
  const lastGpsSnapshotRef = useRef<{
    lat: number | null;
    lng: number | null;
    status: string;
  } | null>(null);

  const sessionKey = session ? `${session.mode}:${session.userId}` : null;
  if (sessionKey !== activeUserKeyRef.current) {
    activeUserKeyRef.current = sessionKey;
    sessionIdRef.current = createSessionId();
    closeLoggedRef.current = false;
    lastEventSentAtRef.current.clear();
    lastGpsSnapshotRef.current = null;
  }

  const sessionRef = useRef<AuthSession | null>(session);
  sessionRef.current = session;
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
      if (!sessionRef.current || isHealthCheckRoute()) return;

      const nowMs = Date.now();
      const prevAt = lastEventSentAtRef.current.get(eventType) ?? 0;

      // Coalesce rapid repeated lifecycle toggles (within 3s) cleanly
      if (
        (eventType === 'app_background' || eventType === 'app_resume') &&
        nowMs - prevAt < 3000
      ) {
        return;
      }

      // Coalesce noisy identical GPS pings within 8s unless status or location shifted materially (> 20m)
      if (eventType === 'gps_acquire') {
        const nextStatus = String(metadata?.status ?? 'ok');
        const nextLat = coords?.lat ?? null;
        const nextLng = coords?.lng ?? null;
        const prevGps = lastGpsSnapshotRef.current;

        if (nowMs - prevAt < 8000 && prevGps && prevGps.status === nextStatus) {
          const movedEnough =
            nextLat !== null &&
            nextLng !== null &&
            prevGps.lat !== null &&
            prevGps.lng !== null &&
            approxDistanceMeters(prevGps.lat, prevGps.lng, nextLat, nextLng) > 20;
          if (!movedEnough) {
            return;
          }
        }
        lastGpsSnapshotRef.current = {
          lat: nextLat,
          lng: nextLng,
          status: nextStatus,
        };
      }

      lastEventSentAtRef.current.set(eventType, nowMs);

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
    [sessionKey]
  );

  const trackEventRef = useRef(trackEvent);
  trackEventRef.current = trackEvent;

  useEffect(() => {
    if (!sessionKey || isHealthCheckRoute()) return;

    closeLoggedRef.current = false;
    void trackEventRef.current('app_open', {
      route:
        typeof window !== 'undefined' ? window.location.pathname : '/',
    });

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        void trackEventRef.current('app_background');
      } else if (document.visibilityState === 'visible') {
        void trackEventRef.current('app_resume');
      }
    };

    const handleClose = () => {
      if (closeLoggedRef.current) return;
      closeLoggedRef.current = true;
      dataClient.recordTelemetryOnUnload({
        event_type: 'app_close',
        session_id: sessionIdRef.current,
        metadata: {
          platform: Capacitor.isNativePlatform() ? 'android' : 'web',
          transport: 'keepalive_unload',
        },
      });
    };

    const isNative = Capacitor.isNativePlatform();
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    let activeListenerRemoved = false;

    if (isNative) {
      void App.addListener('appStateChange', ({ isActive }) => {
        void trackEventRef.current(isActive ? 'app_resume' : 'app_background');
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
  }, [sessionKey]);

  return {
    sessionId: sessionIdRef.current,
    trackEvent,
  };
}

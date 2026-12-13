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

export function useAppTelemetry(
  session: AuthSession | null
): UseAppTelemetryResult {
  const sessionIdRef = useRef<string>(createSessionId());
  const activeUserKeyRef = useRef<string | null>(null);
  const closeLoggedRef = useRef<boolean>(false);

  const sessionKey = session ? `${session.mode}:${session.userId}` : null;
  if (sessionKey !== activeUserKeyRef.current) {
    activeUserKeyRef.current = sessionKey;
    sessionIdRef.current = createSessionId();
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

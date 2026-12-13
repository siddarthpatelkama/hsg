import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { dataClient } from '../services/dataClient';
import type { AppConfig, AuthSession, Employee } from '../types/domain';

export interface UseAuthResult {
  session: AuthSession | null;
  employee: Employee | null;
  appConfig: AppConfig | null;
  loading: boolean;
  runtimeMode: 'supabase' | 'misconfigured';
  error: string | null;
  refreshProfile: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const parts = [rec.code, rec.message, rec.details, rec.hint]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (parts.length > 0) return parts.join(' — ');
  }
  return fallback;
}

export function useAuth(): UseAuthResult {
  const runtimeMode = dataClient.getRuntimeMode();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [appConfig, setAppConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const authSeqRef = useRef<number>(0);

  const loadSessionContext = useCallback(
    async (activeSession: AuthSession | null, seqId?: number) => {
      if (!activeSession) {
        setEmployee(null);
        setAppConfig(null);
        return;
      }

      const config = await dataClient.getAppConfig();
      if (seqId !== undefined && seqId !== authSeqRef.current) return;
      setAppConfig(config);

      if (activeSession.isAdmin) {
        setEmployee(null);
      } else {
        const profile = await dataClient.getMyEmployeeProfile();
        if (seqId !== undefined && seqId !== authSeqRef.current) return;
        setEmployee(profile);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (runtimeMode === 'misconfigured') {
        setLoading(false);
        return;
      }

      const seq = ++authSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const initialSession = await dataClient.getSession();
        if (cancelled || seq !== authSeqRef.current) return;
        setSession(initialSession);
        await loadSessionContext(initialSession, seq);
      } catch (err) {
        if (!cancelled && seq === authSeqRef.current) {
          setError(getErrorMessage(err, 'Failed to restore session.'));
        }
      } finally {
        if (!cancelled && seq === authSeqRef.current) {
          setLoading(false);
        }
      }
    };

    void init();

    const unsubscribe = dataClient.onAuthStateChange((nextSession) => {
      if (cancelled) return;
      const seq = ++authSeqRef.current;
      setSession(nextSession);
      setError(null);
      setLoading(true);
      void loadSessionContext(nextSession, seq)
        .catch((err) => {
          if (!cancelled && seq === authSeqRef.current) {
            setError(getErrorMessage(err, 'Failed to load account profile.'));
          }
        })
        .finally(() => {
          if (!cancelled && seq === authSeqRef.current) {
            setLoading(false);
          }
        });
    });

    let appUrlListenerHandle: { remove: () => Promise<void> } | null = null;
    if (runtimeMode === 'supabase' && Capacitor.isNativePlatform()) {
      const handleNativeOAuthUrl = async (incomingUrl: string) => {
        if (cancelled) return;
        const seq = ++authSeqRef.current;
        try {
          setLoading(true);
          setError(null);
          const handled = await dataClient.handleOAuthCallbackUrl(incomingUrl);
          if (!handled || cancelled || seq !== authSeqRef.current) return;
          const nextSession = await dataClient.getSession();
          if (cancelled || seq !== authSeqRef.current) return;
          setSession(nextSession);
          await loadSessionContext(nextSession, seq);
        } catch (err) {
          if (!cancelled && seq === authSeqRef.current) {
            setError(getErrorMessage(err, 'Google Sign-In callback failed.'));
          }
        } finally {
          if (!cancelled && seq === authSeqRef.current) {
            setLoading(false);
          }
        }
      };

      void App.getLaunchUrl()
        .then((launch) => {
          if (launch?.url) {
            return handleNativeOAuthUrl(launch.url);
          }
          return undefined;
        })
        .catch(() => {});

      void App.addListener('appUrlOpen', ({ url }) => {
        if (url) {
          void handleNativeOAuthUrl(url);
        }
      })
        .then((handle) => {
          if (cancelled) {
            void handle.remove().catch(() => {});
          } else {
            appUrlListenerHandle = handle;
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      unsubscribe();
      if (appUrlListenerHandle) {
        void appUrlListenerHandle.remove().catch(() => {});
      }
    };
  }, [loadSessionContext, runtimeMode]);

  const refreshProfile = useCallback(async () => {
    const seq = ++authSeqRef.current;
    setError(null);
    setLoading(true);
    try {
      const currentSession = await dataClient.getSession();
      if (seq !== authSeqRef.current) return;
      setSession(currentSession);
      await loadSessionContext(currentSession, seq);
    } catch (err) {
      if (seq === authSeqRef.current) {
        setError(getErrorMessage(err, 'Failed to refresh profile.'));
      }
    } finally {
      if (seq === authSeqRef.current) {
        setLoading(false);
      }
    }
  }, [loadSessionContext]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    try {
      await dataClient.signInWithGoogle();
    } catch (err) {
      const msg = getErrorMessage(err, 'Google Sign-In failed.');
      setError(msg);
      throw err instanceof Error ? err : new Error(msg);
    }
  }, []);

  const signOut = useCallback(async () => {
    authSeqRef.current += 1;
    setError(null);
    try {
      await dataClient.signOut();
      setSession(null);
      setEmployee(null);
      setAppConfig(null);
    } catch (err) {
      setError(getErrorMessage(err, 'Sign out failed.'));
    }
  }, []);

  return {
    session,
    employee,
    appConfig,
    loading,
    runtimeMode,
    error,
    refreshProfile,
    signInWithGoogle,
    signOut,
  };
}

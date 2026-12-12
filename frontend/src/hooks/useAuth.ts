import { useCallback, useEffect, useState } from 'react';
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

  const loadSessionContext = useCallback(
    async (activeSession: AuthSession | null) => {
      if (!activeSession) {
        setEmployee(null);
        setAppConfig(null);
        return;
      }

      const config = await dataClient.getAppConfig();
      setAppConfig(config);

      if (activeSession.isAdmin) {
        setEmployee(null);
      } else {
        const profile = await dataClient.getMyEmployeeProfile();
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

      setLoading(true);
      setError(null);
      try {
        const initialSession = await dataClient.getSession();
        if (cancelled) return;
        setSession(initialSession);
        await loadSessionContext(initialSession);
      } catch (err) {
        if (!cancelled) {
          setError(getErrorMessage(err, 'Failed to restore session.'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void init();

    const unsubscribe = dataClient.onAuthStateChange((nextSession) => {
      if (cancelled) return;
      setSession(nextSession);
      setError(null);
      setLoading(true);
      void loadSessionContext(nextSession)
        .catch((err) => {
          if (!cancelled) {
            setError(getErrorMessage(err, 'Failed to load account profile.'));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [loadSessionContext, runtimeMode]);

  const refreshProfile = useCallback(async () => {
    setError(null);
    try {
      const currentSession = await dataClient.getSession();
      setSession(currentSession);
      await loadSessionContext(currentSession);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to refresh profile.'));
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

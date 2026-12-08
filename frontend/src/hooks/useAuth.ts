import { useCallback, useEffect, useState } from 'react';
import { dataClient } from '../services/dataClient';
import type { AppConfig, AuthSession, Employee } from '../types/domain';

export interface UseAuthResult {
  session: AuthSession | null;
  employee: Employee | null;
  appConfig: AppConfig | null;
  loading: boolean;
  runtimeMode: 'supabase' | 'dev_preview' | 'misconfigured';
  error: string | null;
  refreshProfile: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  devSignInAs: (email: string, displayName?: string) => Promise<void>;
  signOut: () => Promise<void>;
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
          setError(
            err instanceof Error ? err.message : 'Failed to restore session.'
          );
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
            setError(
              err instanceof Error
                ? err.message
                : 'Failed to load account profile.'
            );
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
      setError(
        err instanceof Error ? err.message : 'Failed to refresh profile.'
      );
    }
  }, [loadSessionContext]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    try {
      await dataClient.signInWithGoogle();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google Sign-In failed.'
      );
      throw err;
    }
  }, []);

  const devSignInAs = useCallback(
    async (email: string, displayName?: string) => {
      setError(null);
      setLoading(true);
      try {
        const nextSession = await dataClient.devSignInAs(email, displayName);
        setSession(nextSession);
        await loadSessionContext(nextSession);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Dev Preview sign-in failed.'
        );
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [loadSessionContext]
  );

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await dataClient.signOut();
      setSession(null);
      setEmployee(null);
      setAppConfig(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign out failed.');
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
    devSignInAs,
    signOut,
  };
}

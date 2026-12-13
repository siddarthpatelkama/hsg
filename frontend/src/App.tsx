import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from './hooks/useAuth';
import { LegalPage } from './pages/LegalPages';
import { LoginPage } from './pages/LoginPage';
import { AdminPortal } from './pages/admin/AdminPortal';
import { EmployeePortal } from './pages/employee/EmployeePortal';
import { AppUpdateBanner } from './components/common/AppUpdateBanner';
import { getEnvDiagnostics } from './services/supabaseClient';

function resolveLegalRoute(pathname: string): 'privacy' | 'terms' | null {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '');
  if (normalized === '/privacy') return 'privacy';
  if (normalized === '/terms') return 'terms';
  return null;
}

export const App: React.FC = () => {
  const [legalDoc, setLegalDoc] = useState<'privacy' | 'terms' | null>(() =>
    typeof window !== 'undefined'
      ? resolveLegalRoute(window.location.pathname)
      : null
  );

  useEffect(() => {
    const handlePopState = () => {
      setLegalDoc(resolveLegalRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateLegal = (target: 'privacy' | 'terms' | null) => {
    if (typeof window !== 'undefined' && window.history?.pushState) {
      window.history.pushState({}, '', target ? `/${target}` : '/');
    }
    setLegalDoc(target);
  };

  const {
    session,
    employee,
    appConfig,
    loading,
    runtimeMode,
    error,
    refreshProfile,
    signInWithGoogle,
    signOut,
  } = useAuth();

  if (legalDoc) {
    return (
      <LegalPage
        doc={legalDoc}
        onNavigateHome={() => navigateLegal(null)}
        onSwitchDoc={(doc) => navigateLegal(doc)}
      />
    );
  }

  if (runtimeMode === 'misconfigured') {
    const diag = getEnvDiagnostics();
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4 sm:p-6">
        <div
          data-testid="configuration-required-screen"
          className="w-full max-w-lg rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-7"
        >
          <div className="flex items-center gap-3.5 border-b border-[#E2E8F0] pb-4">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="HSG Telangana Crest"
              className="h-12 w-12 rounded-lg object-contain"
            />
            <div>
              <h1 className="text-base font-bold text-[#0B2545]">
                HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
              </h1>
              <p className="text-xs font-medium text-slate-500">
                State Headquarters Staff Attendance Portal
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="space-y-1.5 text-sm text-amber-950">
              <h2 className="font-bold">Supabase Connection Required</h2>
              <p className="text-xs leading-relaxed text-amber-900">
                Supabase environment variables were not baked into this frontend
                build. On <strong>Voroa</strong>, add these variables in your
                Service settings with <strong>Build-time</strong> checked, then
                trigger a fresh <strong>Redeploy</strong> (or set them in{' '}
                <code>frontend/.env.local</code> locally).
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-slate-700">
            <p className="font-semibold text-[#0B2545]">
              Build-Time Environment Variable Status:
            </p>
            <ul className="space-y-1.5 font-mono text-[11px] text-slate-800">
              <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span>VITE_SUPABASE_URL</span>
                <span
                  className={
                    `max-w-full break-all text-right ${
                      diag.hasSupabaseUrl
                        ? 'font-semibold text-[#15803D]'
                        : 'font-semibold text-red-700'
                    }`
                  }
                >
                  {diag.hasSupabaseUrl ? 'Configured' : 'Missing in build'}
                </span>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span>VITE_SUPABASE_ANON_KEY</span>
                <span
                  className={
                    `max-w-full break-all text-right ${
                      diag.hasSupabaseAnonKey
                        ? 'font-semibold text-[#15803D]'
                        : 'font-semibold text-red-700'
                    }`
                  }
                >
                  {diag.hasSupabaseAnonKey ? 'Configured' : 'Missing in build'}
                </span>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span>VITE_ADMIN_EMAIL</span>
                <span
                  className={
                    `max-w-full break-all text-right ${
                      diag.hasAdminEmail
                        ? 'font-semibold text-[#15803D]'
                        : 'font-semibold text-amber-700'
                    }`
                  }
                >
                  {diag.hasAdminEmail ? 'Configured' : 'Not set (optional if SQL set)'}
                </span>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span>VITE_GOOGLE_MAPS_API_KEY</span>
                <span className="max-w-full break-all text-right text-slate-500">
                  {diag.hasGoogleMapsKey
                    ? 'Configured'
                    : 'Not set (OpenStreetMap active)'}
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  if (loading && !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4 sm:p-6">
        <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-5 py-6 text-center shadow-sm sm:px-8">
          <img
            src="/logos/hsg-telangana-logo.png"
            alt="HSG Telangana Crest"
            className="h-14 w-14 object-contain"
          />
          <p className="text-sm font-semibold text-[#0B2545]">
            HSG Telangana Attendance Portal
          </p>
          <p className="text-xs text-slate-500">Verifying session &amp; policy...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <AppUpdateBanner />
        <LoginPage
          onGoogleSignIn={signInWithGoogle}
          onOpenLegal={(doc) => navigateLegal(doc)}
          loading={loading}
          error={error}
        />
      </>
    );
  }

  if (!appConfig) {
    return (
      <>
        <AppUpdateBanner />
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4 sm:p-6">
          <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-4 text-center shadow-sm sm:p-6">
            <p className="text-sm font-bold text-[#0B2545]">
              {loading
                ? 'Loading State HQ Configuration...'
                : 'Unable to Load Portal Configuration'}
            </p>
            {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => void refreshProfile()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (session.isAdmin === true) {
    return (
      <>
        <AppUpdateBanner />
        <AdminPortal
          session={session}
          appConfig={appConfig}
          onRefreshConfig={refreshProfile}
          onSignOut={() => void signOut()}
        />
      </>
    );
  }

  return (
    <>
      <AppUpdateBanner />
      <EmployeePortal
        session={session}
        employee={employee}
        appConfig={appConfig}
        onRefreshProfile={refreshProfile}
        onSignOut={() => void signOut()}
      />
    </>
  );
};

export default App;

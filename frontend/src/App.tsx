import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from './hooks/useAuth';
import { LoginPage } from './pages/LoginPage';
import { AdminPortal } from './pages/admin/AdminPortal';
import { EmployeePortal } from './pages/employee/EmployeePortal';
import { getConfiguredAdminEmail } from './services/supabaseClient';

export const App: React.FC = () => {
  const {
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
  } = useAuth();

  if (runtimeMode === 'misconfigured') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-hsg-surface p-6">
        <div
          data-testid="configuration-required-screen"
          className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm"
        >
          <div className="flex items-center gap-3.5 border-b border-slate-100 pb-4">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="HSG Telangana Crest"
              className="h-12 w-12 rounded-lg object-contain"
            />
            <div>
              <h1 className="text-base font-bold text-hsg-navy">
                HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
              </h1>
              <p className="text-xs font-medium text-slate-500">
                State Headquarters Staff Attendance Portal
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            <div className="space-y-1.5 text-sm text-red-900">
              <h2 className="font-bold">Configuration Required</h2>
              <p className="text-xs leading-relaxed text-red-800">
                Production Supabase credentials are missing for this deployment.
                Localhost Dev Preview Mode is disabled on non-localhost domains
                for security.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <p className="font-semibold text-hsg-navy">
              Administrator Action Required:
            </p>
            <p>
              Configure the following build/runtime environment variables and
              redeploy:
            </p>
            <ul className="list-inside list-disc space-y-1 font-mono text-[11px] text-slate-800">
              <li>VITE_SUPABASE_URL</li>
              <li>VITE_SUPABASE_ANON_KEY</li>
              <li>VITE_ADMIN_EMAIL</li>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  if (loading && !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-hsg-surface p-6">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-8 py-6 shadow-sm">
          <img
            src="/logos/hsg-telangana-logo.png"
            alt="HSG Telangana Crest"
            className="h-14 w-14 object-contain"
          />
          <p className="text-sm font-semibold text-hsg-navy">
            HSG Telangana Attendance Portal
          </p>
          <p className="text-xs text-slate-500">Verifying session &amp; policy...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    const adminEmailHint =
      getConfiguredAdminEmail() ||
      appConfig?.admin_email ||
      'admin@hsgtelangana.in';

    return (
      <LoginPage
        runtimeMode={runtimeMode}
        adminEmailHint={adminEmailHint}
        onGoogleSignIn={signInWithGoogle}
        onDevSignIn={devSignInAs}
        loading={loading}
        error={error}
      />
    );
  }

  if (!appConfig) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-hsg-surface p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-bold text-hsg-navy">
            {loading
              ? 'Loading State HQ Configuration...'
              : 'Unable to Load Portal Configuration'}
          </p>
          {error && (
            <p className="mt-2 text-xs text-red-700">{error}</p>
          )}
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (session.isAdmin === true) {
    return (
      <AdminPortal
        session={session}
        appConfig={appConfig}
        onRefreshConfig={refreshProfile}
        onSignOut={() => void signOut()}
        onSwitchDevAccount={
          runtimeMode === 'dev_preview' ? async (email, name) => {
            await devSignInAs(email, name);
          } : undefined
        }
      />
    );
  }

  return (
    <EmployeePortal
      session={session}
      employee={employee}
      appConfig={appConfig}
      onRefreshProfile={refreshProfile}
      onSignOut={() => void signOut()}
      onSwitchDevAccount={
        runtimeMode === 'dev_preview' ? async (email, name) => {
          await devSignInAs(email, name);
        } : undefined
      }
    />
  );
};

export default App;

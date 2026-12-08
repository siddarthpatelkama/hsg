import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from './hooks/useAuth';
import { LoginPage } from './pages/LoginPage';
import { AdminPortal } from './pages/admin/AdminPortal';
import { EmployeePortal } from './pages/employee/EmployeePortal';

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
    signOut,
  } = useAuth();

  if (runtimeMode === 'misconfigured') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
        <div
          data-testid="configuration-required-screen"
          className="w-full max-w-lg rounded-xl border border-[#E2E8F0] bg-white p-7 shadow-sm"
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
                Connect your real Supabase project and Google OAuth credentials to
                enable Google Sign-In, live attendance recording, and State HQ
                admin verification.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-slate-700">
            <p className="font-semibold text-[#0B2545]">
              Configure in <code>frontend/.env.local</code>:
            </p>
            <ul className="list-inside list-disc space-y-1 font-mono text-[11px] text-slate-800">
              <li>VITE_SUPABASE_URL</li>
              <li>VITE_SUPABASE_ANON_KEY</li>
              <li>VITE_ADMIN_EMAIL</li>
              <li>VITE_GOOGLE_MAPS_API_KEY (optional)</li>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  if (loading && !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-8 py-6 shadow-sm">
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
      <LoginPage
        onGoogleSignIn={signInWithGoogle}
        loading={loading}
        error={error}
      />
    );
  }

  if (!appConfig) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-bold text-[#0B2545]">
            {loading
              ? 'Loading State HQ Configuration...'
              : 'Unable to Load Portal Configuration'}
          </p>
          {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
          <div className="mt-4 flex justify-center gap-2">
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
    );
  }

  if (session.isAdmin === true) {
    return (
      <AdminPortal
        session={session}
        appConfig={appConfig}
        onRefreshConfig={refreshProfile}
        onSignOut={() => void signOut()}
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
    />
  );
};

export default App;

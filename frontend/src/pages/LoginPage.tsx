import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { StatusBadge } from '../components/common/StatusBadge';

export interface LoginPageProps {
  runtimeMode: 'supabase' | 'dev_preview' | 'misconfigured';
  adminEmailHint: string;
  onGoogleSignIn: () => Promise<void>;
  onDevSignIn: (email: string, displayName?: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
}

const SAMPLE_STAFF_ACCOUNTS = [
  {
    name: 'Ramesh Kumar',
    email: 'ramesh.scout@gmail.com',
    role: 'Scout Master — State HQ',
  },
  {
    name: 'Lakshmi Devi',
    email: 'lakshmi.guide@gmail.com',
    role: 'Guide Captain — ZPHS Amberpet',
  },
  {
    name: 'Srinivas Rao',
    email: 'srinivas.doc@gmail.com',
    role: 'DOC — Govt High School Kazipet',
  },
  {
    name: 'Anitha Reddy',
    email: 'anitha.pending@gmail.com',
    role: 'Guide Captain — Bowenpally (Pending)',
  },
];

export const LoginPage: React.FC<LoginPageProps> = ({
  runtimeMode,
  adminEmailHint,
  onGoogleSignIn,
  onDevSignIn,
  loading = false,
  error = null,
}) => {
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [submittingEmail, setSubmittingEmail] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const effectiveAdminEmail = adminEmailHint.trim() || 'admin@hsgtelangana.in';

  const handleGoogleClick = async () => {
    setLocalError(null);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to start Google Sign-In.'
      );
    }
  };

  const handleDevLogin = async (email: string, displayName?: string) => {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      setLocalError('Please enter a valid Gmail or institutional email ID.');
      return;
    }
    setLocalError(null);
    setSubmittingEmail(normalized);
    try {
      await onDevSignIn(normalized, displayName);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Dev preview sign-in failed.'
      );
    } finally {
      setSubmittingEmail(null);
    }
  };

  const displayError = error || localError;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <div className="h-[2px] w-full bg-[#0B2545]" />

      <main className="mx-auto flex min-h-[calc(100vh-2px)] max-w-2xl flex-col items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
          <div className="border-b border-[#E2E8F0] bg-white px-6 py-6 text-center">
            <div className="mx-auto mb-4 inline-flex items-center gap-3 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2">
              <img
                src="/logos/hsg-telangana-logo.png"
                alt="Hindustan Scouts & Guides Telangana Crest"
                className="h-12 w-12 object-contain"
              />
              <div className="h-8 w-px bg-[#E2E8F0]" />
              <img
                src="/logos/wfis-emblem.png"
                alt="WFIS World Emblem"
                className="h-10 w-10 object-contain"
              />
            </div>

            <h1 className="text-base font-bold tracking-tight text-[#0B2545]">
              HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
            </h1>
            <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              STATE HEADQUARTERS
            </p>
            <p className="mt-2 text-xs text-slate-600">
              Field Staff Attendance &amp; Geofence Verification Portal
            </p>
          </div>

          <div className="space-y-5 p-6">
            {displayError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{displayError}</span>
              </div>
            )}

            {runtimeMode === 'supabase' && (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGoogleClick()}
                  className="flex w-full items-center justify-center gap-3 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#0B2545] shadow-sm transition hover:border-[#0B2545] hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  {loading ? 'Connecting...' : 'Sign in with Google'}
                </button>
                <p className="text-center text-xs text-slate-500">
                  Admin access is restricted to the designated State HQ Gmail ID.
                </p>
              </div>
            )}

            {runtimeMode === 'dev_preview' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                  <StatusBadge variant="warning">
                    Localhost Dev Preview
                  </StatusBadge>
                  <span className="text-[11px] text-slate-500">
                    Simulated Google Sign-In
                  </span>
                </div>

                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    State HQ Admin
                  </p>
                  <button
                    type="button"
                    disabled={loading || submittingEmail !== null}
                    onClick={() =>
                      void handleDevLogin(
                        effectiveAdminEmail,
                        'HSG State HQ Admin'
                      )
                    }
                    className="flex w-full items-center justify-between rounded-lg bg-[#0B2545] px-4 py-2.5 text-left text-white transition hover:bg-[#133560] disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold">HSG State HQ Admin</p>
                      <p className="truncate text-[11px] text-slate-300">
                        {effectiveAdminEmail}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-amber-300">
                      {submittingEmail === effectiveAdminEmail
                        ? 'Signing in...'
                        : 'Sign In'}
                    </span>
                  </button>
                </div>

                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Field Staff Accounts
                  </p>
                  <div className="space-y-1.5">
                    {SAMPLE_STAFF_ACCOUNTS.map((acct) => (
                      <button
                        key={acct.email}
                        type="button"
                        disabled={loading || submittingEmail !== null}
                        onClick={() => void handleDevLogin(acct.email, acct.name)}
                        className="flex w-full items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-left transition hover:border-[#0B2545] hover:bg-[#F8FAFC] disabled:opacity-60"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-semibold text-[#0F172A]">
                            {acct.name}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {acct.email} · {acct.role}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-[#0B2545]">
                          Sign In
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleDevLogin(
                      customEmail,
                      customName.trim() || undefined
                    );
                  }}
                  className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Custom Email Sign-In
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="email"
                      value={customEmail}
                      onChange={(e) => setCustomEmail(e.target.value)}
                      placeholder="staff.name@gmail.com"
                      className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs text-[#0F172A] placeholder-slate-400 focus:border-[#0B2545] focus:outline-none"
                      required
                    />
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Display Name"
                      className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs text-[#0F172A] placeholder-slate-400 focus:border-[#0B2545] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading || submittingEmail !== null}
                    className="w-full rounded-lg border border-[#0B2545] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] transition hover:bg-[#0B2545] hover:text-white disabled:opacity-60"
                  >
                    Sign In with Custom Email
                  </button>
                </form>
              </div>
            )}

            <p className="border-t border-[#E2E8F0] pt-4 text-center text-[11px] text-slate-500">
              Live camera verification and 200 m school geofence enforcement are
              required for attendance.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};

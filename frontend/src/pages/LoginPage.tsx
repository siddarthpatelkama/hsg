import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';

export interface LoginPageProps {
  onGoogleSignIn: () => Promise<void>;
  onOpenLegal?: (doc: 'privacy' | 'terms') => void;
  onOpenAnalytics?: () => void;
  loading?: boolean;
  error?: string | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onGoogleSignIn,
  onOpenLegal,
  onOpenAnalytics,
  loading = false,
  error = null,
}) => {
  const [localError, setLocalError] = useState<string | null>(null);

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

  const displayError = error || localError;

  return (
    <div className="safe-page-shell min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <main className="mx-auto flex min-h-[100dvh] w-full max-w-2xl flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div className="w-full max-w-md overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
          <div className="border-b border-[#E2E8F0] bg-white px-4 py-5 text-center sm:px-6 sm:py-6">
            <div className="mx-auto mb-4 inline-flex max-w-full items-center gap-3 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 sm:gap-3.5 sm:px-3.5 sm:py-2.5">
              <img
                src="/logos/hsg-telangana-logo.png"
                alt="Hindustan Scouts & Guides Telangana Crest"
                className="h-14 w-14 object-contain sm:h-16 sm:w-16"
              />
              <div className="h-10 w-px shrink-0 bg-[#E2E8F0] sm:h-12" />
              <img
                src="/logos/wfis-emblem.png"
                alt="WFIS World Emblem"
                className="h-14 w-14 object-contain sm:h-16 sm:w-16"
              />
            </div>

            <h1 className="text-sm font-bold tracking-tight text-[#0B2545] sm:text-base">
              HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
            </h1>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 sm:text-[11px]">
              STATE HEADQUARTERS
            </p>
            <p className="mt-2 text-xs text-slate-600">
              Field Staff Attendance &amp; Geofence Verification Portal
            </p>
          </div>

          <div className="space-y-4 p-4 sm:space-y-5 sm:p-6">
            {displayError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{displayError}</span>
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogleClick()}
                className="flex min-h-12 w-full items-center justify-center gap-3 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#0B2545] shadow-sm transition hover:border-[#0B2545] hover:bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#0B2545] disabled:cursor-not-allowed disabled:opacity-60"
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
                Continue to the HSG Telangana Attendance Portal.
              </p>
            </div>

            <div className="space-y-2 border-t border-[#E2E8F0] pt-4 text-center text-[11px] text-slate-500">
              <p>
                Live camera verification and 200 m school geofence enforcement
                are required for attendance.
              </p>
              <nav
                aria-label="Legal policies"
                className="flex items-center justify-center gap-3 text-[11px] font-medium text-[#0B2545]"
              >
                <a
                  href="/privacy"
                  onClick={(e) => {
                    if (onOpenLegal) {
                      e.preventDefault();
                      onOpenLegal('privacy');
                    }
                  }}
                  className="hover:underline"
                >
                  Privacy Policy
                </a>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <a
                  href="/terms"
                  onClick={(e) => {
                    if (onOpenLegal) {
                      e.preventDefault();
                      onOpenLegal('terms');
                    }
                  }}
                  className="hover:underline"
                >
                  Terms of Service
                </a>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <a
                  href="/analytics"
                  onClick={(e) => {
                    if (onOpenAnalytics) {
                      e.preventDefault();
                      onOpenAnalytics();
                    }
                  }}
                  className="hover:underline"
                >
                  Public Analytics
                </a>
              </nav>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

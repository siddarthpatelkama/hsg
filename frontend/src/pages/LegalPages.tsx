import React from 'react';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';

export interface LegalPageProps {
  doc: 'privacy' | 'terms';
  onNavigateHome: () => void;
  onSwitchDoc: (doc: 'privacy' | 'terms') => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({
  doc,
  onNavigateHome,
  onSwitchDoc,
}) => {
  const isPrivacy = doc === 'privacy';

  return (
    <div className="safe-page-shell min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <div className="h-[2px] w-full bg-[#0B2545]" />

      <header className="border-b border-[#E2E8F0] bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/logos/hsg-telangana-logo.png"
              alt="Hindustan Scouts & Guides Telangana Crest"
              className="h-10 w-10 object-contain"
            />
            <div>
              <h1 className="text-sm font-bold text-[#0B2545] sm:text-base">
                HINDUSTAN SCOUTS &amp; GUIDES — TELANGANA
              </h1>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                State Headquarters Attendance Portal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B2545] hover:bg-[#F8FAFC]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Portal
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSwitchDoc('privacy')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isPrivacy
                ? 'bg-[#0B2545] text-white'
                : 'border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => onSwitchDoc('terms')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !isPrivacy
                ? 'bg-[#0B2545] text-white'
                : 'border border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Terms of Service
          </button>
        </div>

        <article className="space-y-6 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-8">
          {isPrivacy ? (
            <>
              <header className="border-b border-[#E2E8F0] pb-4">
                <h2 className="text-xl font-bold text-[#0B2545]">
                  Privacy Policy
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Last Updated: December 13, 2026 · Hindustan Scouts &amp; Guides
                  — Telangana State Headquarters
                </p>
              </header>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  1. Google User Data Usage
                </h3>
                <p>
                  This application (&ldquo;Hindustan Scouts &amp; Guides —
                  Telangana Staff Attendance Portal&rdquo;) uses{' '}
                  <strong>Google Sign-In</strong> to collect basic profile
                  information (<strong>name, email address, and profile picture</strong>)
                  strictly for authentication and account management, and it
                  does <strong>not share or sell this data to third parties</strong>.
                </p>
              </section>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  2. Attendance Location (GPS) &amp; Live Camera Selfies
                </h3>
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>GPS Location Data:</strong> Acquired only when a
                    signed-in staff member initiates Check-In, Check-Out, or
                    refreshes geofence verification to compute distance against
                    assigned Telangana school coordinates.
                  </li>
                  <li>
                    <strong>Live Camera Capture:</strong> Captured on explicit
                    user action exclusively for institutional attendance
                    verification and stored securely inside private Supabase
                    Storage accessible only to the staff member and authorized
                    State HQ Admins.
                  </li>
                </ul>
              </section>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  3. Security, Storage &amp; Access Controls
                </h3>
                <p>
                  Attendance logs, school geofence checks, and verification
                  selfies are stored under PostgreSQL Row Level Security (RLS)
                  policies restricted to authenticated accounts and State
                  Headquarters administrators. Unsent draft photos remain only in
                  local session storage until submitted, discarded, or the
                  application is closed.
                </p>
              </section>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  4. Account &amp; Data Inquiries
                </h3>
                <p>
                  Authorized staff and State HQ coordinators may contact{' '}
                  <a
                    href="mailto:hindustanscoutsandguidestg@gmail.com"
                    className="font-semibold text-[#0B2545] underline"
                  >
                    hindustanscoutsandguidestg@gmail.com
                  </a>{' '}
                  regarding account updates, access removal, or data retention
                  requests.
                </p>
              </section>
            </>
          ) : (
            <>
              <header className="border-b border-[#E2E8F0] pb-4">
                <h2 className="text-xl font-bold text-[#0B2545]">
                  Terms of Service
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Last Updated: December 13, 2026 · Hindustan Scouts &amp; Guides
                  — Telangana State Headquarters
                </p>
              </header>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  1. Authorized Personnel Use Only
                </h3>
                <p>
                  This portal is reserved strictly for authorized Hindustan Scouts
                  &amp; Guides — Telangana State Headquarters administrators,
                  Scout Masters, Guide Captains, DOC Assistants, DOCs, State
                  Organizing Commissioners, and State Secretaries.
                </p>
              </section>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  2. Genuine Location &amp; Live Verification Integrity
                </h3>
                <p>
                  Staff must submit Check-In and Check-Out entries physically
                  from their assigned school or campus perimeter using genuine
                  device GPS and live camera capture. Use of mock location apps,
                  GPS spoofing tools, or unauthorized bypass attempts is logged
                  for State HQ administrative review.
                </p>
              </section>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  3. Accuracy of Attendance Records &amp; Working Rules
                </h3>
                <p>
                  Server-derived Indian Standard Time (IST) timestamps,
                  Full-Day/Half-Day selections, and geofence status records are
                  governed by State HQ policies configured by authorized
                  administrators.
                </p>
              </section>

              <section className="space-y-2 text-sm leading-relaxed text-slate-700">
                <h3 className="text-base font-bold text-[#0B2545]">
                  4. Administration &amp; Support
                </h3>
                <p>
                  Access approval, profile locks, and administrative updates are
                  managed by State Headquarters at{' '}
                  <a
                    href="mailto:hindustanscoutsandguidestg@gmail.com"
                    className="font-semibold text-[#0B2545] underline"
                  >
                    hindustanscoutsandguidestg@gmail.com
                  </a>
                  .
                </p>
              </section>
            </>
          )}
        </article>
      </main>
    </div>
  );
};

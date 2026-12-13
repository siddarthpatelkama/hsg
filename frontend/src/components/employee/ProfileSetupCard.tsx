import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, Save } from 'lucide-react';
import { dataClient } from '../../services/dataClient';
import {
  DESIGNATIONS,
  type AuthSession,
  type Designation,
  type Employee,
  type OnboardingMode,
  type School,
} from '../../types/domain';
import { StatusBadge } from '../common/StatusBadge';

export interface ProfileSetupCardProps {
  session: AuthSession;
  employee: Employee | null;
  schools: School[];
  onboardingMode: OnboardingMode;
  isEditMode?: boolean;
  onSaved: (employee: Employee) => Promise<void> | void;
  onCancel?: () => void;
}

export const ProfileSetupCard: React.FC<ProfileSetupCardProps> = ({
  session,
  employee,
  schools,
  onboardingMode,
  isEditMode = false,
  onSaved,
  onCancel,
}) => {
  const [fullName, setFullName] = useState(
    employee?.full_name ?? session.displayName ?? ''
  );
  const [hsgId, setHsgId] = useState(employee?.hsg_id ?? '');
  const [designation, setDesignation] = useState<Designation>(
    employee?.designation ?? 'Scout Master'
  );
  const [assignedSchoolId, setAssignedSchoolId] = useState(
    employee?.assigned_school_id ?? schools[0]?.id ?? ''
  );
  const [dpdpConsentAccepted, setDpdpConsentAccepted] = useState(
    Boolean(employee?.dpdp_consent_at) || isEditMode
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    if (!assignedSchoolId && schools.length > 0) {
      setAssignedSchoolId(schools[0].id);
    }
  }, [assignedSchoolId, schools]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedSuccess(false);

    if (!fullName.trim()) {
      setError('Full name is required.');
      return;
    }
    if (!hsgId.trim()) {
      setError('HSG ID is required (e.g., HSG-TG-1005).');
      return;
    }
    if (!assignedSchoolId) {
      setError('Please select your assigned school / unit.');
      return;
    }
    if (!isEditMode && !dpdpConsentAccepted) {
      setError(
        'Please acknowledge the DPDP Act 2023 attendance data notice to complete setup.'
      );
      return;
    }

    setSaving(true);
    try {
      let updated = await dataClient.upsertMyEmployeeProfile({
        full_name: fullName.trim(),
        hsg_id: hsgId.trim().toUpperCase(),
        designation,
        assigned_school_id: assignedSchoolId,
      });
      if (!isEditMode && dpdpConsentAccepted && !updated.dpdp_consent_at) {
        updated = await dataClient.recordMyDpdpConsent('dpdp-2023-v1').catch(
          () => updated
        );
      }
      setSavedSuccess(true);
      await onSaved(updated);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save staff profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
        <div>
          <h2 className="text-base font-bold text-[#0B2545]">
            {isEditMode
              ? 'Update Field Staff Profile'
              : 'Complete Staff Profile Setup'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {isEditMode
              ? 'Field profile editing is enabled by State HQ Admin.'
              : onboardingMode === 'approval_required'
                ? 'Your profile will be locked and submitted to State HQ Admin for approval.'
                : 'Your profile will be activated and locked to your verified Gmail ID.'}
          </p>
        </div>

        {!isEditMode && (
          <StatusBadge variant="info">
            <Lock className="h-3 w-3" />
            {onboardingMode === 'approval_required'
              ? 'Approval Required'
              : 'Auto-Lock'}
          </StatusBadge>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {savedSuccess && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-[#15803D]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Profile saved cleanly.</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="profile-email"
              className="block text-xs font-semibold text-slate-700"
            >
              Verified Gmail ID
            </label>
            <input
              id="profile-email"
              type="email"
              value={session.email}
              disabled
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-slate-600"
            />
          </div>

          <div>
            <label
              htmlFor="profile-fullname"
              className="block text-xs font-semibold text-slate-700"
            >
              Full Name <span className="text-red-600">*</span>
            </label>
            <input
              id="profile-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Ramesh Kumar"
              required
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-hsgid"
              className="block text-xs font-semibold text-slate-700"
            >
              HSG ID <span className="text-red-600">*</span>
            </label>
            <input
              id="profile-hsgid"
              type="text"
              value={hsgId}
              onChange={(e) => setHsgId(e.target.value)}
              placeholder="HSG-TG-1005"
              required
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm uppercase tabular-nums text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-designation"
              className="block text-xs font-semibold text-slate-700"
            >
              Designation <span className="text-red-600">*</span>
            </label>
            <select
              id="profile-designation"
              value={designation}
              onChange={(e) => setDesignation(e.target.value as Designation)}
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
            >
              {DESIGNATIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="profile-school"
            className="block text-xs font-semibold text-slate-700"
          >
            Assigned School / HQ Unit <span className="text-red-600">*</span>
          </label>
          <select
            id="profile-school"
            value={assignedSchoolId}
            onChange={(e) => setAssignedSchoolId(e.target.value)}
            required
            className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0B2545] focus:outline-none"
          >
            <option value="" disabled>
              Select assigned school...
            </option>
            {schools.map((sch) => (
              <option key={sch.id} value={sch.id}>
                {sch.name} — {sch.district}
              </option>
            ))}
          </select>
          {schools.length === 0 && (
            <p className="mt-1.5 text-xs text-amber-700">
              No active schools are configured yet. Ask your State HQ Admin to
              add at least one school in Schools Manager before submitting.
            </p>
          )}
        </div>

        {!isEditMode && (
          <label className="flex items-start gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs leading-relaxed text-slate-700">
            <input
              type="checkbox"
              data-testid="profile-dpdp-consent-checkbox"
              checked={dpdpConsentAccepted}
              onChange={(e) => setDpdpConsentAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B2545]"
            />
            <span>
              I consent to HSG Telangana processing my Google identity, live GPS
              geofence check, and live camera selfie strictly for{' '}
              <strong>employment/volunteer duty verification</strong> under India&apos;s{' '}
              <strong>DPDP Act 2023</strong> (selfies purge on a shorter schedule than attendance logs; grievance contact:{' '}
              <span className="font-semibold text-[#0B2545]">
                hindustanscoutsandguidestg@gmail.com
              </span>
              ).
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E2E8F0] pt-4">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving || schools.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#133560] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving
              ? 'Saving...'
              : isEditMode
                ? 'Save Profile Changes'
                : onboardingMode === 'approval_required'
                  ? 'Submit for HQ Approval'
                  : 'Save & Lock Profile'}
          </button>
        </div>
      </form>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  Search,
  Shield,
  Unlock,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DESIGNATIONS,
  type AppConfig,
  type ApprovalStatus,
  type Designation,
  type Employee,
  type OnboardingMode,
  type School,
} from '../../types/domain';
import {
  parseStaffRosterCsv,
  type ParsedStaffCsvResult,
} from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';
import { useToast } from '../common/ToastProvider';

export interface StaffDirectoryTabProps {
  employees: Employee[];
  schools: School[];
  appConfig: AppConfig;
  onPreRegister: (input: {
    email: string;
    full_name: string;
    hsg_id: string;
    designation: Designation;
    assigned_school_id: string | null;
    approval_status?: ApprovalStatus;
  }) => Promise<void>;
  onUpdateEmployee: (
    id: string,
    patch: Partial<
      Pick<
        Employee,
        | 'full_name'
        | 'hsg_id'
        | 'designation'
        | 'assigned_school_id'
        | 'approval_status'
        | 'profile_locked'
      >
    >
  ) => Promise<void>;
  onUpdateAppConfig: (
    patch: Partial<
      Pick<
        AppConfig,
        | 'onboarding_mode'
        | 'allow_field_profile_edit'
        | 'default_geofence_radius_m'
        | 'admin_email'
      >
    >
  ) => Promise<void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

function approvalBadgeVariant(
  status: ApprovalStatus
): 'success' | 'warning' | 'danger' {
  if (status === 'approved') return 'success';
  if (status === 'pending') return 'warning';
  return 'danger';
}

export const StaffDirectoryTab: React.FC<StaffDirectoryTabProps> = ({
  employees,
  schools,
  appConfig,
  onPreRegister,
  onUpdateEmployee,
  onUpdateAppConfig,
  onRefresh,
  loading = false,
}) => {
  const { showToast } = useToast();
  const [onboardingMode, setOnboardingMode] = useState<OnboardingMode>(
    appConfig.onboarding_mode
  );
  const [allowFieldEdit, setAllowFieldEdit] = useState<boolean>(
    appConfig.allow_field_profile_edit
  );
  const [defaultRadius, setDefaultRadius] = useState<number>(
    appConfig.default_geofence_radius_m
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState<string | null>(null);

  useEffect(() => {
    setOnboardingMode(appConfig.onboarding_mode);
    setAllowFieldEdit(appConfig.allow_field_profile_edit);
    setDefaultRadius(appConfig.default_geofence_radius_m);
  }, [
    appConfig.allow_field_profile_edit,
    appConfig.default_geofence_radius_m,
    appConfig.onboarding_mode,
  ]);

  // Pre-register form
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [hsgId, setHsgId] = useState('');
  const [designation, setDesignation] = useState<Designation>('Scout Master');
  const [assignedSchoolId, setAssignedSchoolId] = useState<string>(
    schools[0]?.id ?? ''
  );
  const [initialApproval, setInitialApproval] =
    useState<ApprovalStatus>('approved');
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [registerSuccess, setRegisterSuccess] = useState<string | null>(null);

  // Directory filters & inline edit modal
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ApprovalStatus>('all');
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  // Bulk CSV staff import drawer
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<ParsedStaffCsvResult | null>(null);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const schoolsById = useMemo(
    () => Object.fromEntries(schools.map((s) => [s.id, s])),
    [schools]
  );

  const pendingCount = useMemo(
    () => employees.filter((e) => e.approval_status === 'pending').length,
    [employees]
  );

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (statusFilter !== 'all' && emp.approval_status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${emp.full_name} ${emp.hsg_id} ${emp.email} ${emp.designation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, search, statusFilter]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigNotice(null);
    try {
      await onUpdateAppConfig({
        onboarding_mode: onboardingMode,
        allow_field_profile_edit: allowFieldEdit,
        default_geofence_radius_m: Math.max(20, Math.min(5000, defaultRadius)),
      });
      setConfigNotice('Onboarding & field profile governance saved.');
    } catch (err) {
      setConfigNotice(
        err instanceof Error ? err.message : 'Failed to update configuration.'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handlePreRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);
    setRegisterSuccess(null);

    if (!email.trim() || !fullName.trim() || !hsgId.trim()) {
      setRegisterError('Email, Full Name, and HSG ID are required.');
      return;
    }

    setRegistering(true);
    try {
      await onPreRegister({
        email: email.trim().toLowerCase(),
        full_name: fullName.trim(),
        hsg_id: hsgId.trim(),
        designation,
        assigned_school_id: assignedSchoolId || null,
        approval_status: initialApproval,
      });
      setRegisterSuccess(`Pre-registered ${fullName.trim()} (${email.trim().toLowerCase()}).`);
      setEmail('');
      setFullName('');
      setHsgId('');
    } catch (err) {
      setRegisterError(
        err instanceof Error ? err.message : 'Failed to pre-register employee.'
      );
    } finally {
      setRegistering(false);
    }
  };

  const handleSaveEmployeeEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;
    setEditSaving(true);
    try {
      await onUpdateEmployee(editingEmp.id, {
        full_name: editingEmp.full_name.trim(),
        hsg_id: editingEmp.hsg_id.trim(),
        designation: editingEmp.designation,
        assigned_school_id: editingEmp.assigned_school_id,
        approval_status: editingEmp.approval_status,
        profile_locked: editingEmp.profile_locked,
      });
      setEditingEmp(null);
    } finally {
      setEditSaving(false);
    }
  };

  const handleCsvInputChange = (raw: string) => {
    setCsvText(raw);
    setBulkNotice(null);
    setBulkError(null);
    if (!raw.trim()) {
      setCsvPreview(null);
      return;
    }
    setCsvPreview(parseStaffRosterCsv(raw, schools));
  };

  const handleCsvFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleCsvInputChange(text);
    e.target.value = '';
  };

  const handleImportValidCsvRows = async () => {
    if (!csvPreview || csvPreview.validRows.length === 0 || bulkImporting) {
      return;
    }
    setBulkImporting(true);
    setBulkNotice(null);
    setBulkError(null);
    let importedCount = 0;
    const failures: string[] = [];

    for (const row of csvPreview.validRows) {
      try {
        await onPreRegister({
          email: row.email,
          full_name: row.full_name,
          hsg_id: row.hsg_id,
          designation: row.designation,
          assigned_school_id: row.assigned_school_id,
          approval_status: row.approval_status,
        });
        importedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed';
        failures.push(`Row ${row.rowNumber} (${row.email}): ${msg}`);
      }
    }

    setBulkImporting(false);
    if (failures.length > 0) {
      setBulkError(failures.join(' | '));
    }
    if (importedCount > 0) {
      const msg = `Imported ${importedCount} staff member(s) into State HQ directory.`;
      setBulkNotice(msg);
      showToast({
        variant: failures.length > 0 ? 'warning' : 'success',
        title: 'Bulk CSV Staff Import',
        description: msg,
      });
      if (failures.length === 0) {
        setCsvText('');
        setCsvPreview(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-hsg-navy">
            Staff Directory &amp; Onboarding Governance
          </h2>
          <p className="text-sm text-slate-600">
            Pre-register field staff, approve pending Google logins, manage
            profile locks, and configure onboarding policy
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            data-testid="toggle-bulk-csv-btn"
            onClick={() => setCsvDrawerOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              csvDrawerOpen
                ? 'border-hsg-navy bg-hsg-navy text-white'
                : 'border-slate-300 bg-white text-hsg-navy hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Bulk Import CSV
          </button>

          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {csvDrawerOpen && (
        <section
          data-testid="bulk-csv-import-panel"
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-hsg-navy">
                Bulk Staff Roster CSV Import
              </h3>
              <p className="text-xs text-slate-500">
                Columns: <span className="font-mono">full_name, email, hsg_id, designation, school</span> (matches school ID or name).
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-hsg-navy hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5" />
              Upload .csv File
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Upload staff CSV file"
                onChange={(e) => void handleCsvFileUpload(e)}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            data-testid="bulk-csv-textarea"
            rows={4}
            value={csvText}
            onChange={(e) => handleCsvInputChange(e.target.value)}
            placeholder={`full_name,email,hsg_id,designation,school\nRamesh Rao,ramesh@gmail.com,HSG-TG-1041,Scout Master,${schools[0]?.name ?? 'State HQ'}`}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800 focus:border-hsg-navy focus:bg-white focus:outline-none"
          />

          {bulkError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {bulkError}
            </div>
          )}
          {bulkNotice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {bulkNotice}
            </div>
          )}

          {csvPreview && (
            <div className="space-y-3">
              {csvPreview.errors.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <p className="font-bold">
                    {csvPreview.errors.length} row(s) skipped due to validation errors:
                  </p>
                  <ul className="mt-1 list-disc pl-4">
                    {csvPreview.errors.map((err) => (
                      <li key={err.rowNumber}>
                        Row {err.rowNumber}: {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {csvPreview.validRows.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <table
                    data-testid="bulk-csv-preview-table"
                    className="min-w-full divide-y divide-slate-200 text-left text-xs"
                  >
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Full Name</th>
                        <th className="px-3 py-2">Email</th>
                        <th className="px-3 py-2">HSG ID</th>
                        <th className="px-3 py-2">Designation</th>
                        <th className="px-3 py-2">Matched School</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {csvPreview.validRows.map((row) => (
                        <tr key={row.rowNumber}>
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {row.full_name}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600">
                            {row.email}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-700">
                            {row.hsg_id}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.designation}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {row.school_label}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  data-testid="bulk-csv-import-btn"
                  disabled={csvPreview.validRows.length === 0 || bulkImporting}
                  onClick={() => void handleImportValidCsvRows()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {bulkImporting
                    ? 'Importing...'
                    : `Import ${csvPreview.validRows.length} Valid Staff Row(s)`}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Top Row: Onboarding Policy + Pre-Register Form */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Global Governance */}
        <form
          onSubmit={(e) => void handleSaveConfig(e)}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Shield className="h-4 w-4 text-hsg-navy" />
            <h3 className="text-sm font-bold text-hsg-navy">
              Onboarding &amp; Profile Lock Policy
            </h3>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Onboarding Mode
            </label>
            <select
              value={onboardingMode}
              onChange={(e) =>
                setOnboardingMode(e.target.value as OnboardingMode)
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="auto_lock">
                auto_lock — Self-register once, auto-approved &amp; locked
              </option>
              <option value="approval_required">
                approval_required — Self-register as pending until Admin approves
              </option>
              <option value="pre_registered_only">
                pre_registered_only — Only pre-registered Gmail IDs allowed
              </option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Default Geofence Radius (m)
              </label>
              <input
                type="number"
                min={20}
                max={5000}
                value={defaultRadius}
                onChange={(e) => setDefaultRadius(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div className="flex items-end">
              <label className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                <span>Allow Field Profile Edit</span>
                <input
                  type="checkbox"
                  checked={allowFieldEdit}
                  onChange={(e) => setAllowFieldEdit(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-hsg-navy"
                />
              </label>
            </div>
          </div>

          {configNotice && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800">
              {configNotice}
            </div>
          )}

          <button
            type="submit"
            disabled={savingConfig}
            className="rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
          >
            {savingConfig ? 'Saving Policy...' : 'Save Policy Settings'}
          </button>
        </form>

        {/* Pre-Register Staff */}
        <form
          onSubmit={(e) => void handlePreRegisterSubmit(e)}
          className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserPlus className="h-4 w-4 text-hsg-saffron" />
            <h3 className="text-sm font-bold text-hsg-navy">
              Pre-Register Staff Member
            </h3>
          </div>

          {registerError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {registerError}
            </div>
          )}
          {registerSuccess && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
              {registerSuccess}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Google Email *
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff.name@gmail.com"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                HSG ID *
              </label>
              <input
                type="text"
                value={hsgId}
                onChange={(e) => setHsgId(e.target.value)}
                placeholder="HSG-TG-1025"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Full Name *
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Kiran Babu"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Designation
              </label>
              <select
                value={designation}
                onChange={(e) => setDesignation(e.target.value as Designation)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {DESIGNATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Assigned School
              </label>
              <select
                value={assignedSchoolId}
                onChange={(e) => setAssignedSchoolId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {schools
                  .filter((s) => s.is_active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Initial Status
              </label>
              <select
                value={initialApproval}
                onChange={(e) =>
                  setInitialApproval(e.target.value as ApprovalStatus)
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="approved">Approved</option>
                <option value="pending">Pending Approval</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={registering}
            className="inline-flex items-center gap-1.5 rounded-lg bg-hsg-green px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-green/90 disabled:opacity-60"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {registering ? 'Pre-Registering...' : 'Pre-Register Staff'}
          </button>
        </form>
      </div>

      {/* Staff List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-hsg-navy">
              Staff Directory ({filteredEmployees.length})
            </h3>
            {pendingCount > 0 && (
              <StatusBadge variant="warning">
                {pendingCount} Pending Approval
              </StatusBadge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search staff..."
                className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | ApprovalStatus)
              }
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">HSG ID &amp; Designation</th>
                <th className="px-4 py-3">Assigned School</th>
                <th className="px-4 py-3">Approval</th>
                <th className="px-4 py-3">Profile Lock</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No staff members match the filter.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => {
                  const school = emp.assigned_school_id
                    ? schoolsById[emp.assigned_school_id]
                    : undefined;

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {emp.full_name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {emp.email}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-800">
                          {emp.hsg_id}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {emp.designation}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-slate-700">
                        {school?.name ?? (
                          <span className="text-slate-400">Unassigned</span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusBadge
                          variant={approvalBadgeVariant(emp.approval_status)}
                        >
                          {emp.approval_status}
                        </StatusBadge>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateEmployee(emp.id, {
                              profile_locked: !emp.profile_locked,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {emp.profile_locked ? (
                            <>
                              <Lock className="h-3 w-3 text-hsg-navy" /> Locked
                            </>
                          ) : (
                            <>
                              <Unlock className="h-3 w-3 text-amber-600" />{' '}
                              Unlocked
                            </>
                          )}
                        </button>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {emp.approval_status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateEmployee(emp.id, {
                                  approval_status: 'approved',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-hsg-green px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-hsg-green/90"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Approve
                            </button>
                          )}

                          {emp.approval_status === 'approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateEmployee(emp.id, {
                                  approval_status: 'suspended',
                                })
                              }
                              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                            >
                              Suspend
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setEditingEmp({ ...emp })}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Staff Modal */}
      {editingEmp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Employee Profile"
        >
          <form
            onSubmit={(e) => void handleSaveEmployeeEdit(e)}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-hsg-navy">
                  Edit Staff Profile
                </h3>
                <p className="text-xs text-slate-500">{editingEmp.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Full Name
              </label>
              <input
                type="text"
                value={editingEmp.full_name}
                onChange={(e) =>
                  setEditingEmp({ ...editingEmp, full_name: e.target.value })
                }
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  HSG ID
                </label>
                <input
                  type="text"
                  value={editingEmp.hsg_id}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, hsg_id: e.target.value })
                  }
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Designation
                </label>
                <select
                  value={editingEmp.designation}
                  onChange={(e) =>
                    setEditingEmp({
                      ...editingEmp,
                      designation: e.target.value as Designation,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Assigned School
              </label>
              <select
                value={editingEmp.assigned_school_id ?? ''}
                onChange={(e) =>
                  setEditingEmp({
                    ...editingEmp,
                    assigned_school_id: e.target.value || null,
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Approval Status
                </label>
                <select
                  value={editingEmp.approval_status}
                  onChange={(e) =>
                    setEditingEmp({
                      ...editingEmp,
                      approval_status: e.target.value as ApprovalStatus,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>

              <div className="flex items-end">
                <label className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                  <span>Profile Locked</span>
                  <input
                    type="checkbox"
                    checked={editingEmp.profile_locked}
                    onChange={(e) =>
                      setEditingEmp({
                        ...editingEmp,
                        profile_locked: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-hsg-navy"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
              >
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

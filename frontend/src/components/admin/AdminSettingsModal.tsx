import React, { useEffect, useState } from 'react';
import {
  Loader2,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { AdminEmail } from '../../types/domain';
import { formatIstDateTime } from '../../services/monthlyReport';
import { StatusBadge } from '../common/StatusBadge';

export interface AdminSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserEmail: string;
  adminEmails: AdminEmail[];
  onAddAdminEmail: (email: string) => Promise<void>;
  onDeleteAdminEmail: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  loading?: boolean;
}

export const AdminSettingsModal: React.FC<AdminSettingsModalProps> = ({
  isOpen,
  onClose,
  currentUserEmail,
  adminEmails,
  onAddAdminEmail,
  onDeleteAdminEmail,
  onRefresh,
  loading = false,
}) => {
  const [newEmail, setNewEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const normalizedCurrentEmail = currentUserEmail.trim().toLowerCase();

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmail.trim().toLowerCase();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setErrorMsg('Please enter a valid Gmail or email address.');
      return;
    }

    setAdding(true);
    try {
      await onAddAdminEmail(cleaned);
      setNewEmail('');
      setSuccessMsg(`Authorized ${cleaned} for State HQ Admin access.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to add admin email.'
      );
    } finally {
      setAdding(false);
    }
  };

  const handleConfirmDelete = async (row: AdminEmail) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (row.email.trim().toLowerCase() === normalizedCurrentEmail) {
      setErrorMsg('You cannot delete your own currently signed-in admin email.');
      setConfirmDeleteId(null);
      return;
    }
    if (adminEmails.length <= 1) {
      setErrorMsg('At least one State HQ Admin email must remain authorized.');
      setConfirmDeleteId(null);
      return;
    }

    setDeletingId(row.id);
    try {
      await onDeleteAdminEmail(row.id);
      setConfirmDeleteId(null);
      setSuccessMsg(`Removed ${row.email} from State HQ Admin access.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to remove admin email.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-settings-title"
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-hsg-navy">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="admin-settings-title"
                className="text-base font-bold text-hsg-navy"
              >
                State HQ Admin Settings
              </h2>
              <p className="text-xs text-slate-500">
                Add or remove Google accounts authorized to open the Admin Portal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Admin Settings"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[75vh] space-y-5 overflow-y-auto p-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs font-medium text-green-800">
              {successMsg}
            </div>
          )}

          {/* Add New Admin Email */}
          <form onSubmit={(e) => void handleAddSubmit(e)} className="space-y-2">
            <label
              htmlFor="new-admin-email-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Authorize New Admin Gmail ID
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="new-admin-email-input"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="admin.name@gmail.com"
                required
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-hsg-navy focus:outline-none focus:ring-1 focus:ring-hsg-navy"
              />
              <button
                type="submit"
                disabled={adding}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-hsg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-hsg-navy/90 disabled:opacity-60"
              >
                {adding ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MailPlus className="h-3.5 w-3.5" />
                )}
                {adding ? 'Adding...' : 'Add Admin'}
              </button>
            </div>
          </form>

          {/* Authorized Admin Emails Directory */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Authorized Admin Emails ({adminEmails.length})
              </h3>
              <button
                type="button"
                onClick={() => void onRefresh()}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>
            </div>

            {adminEmails.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No admin emails returned. Refresh or check Supabase permissions.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {adminEmails.map((row) => {
                  const isSelf =
                    row.email.trim().toLowerCase() === normalizedCurrentEmail;
                  const isLast = adminEmails.length <= 1;
                  const isProtected = isSelf || isLast;
                  const isConfirming = confirmDeleteId === row.id;
                  const isDeleting = deletingId === row.id;

                  return (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-slate-900">
                            {row.email}
                          </span>
                          {isSelf && (
                            <StatusBadge variant="success">
                              Current Session
                            </StatusBadge>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Added {formatIstDateTime(row.created_at)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isProtected ? (
                          <span className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500">
                            {isSelf ? 'Active Self' : 'Last Admin'}
                          </span>
                        ) : isConfirming ? (
                          <>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleConfirmDelete(row)}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {isDeleting && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setSuccessMsg(null);
                              setConfirmDeleteId(row.id);
                            }}
                            aria-label={`Delete admin ${row.email}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <p className="text-[11px] text-slate-500">
            Authorized Gmail addresses immediately unlock the Admin Command
            Portal on their next Google Sign-In or session refresh. Revoking an
            email removes admin permissions immediately.
          </p>
        </div>
      </div>
    </div>
  );
};

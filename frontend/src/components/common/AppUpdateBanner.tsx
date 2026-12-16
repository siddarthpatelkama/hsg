import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Minimize2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  addInAppUpdateProgressListener,
  checkForNativeAppUpdate,
  installDownloadedApk,
  isAppUpdateSnoozed,
  isNativeInAppApkUpdaterSupported,
  snoozeAppUpdateReminder,
  startInAppApkDownload,
  startWebOtaUpdate,
  type AvailableAppUpdate,
  type InAppDownloadPhase,
  type InAppDownloadProgress,
} from '../../services/appUpdater';
import { dataClient } from '../../services/dataClient';

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AppUpdateBanner: React.FC = () => {
  const [updateInfo, setUpdateInfo] = useState<AvailableAppUpdate | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [inBackground, setInBackground] = useState(false);
  const [phase, setPhase] = useState<InAppDownloadPhase>('idle');
  const [progress, setProgress] = useState<InAppDownloadProgress>({
    status: 'idle',
    progressPct: 0,
    downloadedBytes: 0,
    totalBytes: 0,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const controller = new AbortController();

    void checkForNativeAppUpdate(controller.signal).then((found) => {
      if (!controller.signal.aborted && found) {
        if (!found.forceUpdate && isAppUpdateSnoozed(found.latestVersionCode)) {
          return;
        }
        setUpdateInfo(found);
      }
    });

    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!updateInfo || !isNativeInAppApkUpdaterSupported()) return undefined;
    let active = true;
    let removeListener: (() => Promise<void>) | null = null;

    void addInAppUpdateProgressListener((ev) => {
      if (!active) return;
      setProgress(ev);
      setPhase(ev.status);
      if (ev.error) {
        setErrorMsg(ev.error);
      }
      if (ev.status === 'permission_needed' || ev.status === 'error') {
        setInBackground(false);
      }
    })
      .then((remover) => {
        if (active) {
          removeListener = remover;
        } else {
          void remover();
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      if (removeListener) {
        void removeListener();
      }
    };
  }, [updateInfo]);

  if (!updateInfo || (dismissed && !updateInfo.forceUpdate)) {
    return null;
  }

  const handleUpdateNow = async () => {
    setErrorMsg(null);

    if (
      updateInfo.updateKind === 'web_ota' &&
      isNativeInAppApkUpdaterSupported()
    ) {
      const bundleUrl = updateInfo.webBundleUrl || updateInfo.downloadUrl;
      setPhase('downloading');
      setProgress({
        status: 'downloading',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: 0,
      });
      try {
        await startWebOtaUpdate({
          bundleUrl,
          versionCode: updateInfo.latestVersionCode,
          versionName: updateInfo.latestVersionName,
        });
      } catch (err) {
        setPhase('error');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to apply instant live update. Please retry.'
        );
      }
      return;
    }

    if (
      isNativeInAppApkUpdaterSupported() &&
      /\.apk(\?|$)/i.test(updateInfo.downloadUrl)
    ) {
      setPhase('downloading');
      setProgress({
        status: 'downloading',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: 0,
      });
      try {
        await startInAppApkDownload(updateInfo.downloadUrl);
      } catch (err) {
        setPhase('error');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to start in-app download. Please retry.'
        );
      }
      return;
    }

    await dataClient.openExternalDownloadUrl(updateInfo.downloadUrl);
  };

  const handleInstallReadyApk = async () => {
    setErrorMsg(null);
    try {
      const res = await installDownloadedApk();
      if (res.permissionRequired) {
        setPhase('permission_needed');
      } else if (res.started) {
        setPhase('installing');
      }
    } catch (err) {
      setPhase('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not launch Android package installer.'
      );
    }
  };

  const handleRemindLater = () => {
    if (updateInfo.forceUpdate) return;
    snoozeAppUpdateReminder(updateInfo.latestVersionCode, 12);
    setInBackground(false);
    setDismissed(true);
  };

  if (inBackground) {
    return (
      <button
        type="button"
        data-testid="app-update-bg-pill"
        onClick={() => setInBackground(false)}
        className="no-print fixed bottom-4 right-4 z-[1200] inline-flex items-center gap-2 rounded-full border border-[#0B2545] bg-[#0B2545] px-4 py-2 text-xs font-semibold text-white shadow-xl transition hover:bg-[#133560]"
      >
        <Download className="h-3.5 w-3.5 animate-bounce" />
        <span>
          {phase === 'ready' || phase === 'installing'
            ? `v${updateInfo.latestVersionName} Ready · Tap to Install`
            : `Updating in background · ${progress.progressPct}%`}
        </span>
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="App Update Available"
      data-testid="app-update-banner"
      className="no-print fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        {/* Centered Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B2545]">
                App Update Available
              </h3>
              <p className="mt-0.5 text-xs font-medium text-slate-600">
                v{updateInfo.latestVersionName} (Build{' '}
                {updateInfo.latestVersionCode}) · Current v
                {updateInfo.currentVersionName}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#15803D]">
            {updateInfo.updateKind === 'web_ota'
              ? 'Instant Update (~1–3s)'
              : 'In-App Update'}
          </span>
        </div>

        {/* Body & Notes */}
        <div className="space-y-4 px-5 py-4 text-xs text-slate-600">
          <p className="leading-relaxed">
            {updateInfo.notes ||
              'Includes the latest attendance, calendar, and Firebase reminder updates.'}
          </p>

          {(phase === 'downloading' || phase === 'applying') && (
            <div
              data-testid="app-update-progress-box"
              className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3"
            >
              <div className="flex items-center justify-between font-semibold text-[#0B2545]">
                <span>
                  {phase === 'applying'
                    ? 'Applying live update & reloading...'
                    : 'Downloading inside app...'}
                </span>
                <span className="tabular-nums">{progress.progressPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-[#0B2545] transition-all duration-200"
                  style={{
                    width: `${Math.max(4, Math.min(100, progress.progressPct))}%`,
                  }}
                />
              </div>
              {progress.totalBytes > 0 && (
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {formatMb(progress.downloadedBytes)} /{' '}
                  {formatMb(progress.totalBytes)}
                </p>
              )}
            </div>
          )}

          {phase === 'permission_needed' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="space-y-1">
                <p className="font-semibold">Allow One-Time App Install Permission</p>
                <p className="text-[11px] leading-relaxed text-amber-900">
                  Update downloaded cleanly inside the app. Enable{' '}
                  <strong>Install unknown apps</strong> for HSG Telangana once
                  and return here to finish installing.
                </p>
              </div>
            </div>
          )}

          {(phase === 'ready' || phase === 'installing') && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[#14532D]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
              <div className="space-y-0.5">
                <p className="font-semibold">Download Complete</p>
                <p className="text-[11px] text-emerald-900">
                  Confirm <strong>Update</strong> in Android&apos;s installer
                  prompt to complete upgrading to v
                  {updateInfo.latestVersionName}.
                </p>
              </div>
            </div>
          )}

          {phase === 'error' && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <p className="font-medium leading-relaxed">
                  {errorMsg || 'Unable to complete in-app update download.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void dataClient.openExternalDownloadUrl(updateInfo.downloadUrl)
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B2545] underline"
              >
                Fallback: Download APK externally
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col-reverse gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
          {phase === 'downloading' ? (
            <button
              type="button"
              data-testid="app-update-background-btn"
              onClick={() => setInBackground(true)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#0B2545] bg-white px-4 py-2.5 text-xs font-semibold text-[#0B2545] transition hover:bg-slate-50 sm:w-auto"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Update in the background
            </button>
          ) : (
            <>
              {!updateInfo.forceUpdate && (
                <button
                  type="button"
                  data-testid="app-update-remind-later-btn"
                  onClick={handleRemindLater}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
                >
                  <Clock className="h-3.5 w-3.5" />
                  Update, remind me later
                </button>
              )}

              {phase === 'permission_needed' ||
              phase === 'ready' ||
              phase === 'installing' ? (
                <button
                  type="button"
                  data-testid="app-update-install-btn"
                  onClick={() => void handleInstallReadyApk()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#133560] sm:w-auto"
                >
                  <Download className="h-3.5 w-3.5" />
                  {phase === 'permission_needed'
                    ? 'Allow Permission & Install'
                    : 'Install Update'}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="app-update-now-btn"
                  onClick={() => void handleUpdateNow()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0B2545] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#133560] sm:w-auto"
                >
                  <Download className="h-3.5 w-3.5" />
                  Update now
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

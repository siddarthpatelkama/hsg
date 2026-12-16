import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, ExternalLink, Sparkles, X } from 'lucide-react';
import {
  checkForNativeAppUpdate,
  type AvailableAppUpdate,
} from '../../services/appUpdater';
import { dataClient } from '../../services/dataClient';

export const AppUpdateBanner: React.FC = () => {
  const [updateInfo, setUpdateInfo] = useState<AvailableAppUpdate | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const controller = new AbortController();

    void checkForNativeAppUpdate(controller.signal).then((found) => {
      if (!controller.signal.aborted && found) {
        setUpdateInfo(found);
      }
    });

    return () => {
      controller.abort();
    };
  }, []);

  if (!updateInfo || (dismissed && !updateInfo.forceUpdate)) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="App Update Available"
      data-testid="app-update-banner"
      className="no-print safe-top-bar border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <span className="font-bold">
              Direct Update Ready: v{updateInfo.latestVersionName} (Build{' '}
              {updateInfo.latestVersionCode})
            </span>{' '}
            <span className="text-amber-900">
              — Jump straight from v{updateInfo.currentVersionName} (Build{' '}
              {updateInfo.currentVersionCode}) in one update. {updateInfo.notes}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void dataClient.openExternalDownloadUrl(updateInfo.downloadUrl)
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2545] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#133560]"
          >
            <Download className="h-3.5 w-3.5" />
            {/\.apk(\?|$)/i.test(updateInfo.downloadUrl)
              ? 'Download Latest APK'
              : 'Install Latest Update'}
            <ExternalLink className="h-3 w-3" />
          </button>

          {!updateInfo.forceUpdate && (
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss update notification"
              className="rounded-lg border border-amber-300 bg-white p-1 text-amber-900 hover:bg-amber-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

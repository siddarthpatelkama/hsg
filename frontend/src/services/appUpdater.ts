import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type InAppDownloadPhase =
  | 'idle'
  | 'downloading'
  | 'applying'
  | 'permission_needed'
  | 'ready'
  | 'installing'
  | 'error';

export interface InstalledBuildState {
  apkVersionCode: number;
  apkVersionName: string;
  activeWebVersionCode: number;
  activeWebVersionName: string;
  supportsWebOta: boolean;
}

export interface InAppDownloadProgress {
  status: InAppDownloadPhase;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
}

interface InAppUpdaterNativePlugin {
  getInstalledBuildState?: () => Promise<InstalledBuildState>;
  canRequestPackageInstalls(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<{ opened: boolean }>;
  startDownload(options: { downloadUrl: string }): Promise<{
    started: boolean;
    alreadyInProgress?: boolean;
  }>;
  startWebOtaUpdate?: (options: {
    bundleUrl: string;
    versionCode: number;
    versionName: string;
  }) => Promise<{
    started: boolean;
    alreadyInProgress?: boolean;
  }>;
  installDownloadedApk(): Promise<{
    started: boolean;
    permissionRequired?: boolean;
  }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: InAppDownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const SNOOZE_STORAGE_KEY = 'hsg_app_update_snooze_v1';
let inAppUpdaterInstance: InAppUpdaterNativePlugin | null = null;

function getInAppUpdaterPlugin(): InAppUpdaterNativePlugin {
  const key = '__hsgInAppUpdaterPlugin';
  const g = globalThis as Record<string, unknown>;
  if (!g[key]) {
    g[key] =
      inAppUpdaterInstance ??
      registerPlugin<InAppUpdaterNativePlugin>('InAppUpdater');
  }
  inAppUpdaterInstance = g[key] as InAppUpdaterNativePlugin;
  return inAppUpdaterInstance;
}

export function snoozeAppUpdateReminder(
  versionCode: number,
  hours = 12
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      SNOOZE_STORAGE_KEY,
      JSON.stringify({
        versionCode,
        untilMs: Date.now() + Math.max(1, hours) * 60 * 60 * 1000,
      })
    );
  } catch {
    // Storage full or unavailable
  }
}

export function isAppUpdateSnoozed(versionCode: number): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const raw = window.localStorage.getItem(SNOOZE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as {
      versionCode?: number;
      untilMs?: number;
    };
    if (typeof parsed.untilMs !== 'number' || Date.now() >= parsed.untilMs) {
      return false;
    }
    return Number(parsed.versionCode ?? 0) >= versionCode;
  } catch {
    return false;
  }
}

export function isNativeInAppApkUpdaterSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function startInAppApkDownload(
  downloadUrl: string
): Promise<{ started: boolean; alreadyInProgress?: boolean }> {
  return getInAppUpdaterPlugin().startDownload({ downloadUrl });
}

export async function startWebOtaUpdate(options: {
  bundleUrl: string;
  versionCode: number;
  versionName: string;
}): Promise<{ started: boolean; alreadyInProgress?: boolean }> {
  const plugin = getInAppUpdaterPlugin();
  if (typeof plugin.startWebOtaUpdate !== 'function') {
    throw new Error('Live web OTA plugin is unavailable on this APK version.');
  }
  return plugin.startWebOtaUpdate(options);
}

export async function installDownloadedApk(): Promise<{
  started: boolean;
  permissionRequired?: boolean;
}> {
  return getInAppUpdaterPlugin().installDownloadedApk();
}

export async function addInAppUpdateProgressListener(
  callback: (progress: InAppDownloadProgress) => void
): Promise<() => Promise<void>> {
  const handle = await getInAppUpdaterPlugin().addListener(
    'downloadProgress',
    callback
  );
  return async () => {
    await handle.remove().catch(() => {});
  };
}

export interface RemoteAppVersionInfo {
  versionCode: number;
  versionName: string;
  minNativeVersionCode?: number;
  apkUrl: string;
  webBundleUrl?: string;
  releasePageUrl?: string;
  notes?: string;
  forceUpdate?: boolean;
}

export interface AvailableAppUpdate {
  currentVersionName: string;
  currentVersionCode: number;
  latestVersionName: string;
  latestVersionCode: number;
  updateKind?: 'web_ota' | 'apk';
  downloadUrl: string;
  webBundleUrl?: string;
  releasePageUrl: string;
  notes: string;
  forceUpdate: boolean;
}

const VOROA_VERSION_URL =
  'https://hindusthanscoutsandguidestg.onvoroa.com/app-version.json';
const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/siddarthpatelkama/hsg/releases/latest';
const DEFAULT_RELEASE_PAGE_URL =
  'https://github.com/siddarthpatelkama/hsg/releases';

export function parseVersionCodeFromTag(tag: string): number {
  const plusMatch = tag.match(/\+(\d+)/);
  if (plusMatch) {
    return Number(plusMatch[1]) || 0;
  }
  const vMatch = tag.match(/(\d+)/g);
  if (!vMatch || vMatch.length === 0) return 0;
  if (vMatch.length === 1) return Number(vMatch[0]) || 0;
  const major = Number(vMatch[0]) || 0;
  const minor = Number(vMatch[1]) || 0;
  const patch = Number(vMatch[2] ?? 0) || 0;
  return major * 10000 + minor * 100 + patch;
}

export function isUpdateNewer(
  currentCode: number,
  currentName: string,
  remoteCode: number,
  remoteName: string
): boolean {
  const cleanCurrent = currentName.replace(/^v/i, '').trim();
  const cleanRemote = remoteName.replace(/^v/i, '').trim();
  // Prevent synthetic semver math (e.g. v1.2.0 -> 10200) from nagging an app already on v1.2.0
  if (
    cleanCurrent &&
    cleanRemote &&
    cleanCurrent === cleanRemote &&
    currentCode > 0 &&
    currentCode < 10000 &&
    remoteCode === parseVersionCodeFromTag(cleanRemote)
  ) {
    return false;
  }
  if (Number.isFinite(remoteCode) && remoteCode > 0 && Number.isFinite(currentCode)) {
    if (remoteCode > currentCode) return true;
    if (remoteCode < currentCode) return false;
  }
  if (!cleanRemote || !cleanCurrent || cleanRemote === cleanCurrent) {
    return false;
  }
  const a = cleanCurrent.split('.').map((n) => Number(n) || 0);
  const b = cleanRemote.split('.').map((n) => Number(n) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (bv > av) return true;
    if (bv < av) return false;
  }
  return false;
}

async function fetchVoroaManifest(
  signal?: AbortSignal
): Promise<RemoteAppVersionInfo | null> {
  try {
    const resp = await fetch(`${VOROA_VERSION_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as Partial<RemoteAppVersionInfo>;
    if (!json.apkUrl || typeof json.versionCode !== 'number') {
      return null;
    }
    return {
      versionCode: json.versionCode,
      versionName: String(json.versionName ?? json.versionCode),
      minNativeVersionCode:
        typeof json.minNativeVersionCode === 'number'
          ? json.minNativeVersionCode
          : undefined,
      apkUrl: json.apkUrl,
      webBundleUrl:
        typeof json.webBundleUrl === 'string' && json.webBundleUrl.trim()
          ? json.webBundleUrl.trim()
          : undefined,
      releasePageUrl: json.releasePageUrl || DEFAULT_RELEASE_PAGE_URL,
      notes: json.notes ?? '',
      forceUpdate: Boolean(json.forceUpdate),
    };
  } catch {
    return null;
  }
}

async function fetchGithubLatestRelease(
  signal?: AbortSignal
): Promise<RemoteAppVersionInfo | null> {
  try {
    const resp = await fetch(GITHUB_RELEASES_API_URL, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const tag = json.tag_name ?? json.name ?? '';
    const buildFromTitle = String(json.name ?? '').match(/\(Build\s+(\d+)\)/i)?.[1];
    const parsedFromTag = parseVersionCodeFromTag(tag);
    const versionCode = tag.includes('+')
      ? parsedFromTag
      : Number(buildFromTitle) || parsedFromTag;
    if (!versionCode) return null;

    const apkAsset = (json.assets ?? []).find((a) =>
      String(a.name ?? '').toLowerCase().endsWith('.apk')
    );
    const webBundleAsset = (json.assets ?? []).find((a) => {
      const n = String(a.name ?? '').toLowerCase();
      return n.includes('web-bundle') && n.endsWith('.zip');
    });

    return {
      versionCode,
      versionName: tag.replace(/^v/i, '').split('+')[0] || String(versionCode),
      apkUrl:
        apkAsset?.browser_download_url ||
        json.html_url ||
        DEFAULT_RELEASE_PAGE_URL,
      webBundleUrl: webBundleAsset?.browser_download_url || undefined,
      releasePageUrl: json.html_url || DEFAULT_RELEASE_PAGE_URL,
      notes: (json.body ?? '').trim(),
      forceUpdate: false,
    };
  } catch {
    return null;
  }
}

export async function checkForNativeAppUpdate(
  signal?: AbortSignal
): Promise<AvailableAppUpdate | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  let installedCode = 1;
  let installedName = '1.0';
  let apkNativeCode = 1;
  let supportsWebOta = false;

  try {
    const plugin = getInAppUpdaterPlugin();
    if (typeof plugin.getInstalledBuildState === 'function') {
      const state = await plugin.getInstalledBuildState();
      apkNativeCode = Number(state.apkVersionCode) || 1;
      installedCode =
        Math.max(apkNativeCode, Number(state.activeWebVersionCode) || 0) || 1;
      installedName = state.activeWebVersionName || state.apkVersionName || '1.0';
      supportsWebOta = Boolean(state.supportsWebOta);
    }
  } catch {
    // Fallback to standard App.getInfo() below
  }

  if (apkNativeCode <= 1 && !supportsWebOta) {
    try {
      const info = await App.getInfo();
      installedCode = Number(info.build) || 1;
      apkNativeCode = installedCode;
      installedName = info.version || '1.0';
    } catch {
      // Default baseline when plugin metadata isn't readable
    }
  }

  const [voroaInfo, githubInfo] = await Promise.all([
    fetchVoroaManifest(signal),
    fetchGithubLatestRelease(signal),
  ]);

  const candidates = [voroaInfo, githubInfo].filter(
    (c): c is RemoteAppVersionInfo => c !== null
  );
  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => {
    if (b.versionCode !== a.versionCode) {
      return b.versionCode - a.versionCode;
    }
    const aIsApk = /\.apk(\?|$)/i.test(a.apkUrl);
    const bIsApk = /\.apk(\?|$)/i.test(b.apkUrl);
    return Number(bIsApk) - Number(aIsApk);
  });
  const newest = candidates[0];

  // If highest version came from Voroa manifest with only a releases webpage URL while
  // GitHub Releases has a direct .apk download asset for the same/newer version, prefer the direct .apk!
  const directApkUrl =
    !/\.apk(\?|$)/i.test(newest.apkUrl) &&
    githubInfo &&
    /\.apk(\?|$)/i.test(githubInfo.apkUrl) &&
    githubInfo.versionCode >= newest.versionCode
      ? githubInfo.apkUrl
      : newest.apkUrl;

  const minNativeRequired = voroaInfo?.minNativeVersionCode ?? newest.minNativeVersionCode ?? 14;
  const resolvedWebBundleUrl =
    (githubInfo &&
      githubInfo.versionCode >= newest.versionCode &&
      githubInfo.webBundleUrl) ||
    newest.webBundleUrl ||
    voroaInfo?.webBundleUrl;

  if (
    !isUpdateNewer(
      installedCode,
      installedName,
      newest.versionCode,
      newest.versionName
    )
  ) {
    return null;
  }

  const canUseWebOta =
    supportsWebOta &&
    Boolean(resolvedWebBundleUrl) &&
    apkNativeCode >= minNativeRequired;

  return {
    currentVersionName: installedName,
    currentVersionCode: installedCode,
    latestVersionName: newest.versionName,
    latestVersionCode: newest.versionCode,
    updateKind: canUseWebOta ? 'web_ota' : 'apk',
    downloadUrl: canUseWebOta && resolvedWebBundleUrl ? resolvedWebBundleUrl : directApkUrl,
    webBundleUrl: resolvedWebBundleUrl,
    releasePageUrl: newest.releasePageUrl || DEFAULT_RELEASE_PAGE_URL,
    notes: newest.notes || 'Single-step cumulative update includes all latest improvements.',
    forceUpdate: Boolean(newest.forceUpdate),
  };
}

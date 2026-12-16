import { Capacitor } from '@capacitor/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkForNativeAppUpdate,
  isUpdateNewer,
  parseVersionCodeFromTag,
} from '../appUpdater';

vi.mock('@capacitor/app', () => ({
  App: {
    getInfo: vi.fn(async () => ({
      name: 'Hindusthan Scouts and Guides TG',
      id: 'in.hsgtelangana.attendance',
      build: '1',
      version: '1.0',
    })),
    addListener: vi.fn(),
  },
}));

describe('appUpdater native APK update comparison', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses version codes cleanly from release tags', () => {
    expect(parseVersionCodeFromTag('v1.2+5')).toBe(5);
    expect(parseVersionCodeFromTag('v3')).toBe(3);
    expect(parseVersionCodeFromTag('v1.2.4')).toBe(10204);
    expect(parseVersionCodeFromTag('release')).toBe(0);
  });

  it('detects newer remote build numbers and semantic versions accurately', () => {
    expect(isUpdateNewer(2, '1.1', 3, '1.2')).toBe(true);
    expect(isUpdateNewer(2, '1.1', 2, '1.1')).toBe(false);
    expect(isUpdateNewer(3, '1.2', 2, '1.1')).toBe(false);
    expect(isUpdateNewer(2, '1.1', 2, '1.2')).toBe(true);
    // Same semantic version must not loop when GitHub tag uses synthetic 10200 encoding
    expect(isUpdateNewer(3, '1.2.0', 10200, '1.2.0')).toBe(false);
  });

  it('prefers direct .apk asset URL from GitHub Releases over generic webpage URLs on tie or newer builds', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('app-version.json')) {
        return new Response(
          JSON.stringify({
            versionCode: 4,
            versionName: '1.3',
            apkUrl: 'https://github.com/siddarthpatelkama/hsg/releases',
            notes: 'Latest cumulative updates',
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          tag_name: 'v1.3+4',
          html_url: 'https://github.com/siddarthpatelkama/hsg/releases/tag/v1.3',
          assets: [
            {
              name: 'hsg-telangana-latest.apk',
              browser_download_url:
                'https://github.com/siddarthpatelkama/hsg/releases/download/v1.3/hsg-telangana-latest.apk',
            },
          ],
        }),
        { status: 200 }
      );
    });

    const update = await checkForNativeAppUpdate();
    expect(update).not.toBeNull();
    expect(update?.latestVersionCode).toBe(4);
    expect(update?.downloadUrl).toBe(
      'https://github.com/siddarthpatelkama/hsg/releases/download/v1.3/hsg-telangana-latest.apk'
    );
  });

  it('selects fast web_ota (~1.5 MB zip) when native OTA plugin supports current minNativeVersionCode, and falls back to apk when native upgrade is required', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const g = globalThis as Record<string, unknown>;
    const prevPlugin = g.__hsgInAppUpdaterPlugin;

    try {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('app-version.json')) {
          return new Response(
            JSON.stringify({
              versionCode: 16,
              versionName: '1.3.2',
              minNativeVersionCode: 14,
              apkUrl:
                'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-telangana-latest.apk',
              webBundleUrl:
                'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-web-bundle-latest.zip',
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            tag_name: 'v1.3.2+16',
            assets: [
              {
                name: 'hsg-telangana-latest.apk',
                browser_download_url:
                  'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-telangana-latest.apk',
              },
              {
                name: 'hsg-web-bundle-latest.zip',
                browser_download_url:
                  'https://github.com/siddarthpatelkama/hsg/releases/latest/download/hsg-web-bundle-latest.zip',
              },
            ],
          }),
          { status: 200 }
        );
      });

      // 1. APK build 14 meets minNativeVersionCode 14 -> fast web_ota selected!
      g.__hsgInAppUpdaterPlugin = {
        getInstalledBuildState: async () => ({
          apkVersionCode: 14,
          apkVersionName: '1.3.0',
          activeWebVersionCode: 15,
          activeWebVersionName: '1.3.1',
          supportsWebOta: true,
        }),
      };
      const otaUpdate = await checkForNativeAppUpdate();
      expect(otaUpdate?.updateKind).toBe('web_ota');
      expect(otaUpdate?.currentVersionCode).toBe(15);
      expect(otaUpdate?.downloadUrl).toContain('hsg-web-bundle-latest.zip');

      // 2. Older APK build 13 < minNativeVersionCode 14 -> full APK fallback selected cleanly!
      g.__hsgInAppUpdaterPlugin = {
        getInstalledBuildState: async () => ({
          apkVersionCode: 13,
          apkVersionName: '1.2.10',
          activeWebVersionCode: 13,
          activeWebVersionName: '1.2.10',
          supportsWebOta: true,
        }),
      };
      const apkFallback = await checkForNativeAppUpdate();
      expect(apkFallback?.updateKind).toBe('apk');
      expect(apkFallback?.downloadUrl).toContain('hsg-telangana-latest.apk');
    } finally {
      if (prevPlugin === undefined) {
        delete g.__hsgInAppUpdaterPlugin;
      } else {
        g.__hsgInAppUpdaterPlugin = prevPlugin;
      }
    }
  });
});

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
});

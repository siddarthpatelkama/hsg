import { afterEach, describe, expect, it, vi } from 'vitest';
import { isUpdateNewer, parseVersionCodeFromTag } from '../appUpdater';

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
  });
});

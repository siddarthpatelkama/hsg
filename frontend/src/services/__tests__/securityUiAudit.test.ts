import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectFiles(
  dir: string,
  extensions: string[],
  excludeDirNames: string[] = []
): string[] {
  const results: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (excludeDirNames.includes(entry)) continue;
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      results.push(...collectFiles(fullPath, extensions, excludeDirNames));
    } else if (extensions.some((ext) => entry.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results;
}

const SRC_ROOT = resolve(__dirname, '../..');

describe('Static security & minimalist white theme audit', () => {
  it('contains zero <input type="file"> elements in employee portal components and pages', () => {
    const employeeDirs = [
      join(SRC_ROOT, 'components', 'employee'),
      join(SRC_ROOT, 'pages', 'employee'),
    ];
    const files = employeeDirs.flatMap((d) =>
      collectFiles(d, ['.ts', '.tsx'])
    );
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    const fileInputPattern =
      /<input[^>]*type\s*=\s*(?:["']file["']|\{\s*["']file["']\s*\})|\btype\s*=\s*["']file["']/i;

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (fileInputPattern.test(content)) {
        violations.push(file);
      }
    }

    expect(violations).toEqual([]);
  });

  it('contains zero CSS or Tailwind gradient tokens across frontend source files', () => {
    const files = collectFiles(
      SRC_ROOT,
      ['.ts', '.tsx', '.css'],
      ['__tests__', 'node_modules', 'dist']
    );
    expect(files.length).toBeGreaterThan(0);

    const violations: Array<{ file: string; match: string }> = [];
    const gradientPattern = /bg-gradient-|linear-gradient|radial-gradient/i;

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const m = content.match(gradientPattern);
      if (m) {
        violations.push({ file, match: m[0] });
      }
    }

    expect(violations).toEqual([]);
  });
});

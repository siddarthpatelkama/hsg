import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const VERSION_SOURCE_PATH = path.join(ROOT_DIR, 'version.json');
const FRONTEND_PKG_PATH = path.join(ROOT_DIR, 'frontend', 'package.json');
const APP_VERSION_JSON_PATH = path.join(
  ROOT_DIR,
  'frontend',
  'public',
  'app-version.json'
);
const BUILD_GRADLE_PATH = path.join(
  ROOT_DIR,
  'frontend',
  'android',
  'app',
  'build.gradle'
);

function parseArgs(argv) {
  const result = { check: false, versionName: undefined, versionCode: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      result.check = true;
    } else if (arg === '--version-name' && argv[i + 1]) {
      result.versionName = argv[++i];
    } else if (arg === '--version-code' && argv[i + 1]) {
      result.versionCode = Number(argv[++i]);
    }
  }
  return result;
}

function normalizeSemver(versionName) {
  const parts = String(versionName).trim().replace(/^v/i, '').split('.');
  const major = Number(parts[0]) || 0;
  const minor = Number(parts[1] ?? 0) || 0;
  const patch = Number(parts[2] ?? 0) || 0;
  return `${major}.${minor}.${patch}`;
}

function assertValidManifest(manifest) {
  if (!Number.isInteger(manifest.versionCode) || manifest.versionCode <= 0) {
    throw new Error(`Invalid versionCode in version.json: ${manifest.versionCode}`);
  }
  if (!/^\d+\.\d+(\.\d+)?$/.test(String(manifest.versionName ?? '').trim())) {
    throw new Error(`Invalid versionName in version.json: ${manifest.versionName}`);
  }
  const trustedPrefix = 'https://github.com/siddarthpatelkama/hsg/';
  if (!String(manifest.apkUrl ?? '').startsWith(trustedPrefix)) {
    throw new Error(`apkUrl must stay under ${trustedPrefix}`);
  }
  if (
    manifest.webBundleUrl &&
    !String(manifest.webBundleUrl).startsWith(trustedPrefix)
  ) {
    throw new Error(`webBundleUrl must stay under ${trustedPrefix}`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const rawSource = fs.readFileSync(VERSION_SOURCE_PATH, 'utf8');
  const manifest = JSON.parse(rawSource);

  if (args.versionName) {
    manifest.versionName = String(args.versionName).replace(/^v/i, '').trim();
  }
  if (args.versionCode !== undefined) {
    manifest.versionCode = args.versionCode;
  }

  assertValidManifest(manifest);
  const semver = normalizeSemver(manifest.versionName);

  const expectedAppVersion = `${JSON.stringify(manifest, null, 2)}\n`;
  const currentPkg = JSON.parse(fs.readFileSync(FRONTEND_PKG_PATH, 'utf8'));
  const currentAppVersion = fs.readFileSync(APP_VERSION_JSON_PATH, 'utf8');
  const currentGradle = fs.readFileSync(BUILD_GRADLE_PATH, 'utf8');

  const updatedGradle = currentGradle
    .replace(/(\bversionCode\s+)\d+/, `$1${manifest.versionCode}`)
    .replace(/(\bversionName\s+)"[^"]+"/, `$1"${manifest.versionName}"`);

  if (args.check) {
    const diffs = [];
    if (currentPkg.version !== semver) {
      diffs.push(
        `frontend/package.json version (${currentPkg.version}) != ${semver}`
      );
    }
    if (currentAppVersion.trim() !== expectedAppVersion.trim()) {
      diffs.push('frontend/public/app-version.json does not match version.json');
    }
    if (currentGradle !== updatedGradle) {
      diffs.push(
        'frontend/android/app/build.gradle versionCode/versionName does not match version.json'
      );
    }
    if (diffs.length > 0) {
      console.error('Version check failed:\n- ' + diffs.join('\n- '));
      process.exit(1);
    }
    console.log(
      `Version sync check passed: versionName=${manifest.versionName} (${semver}), versionCode=${manifest.versionCode}`
    );
    return;
  }

  if (args.versionName || args.versionCode !== undefined) {
    fs.writeFileSync(VERSION_SOURCE_PATH, expectedAppVersion, 'utf8');
  }
  currentPkg.version = semver;
  fs.writeFileSync(
    FRONTEND_PKG_PATH,
    `${JSON.stringify(currentPkg, null, 2)}\n`,
    'utf8'
  );
  fs.writeFileSync(APP_VERSION_JSON_PATH, expectedAppVersion, 'utf8');
  fs.writeFileSync(BUILD_GRADLE_PATH, updatedGradle, 'utf8');

  console.log(
    `Synced versionName=${manifest.versionName} (pkg ${semver}), versionCode=${manifest.versionCode}`
  );
}

main();

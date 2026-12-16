package in.hsgtelangana.attendance;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Downloads verified GitHub Release APKs directly inside the app (foreground or background)
 * and launches the native Android Package Installer via FileProvider without opening Chrome.
 */
@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    private static final String EVENT_PROGRESS = "downloadProgress";
    private static final String APK_SUBDIR = "updates";
    private static final String APK_FILENAME = "hsg-telangana-latest.apk";
    private static final String WEB_BUNDLE_FILENAME = "hsg-web-bundle-latest.zip";
    private static final String WEB_OTA_ROOT_DIR = "web-ota";
    private static final String OTA_PREFS_NAME = "HSGWebOtaPrefs";
    private static final String KEY_ACTIVE_WEB_CODE = "activeWebVersionCode";
    private static final String KEY_ACTIVE_WEB_NAME = "activeWebVersionName";
    private static final String KEY_FOR_APK_CODE = "appliedForApkVersionCode";
    private static final String KEY_ACTIVE_WEB_PATH = "activeWebPath";

    private ExecutorService downloadExecutor;
    private final AtomicBoolean isDownloading = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private boolean pendingInstallAfterSettings = false;

    @Override
    public void load() {
        downloadExecutor = Executors.newSingleThreadExecutor();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (pendingInstallAfterSettings && canInstallUnknownApps(getContext())) {
            pendingInstallAfterSettings = false;
            File apkFile = getTargetApkFile(getContext());
            if (apkFile.exists() && apkFile.length() > 100_000L) {
                emitStatus("installing", 100, apkFile.length(), apkFile.length(), null);
                try {
                    launchPackageInstaller(getContext(), apkFile);
                } catch (Exception ex) {
                    emitStatus("error", 0, 0L, 0L, ex.getMessage());
                }
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (downloadExecutor != null) {
            downloadExecutor.shutdownNow();
            downloadExecutor = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getInstalledBuildState(PluginCall call) {
        Context ctx = getContext();
        long apkVersionCode = readApkVersionCode(ctx);
        String apkVersionName = readApkVersionName(ctx);

        SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS_NAME, Activity.MODE_PRIVATE);
        long activeWebCode = otaPrefs.getLong(KEY_ACTIVE_WEB_CODE, 0L);
        String activeWebName = otaPrefs.getString(KEY_ACTIVE_WEB_NAME, "");
        long forApkCode = otaPrefs.getLong(KEY_FOR_APK_CODE, 0L);
        String activeWebPath = otaPrefs.getString(KEY_ACTIVE_WEB_PATH, "");

        boolean otaValid =
            forApkCode == apkVersionCode &&
            activeWebCode > apkVersionCode &&
            activeWebPath != null &&
            !activeWebPath.isEmpty() &&
            new File(activeWebPath, "index.html").exists();

        if (!otaValid && (activeWebCode > 0L || (activeWebPath != null && !activeWebPath.isEmpty()))) {
            otaPrefs.edit().clear().apply();
            ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE)
                .edit()
                .remove(WebView.CAP_SERVER_PATH)
                .apply();
            activeWebCode = apkVersionCode;
            activeWebName = apkVersionName;
        } else if (!otaValid) {
            activeWebCode = apkVersionCode;
            activeWebName = apkVersionName;
        }

        JSObject ret = new JSObject();
        ret.put("apkVersionCode", apkVersionCode);
        ret.put("apkVersionName", apkVersionName);
        ret.put("activeWebVersionCode", activeWebCode);
        ret.put("activeWebVersionName", activeWebName != null && !activeWebName.isEmpty() ? activeWebName : apkVersionName);
        ret.put("supportsWebOta", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startWebOtaUpdate(PluginCall call) {
        String rawUrl = call.getString("bundleUrl", "");
        Integer targetCodeObj = call.getInt("versionCode");
        final long targetCode = targetCodeObj != null ? targetCodeObj.longValue() : 0L;
        final String targetName = call.getString("versionName", String.valueOf(targetCode));

        if (!isTrustedDownloadUrl(rawUrl)) {
            call.reject("Only verified GitHub HTTPS release bundles are permitted for in-app web updates.");
            return;
        }
        if (targetCode <= 0L) {
            call.reject("Invalid target versionCode for web OTA bundle.");
            return;
        }

        if (!isDownloading.compareAndSet(false, true)) {
            JSObject already = new JSObject();
            already.put("started", true);
            already.put("alreadyInProgress", true);
            call.resolve(already);
            return;
        }

        cancelRequested.set(false);
        if (downloadExecutor == null || downloadExecutor.isShutdown()) {
            downloadExecutor = Executors.newSingleThreadExecutor();
        }

        final Context ctx = getContext().getApplicationContext();
        downloadExecutor.execute(() -> runWebOtaTask(ctx, rawUrl, targetCode, targetName));

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", canInstallUnknownApps(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        openUnknownSourcesSettings(getContext());
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        String rawUrl = call.getString("downloadUrl", "");
        if (!isTrustedDownloadUrl(rawUrl)) {
            call.reject("Only verified GitHub HTTPS release URLs are permitted for in-app updates.");
            return;
        }

        if (!isDownloading.compareAndSet(false, true)) {
            JSObject already = new JSObject();
            already.put("started", true);
            already.put("alreadyInProgress", true);
            call.resolve(already);
            return;
        }

        cancelRequested.set(false);
        if (downloadExecutor == null || downloadExecutor.isShutdown()) {
            downloadExecutor = Executors.newSingleThreadExecutor();
        }

        final Context ctx = getContext().getApplicationContext();
        downloadExecutor.execute(() -> runDownloadTask(ctx, rawUrl));

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        Context ctx = getContext();
        File apkFile = getTargetApkFile(ctx);
        if (!apkFile.exists() || apkFile.length() <= 100_000L) {
            call.reject("Downloaded update package was not found. Please download the update first.");
            return;
        }

        if (!canInstallUnknownApps(ctx)) {
            pendingInstallAfterSettings = true;
            openUnknownSourcesSettings(ctx);
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("permissionRequired", true);
            call.resolve(ret);
            return;
        }

        try {
            launchPackageInstaller(ctx, apkFile);
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("permissionRequired", false);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Could not launch Android installer: " + ex.getMessage());
        }
    }

    private void runDownloadTask(Context ctx, String startUrl) {
        File updatesDir = new File(ctx.getCacheDir(), APK_SUBDIR);
        if (!updatesDir.exists() && !updatesDir.mkdirs()) {
            isDownloading.set(false);
            emitStatus("error", 0, 0L, 0L, "Unable to create update cache folder.");
            return;
        }

        File partFile = new File(updatesDir, APK_FILENAME + ".part");
        File finalFile = new File(updatesDir, APK_FILENAME);
        if (partFile.exists()) {
            partFile.delete();
        }

        HttpURLConnection conn = null;
        try {
            emitStatus("downloading", 0, 0L, 0L, null);

            String currentUrl = startUrl;
            int statusCode = 0;
            for (int hop = 0; hop < 6; hop++) {
                if (!isTrustedDownloadUrl(currentUrl)) {
                    throw new SecurityException("Blocked redirect to untrusted update host.");
                }
                if (conn != null) {
                    conn.disconnect();
                }
                URL target = new URL(currentUrl);
                conn = (HttpURLConnection) target.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20_000);
                conn.setReadTimeout(30_000);
                conn.setRequestProperty("User-Agent", "HSG-Telangana-App-Updater/1.0");
                statusCode = conn.getResponseCode();

                if (
                    statusCode == HttpURLConnection.HTTP_MOVED_PERM ||
                    statusCode == HttpURLConnection.HTTP_MOVED_TEMP ||
                    statusCode == HttpURLConnection.HTTP_SEE_OTHER ||
                    statusCode == 307 ||
                    statusCode == 308
                ) {
                    String nextLoc = conn.getHeaderField("Location");
                    if (nextLoc == null || nextLoc.trim().isEmpty()) {
                        throw new IllegalStateException("Empty redirect location from release server.");
                    }
                    currentUrl = new URL(target, nextLoc).toString();
                    continue;
                }
                break;
            }

            if (conn == null || statusCode < 200 || statusCode >= 300) {
                throw new IllegalStateException("Update server returned HTTP " + statusCode + ".");
            }

            long totalBytes = conn.getContentLengthLong();
            long downloaded = 0L;
            long lastEmitMs = 0L;
            byte[] buffer = new byte[16 * 1024];

            try (
                InputStream rawIn = new BufferedInputStream(conn.getInputStream());
                FileOutputStream out = new FileOutputStream(partFile, false)
            ) {
                int read;
                while ((read = rawIn.read(buffer)) != -1) {
                    if (cancelRequested.get()) {
                        throw new InterruptedException("Update download paused.");
                    }
                    out.write(buffer, 0, read);
                    downloaded += read;

                    long nowMs = System.currentTimeMillis();
                    if (nowMs - lastEmitMs >= 250L) {
                        int pct = totalBytes > 0
                            ? (int) Math.min(99L, Math.round((downloaded * 100.0) / totalBytes))
                            : 0;
                        emitStatus("downloading", pct, downloaded, totalBytes, null);
                        lastEmitMs = nowMs;
                    }
                }
                out.getFD().sync();
            }

            if (partFile.length() <= 100_000L) {
                throw new IllegalStateException("Downloaded APK file appears incomplete.");
            }
            if (finalFile.exists()) {
                finalFile.delete();
            }
            if (!partFile.renameTo(finalFile)) {
                throw new IllegalStateException("Failed to finalize downloaded APK package.");
            }

            if (canInstallUnknownApps(ctx)) {
                emitStatus("ready", 100, downloaded, downloaded, null);
                try {
                    launchPackageInstaller(ctx, finalFile);
                } catch (Exception installEx) {
                    emitStatus("ready", 100, downloaded, downloaded, installEx.getMessage());
                }
            } else {
                emitStatus("permission_needed", 100, downloaded, downloaded, null);
            }
        } catch (Exception ex) {
            if (partFile.exists()) {
                partFile.delete();
            }
            emitStatus("error", 0, 0L, 0L, ex.getMessage() != null ? ex.getMessage() : "Download failed.");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            isDownloading.set(false);
        }
    }

    private void runWebOtaTask(Context ctx, String startUrl, long targetCode, String targetName) {
        File updatesDir = new File(ctx.getCacheDir(), APK_SUBDIR);
        if (!updatesDir.exists() && !updatesDir.mkdirs()) {
            isDownloading.set(false);
            emitStatus("error", 0, 0L, 0L, "Unable to create OTA cache folder.");
            return;
        }

        File zipPart = new File(updatesDir, WEB_BUNDLE_FILENAME + ".part");
        File otaRoot = new File(ctx.getFilesDir(), WEB_OTA_ROOT_DIR);
        File stagingDir = new File(otaRoot, "v" + targetCode + "_staging_" + System.currentTimeMillis());
        File liveDir = new File(otaRoot, "v" + targetCode + "_live");

        if (zipPart.exists()) {
            zipPart.delete();
        }

        HttpURLConnection conn = null;
        try {
            emitStatus("downloading", 0, 0L, 0L, null);

            String currentUrl = startUrl;
            int statusCode = 0;
            for (int hop = 0; hop < 6; hop++) {
                if (!isTrustedDownloadUrl(currentUrl)) {
                    throw new SecurityException("Blocked redirect to untrusted OTA bundle host.");
                }
                if (conn != null) {
                    conn.disconnect();
                }
                URL target = new URL(currentUrl);
                conn = (HttpURLConnection) target.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20_000);
                conn.setReadTimeout(30_000);
                conn.setRequestProperty("User-Agent", "HSG-Telangana-OTA-Updater/1.0");
                statusCode = conn.getResponseCode();

                if (
                    statusCode == HttpURLConnection.HTTP_MOVED_PERM ||
                    statusCode == HttpURLConnection.HTTP_MOVED_TEMP ||
                    statusCode == HttpURLConnection.HTTP_SEE_OTHER ||
                    statusCode == 307 ||
                    statusCode == 308
                ) {
                    String nextLoc = conn.getHeaderField("Location");
                    if (nextLoc == null || nextLoc.trim().isEmpty()) {
                        throw new IllegalStateException("Empty redirect location for OTA bundle.");
                    }
                    currentUrl = new URL(target, nextLoc).toString();
                    continue;
                }
                break;
            }

            if (conn == null || statusCode < 200 || statusCode >= 300) {
                throw new IllegalStateException("OTA bundle server returned HTTP " + statusCode + ".");
            }

            long totalBytes = conn.getContentLengthLong();
            long downloaded = 0L;
            long lastEmitMs = 0L;
            byte[] buffer = new byte[16 * 1024];

            try (
                InputStream rawIn = new BufferedInputStream(conn.getInputStream());
                FileOutputStream out = new FileOutputStream(zipPart, false)
            ) {
                int read;
                while ((read = rawIn.read(buffer)) != -1) {
                    if (cancelRequested.get()) {
                        throw new InterruptedException("OTA download cancelled.");
                    }
                    out.write(buffer, 0, read);
                    downloaded += read;

                    long nowMs = System.currentTimeMillis();
                    if (nowMs - lastEmitMs >= 150L) {
                        int pct = totalBytes > 0
                            ? (int) Math.min(95L, Math.round((downloaded * 95.0) / totalBytes))
                            : 0;
                        emitStatus("downloading", pct, downloaded, totalBytes, null);
                        lastEmitMs = nowMs;
                    }
                }
                out.getFD().sync();
            }

            if (zipPart.length() < 10_000L) {
                throw new IllegalStateException("Downloaded web bundle archive appears incomplete.");
            }

            emitStatus("applying", 96, downloaded, downloaded, null);

            deleteRecursively(stagingDir);
            if (!stagingDir.mkdirs()) {
                throw new IllegalStateException("Failed to prepare OTA staging folder.");
            }

            unzipSafely(zipPart, stagingDir);
            zipPart.delete();

            File indexHtml = new File(stagingDir, "index.html");
            File assetsDir = new File(stagingDir, "assets");
            if (!indexHtml.exists() || !assetsDir.isDirectory()) {
                throw new IllegalStateException("Extracted OTA bundle is missing index.html or assets.");
            }

            // Preserve locally bundled MediaPipe WASM/model files without re-downloading ~32 MB
            File stagedTask = new File(new File(stagingDir, "mediapipe"), "face_landmarker.task");
            if (!stagedTask.exists()) {
                copyAssetTree(ctx.getAssets(), "public/mediapipe", new File(stagingDir, "mediapipe"));
            }

            deleteRecursively(liveDir);
            if (!stagingDir.renameTo(liveDir)) {
                throw new IllegalStateException("Failed to activate extracted OTA bundle.");
            }

            long apkVersionCode = readApkVersionCode(ctx);
            String livePath = liveDir.getAbsolutePath();

            ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE)
                .edit()
                .putString(WebView.CAP_SERVER_PATH, livePath)
                .apply();

            ctx.getSharedPreferences(OTA_PREFS_NAME, Activity.MODE_PRIVATE)
                .edit()
                .putLong(KEY_ACTIVE_WEB_CODE, targetCode)
                .putString(KEY_ACTIVE_WEB_NAME, targetName != null ? targetName : String.valueOf(targetCode))
                .putLong(KEY_FOR_APK_CODE, apkVersionCode)
                .putString(KEY_ACTIVE_WEB_PATH, livePath)
                .apply();

            cleanupOldOtaFolders(otaRoot, liveDir.getName());

            emitStatus("installing", 100, downloaded, downloaded, null);
            Activity activity = getActivity();
            if (activity != null && getBridge() != null) {
                activity.runOnUiThread(() -> {
                    if (getBridge() != null) {
                        getBridge().setServerBasePath(livePath);
                    }
                });
            }
        } catch (Exception ex) {
            zipPart.delete();
            deleteRecursively(stagingDir);
            emitStatus("error", 0, 0L, 0L, ex.getMessage() != null ? ex.getMessage() : "Live web update failed.");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            isDownloading.set(false);
        }
    }

    private static long readApkVersionCode(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception ignored) {
            return 1L;
        }
    }

    private static String readApkVersionName(Context ctx) {
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0";
        } catch (Exception ignored) {
            return "1.0";
        }
    }

    private static void unzipSafely(File zipFile, File targetDir) throws IOException {
        String targetCanonical = targetDir.getCanonicalPath();
        byte[] buffer = new byte[16 * 1024];
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String entryName = entry.getName();
                if (entryName == null || entryName.trim().isEmpty()) {
                    zis.closeEntry();
                    continue;
                }
                File outFile = new File(targetDir, entryName);
                String entryCanonical = outFile.getCanonicalPath();
                if (!entryCanonical.equals(targetCanonical) && !entryCanonical.startsWith(targetCanonical + File.separator)) {
                    throw new SecurityException("Blocked unsafe ZIP entry path: " + entryName);
                }
                if (entry.isDirectory()) {
                    if (!outFile.exists() && !outFile.mkdirs()) {
                        throw new IOException("Failed to create OTA directory: " + entryName);
                    }
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        throw new IOException("Failed to create OTA parent directory: " + entryName);
                    }
                    try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                        int count;
                        while ((count = zis.read(buffer)) != -1) {
                            fos.write(buffer, 0, count);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static void copyAssetTree(AssetManager assets, String assetPath, File destDir) throws IOException {
        String[] children = assets.list(assetPath);
        if (children == null || children.length == 0) {
            File parent = destDir.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("Failed to create parent folder for MediaPipe asset.");
            }
            try (InputStream in = assets.open(assetPath); FileOutputStream out = new FileOutputStream(destDir, false)) {
                byte[] buf = new byte[16 * 1024];
                int len;
                while ((len = in.read(buf)) != -1) {
                    out.write(buf, 0, len);
                }
            }
            return;
        }
        if (!destDir.exists() && !destDir.mkdirs()) {
            throw new IOException("Failed to create folder for MediaPipe asset tree.");
        }
        for (String child : children) {
            copyAssetTree(assets, assetPath + "/" + child, new File(destDir, child));
        }
    }

    private static void cleanupOldOtaFolders(File otaRoot, String activeFolderName) {
        File[] list = otaRoot.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (!f.getName().equals(activeFolderName)) {
                deleteRecursively(f);
            }
        }
    }

    private static void deleteRecursively(File fileOrDir) {
        if (fileOrDir == null || !fileOrDir.exists()) return;
        if (fileOrDir.isDirectory()) {
            File[] children = fileOrDir.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        fileOrDir.delete();
    }

    private void emitStatus(
        String status,
        int progressPct,
        long downloadedBytes,
        long totalBytes,
        String errorMessage
    ) {
        JSObject payload = new JSObject();
        payload.put("status", status);
        payload.put("progressPct", progressPct);
        payload.put("downloadedBytes", downloadedBytes);
        payload.put("totalBytes", totalBytes);
        if (errorMessage != null && !errorMessage.isEmpty()) {
            payload.put("error", errorMessage);
        }
        notifyListeners(EVENT_PROGRESS, payload);
    }

    private static File getTargetApkFile(Context ctx) {
        return new File(new File(ctx.getCacheDir(), APK_SUBDIR), APK_FILENAME);
    }

    private static boolean canInstallUnknownApps(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        PackageManager pm = ctx.getPackageManager();
        return pm != null && pm.canRequestPackageInstalls();
    }

    private static void openUnknownSourcesSettings(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + ctx.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
    }

    private static void launchPackageInstaller(Context ctx, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(
            ctx,
            ctx.getPackageName() + ".fileprovider",
            apkFile
        );
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ctx.startActivity(intent);
    }

    private static boolean isTrustedDownloadUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null) return false;
            String lower = host.toLowerCase(Locale.US);
            return (
                "github.com".equals(lower) ||
                "objects.githubusercontent.com".equals(lower) ||
                lower.endsWith(".githubusercontent.com")
            );
        } catch (Exception ignored) {
            return false;
        }
    }
}

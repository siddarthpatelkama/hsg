package in.hsgtelangana.attendance;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Downloads verified GitHub Release APKs directly inside the app (foreground or background)
 * and launches the native Android Package Installer via FileProvider without opening Chrome.
 */
@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    private static final String EVENT_PROGRESS = "downloadProgress";
    private static final String APK_SUBDIR = "updates";
    private static final String APK_FILENAME = "hsg-telangana-latest.apk";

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

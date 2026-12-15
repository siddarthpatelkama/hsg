package in.hsgtelangana.attendance;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

@CapacitorPlugin(name = "OfflineVault")
public class OfflineVaultPlugin extends Plugin {

    private static final String KEY_ALIAS = "hsg_offline_vault_ecdsa_v1";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String PREF_ANCHOR = "hsg_offline_time_anchor";
    private static final String PREF_QUEUE = "hsg_offline_vault_queue";
    private static final String PREF_CACHE = "hsg_offline_state_cache";
    private static final long MAX_WALL_DRIFT_MS = 180_000L;

    @PluginMethod
    public void anchorServerTime(PluginCall call) {
        Double serverUtcObj = call.getDouble("serverUtcMs");
        if (serverUtcObj == null || serverUtcObj <= 0) {
            call.reject("serverUtcMs is required.");
            return;
        }
        long serverUtcMs = serverUtcObj.longValue();
        long elapsedMs = SystemClock.elapsedRealtime();
        long wallMs = System.currentTimeMillis();

        SharedPreferences prefs = getContext().getSharedPreferences(PREF_ANCHOR, Context.MODE_PRIVATE);
        prefs.edit()
            .putLong("serverUtcMs", serverUtcMs)
            .putLong("elapsedMs", elapsedMs)
            .putLong("wallMs", wallMs)
            .apply();

        JSObject ret = new JSObject();
        ret.put("anchored", true);
        ret.put("serverUtcMs", serverUtcMs);
        ret.put("elapsedMs", elapsedMs);
        call.resolve(ret);
    }

    @PluginMethod
    public void getDeviceIntegrityState(PluginCall call) {
        try {
            String pubkeyB64 = ensureSigningKeyAndGetPubkeyBase64();
            boolean autoTime = isAutoTimeEnabled();
            long elapsedMs = SystemClock.elapsedRealtime();
            SharedPreferences prefs = getContext().getSharedPreferences(PREF_ANCHOR, Context.MODE_PRIVATE);
            long anchorServerMs = prefs.getLong("serverUtcMs", 0L);
            long anchorElapsedMs = prefs.getLong("elapsedMs", -1L);
            boolean sameBoot = anchorServerMs > 0 && anchorElapsedMs >= 0 && elapsedMs >= anchorElapsedMs;
            long estimatedUtcMs = sameBoot ? (anchorServerMs + (elapsedMs - anchorElapsedMs)) : System.currentTimeMillis();
            long driftMs = sameBoot ? Math.abs(System.currentTimeMillis() - estimatedUtcMs) : 0L;

            JSObject ret = new JSObject();
            ret.put("pubkeyB64", pubkeyB64);
            ret.put("autoTimeEnabled", autoTime);
            ret.put("sameBootSession", sameBoot);
            ret.put("monotonicElapsedMs", elapsedMs);
            ret.put("estimatedUtcMs", estimatedUtcMs);
            ret.put("clockDriftMs", driftMs);
            ret.put("clockTamperSuspected", !autoTime || (sameBoot && driftMs > MAX_WALL_DRIFT_MS));
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Unable to inspect Android Keystore integrity state: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void sealAndQueuePunch(PluginCall call) {
        String id = call.getString("id");
        String employeeId = call.getString("employeeId");
        String action = call.getString("action");
        String schoolId = call.getString("schoolId");
        String attendanceType = call.getString("attendanceType");
        String attendanceDateIst = call.getString("attendanceDateIst");
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        Double accuracy = call.getDouble("accuracy");
        Boolean isMockGps = call.getBoolean("isMockGps", false);
        String photoBase64 = call.getString("photoBase64");

        if (id == null || employeeId == null || action == null || schoolId == null || attendanceType == null || lat == null || lng == null || accuracy == null || photoBase64 == null) {
            call.reject("Incomplete offline punch payload.");
            return;
        }

        try {
            byte[] photoBytes = decodeBase64Photo(photoBase64);
            if (photoBytes.length < 200) {
                call.reject("Offline selfie image bytes were incomplete.");
                return;
            }

            File vaultDir = new File(getContext().getFilesDir(), "hsg_offline_vault");
            if (!vaultDir.exists()) {
                vaultDir.mkdirs();
            }
            File photoFile = new File(vaultDir, id + ".jpg");
            try (FileOutputStream fos = new FileOutputStream(photoFile)) {
                fos.write(photoBytes);
            }

            MessageDigest md = MessageDigest.getInstance("SHA-256");
            String selfieSha256 = toHex(md.digest(photoBytes));

            SharedPreferences anchorPrefs = getContext().getSharedPreferences(PREF_ANCHOR, Context.MODE_PRIVATE);
            long anchorServerMs = anchorPrefs.getLong("serverUtcMs", 0L);
            long anchorElapsedMs = anchorPrefs.getLong("elapsedMs", -1L);
            long nowWallMs = System.currentTimeMillis();
            long nowElapsedMs = SystemClock.elapsedRealtime();

            boolean sameBoot = anchorServerMs > 0 && anchorElapsedMs >= 0 && nowElapsedMs >= anchorElapsedMs;
            long estimatedUtcMs = sameBoot ? (anchorServerMs + (nowElapsedMs - anchorElapsedMs)) : nowWallMs;
            long driftMs = sameBoot ? Math.abs(nowWallMs - estimatedUtcMs) : 0L;
            boolean autoTime = isAutoTimeEnabled();

            SharedPreferences qPrefs = getContext().getSharedPreferences(PREF_QUEUE, Context.MODE_PRIVATE);
            long lastCapturedMs = qPrefs.getLong("lastCapturedUtcMs", 0L);
            long capturedUtcMs = sameBoot ? estimatedUtcMs : nowWallMs;
            boolean backwardClock = capturedUtcMs + 60_000L < lastCapturedMs;
            boolean clockTamperSuspected = !autoTime || backwardClock || (sameBoot && driftMs > MAX_WALL_DRIFT_MS);

            String effectiveDateIst = attendanceDateIst;
            if (effectiveDateIst == null || effectiveDateIst.trim().isEmpty()) {
                SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
                df.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
                effectiveDateIst = df.format(new Date(capturedUtcMs));
            }

            SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            isoFmt.setTimeZone(TimeZone.getTimeZone("UTC"));
            String capturedIso = isoFmt.format(new Date(capturedUtcMs));

            String canonicalPayload = id + "|" + employeeId + "|" + action + "|" + schoolId + "|"
                + effectiveDateIst + "|" + capturedUtcMs + "|" + nowElapsedMs + "|"
                + String.format(Locale.US, "%.6f|%.6f", lat, lng) + "|" + selfieSha256;

            String pubkeyB64 = ensureSigningKeyAndGetPubkeyBase64();
            String signatureB64 = signCanonicalString(canonicalPayload);

            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("employeeId", employeeId);
            item.put("action", action);
            item.put("schoolId", schoolId);
            item.put("attendanceType", attendanceType);
            item.put("attendanceDateIst", effectiveDateIst);
            item.put("lat", lat);
            item.put("lng", lng);
            item.put("accuracy", accuracy);
            item.put("isMockGps", Boolean.TRUE.equals(isMockGps));
            item.put("capturedAtDeviceIso", capturedIso);
            item.put("capturedAtDeviceMs", capturedUtcMs);
            item.put("deviceMonotonicUptimeMs", nowElapsedMs);
            item.put("clockTamperSuspected", clockTamperSuspected);
            item.put("autoTimeEnabled", autoTime);
            item.put("selfieSha256", selfieSha256);
            item.put("photoFileName", id + ".jpg");
            item.put("signatureB64", signatureB64);
            item.put("devicePubkeyB64", pubkeyB64);
            item.put("aiLivenessStatus", call.getString("aiLivenessStatus", "passed"));
            item.put("aiLivenessScore", call.getDouble("aiLivenessScore", 0.9));
            item.put("aiLivenessFlagsJson", call.getString("aiLivenessFlagsJson", "[]"));
            item.put("antiCheatFlagsJson", call.getString("antiCheatFlagsJson", "[]"));

            JSONArray arr = readQueueArray(qPrefs);
            arr.put(item);
            qPrefs.edit()
                .putString("items", arr.toString())
                .putLong("lastCapturedUtcMs", Math.max(lastCapturedMs, capturedUtcMs))
                .apply();

            JSObject ret = JSObject.fromJSONObject(item);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Failed to seal and queue offline attendance: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void listQueuedPunches(PluginCall call) {
        try {
            SharedPreferences qPrefs = getContext().getSharedPreferences(PREF_QUEUE, Context.MODE_PRIVATE);
            JSONArray arr = readQueueArray(qPrefs);
            JSArray out = new JSArray();
            for (int i = 0; i < arr.length(); i++) {
                out.put(JSObject.fromJSONObject(arr.getJSONObject(i)));
            }
            JSObject ret = new JSObject();
            ret.put("punches", out);
            ret.put("devicePubkeyB64", ensureSigningKeyAndGetPubkeyBase64());
            ret.put("autoTimeEnabled", isAutoTimeEnabled());
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Unable to read offline attendance vault: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void getQueuedPunchPhoto(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.trim().isEmpty()) {
            call.reject("Punch id is required.");
            return;
        }
        File vaultDir = new File(getContext().getFilesDir(), "hsg_offline_vault");
        File photoFile = new File(vaultDir, id + ".jpg");
        if (!photoFile.exists()) {
            call.reject("Offline queued selfie file was not found.");
            return;
        }
        try (FileInputStream fis = new FileInputStream(photoFile);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) > 0) {
                bos.write(buf, 0, n);
            }
            String b64 = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            JSObject ret = new JSObject();
            ret.put("photoDataUrl", "data:image/jpeg;base64," + b64);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Failed reading offline queued selfie: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void removeQueuedPunch(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.trim().isEmpty()) {
            call.reject("Punch id is required.");
            return;
        }
        try {
            File vaultDir = new File(getContext().getFilesDir(), "hsg_offline_vault");
            File photoFile = new File(vaultDir, id + ".jpg");
            if (photoFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                photoFile.delete();
            }
            SharedPreferences qPrefs = getContext().getSharedPreferences(PREF_QUEUE, Context.MODE_PRIVATE);
            JSONArray arr = readQueueArray(qPrefs);
            JSONArray next = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                if (!id.equals(obj.optString("id"))) {
                    next.put(obj);
                }
            }
            qPrefs.edit().putString("items", next.toString()).apply();

            JSObject ret = new JSObject();
            ret.put("removed", true);
            ret.put("remaining", next.length());
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Failed removing queued punch: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void saveOfflineCache(PluginCall call) {
        String payloadJson = call.getString("payloadJson");
        if (payloadJson == null) {
            call.reject("payloadJson is required.");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(PREF_CACHE, Context.MODE_PRIVATE);
        prefs.edit().putString("cache", payloadJson).apply();
        JSObject ret = new JSObject();
        ret.put("saved", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void loadOfflineCache(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREF_CACHE, Context.MODE_PRIVATE);
        String raw = prefs.getString("cache", null);
        JSObject ret = new JSObject();
        ret.put("payloadJson", raw);
        call.resolve(ret);
    }

    private boolean isAutoTimeEnabled() {
        try {
            return Settings.Global.getInt(getContext().getContentResolver(), Settings.Global.AUTO_TIME, 0) == 1;
        } catch (Exception ignored) {
            return true;
        }
    }

    private byte[] decodeBase64Photo(String raw) {
        String clean = raw.trim();
        int commaIdx = clean.indexOf(',');
        if (clean.startsWith("data:") && commaIdx != -1) {
            clean = clean.substring(commaIdx + 1);
        }
        return Base64.decode(clean, Base64.DEFAULT);
    }

    private JSONArray readQueueArray(SharedPreferences prefs) {
        String raw = prefs.getString("items", "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    private synchronized String ensureSigningKeyAndGetPubkeyBase64() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(KEY_ALIAS)) {
            KeyPairGenerator kpg = KeyPairGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_EC,
                ANDROID_KEYSTORE
            );
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build();
            kpg.initialize(spec);
            KeyPair kp = kpg.generateKeyPair();
            return Base64.encodeToString(kp.getPublic().getEncoded(), Base64.NO_WRAP);
        }
        java.security.cert.Certificate cert = ks.getCertificate(KEY_ALIAS);
        return Base64.encodeToString(cert.getPublicKey().getEncoded(), Base64.NO_WRAP);
    }

    private String signCanonicalString(String payload) throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        PrivateKey privateKey = (PrivateKey) ks.getKey(KEY_ALIAS, null);
        Signature sig = Signature.getInstance("SHA256withECDSA");
        sig.initSign(privateKey);
        sig.update(payload.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(sig.sign(), Base64.NO_WRAP);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }
}

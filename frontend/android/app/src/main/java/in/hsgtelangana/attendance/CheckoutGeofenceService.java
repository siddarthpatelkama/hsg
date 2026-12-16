package in.hsgtelangana.attendance;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground location guard active only on working days between 15:25 and 16:40 IST
 * when the staff member has checked in but not yet checked out.
 * Triggers backend Firebase FCM push notification when distance from campus approaches 200 m.
 */
public class CheckoutGeofenceService extends Service {

    public static final String ACTION_START = "in.hsgtelangana.attendance.ACTION_START_CHECKOUT_MONITOR";
    public static final String ACTION_STOP = "in.hsgtelangana.attendance.ACTION_STOP_CHECKOUT_MONITOR";

    private static final String GUARD_CHANNEL_ID = "hsg_checkout_guard";
    private static final int FOREGROUND_NOTIF_ID = 4309;
    private static final float DEFAULT_THRESHOLD_METERS = 155f;
    private static final long MIN_ALERT_COOLDOWN_MS = 10 * 60 * 1000L;

    private LocationManager locationManager;
    private LocationListener locationListener;
    private ExecutorService networkExecutor;
    private boolean isForegroundStarted = false;

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        networkExecutor = Executors.newSingleThreadExecutor();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopMonitoringAndSelf();
            return START_NOT_STICKY;
        }

        if (!hasAnyLocationPermission(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        SharedPreferences prefs = getSharedPreferences(
            ReminderBroadcastReceiver.PREF_REMINDERS,
            Context.MODE_PRIVATE
        );

        String todayIst = getTodayIstDate();
        if (!isMonitoringEligibleToday(prefs, todayIst) || !isWithinMonitorTimeWindowIst()) {
            stopMonitoringAndSelf();
            return START_NOT_STICKY;
        }

        String schoolName = prefs.getString("monitor_school_name", "Assigned Campus");
        Notification notification = buildGuardNotification(schoolName);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    FOREGROUND_NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
            } else {
                startForeground(FOREGROUND_NOTIF_ID, notification);
            }
            isForegroundStarted = true;
        } catch (Exception ex) {
            stopSelf();
            return START_NOT_STICKY;
        }

        startLocationUpdates();
        return START_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        stopLocationUpdates();
        if (networkExecutor != null) {
            networkExecutor.shutdownNow();
            networkExecutor = null;
        }
        super.onDestroy();
    }

    public static boolean hasAnyLocationPermission(Context context) {
        boolean fine = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        return fine || coarse;
    }

    public static boolean isMonitoringEligibleToday(SharedPreferences prefs, String todayIst) {
        String monitorDate = prefs.getString("monitor_date_ist", "");
        boolean isWorkingDay = prefs.getBoolean("monitor_is_working_day", false);
        boolean checkedIn = prefs.getBoolean("monitor_checked_in", false);
        boolean checkedOut = prefs.getBoolean("monitor_checked_out", false)
            || prefs.getBoolean("completed_checkout_" + todayIst, false);
        double schoolLat = Double.longBitsToDouble(prefs.getLong("monitor_school_lat_bits", 0L));
        double schoolLng = Double.longBitsToDouble(prefs.getLong("monitor_school_lng_bits", 0L));
        String backendUrl = prefs.getString("monitor_backend_url", "");
        String authToken = prefs.getString("monitor_auth_token", "");

        if (!todayIst.equals(monitorDate)) return false;
        if (!isWorkingDay || !checkedIn || checkedOut) return false;
        if (Math.abs(schoolLat) < 0.001 || Math.abs(schoolLng) < 0.001) return false;
        return !backendUrl.isEmpty() && !authToken.isEmpty();
    }

    public static boolean isWithinMonitorTimeWindowIst() {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
        int minutesOfDay = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
        // Active from 15:25 IST through 16:40 IST so 15:30–16:35 departures trigger before 200 m.
        return minutesOfDay >= (15 * 60 + 25) && minutesOfDay <= (16 * 60 + 40);
    }

    private static String getTodayIstDate() {
        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        df.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        return df.format(new Date());
    }

    private Notification buildGuardNotification(String schoolName) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel guardChannel = new NotificationChannel(
                GUARD_CHANNEL_ID,
                "HSG Check-Out Departure Guard",
                NotificationManager.IMPORTANCE_LOW
            );
            guardChannel.setDescription("Active between 3:30 PM and 4:35 PM while waiting for verified Check-Out.");
            nm.createNotificationChannel(guardChannel);
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 4308, launchIntent, pendingFlags);

        return new NotificationCompat.Builder(this, GUARD_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Check-Out Reminder Active")
            .setContentText("Monitoring departure near " + schoolName + " until 4:35 PM IST.")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(contentIntent)
            .build();
    }

    private void startLocationUpdates() {
        if (locationManager == null) return;
        stopLocationUpdates();

        locationListener = new LocationListener() {
            @Override
            public void onLocationChanged(@NonNull Location location) {
                evaluateLocation(location);
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {}

            @Override
            public void onProviderEnabled(@NonNull String provider) {}

            @Override
            public void onProviderDisabled(@NonNull String provider) {}
        };

        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    20_000L,
                    15f,
                    locationListener,
                    Looper.getMainLooper()
                );
                Location lastGps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (lastGps != null) {
                    evaluateLocation(lastGps);
                }
            }
        } catch (SecurityException | IllegalArgumentException ignored) {}

        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    25_000L,
                    20f,
                    locationListener,
                    Looper.getMainLooper()
                );
            }
        } catch (SecurityException | IllegalArgumentException ignored) {}
    }

    private void stopLocationUpdates() {
        if (locationManager != null && locationListener != null) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (Exception ignored) {}
        }
        locationListener = null;
    }

    private void stopMonitoringAndSelf() {
        stopLocationUpdates();
        if (isForegroundStarted) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
            } catch (Exception ignored) {}
            isForegroundStarted = false;
        }
        stopSelf();
    }

    private void evaluateLocation(Location location) {
        if (location == null) return;
        if (location.hasAccuracy() && location.getAccuracy() > 120f) {
            return;
        }

        SharedPreferences prefs = getSharedPreferences(
            ReminderBroadcastReceiver.PREF_REMINDERS,
            Context.MODE_PRIVATE
        );
        String todayIst = getTodayIstDate();

        if (!isMonitoringEligibleToday(prefs, todayIst) || !isWithinMonitorTimeWindowIst()) {
            stopMonitoringAndSelf();
            return;
        }

        double schoolLat = Double.longBitsToDouble(prefs.getLong("monitor_school_lat_bits", 0L));
        double schoolLng = Double.longBitsToDouble(prefs.getLong("monitor_school_lng_bits", 0L));
        float thresholdMeters = prefs.getFloat("monitor_threshold_meters", DEFAULT_THRESHOLD_METERS);
        if (thresholdMeters < 80f || thresholdMeters >= 200f) {
            thresholdMeters = DEFAULT_THRESHOLD_METERS;
        }

        float[] results = new float[1];
        Location.distanceBetween(
            location.getLatitude(),
            location.getLongitude(),
            schoolLat,
            schoolLng,
            results
        );
        float distanceMeters = results[0];

        if (distanceMeters < thresholdMeters || distanceMeters > 50_000f) {
            return;
        }

        String lastSentDate = prefs.getString("last_proximity_push_date", "");
        long lastSentMs = prefs.getLong("last_proximity_push_ms", 0L);
        long nowMs = System.currentTimeMillis();
        if (todayIst.equals(lastSentDate) && (nowMs - lastSentMs) < MIN_ALERT_COOLDOWN_MS) {
            return;
        }

        prefs.edit()
            .putString("last_proximity_push_date", todayIst)
            .putLong("last_proximity_push_ms", nowMs)
            .apply();

        String backendUrl = prefs.getString("monitor_backend_url", "");
        String authToken = prefs.getString("monitor_auth_token", "");
        String schoolName = prefs.getString("monitor_school_name", "Assigned Campus");

        dispatchFirebaseProximityPush(backendUrl, authToken, distanceMeters, schoolName);
    }

    private void dispatchFirebaseProximityPush(
        final String backendUrl,
        final String authToken,
        final float distanceMeters,
        final String schoolName
    ) {
        if (networkExecutor == null || networkExecutor.isShutdown()) return;
        networkExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String cleanBase = backendUrl.endsWith("/")
                    ? backendUrl.substring(0, backendUrl.length() - 1)
                    : backendUrl;
                URL endpoint = new URL(cleanBase + "/api/staff/checkout-proximity-alert");
                conn = (HttpURLConnection) endpoint.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(15_000);
                conn.setReadTimeout(15_000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("Authorization", "Bearer " + authToken);

                JSONObject payload = new JSONObject();
                payload.put("distanceMeters", Math.round(distanceMeters * 100.0) / 100.0);
                payload.put("schoolName", schoolName);

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
                // Non-blocking: backend handles dedupe & FCM dispatch cleanly when online
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }
}

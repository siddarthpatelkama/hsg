package in.hsgtelangana.attendance;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public class ReminderBroadcastReceiver extends BroadcastReceiver {

    public static final String CHANNEL_ID = "hsg_attendance_reminders";
    public static final String PREF_REMINDERS = "hsg_local_reminder_state";
    public static final String EXTRA_KIND = "reminder_kind";
    public static final String EXTRA_TITLE = "reminder_title";
    public static final String EXTRA_BODY = "reminder_body";
    public static final String EXTRA_NOTIF_ID = "notif_id";

    public static final String KIND_START_CHECKOUT_MONITOR = "start_checkout_monitor";
    public static final String KIND_STOP_CHECKOUT_MONITOR = "stop_checkout_monitor";

    @Override
    public void onReceive(Context context, Intent intent) {
        String kind = intent.getStringExtra(EXTRA_KIND);
        if (KIND_STOP_CHECKOUT_MONITOR.equals(kind)) {
            context.stopService(new Intent(context, CheckoutGeofenceService.class));
            return;
        }

        if (!KIND_START_CHECKOUT_MONITOR.equals(kind)) {
            // Timed text reminders (8:30, 9:00, 9:15, 9:28, 3:35, 4:30) are handled solely by Firebase FCM.
            return;
        }

        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        df.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        String todayIst = df.format(new Date());

        SharedPreferences prefs = context.getSharedPreferences(PREF_REMINDERS, Context.MODE_PRIVATE);
        if (isSkipDate(prefs, todayIst)) {
            context.stopService(new Intent(context, CheckoutGeofenceService.class));
            return;
        }

        if (
            CheckoutGeofenceService.hasAnyLocationPermission(context)
            && CheckoutGeofenceService.isMonitoringEligibleToday(prefs, todayIst)
            && CheckoutGeofenceService.isWithinMonitorTimeWindowIst()
        ) {
            Intent svc = new Intent(context, CheckoutGeofenceService.class);
            svc.setAction(CheckoutGeofenceService.ACTION_START);
            try {
                ContextCompat.startForegroundService(context, svc);
            } catch (Exception ignored) {
                // Background start restricted on OS when background location permission is not All-The-Time
            }
        }
    }

    private static boolean isSkipDate(SharedPreferences prefs, String todayIst) {
        String skipJson = prefs.getString("skipDatesJson", "[]");
        try {
            JSONArray arr = new JSONArray(skipJson);
            for (int i = 0; i < arr.length(); i++) {
                if (todayIst.equals(arr.optString(i))) {
                    return true;
                }
            }
        } catch (Exception ignored) {}

        java.util.Calendar cal = java.util.Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
        if (cal.get(java.util.Calendar.DAY_OF_WEEK) == java.util.Calendar.SUNDAY) {
            String workingJson = prefs.getString("workingOverridesJson", "[]");
            try {
                JSONArray arr = new JSONArray(workingJson);
                for (int i = 0; i < arr.length(); i++) {
                    if (todayIst.equals(arr.optString(i))) {
                        return false;
                    }
                }
            } catch (Exception ignored) {}
            return true;
        }
        return false;
    }

    public static void ensureNotificationChannel(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "HSG Attendance Reminders",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Firebase Cloud Messaging reminders & departure alerts for HSG Telangana");
        nm.createNotificationChannel(channel);
    }

    public static void dispatchNotification(Context context, String title, String body, int notifId) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureNotificationChannel(context);

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent contentIntent = PendingIntent.getActivity(context, notifId, launchIntent, pendingFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title != null ? title : "HSG Telangana Attendance")
            .setContentText(body != null ? body : "Please open the portal to verify today's attendance.")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : "Please open the portal to verify today's attendance."))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        nm.notify(notifId, builder.build());
    }
}

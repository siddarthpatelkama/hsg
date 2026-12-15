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

    @Override
    public void onReceive(Context context, Intent intent) {
        String kind = intent.getStringExtra(EXTRA_KIND);
        if (kind == null) kind = "checkin";

        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        df.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
        String todayIst = df.format(new Date());

        // Check skip dates (Holidays, Sundays & Approved Leaves synced locally)
        SharedPreferences prefs = context.getSharedPreferences(PREF_REMINDERS, Context.MODE_PRIVATE);
        if (prefs.getBoolean("completed_" + kind + "_" + todayIst, false)) {
            return;
        }
        String skipJson = prefs.getString("skipDatesJson", "[]");
        try {
            JSONArray arr = new JSONArray(skipJson);
            for (int i = 0; i < arr.length(); i++) {
                if (todayIst.equals(arr.optString(i))) {
                    return;
                }
            }
        } catch (Exception ignored) {
            // proceed cleanly if skip list unparseable
        }

        // Skip Sundays unless explicitly marked as working override in activeDates
        java.util.Calendar cal = java.util.Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
        if (cal.get(java.util.Calendar.DAY_OF_WEEK) == java.util.Calendar.SUNDAY) {
            String workingJson = prefs.getString("workingOverridesJson", "[]");
            boolean isWorkingSunday = false;
            try {
                JSONArray arr = new JSONArray(workingJson);
                for (int i = 0; i < arr.length(); i++) {
                    if (todayIst.equals(arr.optString(i))) {
                        isWorkingSunday = true;
                        break;
                    }
                }
            } catch (Exception ignored) {}
            if (!isWorkingSunday) {
                return;
            }
        }

        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        int notifId = intent.getIntExtra(EXTRA_NOTIF_ID, "checkout".equals(kind) ? 4102 : 4101);
        dispatchNotification(context, title, body, notifId);
    }

    public static void dispatchNotification(Context context, String title, String body, int notifId) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "HSG Attendance Reminders",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Daily Check-In, Check-Out & State HQ alerts for Hindustan Scouts & Guides Telangana");
            nm.createNotificationChannel(channel);
        }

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

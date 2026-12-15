package in.hsgtelangana.attendance;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.Calendar;
import java.util.TimeZone;

@CapacitorPlugin(
    name = "ReminderAlarm",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        )
    }
)
public class ReminderAlarmPlugin extends Plugin {

    @PluginMethod
    public void requestPermissionAndSchedule(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermCallback");
            return;
        }
        applyDailySchedules(call);
    }

    @PermissionCallback
    private void notificationPermCallback(PluginCall call) {
        // Still schedule if denied so state flags stay accurate; OS suppresses notification display cleanly
        applyDailySchedules(call);
    }

    @PluginMethod
    public void markTodayCompleted(PluginCall call) {
        String kind = call.getString("kind", "checkin");
        String dateIst = call.getString("dateIst", "");
        if (!dateIst.isEmpty()) {
            SharedPreferences prefs = getContext().getSharedPreferences(
                ReminderBroadcastReceiver.PREF_REMINDERS,
                Context.MODE_PRIVATE
            );
            prefs.edit().putBoolean("completed_" + kind + "_" + dateIst, true).apply();
        }
        JSObject ret = new JSObject();
        ret.put("updated", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void showInstantNotification(PluginCall call) {
        String title = call.getString("title", "HSG Telangana Attendance");
        String body = call.getString("body", "");
        int id = call.getInt("id", 4201);
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            ReminderBroadcastReceiver.dispatchNotification(getContext(), title, body, id);
        }
        JSObject ret = new JSObject();
        ret.put("dispatched", true);
        call.resolve(ret);
    }

    private void applyDailySchedules(PluginCall call) {
        String skipDatesJson = call.getString("skipDatesJson", "[]");
        String workingOverridesJson = call.getString("workingOverridesJson", "[]");
        int checkinHour = call.getInt("checkinHourIst", 9);
        int checkinMinute = call.getInt("checkinMinuteIst", 0);
        int checkoutHour = call.getInt("checkoutHourIst", 16);
        int checkoutMinute = call.getInt("checkoutMinuteIst", 0);

        SharedPreferences prefs = getContext().getSharedPreferences(
            ReminderBroadcastReceiver.PREF_REMINDERS,
            Context.MODE_PRIVATE
        );
        prefs.edit()
            .putString("skipDatesJson", skipDatesJson)
            .putString("workingOverridesJson", workingOverridesJson)
            .apply();

        scheduleRepeating(
            "checkin",
            checkinHour,
            checkinMinute,
            4101,
            "Daily Check-In Reminder",
            "Good morning! Please complete your verified GPS + selfie Check-In at your assigned campus."
        );
        scheduleRepeating(
            "checkout",
            checkoutHour,
            checkoutMinute,
            4102,
            "Evening Check-Out Reminder",
            "Don't forget to capture your live Check-Out (or Request DOC) before leaving campus."
        );

        JSObject ret = new JSObject();
        ret.put("scheduled", true);
        ret.put("permissionGranted", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    private void scheduleRepeating(String kind, int hourIst, int minuteIst, int requestCode, String title, String body) {
        Context ctx = getContext();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
        cal.set(Calendar.HOUR_OF_DAY, hourIst);
        cal.set(Calendar.MINUTE, minuteIst);
        cal.set(Calendar.SECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis()) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }

        Intent intent = new Intent(ctx, ReminderBroadcastReceiver.class);
        intent.putExtra(ReminderBroadcastReceiver.EXTRA_KIND, kind);
        intent.putExtra(ReminderBroadcastReceiver.EXTRA_TITLE, title);
        intent.putExtra(ReminderBroadcastReceiver.EXTRA_BODY, body);
        intent.putExtra(ReminderBroadcastReceiver.EXTRA_NOTIF_ID, requestCode);

        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getBroadcast(ctx, requestCode, intent, flags);

        am.setInexactRepeating(
            AlarmManager.RTC_WAKEUP,
            cal.getTimeInMillis(),
            AlarmManager.INTERVAL_DAY,
            pi
        );
    }
}

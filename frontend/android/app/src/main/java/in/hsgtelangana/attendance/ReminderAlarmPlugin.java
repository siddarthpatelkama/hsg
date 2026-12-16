package in.hsgtelangana.attendance;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.content.ContextCompat;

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

    private static final int LEGACY_CHECKIN_ALARM_CODE = 4101;
    private static final int LEGACY_CHECKOUT_ALARM_CODE = 4102;
    private static final int CHECKOUT_MONITOR_START_ALARM_CODE = 4301;
    private static final int CHECKOUT_MONITOR_STOP_ALARM_CODE = 4302;

    @PluginMethod
    public void requestPermissionAndSchedule(PluginCall call) {
        ReminderBroadcastReceiver.ensureNotificationChannel(getContext());
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermCallback");
            return;
        }
        applyDailySchedules(call);
    }

    @PermissionCallback
    private void notificationPermCallback(PluginCall call) {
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
            SharedPreferences.Editor editor = prefs.edit()
                .putBoolean("completed_" + kind + "_" + dateIst, true);
            if ("checkin".equals(kind)) {
                editor.putBoolean("monitor_checked_in", true);
            } else if ("checkout".equals(kind)) {
                editor.putBoolean("monitor_checked_out", true);
                getContext().stopService(new Intent(getContext(), CheckoutGeofenceService.class));
            }
            editor.apply();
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

    @PluginMethod
    public void configureCheckoutMonitor(PluginCall call) {
        ReminderBroadcastReceiver.ensureNotificationChannel(getContext());

        String dateIst = call.getString("dateIst", "");
        boolean isWorkingDay = Boolean.TRUE.equals(call.getBoolean("isWorkingDay", false));
        boolean checkedIn = Boolean.TRUE.equals(call.getBoolean("checkedIn", false));
        boolean checkedOut = Boolean.TRUE.equals(call.getBoolean("checkedOut", false));
        Double schoolLatObj = call.getDouble("schoolLat");
        Double schoolLngObj = call.getDouble("schoolLng");
        double schoolLat = schoolLatObj != null ? schoolLatObj : 0.0;
        double schoolLng = schoolLngObj != null ? schoolLngObj : 0.0;
        String schoolName = call.getString("schoolName", "Assigned Campus");
        String backendUrl = call.getString("backendUrl", "");
        String authToken = call.getString("authToken", "");
        Float thresholdObj = call.getFloat("thresholdMeters");
        float thresholdMeters = thresholdObj != null ? thresholdObj : 155f;

        SharedPreferences prefs = getContext().getSharedPreferences(
            ReminderBroadcastReceiver.PREF_REMINDERS,
            Context.MODE_PRIVATE
        );
        prefs.edit()
            .putString("monitor_date_ist", dateIst)
            .putBoolean("monitor_is_working_day", isWorkingDay)
            .putBoolean("monitor_checked_in", checkedIn)
            .putBoolean("monitor_checked_out", checkedOut)
            .putLong("monitor_school_lat_bits", Double.doubleToRawLongBits(schoolLat))
            .putLong("monitor_school_lng_bits", Double.doubleToRawLongBits(schoolLng))
            .putString("monitor_school_name", schoolName)
            .putString("monitor_backend_url", backendUrl)
            .putString("monitor_auth_token", authToken)
            .putFloat("monitor_threshold_meters", thresholdMeters)
            .apply();

        // Cancel legacy local reminder alarms; all text notifications go strictly via Firebase FCM.
        cancelAlarm(LEGACY_CHECKIN_ALARM_CODE);
        cancelAlarm(LEGACY_CHECKOUT_ALARM_CODE);

        boolean eligible = CheckoutGeofenceService.isMonitoringEligibleToday(prefs, dateIst);
        if (eligible) {
            scheduleMonitorAlarm(ReminderBroadcastReceiver.KIND_START_CHECKOUT_MONITOR, 15, 30, CHECKOUT_MONITOR_START_ALARM_CODE);
            scheduleMonitorAlarm(ReminderBroadcastReceiver.KIND_STOP_CHECKOUT_MONITOR, 16, 36, CHECKOUT_MONITOR_STOP_ALARM_CODE);
        } else {
            cancelAlarm(CHECKOUT_MONITOR_START_ALARM_CODE);
            cancelAlarm(CHECKOUT_MONITOR_STOP_ALARM_CODE);
        }

        boolean startedNow = false;
        if (
            eligible
            && CheckoutGeofenceService.hasAnyLocationPermission(getContext())
            && CheckoutGeofenceService.isWithinMonitorTimeWindowIst()
        ) {
            Intent svc = new Intent(getContext(), CheckoutGeofenceService.class);
            svc.setAction(CheckoutGeofenceService.ACTION_START);
            try {
                ContextCompat.startForegroundService(getContext(), svc);
                startedNow = true;
            } catch (Exception ignored) {}
        } else {
            getContext().stopService(new Intent(getContext(), CheckoutGeofenceService.class));
        }

        JSObject ret = new JSObject();
        ret.put("configured", true);
        ret.put("eligible", eligible);
        ret.put("startedNow", startedNow);
        call.resolve(ret);
    }

    private void applyDailySchedules(PluginCall call) {
        String skipDatesJson = call.getString("skipDatesJson", "[]");
        String workingOverridesJson = call.getString("workingOverridesJson", "[]");

        SharedPreferences prefs = getContext().getSharedPreferences(
            ReminderBroadcastReceiver.PREF_REMINDERS,
            Context.MODE_PRIVATE
        );
        prefs.edit()
            .putString("skipDatesJson", skipDatesJson)
            .putString("workingOverridesJson", workingOverridesJson)
            .apply();

        // Cancel legacy local notification alarms so Firebase FCM owns all check-in/check-out alerts cleanly.
        cancelAlarm(LEGACY_CHECKIN_ALARM_CODE);
        cancelAlarm(LEGACY_CHECKOUT_ALARM_CODE);

        JSObject ret = new JSObject();
        ret.put("scheduled", true);
        ret.put("permissionGranted", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    private void cancelAlarm(int requestCode) {
        Context ctx = getContext();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(ctx, ReminderBroadcastReceiver.class);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_NO_CREATE;
        PendingIntent existing = PendingIntent.getBroadcast(ctx, requestCode, intent, flags);
        if (existing != null) {
            am.cancel(existing);
            existing.cancel();
        }
    }

    private void scheduleMonitorAlarm(String kind, int hourIst, int minuteIst, int requestCode) {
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

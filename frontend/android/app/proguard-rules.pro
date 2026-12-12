# Keep Capacitor core runtime classes and plugin annotations intact under R8 minification.
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}

# Keep HSG Telangana Android activity and native plugins (reflection used by Capacitor bridge).
-keep class in.hsgtelangana.attendance.** { *; }
-dontwarn com.getcapacitor.**

package in.hsgtelangana.attendance;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "MockLocationCheck",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            },
            alias = "location"
        )
    }
)
public class MockLocationPlugin extends Plugin {

    private static final long LOCATION_TIMEOUT_MS = 6000L;
    private static final long MAX_LAST_KNOWN_AGE_MS = 5 * 60 * 1000L;
    private static final float GOOD_GPS_ACCURACY_METERS = 50.0f;
    private static final float GOOD_ANY_ACCURACY_METERS = 30.0f;

    @PluginMethod
    public void checkCurrentLocation(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "locationPermissionCallback");
            return;
        }
        resolveVerifiedLocation(call);
    }

    @PermissionCallback
    private void locationPermissionCallback(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            resolveVerifiedLocation(call);
        } else {
            call.reject("Location permission is required to verify school geofence.");
        }
    }

    @SuppressLint("MissingPermission")
    private void resolveVerifiedLocation(PluginCall call) {
        Context context = getContext();
        LocationManager locationManager =
            (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);

        if (locationManager == null) {
            call.reject("Device LocationManager service is unavailable.");
            return;
        }

        final AtomicBoolean completed = new AtomicBoolean(false);
        final Handler mainHandler = new Handler(Looper.getMainLooper());
        final Runnable[] timeoutRef = new Runnable[1];
        final Location[] bestFixRef = new Location[1];
        final Object fixLock = new Object();

        final LocationListener listener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                if (location == null || completed.get()) {
                    return;
                }

                // Immediately deliver any mock-flagged fix without waiting
                if (isLocationMarkedMock(location)) {
                    if (completed.compareAndSet(false, true)) {
                        if (timeoutRef[0] != null) {
                            mainHandler.removeCallbacks(timeoutRef[0]);
                        }
                        try {
                            locationManager.removeUpdates(this);
                        } catch (Exception ignored) {
                        }
                        deliverLocationResult(call, location);
                    }
                    return;
                }

                boolean finishNow = false;
                synchronized (fixLock) {
                    Location currentBest = bestFixRef[0];
                    if (isBetterLocationCandidate(location, currentBest)) {
                        bestFixRef[0] = location;
                    }
                    float acc = location.hasAccuracy() ? location.getAccuracy() : 999f;
                    boolean isGps = LocationManager.GPS_PROVIDER.equals(location.getProvider());
                    if ((isGps && acc <= GOOD_GPS_ACCURACY_METERS) || acc <= GOOD_ANY_ACCURACY_METERS) {
                        finishNow = true;
                    }
                }

                if (finishNow && completed.compareAndSet(false, true)) {
                    if (timeoutRef[0] != null) {
                        mainHandler.removeCallbacks(timeoutRef[0]);
                    }
                    try {
                        locationManager.removeUpdates(this);
                    } catch (Exception ignored) {
                    }
                    Location finalLoc;
                    synchronized (fixLock) {
                        finalLoc = bestFixRef[0] != null ? bestFixRef[0] : location;
                    }
                    deliverLocationResult(call, finalLoc);
                }
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {
            }

            @Override
            public void onProviderEnabled(String provider) {
            }

            @Override
            public void onProviderDisabled(String provider) {
            }
        };

        boolean requested = false;
        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.GPS_PROVIDER,
                    0L,
                    0f,
                    listener,
                    Looper.getMainLooper()
                );
                requested = true;
            }
        } catch (Exception ignored) {
        }

        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER,
                    0L,
                    0f,
                    listener,
                    Looper.getMainLooper()
                );
                requested = true;
            }
        } catch (Exception ignored) {
        }

        if (!requested) {
            Location fallback = getBestLastKnownLocation(locationManager);
            if (fallback != null && completed.compareAndSet(false, true)) {
                deliverLocationResult(call, fallback);
            } else {
                call.reject("GPS and Network location providers are disabled. Please enable Location.");
            }
            return;
        }

        timeoutRef[0] = () -> {
            if (completed.compareAndSet(false, true)) {
                try {
                    locationManager.removeUpdates(listener);
                } catch (Exception ignored) {
                }
                Location bestFix;
                synchronized (fixLock) {
                    bestFix = bestFixRef[0];
                }
                Location fallback = bestFix != null ? bestFix : getBestLastKnownLocation(locationManager);
                if (fallback != null) {
                    deliverLocationResult(call, fallback);
                } else {
                    call.reject("Timed out waiting for verified GPS fix. Move outdoors and retry.");
                }
            }
        };
        mainHandler.postDelayed(timeoutRef[0], LOCATION_TIMEOUT_MS);
    }

    private boolean isBetterLocationCandidate(Location candidate, Location currentBest) {
        if (currentBest == null) {
            return true;
        }
        float candAcc = candidate.hasAccuracy() ? candidate.getAccuracy() : 999f;
        float bestAcc = currentBest.hasAccuracy() ? currentBest.getAccuracy() : 999f;
        boolean candGps = LocationManager.GPS_PROVIDER.equals(candidate.getProvider());
        boolean bestGps = LocationManager.GPS_PROVIDER.equals(currentBest.getProvider());
        if (candAcc + 5.0f < bestAcc) {
            return true;
        }
        return candGps && !bestGps && candAcc <= bestAcc + 15.0f;
    }

    @SuppressLint("MissingPermission")
    private Location getBestLastKnownLocation(LocationManager locationManager) {
        long nowMs = System.currentTimeMillis();
        Location best = null;
        String[] providers = new String[] {
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.PASSIVE_PROVIDER
        };
        for (String provider : providers) {
            try {
                Location candidate = locationManager.getLastKnownLocation(provider);
                if (candidate == null) {
                    continue;
                }
                if (candidate.getTime() > 0L && (nowMs - candidate.getTime()) > MAX_LAST_KNOWN_AGE_MS) {
                    continue;
                }
                // Never let a real cached network fix hide a fresh mock-provider fix.
                if (isLocationMarkedMock(candidate)) {
                    return candidate;
                }
                if (best == null || candidate.getAccuracy() < best.getAccuracy()) {
                    best = candidate;
                }
            } catch (Exception ignored) {
            }
        }
        return best;
    }

    private void deliverLocationResult(PluginCall call, Location location) {
        boolean locationMockFlag = isLocationMarkedMock(location);
        boolean legacyMockSetting = isLegacyMockLocationSettingEnabled(getContext());
        List<String> mockPackages = findInstalledMockLocationPackages(getContext());

        JSArray packagesArray = new JSArray();
        for (String pkg : mockPackages) {
            packagesArray.put(pkg);
        }

        JSObject result = new JSObject();
        result.put("lat", location.getLatitude());
        result.put("lng", location.getLongitude());
        result.put("accuracy", location.hasAccuracy() ? location.getAccuracy() : 999f);
        result.put("isMock", locationMockFlag || legacyMockSetting);
        result.put("mockSourcePackages", packagesArray);
        result.put("provider", location.getProvider() != null ? location.getProvider() : "unknown");

        call.resolve(result);
    }

    @SuppressWarnings("deprecation")
    private boolean isLocationMarkedMock(Location location) {
        if (location == null) {
            return false;
        }
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                return location.isMock();
            }
            if (Build.VERSION.SDK_INT >= 18) {
                return location.isFromMockProvider();
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    private boolean isLegacyMockLocationSettingEnabled(Context context) {
        if (Build.VERSION.SDK_INT >= 23) {
            return false;
        }
        try {
            String setting = Settings.Secure.getString(
                context.getContentResolver(),
                Settings.Secure.ALLOW_MOCK_LOCATION
            );
            return setting != null && !"0".equals(setting);
        } catch (Exception ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private List<String> findInstalledMockLocationPackages(Context context) {
        List<String> matches = new ArrayList<>();
        try {
            PackageManager pm = context.getPackageManager();
            List<PackageInfo> packages = pm.getInstalledPackages(PackageManager.GET_PERMISSIONS);
            for (PackageInfo pkgInfo : packages) {
                if (pkgInfo == null || pkgInfo.requestedPermissions == null) {
                    continue;
                }
                ApplicationInfo appInfo = pkgInfo.applicationInfo;
                if (appInfo != null && (appInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0) {
                    continue;
                }
                for (String perm : pkgInfo.requestedPermissions) {
                    if ("android.permission.ACCESS_MOCK_LOCATION".equals(perm)) {
                        matches.add(pkgInfo.packageName);
                        break;
                    }
                }
            }
        } catch (Exception ignored) {
            // API 30+ package visibility restrictions are handled gracefully.
        }
        return matches;
    }
}

package in.hsgtelangana.attendance;

import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(MockLocationPlugin.class);
        registerPlugin(NativeGoogleAuthPlugin.class);
        registerPlugin(OfflineVaultPlugin.class);
        registerPlugin(ReminderAlarmPlugin.class);
        registerPlugin(InAppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        ReminderBroadcastReceiver.ensureNotificationChannel(this);

        EdgeToEdge.enable(
            this,
            SystemBarStyle.light(Color.WHITE, Color.WHITE),
            SystemBarStyle.light(Color.WHITE, Color.WHITE)
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        // Use single-pass IME padding on Android 11+ (adjustNothing + ime inset) and
        // let adjustResize handle legacy API < 30 without double-shrinking WebView.
        final boolean handleImeViaInsets = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
        if (handleImeViaInsets) {
            getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
        }

        // Pad the root view using hardware-reported systemBars + displayCutout (+ IME once)
        // so the top header clears notches/cutouts cleanly without leaving a white band above keyboard.
        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            rootView.setBackgroundColor(Color.WHITE);
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (view, windowInsets) -> {
                Insets safeBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = handleImeViaInsets
                    ? windowInsets.getInsets(WindowInsetsCompat.Type.ime())
                    : Insets.NONE;
                boolean imeVisible = handleImeViaInsets
                    && windowInsets.isVisible(WindowInsetsCompat.Type.ime());
                int bottomPadding = imeVisible
                    ? Math.max(safeBars.bottom, ime.bottom)
                    : safeBars.bottom;
                view.setPadding(
                    safeBars.left,
                    safeBars.top,
                    safeBars.right,
                    bottomPadding
                );
                return new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout(),
                        Insets.NONE
                    )
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .setVisible(WindowInsetsCompat.Type.ime(), false)
                    .build();
            });
            ViewCompat.requestApplyInsets(rootView);
        }
    }
}

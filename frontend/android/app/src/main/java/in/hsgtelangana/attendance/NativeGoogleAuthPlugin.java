package in.hsgtelangana.attendance;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.util.Arrays;
import java.util.List;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {

    private static final List<String> CHROME_PACKAGES = Arrays.asList(
        "com.android.chrome",
        "com.chrome.beta",
        "com.chrome.dev"
    );

    private CustomTabsClient customTabsClient;
    private CustomTabsSession customTabsSession;
    private boolean serviceBound = false;
    private String boundPackageName;

    private final CustomTabsServiceConnection tabsConnection = new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(
            @NonNull ComponentName name,
            @NonNull CustomTabsClient client
        ) {
            customTabsClient = client;
            customTabsClient.warmup(0L);
            customTabsSession = customTabsClient.newSession(new CustomTabsCallback());
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            customTabsClient = null;
            customTabsSession = null;
        }
    };

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        bindCustomTabsIfAvailable();
    }

    @Override
    protected void handleOnPause() {
        if (serviceBound) {
            try {
                getContext().unbindService(tabsConnection);
            } catch (Exception ignored) {
            }
            serviceBound = false;
            customTabsClient = null;
            customTabsSession = null;
        }
        super.handleOnPause();
    }

    private void bindCustomTabsIfAvailable() {
        if (serviceBound) {
            return;
        }
        try {
            String packageName = CustomTabsClient.getPackageName(getContext(), CHROME_PACKAGES);
            if (packageName != null) {
                boundPackageName = packageName;
                serviceBound = CustomTabsClient.bindCustomTabsService(
                    getContext(),
                    packageName,
                    tabsConnection
                );
            }
        } catch (Exception ignored) {
            serviceBound = false;
        }
    }

    @PluginMethod
    public void openAuthBox(PluginCall call) {
        String urlString = call.getString("url");
        if (urlString == null || urlString.trim().isEmpty()) {
            call.reject("Missing OAuth URL.", "INVALID_URL");
            return;
        }

        Uri uri;
        try {
            uri = Uri.parse(urlString.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) {
                call.reject("Only HTTPS OAuth URLs are permitted.", "INVALID_SCHEME");
                return;
            }
        } catch (Exception e) {
            call.reject("Invalid OAuth URL.", "INVALID_URL", e);
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Android Activity unavailable for sign-in box.", "NO_ACTIVITY");
            return;
        }

        bindCustomTabsIfAvailable();

        int screenHeightPx = activity.getResources().getDisplayMetrics().heightPixels;
        int initialHeightPx = Math.max(480, Math.round(screenHeightPx * 0.74f));

        CustomTabColorSchemeParams lightColors = new CustomTabColorSchemeParams.Builder()
            .setToolbarColor(Color.WHITE)
            .setNavigationBarColor(Color.WHITE)
            .build();

        CustomTabsIntent.Builder builder = customTabsSession != null
            ? new CustomTabsIntent.Builder(customTabsSession)
            : new CustomTabsIntent.Builder();

        builder
            .setInitialActivityHeightPx(
                initialHeightPx,
                CustomTabsIntent.ACTIVITY_HEIGHT_ADJUSTABLE
            )
            .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
            .setUrlBarHidingEnabled(true)
            .setShowTitle(true)
            .setColorScheme(CustomTabsIntent.COLOR_SCHEME_LIGHT)
            .setDefaultColorSchemeParams(lightColors);

        CustomTabsIntent customTabsIntent = builder.build();
        String targetPkg = boundPackageName != null
            ? boundPackageName
            : CustomTabsClient.getPackageName(activity, CHROME_PACKAGES);
        if (targetPkg != null) {
            customTabsIntent.intent.setPackage(targetPkg);
        }
        customTabsIntent.intent.setData(uri);

        // Launching via startActivityForResult inside MainActivity's task opens as an
        // in-app bottom-sheet box pulling Chrome's signed-in Google accounts.
        startActivityForResult(call, customTabsIntent.intent, "authBoxCallback");
    }

    @ActivityCallback
    private void authBoxCallback(PluginCall call, ActivityResult result) {
        if (call != null) {
            call.resolve();
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String urlString = call.getString("url");
        if (urlString == null || urlString.trim().isEmpty()) {
            call.reject("Missing URL.", "INVALID_URL");
            return;
        }
        Uri uri;
        try {
            uri = Uri.parse(urlString.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) {
                call.reject("Only HTTPS URLs are permitted.", "INVALID_SCHEME");
                return;
            }
        } catch (Exception e) {
            call.reject("Invalid URL.", "INVALID_URL", e);
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Android Activity unavailable.", "NO_ACTIVITY");
            return;
        }

        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            String chromePkg = CustomTabsClient.getPackageName(activity, CHROME_PACKAGES);
            if (chromePkg != null) {
                intent.setPackage(chromePkg);
            }
            activity.startActivity(intent);
            call.resolve();
        } catch (Exception primaryErr) {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, uri));
                call.resolve();
            } catch (Exception fallbackErr) {
                call.reject("No browser available to open download link.", fallbackErr);
            }
        }
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String serverClientId = call.getString("serverClientId");
        String nonce = call.getString("nonce");

        if (serverClientId == null || serverClientId.trim().isEmpty()) {
            call.reject("Missing Google Web Client ID (VITE_GOOGLE_WEB_CLIENT_ID).", "CONFIG_MISSING");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Android Activity unavailable for Google Sign-In.", "NO_ACTIVITY");
            return;
        }

        GetSignInWithGoogleOption.Builder optionBuilder =
            new GetSignInWithGoogleOption.Builder(serverClientId.trim());
        if (nonce != null && !nonce.trim().isEmpty()) {
            optionBuilder.setNonce(nonce.trim());
        }

        GetCredentialRequest credentialRequest = new GetCredentialRequest.Builder()
            .addCredentialOption(optionBuilder.build())
            .build();

        CredentialManager credentialManager = CredentialManager.create(activity);
        credentialManager.getCredentialAsync(
            activity,
            credentialRequest,
            null,
            ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(@NonNull GetCredentialResponse response) {
                    handleSignInSuccess(call, response);
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) {
                        call.reject("Google sign-in was cancelled.", "CANCELLED");
                    } else if (e instanceof NoCredentialException) {
                        call.reject(
                            "No Google account credential available or Android OAuth SHA-1 is missing in Google Cloud Console.",
                            "NO_CREDENTIAL"
                        );
                    } else if (e instanceof GetCredentialProviderConfigurationException) {
                        call.reject(
                            "Google Credential Manager provider is unavailable on this device.",
                            "PROVIDER_MISSING"
                        );
                    } else {
                        String msg = e.getMessage() != null ? e.getMessage() : "Google sign-in failed.";
                        call.reject(msg, e.getType());
                    }
                }
            }
        );
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }

        CredentialManager credentialManager = CredentialManager.create(activity);
        credentialManager.clearCredentialStateAsync(
            new ClearCredentialStateRequest(),
            null,
            ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void unused) {
                    call.resolve();
                }

                @Override
                public void onError(@NonNull ClearCredentialException e) {
                    call.resolve();
                }
            }
        );
    }

    private void handleSignInSuccess(PluginCall call, GetCredentialResponse response) {
        Credential credential = response.getCredential();
        if (credential instanceof CustomCredential) {
            CustomCredential customCredential = (CustomCredential) credential;
            if (GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(customCredential.getType())) {
                try {
                    GoogleIdTokenCredential googleCred =
                        GoogleIdTokenCredential.createFrom(customCredential.getData());

                    JSObject result = new JSObject();
                    result.put("idToken", googleCred.getIdToken());
                    result.put("email", googleCred.getId());
                    if (googleCred.getDisplayName() != null) {
                        result.put("displayName", googleCred.getDisplayName());
                    }
                    call.resolve(result);
                    return;
                } catch (Exception e) {
                    call.reject("Invalid Google ID token returned.", "INVALID_TOKEN", e);
                    return;
                }
            }
        }
        call.reject("Unsupported credential type returned by Credential Manager.", "UNSUPPORTED_CREDENTIAL");
    }
}

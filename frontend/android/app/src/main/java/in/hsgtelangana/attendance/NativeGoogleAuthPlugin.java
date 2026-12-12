package in.hsgtelangana.attendance;

import android.app.Activity;
import androidx.annotation.NonNull;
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
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {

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
                    // Do not block sign-out if local credential state wasn't cached.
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

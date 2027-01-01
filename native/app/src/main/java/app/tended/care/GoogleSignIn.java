package app.tended.care;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Android's Google account picker. Google doesn't allow its web button inside an app's web view.
 * Only passes Google's ID token on: the API checks it and decides who is signed in.
 */
public final class GoogleSignIn {
    public interface Callback {
        void signedIn(String idToken);

        void cancelled();

        void failed(String message);
    }

    private static final String FAILED = "Google sign-in didn't work. Try again, or use your email and password.";

    private GoogleSignIn() {}

    /** Shows the picker. {@code clientId} is the web client ID, which the API also checks. Callbacks run on the main thread. */
    public static void start(Activity activity, String clientId, Callback cb) {
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build())
            .build();
        CredentialManager.create(activity).getCredentialAsync(
            activity, request, new CancellationSignal(), ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse result) {
                    Credential c = result.getCredential();
                    if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                        cb.signedIn(GoogleIdTokenCredential.createFrom(c.getData()).getIdToken());
                    } else {
                        cb.failed(FAILED);
                    }
                }

                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) cb.cancelled();
                    else if (e instanceof NoCredentialException) cb.failed("Add a Google account in your phone's settings first, or use your email and password.");
                    else cb.failed(FAILED);
                }
            });
    }
}

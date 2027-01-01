/**
 * Google sign-in for the Android app (Android overlay of the web app's googleAuth).
 *
 * Same export as the web version, but opens Android's account picker: Google refuses its web
 * button inside an app's web view.
 */
import { isAndroidApp, TendedNative } from "../native/tendedNative";

export async function mountGoogleButton(
  host: HTMLElement,
  clientId: string,
  onCredential: (credential: string) => void,
  onError: (message: string) => void,
): Promise<boolean> {
  if (!isAndroidApp()) return false;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn soft full";
  button.textContent = "Continue with Google";
  button.onclick = async () => {
    button.disabled = true;
    onError("");
    try {
      const { credential } = await TendedNative.googleSignIn({ clientId });
      if (credential) onCredential(credential);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Google sign-in didn't work. Try again.");
    } finally {
      button.disabled = false;
    }
  };
  host.replaceChildren(button);
  return true;
}

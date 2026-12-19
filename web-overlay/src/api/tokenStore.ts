/**
 * Access-token persistence (Android overlay of the web app's tokenStore).
 *
 * Same API as the web version. Inside the Android app it also hands the session to the native
 * layer, so medicine alarms can be refreshed in the background, and silences this account's
 * alarms when the user signs out.
 */
import { isAndroidApp, TendedNative } from "../native/tendedNative";

const KEY = "access_token";

const native = (fn: () => Promise<unknown>) => {
  if (isAndroidApp()) void fn().catch(() => {});
};

export const tokenStore = {
  /** Returns the stored JWT, or `null` when signed out. */
  get: (): string | null => localStorage.getItem(KEY),
  /** Persists a new JWT after sign-in. */
  set: (token: string): void => {
    localStorage.setItem(KEY, token);
    native(() => TendedNative.setSession({ token }));
  },
  /** Removes the JWT on sign-out or when the session is rejected. */
  clear: (): void => {
    localStorage.removeItem(KEY);
    native(() => TendedNative.clearSession());
  },
};

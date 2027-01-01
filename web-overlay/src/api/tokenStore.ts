/**
 * Access-token persistence (Android overlay of the web app's tokenStore).
 *
 * Same API as the web version. Inside the Android app it also hands the session to the native
 * layer, so medicine alarms can be refreshed in the background.
 */
import { isAndroidApp, TendedNative } from "../native/tendedNative";

const KEY = "access_token";
const LAST = "tended.account";

/** The account a token belongs to. */
const owner = (token: string): string => {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || "";
  } catch {
    return "";
  }
};

const native = (fn: () => Promise<unknown>) => {
  if (isAndroidApp()) void fn().catch(() => {});
};

export const tokenStore = {
  /** Returns the stored JWT, or `null` when signed out. */
  get: (): string | null => localStorage.getItem(KEY),
  /** Persists a new JWT after sign-in. */
  set: (token: string): void => {
    // Someone else's alarms must not ring on this phone. The same person's carry on.
    const before = localStorage.getItem(LAST);
    const who = owner(token);
    localStorage.setItem(KEY, token);
    localStorage.setItem(LAST, who);
    native(async () => {
      if (before && before !== who) await TendedNative.clearSession();
      await TendedNative.setSession({ token });
    });
  },
  /**
   * Removes the JWT. This also happens when a session ends by itself, so the alarms stay: a medicine
   * must not be missed because someone has to sign in again.
   */
  clear: (): void => localStorage.removeItem(KEY),
  /** The person chose to sign out: silences this account's alarms on this phone. */
  forget: (): void => {
    localStorage.removeItem(LAST);
    native(() => TendedNative.clearSession());
  },
};

/**
 * Alarms on a locked or closed phone (Android overlay of the web module, same exports).
 *
 * The work is in `android/device/alarms.ts`, which plans a month ahead from the phone's own data. Until
 * that data has been fetched once, this hands over today's doses as before.
 */
import type { Dose } from "../api";
import { API_BASE } from "../api/client";
import { tokenStore } from "../api/tokenStore";
import { alarmsFor, handedOver, refreshAlarms } from "../android/device/alarms";
import { phone } from "../android/device/phone";
import type { AlertMode } from "../hooks/useAlarms";
import { isAndroidApp, TendedNative } from "../native/tendedNative";
import { loadAlarmPrefs } from "./alarmSound";
import { today } from "./dates";

/** True when running inside the native app. */
export async function isNativeApp(): Promise<boolean> {
  try {
    const { Capacitor } = await import("@capacitor/core");
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Does nothing on purpose. The web app calls this whenever nobody is signed in, which is also the case
 * for a moment at every start and after a session ends. Medicine alarms must survive both, so only
 * signing out removes them (see `tokenStore.forget`).
 */
export async function clearNativeAlarms(): Promise<void> {}

/** Called by the web app after doses or reminder settings change. */
export async function syncNativeAlarms(
  doses: { dose: Dose; patientName: string }[],
  timing: {
    alertMode: AlertMode;
    leadMinutes: number;
    repeatMinutes: number;
    finalNotificationEnabled: boolean;
  },
): Promise<void> {
  if (!isAndroidApp()) return;
  await refreshAlarms().catch(() => {});
  if (handedOver()) return;
  const prefs = loadAlarmPrefs();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const list = doses.map(({ dose, patientName }) => ({ ...dose, date: dose.date || today(), patientName }));
  await TendedNative.syncAlarms({
    alarms: alarmsFor(list, Object.fromEntries(list.map((d) => [d.patientId, zone])), timing, Date.now()),
    // Without doses there is nothing to replace; the phone fetches them itself in the background.
    dates: list.length ? [today()] : [],
    tone: ["chime", "beep", "bells", "pulse"].includes(prefs.tone) ? prefs.tone : "chime",
    vibrate: prefs.vibrate,
    ...timing,
    patientIds: [...new Set(list.map((d) => d.patientId))],
    apiBase: API_BASE,
    token: tokenStore.get() || "",
  });
}

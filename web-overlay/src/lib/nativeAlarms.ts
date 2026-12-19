/**
 * Native (Android app) alarms: ring on a locked phone (Android overlay of the web module).
 *
 * Same exports as the web version. Inside the Android app the upcoming reminder slots are handed
 * to the native Tended layer, which stores them on the device and rings them with
 * AlarmManager.setAlarmClock (exact, works in Doze). The native layer restores them after a
 * reboot or app update, reports reminders missed while the phone was off, and refreshes today's
 * and tomorrow's doses from the API in the background, so alarms keep coming even if the app
 * is not opened. In a browser these functions do nothing.
 */
import type { Dose } from "../api";
import { API_BASE } from "../api/client";
import { tokenStore } from "../api/tokenStore";
import { scheduledAt, today } from "./dates";
import type { AlertMode } from "../hooks/useAlarms";
import { loadAlarmPrefs } from "./alarmSound";
import { isAndroidApp, TendedNative, type NativeAlarm } from "../native/tendedNative";

/** True when running inside the native app. */
export async function isNativeApp(): Promise<boolean> {
  try {
    const { Capacitor } = await import("@capacitor/core");
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Clears every Tended alarm on the device without changing the saved login session. */
export async function clearNativeAlarms(): Promise<void> {
  if (!(await isNativeApp()) || !isAndroidApp()) return;
  await clearLegacyNotifications();
  const prefs = loadAlarmPrefs();
  await TendedNative.syncAlarms({
    alarms: [],
    dates: [],
    tone: BUILT_IN.includes(prefs.tone) ? prefs.tone : "chime",
    vibrate: prefs.vibrate,
    alertMode: "notification",
    leadMinutes: 0,
    repeatMinutes: 5,
    finalNotificationEnabled: false,
    patientIds: [],
    apiBase: API_BASE,
    token: tokenStore.get() || "",
  });
}

const BUILT_IN = ["chime", "beep", "bells", "pulse"];

/** Stable numeric id per slot (must match AlarmStore.slotId on the native side). */
function slotId(doseId: string, at: number): number {
  let h = 0;
  for (const c of `${doseId}|${at}`) h = (Math.imul(31, h) + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 2_000_000_000;
}

let legacyCleared = false;

/** Earlier builds scheduled Capacitor local notifications; cancel them so nothing rings twice. */
async function clearLegacyNotifications() {
  if (legacyCleared) return;
  legacyCleared = true;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length)
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
  } catch {
    /* plugin missing: nothing to clear */
  }
}

/**
 * Replaces the device's alarms for the given doses' dates with their upcoming slots.
 * Call after doses, settings or the alarm sound change.
 * @param doses - Today's doses (all patients the user acts for).
 * @param timing - Alert mode and reminder cadence.
 */
export async function syncNativeAlarms(
  doses: { dose: Dose; patientName: string }[],
  timing: {
    alertMode: AlertMode;
    leadMinutes: number;
    repeatMinutes: number;
    finalNotificationEnabled: boolean;
  },
): Promise<void> {
  if (!(await isNativeApp()) || !isAndroidApp()) return;
  await clearLegacyNotifications();

  const prefs = loadAlarmPrefs();
  const now = Date.now();
  const alarms: NativeAlarm[] = [];
  const dates = new Set<string>([today()]);
  const patientIds = new Set<string>();
  for (const { dose, patientName } of doses) {
    const date = dose.date || today();
    dates.add(date);
    if (dose.patientId) patientIds.add(dose.patientId);
    if (["taken", "skipped", "rescheduled"].includes(dose.status)) continue;
    const due = scheduledAt(date, dose.time).getTime();
    const slots: number[] = [];
    if (timing.leadMinutes > 0)
      for (
        let at = due - timing.leadMinutes * 60_000;
        at < due;
        at += Math.max(1, timing.repeatMinutes) * 60_000
      )
        slots.push(at);
    if (timing.finalNotificationEnabled || timing.leadMinutes === 0) slots.push(due);
    const time = new Date(due).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    for (const at of slots.filter((a) => a > now))
      alarms.push({
        id: slotId(dose.id, at),
        at,
        due,
        doseId: dose.id,
        date,
        kind: at < due ? "before" : "due",
        title: `⏰ ${dose.medName}${dose.doseAmount ? `: take ${dose.doseAmount}` : ""}`,
        body: `${patientName ? patientName + " · " : ""}${at < due ? "Coming up at" : "Due now"} ${time}`,
      });
  }

  await TendedNative.syncAlarms({
    alarms,
    dates: [...dates],
    tone: BUILT_IN.includes(prefs.tone) ? prefs.tone : "chime",
    vibrate: prefs.vibrate,
    alertMode: timing.alertMode,
    leadMinutes: timing.leadMinutes,
    repeatMinutes: timing.repeatMinutes,
    finalNotificationEnabled: timing.finalNotificationEnabled,
    patientIds: [...patientIds],
    apiBase: API_BASE,
    token: tokenStore.get() || "",
  });
}

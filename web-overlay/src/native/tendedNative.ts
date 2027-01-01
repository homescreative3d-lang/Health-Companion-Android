/**
 * Bridge to the Tended Android layer (Android-owned overlay, copied into the web build by
 * Health-Companion-Android/scripts/build-android.sh; it is not part of the web repository).
 *
 * The native side stores the alarm schedule on the device and rings alarms through
 * AlarmManager, restores them after a reboot or update, refreshes them in the background, and
 * installs app updates.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

export type NativeAlarm = {
  id: number;
  at: number;
  due: number;
  doseId: string;
  date: string;
  kind: "before" | "due";
  title: string;
  body: string;
};

export interface TendedNativePlugin {
  setSession(options: { token: string; apiBase?: string }): Promise<void>;
  clearSession(): Promise<void>;
  syncAlarms(options: {
    alarms: NativeAlarm[];
    dates: string[];
    tone: string;
    vibrate: boolean;
    alertMode: string;
    leadMinutes: number;
    repeatMinutes: number;
    finalNotificationEnabled: boolean;
    patientIds: string[];
    /** This phone knows more than the server, so the background refresh must not replace its alarms. */
    ownPlan?: boolean;
    /** Until when doses were planned (ms). The phone asks to be opened shortly before. */
    plannedUntil?: number;
    /** Time zone of each patient's plan. */
    zones?: Record<string, string>;
    /** Doses already taken or skipped: whatever rings for them stops. */
    recorded?: string[];
    apiBase: string;
    token: string;
  }): Promise<{ scheduled: number; problems: number }>;
  /** Whether the phone itself is set to dark. */
  getAppearance(): Promise<{ dark: boolean }>;
  /** Matches Android's status and navigation bars to the page. */
  setAppearance(options: { dark: boolean }): Promise<void>;
  /** Opens Android's share sheet with text. */
  shareText(options: { title: string; text: string }): Promise<void>;
  /** Opens Android's share sheet with a file (base64), which can also save it. */
  shareFile(options: { name: string; mime: string; data: string }): Promise<void>;
  /** Android's Google account picker; no credential when the person closes it. */
  googleSignIn(options: { clientId: string }): Promise<{ credential?: string }>;
  /** Doses marked as taken on an alarm while offline. Each is handed over once. */
  takeAlarmRecords(): Promise<{ doses: { doseId: string; at: string }[] }>;
  /** How many changes are not on the server yet. An app update sends them first. */
  setWaiting(options: { count: number }): Promise<void>;
  openAppSettings(): Promise<void>;
  getStatus(): Promise<{
    versionName: string;
    versionCode: number;
    /** NONE, AVAILABLE, DOWNLOADING, INSTALLING, CONFIRM, FAILED or REINSTALL. */
    updateStep: string;
    updateStatus: string;
    problems: number;
    nextAlarmAt?: number;
  }>;
  checkForUpdate(): Promise<{ result: string; message: string }>;
}

export const TendedNative = registerPlugin<TendedNativePlugin>("TendedNative");

/** True inside the Tended Android app (with the native alarm/update layer). */
export const isAndroidApp = (): boolean =>
  Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("TendedNative");

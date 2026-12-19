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
    apiBase: string;
    token: string;
  }): Promise<{ scheduled: number; problems: number }>;
  openAppSettings(): Promise<void>;
  getStatus(): Promise<{
    versionName: string;
    versionCode: number;
    autoUpdate: boolean;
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

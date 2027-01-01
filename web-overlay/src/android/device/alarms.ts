/**
 * Gives Android a month of medicine alarms, worked out on the phone. They ring with the app closed, with
 * no connection, after a restart and when the session has ended. Every change to the plan replaces them.
 */
import { API_BASE } from "../../api/client";
import type { Dose, NotificationSettingsData } from "../../api";
import { tokenStore } from "../../api/tokenStore";
import { loadAlarmPrefs } from "../../lib/alarmSound";
import { isAndroidApp, TendedNative, type NativeAlarm } from "../../native/tendedNative";
import { addDays, scheduledAt } from "./plan";
import { phone } from "./phone";

const DAYS = 31;
/** From a server without sync, which has to be asked for each day. */
const DAYS_ASKED = 14;
/** Enough for weeks for most people. Android itself gets the nearest ones. */
const MOST = 2000;
const TONES = ["chime", "beep", "bells", "pulse"];
const DONE = ["taken", "skipped", "rescheduled"];

/** Stable number for a slot (must match `AlarmStore.slotId` on the native side). */
export function slotId(doseId: string, at: number): number {
  let h = 0;
  for (const c of `${doseId}|${at}`) h = (Math.imul(31, h) + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 2_000_000_000;
}

export function alarmsFor(
  doses: Dose[],
  zones: Record<string, string>,
  s: Pick<NotificationSettingsData, "leadMinutes" | "repeatMinutes" | "finalNotificationEnabled">,
  now: number,
): NativeAlarm[] {
  const out: NativeAlarm[] = [];
  for (const d of doses) {
    if (DONE.includes(d.status) || !d.date) continue;
    const due = scheduledAt(d.date, d.time, zones[d.patientId] || "");
    const at: number[] = [];
    const step = Math.max(1, s.repeatMinutes) * 60_000;
    if (s.leadMinutes > 0) for (let t = due - s.leadMinutes * 60_000; t < due; t += step) at.push(t);
    // The reminder at the time itself can't be switched off by mistake: without any, nothing would sound.
    if (s.finalNotificationEnabled || !at.length) at.push(due);
    const time = new Date(due).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    for (const t of at)
      if (t > now)
        out.push({
          id: slotId(d.id, t),
          at: t,
          due,
          doseId: d.id,
          date: d.date,
          kind: t < due ? "before" : "due",
          title: `⏰ ${d.medName}${d.doseAmount ? `: take ${d.doseAmount}` : ""}`,
          body: `${d.patientName ? `${d.patientName} · ` : ""}${t < due ? "Coming up at" : "Due now"} ${time}`,
        });
  }
  return out.sort((a, b) => a.at - b.at);
}

let last = "";
let running: Promise<void> | null = null;
/** Whether the plan for the days ahead has been given to Android since the app opened. */
export const handedOver = () => !!last;
/** Works out the alarms again and hands them over if anything is different. */
export const refreshAlarms = (force = false): Promise<void> =>
  (running ??= refresh(force).finally(() => (running = null)));

async function refresh(force: boolean) {
  if (!isAndroidApp() || !tokenStore.get()) return;
  const own = await phone.planned(DAYS);
  const plan = own ?? (await phone.asked(DAYS_ASKED));
  if (!plan) return;
  const days = own ? DAYS : DAYS_ASKED;
  const s = await phone
    .request<NotificationSettingsData>("/notifications/settings")
    // Never opened with a connection yet: the usual settings are better than silence.
    .catch(() => ({ leadMinutes: 15, repeatMinutes: 5, finalNotificationEnabled: true, alertMode: "alarm" as const }));
  const prefs = loadAlarmPrefs();
  const all = alarmsFor(plan.doses, plan.zones, s, Date.now());
  const alarms = all.slice(0, MOST);
  const until = all.length > MOST ? alarms[MOST - 1].at : Date.now() + (days - 1) * 86_400_000;
  const order = {
    alarms,
    // Recorded here or on another phone: whatever rings for them stops.
    recorded: plan.doses.filter((d) => DONE.includes(d.status) && (d.date ?? "") <= plan.today).map((d) => d.id),
    dates: Array.from({ length: days + (own ? 2 : 1) }, (_, i) => addDays(plan.today, i - 1)),
    tone: TONES.includes(prefs.tone) ? prefs.tone : "chime",
    vibrate: prefs.vibrate,
    alertMode: s.alertMode || "notification",
    leadMinutes: s.leadMinutes,
    repeatMinutes: s.repeatMinutes,
    finalNotificationEnabled: s.finalNotificationEnabled,
    patientIds: plan.patientIds,
    zones: plan.zones,
    ownPlan: phone.ownAlarms(),
    apiBase: API_BASE,
    token: tokenStore.get() || "",
  };
  const now = JSON.stringify(order);
  if (now === last && !force) return;
  await TendedNative.syncAlarms({ ...order, plannedUntil: until });
  last = now;
}

/** Keeps the alarms up to date for as long as the app is open, whatever screen it shows. */
export function setUpAlarms() {
  if (!isAndroidApp()) return;
  let timer = 0;
  const soon = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void refreshAlarms().catch(() => {}), 400);
  };
  phone.watch(soon);
  window.addEventListener("tended:settings-changed", soon);
  window.setInterval(() => void refreshAlarms(true).catch(() => {}), 10 * 60_000);
  document.addEventListener("visibilitychange", () => void refreshAlarms(true).catch(() => {}));
  soon();
}

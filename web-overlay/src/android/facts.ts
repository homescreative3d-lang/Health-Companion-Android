/** Small facts the Android screens share: stock in words, allergies, readings and ages. */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  api,
  type HistoryRow,
  type MedicalRecord,
  type Medicine,
  type Patient,
  type User,
} from "../api";
import { frequencyLabel, isPausedOn, scheduleOn } from "../constants/options";
import { addDays, fmtTime, part, today, type DayPart } from "../lib/dates";
import { formatQty, parseDose } from "../lib/doseQuantity";
import { phone } from "./device/phone";

export const dayMonth = (d: string, year = false) => {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    ...(year ? { year: "numeric" } : {}),
  });
};
/** "today", "tomorrow", "Friday" within a week, otherwise "17 January". */
export const soonDate = (d: string) => {
  const t = today();
  if (d <= t) return "today";
  if (d === addDays(t, 1)) return "tomorrow";
  if (d < addDays(t, 7))
    return new Date(`${d}T12:00`).toLocaleDateString("en-IN", { weekday: "long" });
  return dayMonth(d);
};

/** "98450 12345" or "+9198…" found in free text such as the doctor field. */
export const phoneIn = (text?: string) =>
  /\+?\d[\d\s-]{7,15}\d/.exec(text || "")?.[0].replace(/[^\d+]/g, "") || "";

export const ageOf = (p: Patient) => {
  if (!p.dob) return null;
  const [y, m, d] = p.dob.split("-").map(Number);
  const [ty, tm, td] = today().split("-").map(Number);
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  return age >= 0 && age < 130 ? age : null;
};
export const aboutPerson = (p: Patient) =>
  [p.relationship === "self" ? "Me" : p.relationship, ageOf(p) ?? ""].filter(Boolean).join(", ");

// ---------- medicines ----------
/** In the order they are taken through the day. */
export const byTime = (list: Medicine[]) =>
  [...list].sort((a, b) => (timesOf(a)[0] || "").localeCompare(timesOf(b)[0] || ""));
export const timesOf = (m: Medicine) => scheduleOn(m).times;
export const partOfMed = (m: Medicine): DayPart => part(timesOf(m)[0] || m.times[0] || "08:00");
export const howOften = (m: Medicine) => frequencyLabel(m);

export function stockOf(m: Medicine) {
  const { perDose, unit } = parseDose(m.doseAmount, m.form);
  const qty = m.stockQuantity ?? m.supplyCount * perDose;
  const doses = Math.floor(qty / perDose);
  const low =
    !isPausedOn(m) &&
    (m.stockStatus ? m.stockStatus !== "ok" : m.isRecurring && doses <= m.refillThreshold);
  return {
    qty,
    unit,
    perDose,
    out: qty < perDose,
    low,
    left: `${formatQty(qty, unit)} left`,
    lasts: isPausedOn(m)
      ? "Paused"
      : m.runOutDate
        ? `About ${m.daysLeft ?? 0} ${m.daysLeft === 1 ? "day" : "days"}, until ${dayMonth(m.runOutDate)}`
        : "Lasts for the schedule ahead",
  };
}

// ---------- history ----------
export const isDone = (s: string) => s === "taken" || s === "skipped";
export type DayMark = "all" | "some" | "open" | "";
/** How one day went: everything taken, something missed or skipped, or still open. */
export function markOf(rows: HistoryRow[]): DayMark {
  const r = rows.filter((x) => x.status !== "rescheduled");
  if (!r.length) return "";
  if (r.some((x) => x.status === "missed" || x.status === "skipped")) return "some";
  return r.every((x) => x.status === "taken") ? "all" : "open";
}
export const historyText = (r: HistoryRow) => {
  const by = r.actionedByName ? `, by ${r.actionedByName.split(" ")[0]}` : "";
  const at = r.takenAt
    ? new Date(r.takenAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : r.time;
  return r.status === "taken"
    ? `Taken ${fmtTime(at)}${by}`
    : r.status === "skipped"
      ? `Skipped${by}${r.skipReason && r.skipReason !== "Skipped by user" ? `. ${r.skipReason}` : ""}`
      : r.status === "missed"
        ? `Not recorded, planned ${fmtTime(r.time)}`
        : r.status === "rescheduled"
          ? "Moved to another time"
          : `Planned ${fmtTime(r.time)}`;
};
export const loadHistory = (patientId: string, from: string, to: string, medicine = "") =>
  api.getHistory(
    `?${new URLSearchParams({ patientIds: patientId, from, to, ...(medicine ? { medicineName: medicine } : {}) })}`,
  );

/** Changes when the server knew something newer. Screens that read by themselves depend on it. */
export const useNews = () => useSyncExternalStore(phone.watch, () => phone.state().news);

// ---------- health records ----------
export function useRecords(patientId: string, on = true) {
  const [records, setRecords] = useState<MedicalRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const news = useNews();
  const reload = useCallback(() => {
    if (!patientId || !on) return;
    let live = true;
    setFailed(false);
    api
      .getMedicalRecords(patientId)
      .then((r) => live && setRecords(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [patientId, on]);
  useEffect(() => setRecords(null), [patientId]);
  useEffect(() => reload(), [reload, news]);
  return { records, failed, reload };
}
/** Allergies as the family wrote them down. Tended never guesses one. */
export const allergiesIn = (records: MedicalRecord[] | null) => [
  ...new Map(
    (records || [])
      .filter((r) => r.type === "allergy")
      .map((r) => [r.title.trim().toLowerCase(), r.title.trim()]),
  ).values(),
];

export type Reading = {
  id: string;
  kind: "bp" | "sugar";
  high: number;
  low: number;
  date: string;
  time: string;
  note: string;
};
/** Readings are kept as health records with a fixed title, so the whole family sees them. */
export const readingTitle = (kind: Reading["kind"], high: number, low: number) =>
  kind === "bp" ? `Blood pressure ${high}/${low} mmHg` : `Blood sugar ${high} mg/dL`;
export function readingsIn(records: MedicalRecord[] | null): Reading[] {
  return (records || [])
    .flatMap((r) => {
      const bp = /^Blood pressure (\d{2,3})\/(\d{2,3}) mmHg$/.exec(r.title);
      const sugar = /^Blood sugar (\d{2,3}) mg\/dL$/.exec(r.title);
      if (!bp && !sugar) return [];
      const [, time = "", note = ""] = /^(\d\d:\d\d)?(?:, )?(.*)$/s.exec(r.details || "") || [];
      return [
        {
          id: r.id,
          kind: bp ? ("bp" as const) : ("sugar" as const),
          high: Number((bp || sugar)![1]),
          low: bp ? Number(bp[2]) : 0,
          date: r.date || r.createdAt.slice(0, 10),
          time,
          note,
        },
      ];
    })
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}
export const readingText = (r: Reading) =>
  r.kind === "bp" ? `${r.high}/${r.low} mmHg` : `${r.high} mg/dL`;

/**
 * A staff account: made by a care home for someone who works there. It has no personal side.
 * People already saved under it keep it open, because their reminders would stop otherwise.
 */
export const isStaffOnly = (user: User | null, patients: Patient[]) =>
  !!user?.createdByOrganization &&
  !!user.organizations?.length &&
  !user.organizations.some((o) => o.role === "owner") &&
  !user.isLinkedPatient &&
  !patients.some((p) => p.name);

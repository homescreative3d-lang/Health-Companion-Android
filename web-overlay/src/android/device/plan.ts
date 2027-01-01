/**
 * Works out doses and stock on the phone. A port of the server's `DoseSchedule`, `ScheduleVersions`,
 * `StockPlanner` and `DoseQuantity`. Change them together: the sync tests compare both answers.
 */
import type { MedicineRow } from "./rows";

const ZONE = "Asia/Kolkata";

// ---------- dates, as YYYY-MM-DD ----------
const dayNumber = (d: string) => Math.round(Date.parse(`${d}T00:00Z`) / 86_400_000);
export const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (d: string) =>
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${d}T00:00Z`).getUTCDay()];

const clocks = new Map<string, Intl.DateTimeFormat>();
function clock(zone: string) {
  let c = clocks.get(zone);
  if (!c) {
    const options = {
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    } as const;
    try {
      c = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: zone || ZONE });
    } catch {
      c = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: ZONE });
    }
    clocks.set(zone, c);
  }
  return c;
}
/** The wall clock in a zone. */
export function local(at: Date, zone: string) {
  const p = Object.fromEntries(clock(zone).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, second: p.second };
}
/** The moment a dose is planned for. */
export function scheduledAt(date: string, time: string, zone: string): number {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const offset = (t: number) => {
    const l = local(new Date(t), zone);
    return Date.parse(`${l.date}T${l.time}:${l.second}Z`) - Math.floor(t / 1000) * 1000;
  };
  return asUtc - offset(asUtc - offset(asUtc));
}

// ---------- amounts ----------
const FRACTIONS: Record<string, number> = { "½": 0.5, "⅓": 1 / 3, "¼": 0.25, "¾": 0.75, "⅔": 2 / 3, "⅛": 0.125 };
const UNITS: Record<string, string> = {
  syrup: "ml",
  drops: "drop",
  inhaler: "puff",
  injection: "unit",
  powder: "sachet",
  pill: "tablet",
};
const ONE_FORM = ["ml", "g", "mg", "mcg"];
export const round = (n: number, places = 3) => {
  const f = 10 ** places;
  return Math.round((n + Number.EPSILON) * f) / f;
};
const singular = (unit: string) => {
  const u = unit.trim().toLowerCase();
  return ONE_FORM.includes(u) ? u : u === "patches" ? "patch" : u.endsWith("s") ? u.slice(0, -1) : u;
};
export function parseAmount(text: string, form: string): { perDose: number; unit: string } {
  const t = (text || "").trim();
  const usual = UNITS[(form || "").toLowerCase()] || "dose";
  const f = /^\s*(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)\s*(.*)$/.exec(t);
  if (f && Number(f[3]))
    return {
      perDose: round(Number(f[1] || 0) + Number(f[2]) / Number(f[3])),
      unit: singular(f[4]) || usual,
    };
  const m = /^\s*(\d+(?:[.,]\d+)?)?\s*([½⅓¼¾⅔⅛])?\s*(?:(\d+)\s*\/\s*(\d+))?\s*(.*)$/.exec(t);
  let n = 0;
  if (m?.[1]) n += Number(m[1].replace(",", "."));
  if (m?.[2]) n += FRACTIONS[m[2]];
  if (m?.[3] && Number(m[4])) n += Number(m[3]) / Number(m[4]);
  return { perDose: round(n > 0 ? n : 1), unit: singular(m?.[5] || "") || usual };
}
export const quantity = (n: number, unit: string) =>
  `${round(n, 2)} ${n !== 1 && unit && !ONE_FORM.includes(unit) ? `${unit}s` : unit}`.trim();

// ---------- schedule ----------
export type Version = {
  validFrom: string;
  validTo?: string | null;
  times: string[];
  frequencyPattern: string;
  specificDays: string[];
  cycleEvery: number;
  cycleUnit: string;
  firstDoseTime?: string | null;
  endReason?: string | null;
  endedAt?: string | null;
};
export const list = (json: string | null): string[] => {
  try {
    return JSON.parse(json || "[]") || [];
  } catch {
    return [];
  }
};
export const timesOf = (m: MedicineRow) => [...new Set(list(m.timesJson))];
export const pastVersions = (m: MedicineRow): Version[] =>
  (list(m.scheduleHistoryJson) as unknown as Version[]).sort((a, b) =>
    a.validFrom.localeCompare(b.validFrom),
  );
export const currentVersion = (m: MedicineRow): Version => ({
  validFrom: m.scheduleValidFrom ?? m.startDate,
  times: timesOf(m),
  frequencyPattern: m.frequencyPattern,
  specificDays: list(m.specificDaysJson),
  cycleEvery: m.cycleEvery,
  cycleUnit: m.cycleUnit,
  firstDoseTime: m.firstDoseTime,
});
export const allVersions = (m: MedicineRow) => [...pastVersions(m), currentVersion(m)];
export function versionOn(m: MedicineRow, date: string): Version | null {
  const now = currentVersion(m);
  if (date >= now.validFrom) return now;
  const past = pastVersions(m);
  if (!past.length) return now;
  return (
    past.find((v) => date >= v.validFrom && (!v.validTo || date < v.validTo)) ??
    (date < past[0].validFrom ? past[0] : null)
  );
}
export const isPaused = (m: MedicineRow, date: string) =>
  !!m.pauseStartDate && date >= m.pauseStartDate && (!m.pauseEndDate || date <= m.pauseEndDate);
export const courseDays = (m: MedicineRow) =>
  m.durationValue * (m.durationUnit === "weeks" ? 7 : m.durationUnit === "months" ? 30 : 1);

export function occurs(m: MedicineRow, date: string): boolean {
  if (date < m.startDate || isPaused(m, date) || (m.endedOn && date >= m.endedOn)) return false;
  const v = versionOn(m, date);
  if (!v) return false;
  const since = dayNumber(date) - dayNumber(m.startDate);
  if (!m.isRecurring && since !== 0) return false;
  if (m.durationType !== "ongoing" && since >= courseDays(m)) return false;
  const anchor = v.validFrom < m.startDate ? m.startDate : v.validFrom;
  const n = dayNumber(date) - dayNumber(anchor);
  const every = Math.max(1, v.cycleEvery);
  switch (v.frequencyPattern) {
    case "daily":
      return true;
    case "everyOtherDay":
      return n % 2 === 0;
    case "specificDays":
      return v.specificDays.some((d) => d.toLowerCase() === weekday(date).toLowerCase());
    case "recurringCycle":
      return v.cycleUnit === "weeks"
        ? n % (every * 7) === 0
        : v.cycleUnit === "months"
          ? date.slice(8) === anchor.slice(8)
          : n % every === 0;
    default:
      return false;
  }
}
export function timesOn(m: MedicineRow, date: string): string[] {
  const v = versionOn(m, date);
  if (!v) return [];
  const times = [...new Set(v.times)];
  return date === v.validFrom && v.firstDoseTime ? times.filter((t) => t > v.firstDoseTime!) : times;
}

// ---------- stock ----------
export function project(m: MedicineRow, today: string, leftToday: number, days: number) {
  const { perDose, unit } = parseAmount(m.doseAmount, m.form);
  const dosesOn = (d: string) => {
    const n = occurs(m, d) ? timesOn(m, d).length : 0;
    return d === today ? Math.min(leftToday, n) : n;
  };
  const window = Math.min(365, Math.max(1, days));
  let planned = 0;
  for (let i = 0; i < window; i++) planned += dosesOn(addDays(today, i));
  const needed = round(planned * perDose);
  let runOut: string | null = null;
  let left = m.stockQuantity;
  for (let i = 0; i < 400; i++) {
    const use = round(dosesOn(addDays(today, i)) * perDose);
    if (use > left) {
      runOut = addDays(today, i);
      break;
    }
    left = round(left - use);
  }
  const daysLeft = runOut ? dayNumber(runOut) - dayNumber(today) : null;
  const dosesLeft = Math.floor(round(m.stockQuantity / perDose, 6));
  const perDay = round(planned / window, 2);
  const low = (n: number) => daysLeft !== null && daysLeft <= n;
  return {
    perDose,
    unit,
    dosesPerDay: perDay,
    quantityPerDay: round(perDay * perDose),
    dosesLeft,
    daysLeft,
    runOutDate: runOut,
    quantityNeeded: needed,
    quantityToBuy: round(Math.max(0, needed - m.stockQuantity)),
    status:
      m.stockQuantity < perDose
        ? "out"
        : low(3) ||
            (m.refillThreshold > 0 && dosesLeft <= Math.max(1, Math.floor(m.refillThreshold / 2)))
          ? "critical"
          : low(7) || dosesLeft <= m.refillThreshold
            ? "low"
            : "ok",
    insufficient: needed > m.stockQuantity,
  };
}
export const syncDoses = (m: MedicineRow) => {
  m.supplyCount = Math.floor(round(m.stockQuantity / parseAmount(m.doseAmount, m.form).perDose, 6));
};

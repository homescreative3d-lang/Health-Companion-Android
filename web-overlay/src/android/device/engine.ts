/**
 * Answers the app's requests from the phone's own data, with the same rules and the same words as the
 * server. Used when there is no connection, and always when the person keeps their data on the phone.
 */
import {
  addDays,
  allVersions,
  courseDays,
  currentVersion,
  isPaused,
  list,
  local,
  occurs,
  parseAmount,
  pastVersions,
  project,
  quantity,
  round,
  scheduledAt,
  syncDoses,
  timesOf,
  timesOn,
  versionOn,
} from "./plan";
import { doseId } from "./doseId";
import type { ChangeRow, Data, DoseRow, MedicineRow, Shown } from "./rows";

export class Refused extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}
export type Context = {
  /** When the person did it. */
  at: Date;
  me: { id: string; name: string };
  /** Id for what this request creates, if anything. */
  newId: string;
  earlyMinutes: number;
  windowHours: number;
};
/* eslint-disable @typescript-eslint/no-explicit-any */
type Body = any;

const DONE = ["taken", "skipped", "rescheduled"];
const uuid = () => crypto.randomUUID();
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const day = /^\d{4}-\d\d-\d\d$/;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const shortDay = (d: string) => {
  const x = new Date(`${d}T00:00Z`);
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
};
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const slot = (d: string, t: string) => `${shortDay(d)}, ${clock(t)}`;

export class Engine {
  constructor(
    private data: Data,
    private ctx: Context,
  ) {}

  /** Paths this engine answers. Everything else needs the server. */
  static covers(path: string) {
    return /^\/(patient(\/all|\/[\w-]{36})?(\?|$)|patients\/[\w-]{36}\/(medical-records(\/[\w-]{36})?|stock-plan)(\?|$)|medicines|medicine-actions\/|doses(\?|\/[\w-]{36}\/|\/materialize)|history)/.test(
      path,
    );
  }

  handle(method: string, path: string, body?: Body): unknown {
    const [route, query = ""] = path.split("?");
    const q = new URLSearchParams(query);
    const p = route.split("/").slice(1);
    const key = `${method} ${p[0]}`;
    switch (key) {
      case "GET patient":
        return p[1] === "all" ? this.data.patients : this.patient(null);
      case "POST patient":
        return this.savePatient(null, body);
      case "PUT patient":
        return this.savePatient(p[1] || this.patient(null).id, body);
      case "GET patients":
        return p[2] === "stock-plan"
          ? this.stockPlan(p[1], Number(q.get("days")) || 7)
          : this.recordsOf(p[1]);
      case "POST patients":
      case "PUT patients":
        return this.saveRecord(p[1], p[3], body);
      case "DELETE patients":
        return this.removeRecord(p[1], p[3]);
      case "GET medicines":
        return p[2] === "history"
          ? this.changesOf(p[1])
          : p[2] === "refills"
            ? this.refillsOf(p[1])
            : this.data.medicines
                .filter((m) => m.patientId === this.patient(q.get("patientId")).id)
                .map((m) => this.showMedicine(m));
      case "POST medicines":
        return this.addMedicine(this.patient(q.get("patientId")), body);
      case "PUT medicines":
        return this.editMedicine(p[1], body);
      case "DELETE medicines":
        return this.removeMedicine(p[1]);
      case "POST medicine-actions":
        return p[2] === "pause"
          ? this.pause(p[1], body)
          : p[2] === "resume"
            ? this.resume(p[1])
            : p[2] === "reschedule"
              ? this.changeTimes(p[1], body)
              : this.refill(p[1], body);
      case "GET doses":
        return this.doses(this.patient(q.get("patientId")), q.get("date") || "");
      case "POST doses":
        if (p[1] === "materialize") return this.materialize(body);
        return p[2] === "taken"
          ? this.take(p[1])
          : p[2] === "skip"
            ? this.skip(p[1], body?.reason)
            : p[2] === "undo"
              ? this.undo(p[1])
              : this.moveDose(p[1], body);
      case "GET history":
        return p[1] === "changes" ? this.changes(q) : this.history(q);
    }
    throw new Refused("This needs an internet connection.", 0);
  }

  // ---------- shared ----------
  private patient(id: string | null): Shown {
    const own = this.data.patients.find((p) =>
      id ? p.id === id : p.userId === this.ctx.me.id || !p.userId,
    );
    if (!own) throw new Refused("This person isn't on this phone yet. Connect to the internet first.", 404);
    return own;
  }
  private medicine(id: string): MedicineRow {
    const m = this.data.medicines.find((x) => x.id === id);
    if (!m) throw new Refused("We couldn't find that. It may have been removed.", 404);
    return m;
  }
  private zone = (patientId: string) => this.data.zones[patientId] || "Asia/Kolkata";
  private now = (patientId: string) => local(this.ctx.at, this.zone(patientId));
  private get at() {
    return this.ctx.at.toISOString();
  }
  private note(
    kind: string,
    id: string,
    action: string,
    summary: string,
    patientId: string,
    medicineId: string | null,
    reason = "",
  ) {
    this.data.changes.unshift({
      id: uuid(),
      entityType: kind,
      entityId: id,
      medicineId,
      patientId,
      action,
      actorName: this.ctx.me.name,
      reason: (reason || "").trim(),
      summary,
      at: this.at,
    });
  }
  private ledger(m: MedicineRow, kind: string, amount: number, unit: string, extra: Body = {}) {
    this.data.refills.push({
      id: uuid(),
      medicineId: m.id,
      patientId: m.patientId,
      kind,
      quantity: round(amount),
      unit,
      stockAfter: m.stockQuantity,
      pharmacy: "",
      note: "",
      actorUserId: this.ctx.me.id,
      actorName: this.ctx.me.name,
      at: this.at,
      ...extra,
    });
  }

  // ---------- people ----------
  private savePatient(id: string | null, r: Body): Shown {
    const name = (r.name || "").trim();
    const email = (r.email || "").trim().toLowerCase();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email))
      throw new Refused("Enter a valid email address for the patient, or leave it empty.");
    let p = id ? this.patient(id) : null;
    const first = !p?.name;
    if (!p) {
      p = { id: this.ctx.newId, userId: this.ctx.me.id, attachments: [], ownerName: this.ctx.me.name, canMarkOwnDoses: false, isLinked: false, linkedUserName: null, isMyPatientProfile: false };
      this.data.patients.push(p);
      this.data.zones[p.id] = Object.values(this.data.zones)[0] || Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    Object.assign(p, {
      name,
      dob: r.dob || null,
      conditions: r.conditions || [],
      notes: r.notes || "",
      relationship: r.relationship ?? p.relationship ?? null,
      mobile: (r.mobile || "").trim(),
      doctor: (r.doctor || "").trim(),
      medicalHistory: (r.medicalHistory || "").trim(),
      profileImageUrl: r.profileImageUrl || null,
      doctorPhotoUrl: r.doctorPhotoUrl || null,
      ...(r.email === undefined ? {} : { email }),
      ...(r.attachments
        ? { attachments: r.attachments.map((a: Body) => ({ ...a, url: a.url || a.dataUrl })) }
        : {}),
    });
    this.note("patient", p.id, first ? "created" : "updated", first ? `${name} added as a patient` : `${name}'s details edited`, p.id, null);
    return p;
  }

  // ---------- health records ----------
  private recordsOf(patientId: string) {
    return this.data.records
      .filter((r) => r.patientId === patientId)
      .sort(
        (a, b) =>
          Number(!a.date) - Number(!b.date) ||
          (b.date || "").localeCompare(a.date || "") ||
          b.createdAt.localeCompare(a.createdAt),
      );
  }
  private saveRecord(patientId: string, id: string | undefined, r: Body) {
    const title = (r.title || "").trim();
    if (title.length < 2 || title.length > 140) throw new Refused("Enter a title (2–140 characters).");
    if (r.date && r.date > addDays(this.ctx.at.toISOString().slice(0, 10), 1))
      throw new Refused("The date can't be in the future.");
    let row = id ? this.data.records.find((x) => x.id === id) : undefined;
    if (id && !row) throw new Refused("Record not found.", 404);
    if (!row) {
      row = { id: this.ctx.newId, patientId, createdAt: this.at, sourceUrl: null, sourceMimeType: null };
      this.data.records.push(row);
    }
    Object.assign(row, {
      date: r.date || null,
      type: r.type,
      title,
      details: (r.details || "").trim().slice(0, 4000),
      doctor: (r.doctor || "").trim(),
      facility: (r.facility || "").trim(),
      medicines: (r.medicines || []).filter((m: Body) => m.name?.trim()),
      aiExtracted: !!r.aiExtracted,
      updatedAt: this.at,
      ...(r.sourceDataUrl
        ? { sourceUrl: r.sourceDataUrl, sourceMimeType: /^data:([^;,]+)/.exec(r.sourceDataUrl)?.[1] }
        : r.removeSource
          ? { sourceUrl: null, sourceMimeType: null }
          : {}),
    });
    return row;
  }
  private removeRecord(patientId: string, id: string) {
    const i = this.data.records.findIndex((r) => r.id === id && r.patientId === patientId);
    if (i < 0) throw new Refused("Record not found.", 404);
    this.data.records.splice(i, 1);
  }

  // ---------- medicines ----------
  private projection(m: MedicineRow, days = 1) {
    const now = this.now(m.patientId);
    const hourAgo = this.ctx.at.getTime() - 3_600_000;
    const before = local(new Date(hourAgo), this.zone(m.patientId)).time;
    const from = before > now.time ? "00:00" : before;
    const done = this.data.doses
      .filter((d) => d.medicineId === m.id && d.date === now.date && !d.rescheduledFromId && DONE.includes(d.status))
      .map((d) => d.time);
    const left = timesOn(m, now.date).filter((t) => !done.includes(t) && t >= from).length;
    return project(m, now.date, left, days);
  }
  private lastRefill(m: MedicineRow) {
    const at = this.data.refills
      .filter((r) => r.medicineId === m.id && ["initial", "opening", "refill"].includes(r.kind))
      .map((r) => r.at);
    return at.length ? at.reduce((a, b) => (Date.parse(a) > Date.parse(b) ? a : b)) : m.lastRefillAt;
  }
  private showMedicine(m: MedicineRow) {
    const s = this.projection(m);
    return {
      id: m.id,
      patientId: m.patientId,
      patientName: this.patient(m.patientId).name,
      name: m.name,
      strength: m.strength,
      form: m.form,
      condition: m.condition,
      frequencyPattern: m.frequencyPattern,
      specificDays: list(m.specificDaysJson),
      cycleEvery: m.cycleEvery,
      cycleUnit: m.cycleUnit,
      times: list(m.timesJson),
      liquid: m.liquid,
      withFood: m.withFood,
      startDate: m.startDate,
      durationType: m.durationType,
      durationValue: m.durationValue,
      durationUnit: m.durationUnit,
      supplyCount: m.supplyCount,
      refillThreshold: m.refillThreshold,
      isRecurring: m.isRecurring,
      pauseStartDate: m.pauseStartDate,
      pauseEndDate: m.pauseEndDate,
      endedOn: m.endedOn,
      rescheduledFromId: m.rescheduledFromId,
      previousTimes: m.previousTimesJson ? list(m.previousTimesJson) : null,
      doseAmount: m.doseAmount,
      stockQuantity: m.stockQuantity,
      stockUnit: m.stockUnit,
      perDose: s.perDose,
      daysLeft: s.daysLeft,
      runOutDate: s.runOutDate,
      stockStatus: s.status,
      prescribedBy: m.prescribedBy,
      lastRefillAt: this.lastRefill(m),
      scheduleValidFrom: m.scheduleValidFrom ?? m.startDate,
      scheduleHistory: allVersions(m).map((v) => ({
        validFrom: v.validFrom,
        validTo: v.validTo ?? null,
        times: v.times,
        changeReason: v.endReason ?? null,
      })),
    };
  }
  private apply(m: MedicineRow, r: Body) {
    if (!r.name?.trim() || !r.strength?.trim() || !r.times?.length)
      throw new Refused("Medicine name, strength and at least one dose time are required.");
    if (!day.test(r.startDate || "")) throw new Refused("Enter a valid start date (YYYY-MM-DD).");
    if (r.times.some((t: string) => !hhmm.test(t)))
      throw new Refused("Dose times must use the HH:mm format, e.g. 08:00.");
    const amount = (r.doseAmount || "").trim();
    if (!amount) throw new Refused("Enter how much to take per dose (e.g. ½ tablet or 5 ml).");
    const newStart = m.startDate !== r.startDate;
    Object.assign(m, {
      name: r.name.trim(),
      strength: r.strength.trim(),
      form: r.form,
      condition: (r.condition || "").trim(),
      frequencyPattern: r.frequencyPattern,
      specificDaysJson: JSON.stringify(r.specificDays || []),
      cycleEvery: Math.max(1, r.cycleEvery),
      cycleUnit: r.cycleUnit,
      timesJson: JSON.stringify([...new Set(r.times)]),
      liquid: r.liquid,
      withFood: !!r.withFood,
      startDate: r.startDate,
      doseAmount: amount,
      durationType: r.durationType,
      durationValue: Math.max(1, r.durationValue),
      durationUnit: r.durationUnit,
      prescribedBy: (r.prescribedBy ?? m.prescribedBy ?? "").trim(),
      isRecurring: r.isRecurring,
      refillThreshold: r.isRecurring ? Math.max(0, r.refillThreshold) : 0,
    });
    if (newStart) {
      // Times that had passed when the medicine was added are not doses.
      const now = this.now(m.patientId);
      m.firstDoseTime = m.startDate === now.date ? now.time : null;
    }
  }
  private addMedicine(p: Shown, r: Body) {
    const m = {
      id: this.ctx.newId,
      patientId: p.id,
      startDate: "",
      pauseStartDate: null,
      pauseEndDate: null,
      endedOn: null,
      rescheduledFromId: null,
      previousTimesJson: null,
      firstDoseTime: null,
      scheduleValidFrom: null,
      scheduleHistoryJson: "[]",
      prescribedBy: "",
    } as unknown as MedicineRow;
    this.apply(m, r);
    const { perDose, unit } = parseAmount(m.doseAmount, m.form);
    const qty = r.stockQuantity ?? r.supplyCount * perDose;
    if (!(qty > 0)) throw new Refused(`Enter how many ${unit}s you have (more than 0).`);
    m.stockUnit = unit;
    m.stockQuantity = round(qty);
    m.lastRefillAt = this.at;
    syncDoses(m);
    this.data.medicines.push(m);
    this.ledger(m, "initial", qty, unit, { note: "First fill" });
    this.note("medicine", m.id, "created", `${m.name} ${m.strength} added to the plan with ${quantity(qty, unit)}`, p.id, m.id);
    return this.showMedicine(m);
  }
  private editMedicine(id: string, r: Body) {
    const m = this.medicine(id);
    this.apply(m, r);
    const { unit } = parseAmount(m.doseAmount, m.form);
    m.stockUnit = unit;
    if (r.stockQuantity != null && r.stockQuantity !== m.stockQuantity) {
      if (r.stockQuantity < 0) throw new Refused(`The number of ${unit}s can't be negative. Enter 0 or more.`);
      const by = r.stockQuantity - m.stockQuantity;
      m.stockQuantity = round(r.stockQuantity);
      this.ledger(m, "adjustment", by, unit, { note: "Corrected while editing" });
    }
    syncDoses(m);
    this.note("medicine", m.id, "updated", `${m.name} details edited`, m.patientId, m.id);
    return this.showMedicine(m);
  }
  private removeMedicine(id: string) {
    const m = this.medicine(id);
    this.data.medicines = this.data.medicines.filter((x) => x !== m);
    this.data.doses = this.data.doses.filter((d) => d.medicineId !== id);
    this.note("medicine", id, "deleted", `${m.name} ${m.strength} removed from the plan`, m.patientId, id);
  }
  private pause(id: string, r: Body) {
    const m = this.medicine(id);
    if ((r.reason || "").trim().length < 3)
      throw new Refused("Tell us briefly why this medicine is being paused.");
    if (!day.test(r.startDate || "")) throw new Refused("Invalid pause date.");
    if (r.endDate && r.endDate < r.startDate)
      throw new Refused("The pause end date must be a valid date on or after the start date.");
    m.pauseStartDate = r.startDate;
    m.pauseEndDate = r.endDate || null;
    this.note("medicine", id, "paused", `${m.name} paused from ${shortDay(r.startDate)}${r.endDate ? ` to ${shortDay(r.endDate)}` : " until resumed"}`, m.patientId, id, r.reason);
    return { id, pauseStartDate: m.pauseStartDate, pauseEndDate: m.pauseEndDate };
  }
  private resume(id: string) {
    const m = this.medicine(id);
    const today = this.now(m.patientId).date;
    if (!isPaused(m, today) && !(m.pauseStartDate && m.pauseStartDate > today))
      throw new Refused(`${m.name} isn't paused.`);
    if (m.pauseStartDate! >= today) m.pauseStartDate = m.pauseEndDate = null;
    else m.pauseEndDate = addDays(today, -1);
    this.note("medicine", id, "resumed", `${m.name} resumed`, m.patientId, id);
    return { id, pauseStartDate: m.pauseStartDate, pauseEndDate: m.pauseEndDate };
  }
  private changeTimes(id: string, r: Body) {
    const m = this.medicine(id);
    const now = this.now(m.patientId);
    if ((r.reason || "").trim().length < 3)
      throw new Refused("Add a short reason for changing the schedule.");
    if (m.endedOn && m.endedOn <= now.date)
      throw new Refused(`${m.name} has ended, so its schedule can't be changed.`);
    if (!day.test(r.effectiveDate || "")) throw new Refused("Choose a valid start date for the new schedule.");
    if (r.effectiveDate < now.date) throw new Refused("The new schedule can't start in the past.");
    const times: string[] = [...new Set<string>((r.times || []).map((t: string) => t.trim()).filter(Boolean))].sort();
    if (!times.length || times.some((t) => !hhmm.test(t)))
      throw new Refused("Add at least one valid dose time (HH:mm).");
    const next = (from: string) => {
      let d = from;
      for (let i = 0; i < 400; i++, d = addDays(d, 1)) if (occurs(m, d)) return d;
      throw new Refused("This medicine has no upcoming doses to reschedule.");
    };
    let start = next(r.effectiveDate < m.startDate ? m.startDate : r.effectiveDate);
    const then = [...new Set((versionOn(m, start) ?? currentVersion(m)).times)];
    if (JSON.stringify(times) === JSON.stringify(then))
      throw new Refused("Nothing has changed. Pick a different start date or dose time.");
    let firstDoseTime: string | null = null;
    if (start === now.date) {
      const todays = this.data.doses.filter((d) => d.medicineId === id && d.date === now.date);
      if (todays.some((d) => ["taken", "skipped"].includes(d.status)) || !times.some((t) => t > now.time))
        start = next(addDays(now.date, 1));
      else {
        firstDoseTime = now.time;
        this.data.doses = this.data.doses.filter((d) => !todays.includes(d) || DONE.includes(d.status));
      }
    }
    if (m.durationType !== "ongoing" && start >= addDays(m.startDate, courseDays(m)))
      throw new Refused(`${m.name}'s course ends before then, so there are no later doses to reschedule.`);
    this.data.doses = this.data.doses.filter(
      (d) => !(d.medicineId === id && d.date >= start && d.date > now.date && d.status === "pending" && !d.rescheduledFromId),
    );
    const kept = [...pastVersions(m), currentVersion(m)].filter((v) => v.validFrom < start);
    const last = kept[kept.length - 1];
    if (last)
      kept[kept.length - 1] = {
        ...last,
        validTo: last.validTo && last.validTo < start ? last.validTo : start,
        endReason: r.reason.trim(),
        endedAt: this.at,
      };
    m.scheduleHistoryJson = JSON.stringify(kept);
    m.previousTimesJson = last ? JSON.stringify(last.times) : null;
    m.timesJson = JSON.stringify(times);
    m.scheduleValidFrom = start === m.startDate ? null : start;
    m.firstDoseTime = firstDoseTime;
    const say = (ts: string[]) => ts.map(clock).join(", ");
    this.note("medicine", id, "schedule_changed", `${m.name}: times changed from ${say(then)} to ${say(times)} starting ${shortDay(start)}`, m.patientId, id, r.reason);
    return this.showMedicine(m);
  }
  private refill(id: string, r: Body) {
    const m = this.medicine(id);
    if (!(r.quantity > 0) || r.quantity > 100000)
      throw new Refused("Enter how much you added (more than 0).");
    const at = r.date ? `${r.date}T12:00:00.000Z` : this.at;
    const { unit } = parseAmount(m.doseAmount, m.form);
    m.stockUnit = unit;
    m.stockQuantity = round(m.stockQuantity + r.quantity);
    m.lastRefillAt = at;
    syncDoses(m);
    this.ledger(m, "refill", r.quantity, unit, { pharmacy: (r.pharmacy || "").trim(), note: (r.note || "").trim(), at });
    this.note("medicine", id, "refilled", `${m.name}: +${quantity(r.quantity, unit)} (now ${quantity(m.stockQuantity, unit)})`, m.patientId, id, r.note);
    return { id, stockQuantity: m.stockQuantity, stockUnit: unit, dosesLeft: m.supplyCount };
  }
  private refillsOf(id: string) {
    return this.data.refills
      .filter((r) => r.medicineId === id)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .map(({ id, kind, quantity, unit, stockAfter, pharmacy, note, actorName, at }) => ({ id, kind, quantity, unit, stockAfter, pharmacy, note, actorName, at }));
  }
  private changesOf(id: string) {
    return this.newest(this.data.changes.filter((c) => c.medicineId === id)).slice(0, 300);
  }
  private newest = (rows: ChangeRow[]) => [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  private stockPlan(patientId: string, days: number) {
    const p = this.patient(patientId);
    const today = this.now(patientId).date;
    const rows = this.data.medicines
      .filter((m) => m.patientId === patientId && (!m.endedOn || m.endedOn > today))
      .map((m) => {
        const s = this.projection(m, days);
        return {
          medicineId: m.id,
          name: m.name,
          strength: m.strength,
          form: m.form,
          condition: m.condition,
          prescribedBy: m.prescribedBy || p.doctor || "",
          doseAmount: m.doseAmount,
          times: timesOf(m),
          frequency: m.frequencyPattern,
          ...s,
          stockQuantity: m.stockQuantity,
          paused: isPaused(m, today),
          courseEnds: m.durationType === "ongoing" ? null : addDays(m.startDate, courseDays(m) - 1),
          lastRefillAt: this.lastRefill(m),
          refillThreshold: m.refillThreshold,
        };
      })
      .sort((a, b) => Number(b.insufficient) - Number(a.insufficient) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
    return { patientId, patientName: p.name, doctor: p.doctor || "", days, today, generatedAt: this.at, rows };
  }

  // ---------- doses ----------
  private dueAt = (d: DoseRow) => scheduledAt(d.date, d.time, this.zone(d.patientId));
  private settle(d: DoseRow) {
    if (d.status === "pending" && d.date === this.now(d.patientId).date && this.ctx.at.getTime() > this.dueAt(d)) {
      d.status = "missed";
      d.missedAt ??= this.at;
    }
    return d;
  }
  private blank = (m: MedicineRow, date: string, time: string): DoseRow => ({
    id: doseId(m.patientId, m.id, date, time),
    patientId: m.patientId,
    medicineId: m.id,
    date,
    time,
    status: "pending",
    takenAt: null,
    skipReason: null,
    rescheduleTo: null,
    rescheduleToTime: null,
    rescheduledFromId: null,
    actionedByUserId: null,
    missedAt: null,
  });
  private showDose(d: DoseRow, m: MedicineRow, extra: Body = {}) {
    const from = d.rescheduledFromId && this.data.doses.find((x) => x.id === d.rescheduledFromId);
    return {
      id: d.id,
      medicineId: m.id,
      patientId: d.patientId,
      patientName: this.patient(d.patientId).name,
      medName: m.name,
      strength: m.strength,
      form: m.form,
      condition: m.condition,
      time: d.time,
      liquid: m.liquid,
      withFood: m.withFood,
      status: d.status,
      takenAt: d.takenAt,
      skipReason: d.skipReason,
      rescheduleTo: d.rescheduleTo,
      actionedByUserId: d.actionedByUserId,
      actionedByName: d.actionedByUserId ? (this.data.names[d.actionedByUserId] ?? null) : null,
      rescheduleToTime: d.rescheduleToTime,
      rescheduledFromId: d.rescheduledFromId,
      rescheduledFromDate: from ? from.date : null,
      rescheduledFromTime: from ? from.time : null,
      date: d.date,
      doseAmount: m.doseAmount,
      ...extra,
    };
  }
  private doses(p: Shown, date: string) {
    if (!day.test(date)) throw new Refused("Choose a valid date.");
    const future = date > this.now(p.id).date;
    const stored = this.data.doses.filter((d) => d.patientId === p.id && d.date === date);
    const out: { d: DoseRow; m: MedicineRow; virtual: boolean }[] = [];
    for (const m of this.data.medicines.filter((x) => x.patientId === p.id)) {
      const mine = stored.filter((d) => d.medicineId === m.id);
      if (occurs(m, date))
        for (const time of timesOn(m, date)) {
          const had = mine.find((d) => d.time === time);
          const d = had ?? this.blank(m, date, time);
          if (!had && !future) this.data.doses.push(d);
          out.push({ d: this.settle(d), m, virtual: !had && future });
        }
      for (const d of mine)
        if ((d.rescheduledFromId || DONE.includes(d.status)) && !out.some((o) => o.d === d))
          out.push({ d: this.settle(d), m, virtual: false });
    }
    return out
      .filter(({ d }) => !(d.status === "rescheduled" && d.rescheduleTo === date))
      .map(({ d, m, virtual }) =>
        this.showDose(d, m, {
          isVirtual: virtual,
          history: this.newest(
            this.data.changes.filter(
              (c) => c.entityType === "dose" && (c.entityId === d.id || c.entityId === d.rescheduledFromId),
            ),
          ).reverse(),
        }),
      )
      .sort((a, b) => a.time.localeCompare(b.time));
  }
  private dose(id: string) {
    const d = this.data.doses.find((x) => x.id === id);
    if (!d) throw new Refused("Dose not found.", 404);
    return { d: this.settle(d), m: this.medicine(d.medicineId) };
  }
  /** Same limits as the server: a little early is fine, and much later isn't. */
  private inTime(d: DoseRow, early: string, late: string) {
    const now = this.ctx.at.getTime();
    if (early && now < this.dueAt(d) - this.ctx.earlyMinutes * 60_000) throw new Refused(early);
    if (now > this.dueAt(d) + this.ctx.windowHours * 3_600_000) throw new Refused(late);
  }
  private take(id: string) {
    const { d, m } = this.dose(id);
    const { earlyMinutes, windowHours } = this.ctx;
    this.inTime(
      d,
      `This dose can be taken from ${earlyMinutes} minutes before its scheduled time.`,
      `This dose can no longer be marked: doses can be recorded up to ${windowHours} hours after their scheduled time.`,
    );
    const { perDose, unit } = parseAmount(m.doseAmount, m.form);
    if (m.stockQuantity < perDose)
      throw new Refused(`Not enough ${m.name} left (${quantity(m.stockQuantity, unit)}). Record a refill first.`);
    if (d.status === "taken") return this.showDose(d, m);
    d.status = "taken";
    d.takenAt = this.at;
    d.actionedByUserId = this.ctx.me.id;
    m.stockQuantity = round(m.stockQuantity - perDose);
    syncDoses(m);
    this.ledger(m, "dose_taken", -perDose, unit, { note: `${shortDay(d.date)} ${d.time}` });
    this.note("dose", d.id, "taken", `${m.name} taken (${slot(d.date, d.time)})`, d.patientId, m.id);
    return this.showDose(d, m);
  }
  private skip(id: string, reason?: string) {
    const { d, m } = this.dose(id);
    this.inTime(
      d,
      `This dose can be skipped from ${this.ctx.earlyMinutes} minutes before its scheduled time.`,
      `This dose is locked after ${this.ctx.windowHours} hours.`,
    );
    d.status = "skipped";
    d.skipReason = reason?.trim() || "Skipped by user";
    d.actionedByUserId = this.ctx.me.id;
    this.note("dose", d.id, "skipped", `${m.name} skipped (${slot(d.date, d.time)})`, d.patientId, m.id, d.skipReason);
    return this.showDose(d, m);
  }
  private undo(id: string) {
    const { d, m } = this.dose(id);
    if (d.status !== "rescheduled") this.inTime(d, "", `This dose is locked after ${this.ctx.windowHours} hours.`);
    const was = d.status;
    if (was === "rescheduled") {
      const moved = this.data.doses.find((x) => x.rescheduledFromId === d.id);
      if (moved && ["taken", "skipped"].includes(moved.status))
        throw new Refused("The rescheduled dose was already recorded, so this can't be undone.");
      this.data.doses = this.data.doses.filter((x) => x !== moved);
    }
    if (was === "taken") {
      const { perDose, unit } = parseAmount(m.doseAmount, m.form);
      m.stockQuantity = round(m.stockQuantity + perDose);
      syncDoses(m);
      this.ledger(m, "dose_undone", perDose, unit, { note: `${shortDay(d.date)} ${d.time}` });
    }
    Object.assign(d, { status: "pending", takenAt: null, skipReason: null, rescheduleTo: null, rescheduleToTime: null, missedAt: null, actionedByUserId: this.ctx.me.id });
    this.note("dose", d.id, "undone", `${m.name} reset to pending (${slot(d.date, d.time)}); was ${was}`, d.patientId, m.id);
    return this.showDose(d, m);
  }
  private moveDose(id: string, r: Body) {
    const { d, m } = this.dose(id);
    if ((r.reason || "").trim().length < 3) throw new Refused("Add a short reason for rescheduling.");
    if (["taken", "skipped"].includes(d.status))
      throw new Refused("This dose was already recorded. Undo it first to reschedule.");
    if (d.status === "rescheduled") throw new Refused("This dose has already been rescheduled.");
    const time = r.time?.trim() || d.time;
    if (!hhmm.test(time)) throw new Refused("Choose a valid time.");
    if (scheduledAt(r.date, time, this.zone(d.patientId)) <= this.ctx.at.getTime())
      throw new Refused("Choose a time later than now.");
    if (r.date === d.date && time === d.time) throw new Refused("Pick a different date or time.");
    if (this.data.doses.some((x) => x.medicineId === m.id && x.date === r.date && x.time === time))
      throw new Refused("This medicine already has a dose at that date and time.");
    Object.assign(d, { status: "rescheduled", rescheduleTo: r.date, rescheduleToTime: time, actionedByUserId: this.ctx.me.id });
    const moved = { ...this.blank(m, r.date, time), id: this.ctx.newId, rescheduledFromId: d.id };
    this.data.doses.push(moved);
    this.note("dose", d.id, "rescheduled", `Moved from ${slot(d.date, d.time)} to ${slot(r.date, time)}`, d.patientId, m.id, r.reason);
    return this.showDose(moved, m);
  }
  private materialize(r: Body) {
    const m = this.medicine(r.medicineId);
    let d = this.data.doses.find((x) => x.medicineId === m.id && x.date === r.date && x.time === r.time);
    if (!d) {
      if (!occurs(m, r.date) || !timesOn(m, r.date).includes(r.time))
        throw new Refused("This medicine isn't scheduled at that time.");
      d = this.blank(m, r.date, r.time);
      this.data.doses.push(d);
    }
    return this.showDose(d, m);
  }

  // ---------- history ----------
  private wanted(q: URLSearchParams) {
    const ids = (q.get("patientIds") || "").split(",").filter(Boolean);
    return (id: string | null) => !ids.length || (!!id && ids.includes(id));
  }
  private history(q: URLSearchParams) {
    const wanted = this.wanted(q);
    const [from, to, name, medicineId, period] = ["from", "to", "medicineName", "medicineId", "period"].map((k) => q.get(k) || "");
    const bucket = (t: string) => (t < "11:30" ? "Morning" : t < "17:00" ? "Noon" : t < "21:00" ? "Evening" : "Night");
    return this.data.doses
      .flatMap((d) => {
        const m = this.data.medicines.find((x) => x.id === d.medicineId);
        return m ? [{ d, m }] : [];
      })
      .filter(
        ({ d, m }) =>
          wanted(d.patientId) &&
          (!from || d.date >= from) &&
          (!to || d.date <= to) &&
          (!medicineId || m.id === medicineId) &&
          m.name.toLowerCase().includes(name.trim().toLowerCase()) &&
          (!period || bucket(d.time) === period) &&
          (["taken", "skipped"].includes(d.status) || this.dueAt(d) <= this.ctx.at.getTime()),
      )
      .sort((a, b) => (b.d.date + b.d.time).localeCompare(a.d.date + a.d.time))
      .slice(0, 1000)
      .map(({ d, m }) => ({
        id: d.id,
        patientId: d.patientId,
        patientName: this.patient(d.patientId).name,
        medicineId: m.id,
        medicineName: m.name,
        form: m.form,
        time: d.time,
        date: d.date,
        status: d.status,
        takenAt: d.takenAt,
        skipReason: d.skipReason,
        actionedByUserId: d.actionedByUserId,
        actionedByName: d.actionedByUserId ? (this.data.names[d.actionedByUserId] ?? null) : null,
      }));
  }
  private changes(q: URLSearchParams) {
    const wanted = this.wanted(q);
    const from = q.get("from") || "";
    const to = q.get("to") || "9999";
    return this.newest(
      this.data.changes.filter((c) => wanted(c.patientId) && c.at.slice(0, 10) >= from && c.at.slice(0, 10) <= to),
    )
      .slice(0, 500)
      .map((entry) => ({
        entry,
        patientName: this.data.patients.find((p) => p.id === entry.patientId)?.name || "",
      }));
  }

  /** Doses from today on, for alarms that must ring without a connection. */
  upcoming(days: number) {
    return this.data.patients
      .filter((p) => p.name)
      .flatMap((p) =>
        Array.from({ length: days }, (_, i) => this.doses(p, addDays(this.now(p.id).date, i))).flat(),
      );
  }
}

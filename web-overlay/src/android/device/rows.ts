/** What the phone keeps: the server's own rows, so both sides work out the same plan from them. */
export type MedicineRow = {
  id: string;
  patientId: string;
  name: string;
  strength: string;
  form: string;
  condition: string;
  frequencyPattern: string;
  specificDaysJson: string;
  cycleEvery: number;
  cycleUnit: string;
  timesJson: string;
  liquid: string;
  withFood: boolean;
  startDate: string;
  durationType: string;
  durationValue: number;
  durationUnit: string;
  supplyCount: number;
  refillThreshold: number;
  isRecurring: boolean;
  pauseStartDate: string | null;
  pauseEndDate: string | null;
  doseAmount: string;
  stockQuantity: number;
  stockUnit: string;
  prescribedBy: string;
  lastRefillAt: string | null;
  endedOn: string | null;
  rescheduledFromId: string | null;
  previousTimesJson: string | null;
  firstDoseTime: string | null;
  scheduleValidFrom: string | null;
  scheduleHistoryJson: string;
};
export type DoseRow = {
  id: string;
  patientId: string;
  medicineId: string;
  date: string;
  time: string;
  status: string;
  takenAt: string | null;
  skipReason: string | null;
  rescheduleTo: string | null;
  rescheduleToTime: string | null;
  rescheduledFromId: string | null;
  actionedByUserId: string | null;
  missedAt: string | null;
};
export type RefillRow = {
  id: string;
  medicineId: string;
  patientId: string;
  kind: string;
  quantity: number;
  unit: string;
  stockAfter: number;
  pharmacy: string;
  note: string;
  actorUserId: string;
  actorName: string;
  at: string;
};
export type ChangeRow = {
  id: string;
  entityType: string;
  entityId: string;
  medicineId: string | null;
  patientId: string | null;
  action: string;
  actorName: string;
  reason: string;
  summary: string;
  at: string;
};
// Patients and health records are kept as the server shows them.
export type Shown = { id: string; [key: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Data = {
  patients: Shown[];
  medicines: MedicineRow[];
  doses: DoseRow[];
  refills: RefillRow[];
  records: Shown[];
  changes: ChangeRow[];
  /** Time zone of each patient's owner, which decides what "today" is. */
  zones: Record<string, string>;
  /** Who recorded doses, by user id. */
  names: Record<string, string>;
};
export const noData = (): Data => ({
  patients: [],
  medicines: [],
  doses: [],
  refills: [],
  records: [],
  changes: [],
  zones: {},
  names: {},
});

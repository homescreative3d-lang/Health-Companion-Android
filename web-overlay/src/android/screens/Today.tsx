/**
 * Today, as in the Tended prototype. What can be recorded, and when, follows the same rules as the
 * web app (`doseWindow`), and the server has the last word.
 */
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  Moon,
  PackageSearch,
  Plus,
  Sun,
  Sunrise,
  Sunset,
  X,
} from "lucide-react";
import type { Dose } from "../../api";
import { dateLabel, fmtTime } from "../../lib/dates";
import { doseWindow, opensAt } from "../../lib/doseWindow";
import { isPausedOn } from "../../constants/options";
import { useCare } from "../../hooks/CareAppContext";
import { useNow } from "../../hooks/useNow";
import { Avatar } from "../../components/Avatar";
import { Modal } from "../../components/Modal";
import type { DoseAction } from "../../components/DoseRow";
import { soonDate } from "../facts";
import { MedArt, PersonSheet } from "../parts";
import { AddSheet } from "./Medicines";
import { SyncLine } from "./SyncStatus";
import { ReminderReachBanner } from "../../components/ReminderReachBanner";
import { EmptyArt } from "../../components/art/EmptyArt";
import { Celebration } from "../../components/art/Celebration";
import { CareTeamCard } from "../../components/CareTeamCard";
import { SkeletonList } from "../../components/Skeleton";

const ICONS = { Morning: Sunrise, Afternoon: Sun, Evening: Sunset, Night: Moon };

/** Where a dose stands, in the words shown on screen. */
type State = "taken" | "skipped" | "moved" | "missed" | "due" | "soon" | "later";

function stateOf(d: Dose, date: string, now: Date): State {
  if (d.status === "taken" || d.status === "skipped") return d.status;
  if (d.status === "rescheduled") return "moved";
  const w = doseWindow(date, d, now);
  return w === "locked" ? "missed" : w === "open" ? "due" : w === "early" ? "soon" : "later";
}

const time = (at: Date) => at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function statusText(d: Dose, s: State): string {
  const by =
    d.actionedByName && d.actionedByName.trim() !== (d.patientName || "").trim()
      ? `, by ${d.actionedByName.split(" ")[0]}`
      : "";
  switch (s) {
    case "taken":
      return `Taken${d.takenAt ? ` ${time(new Date(d.takenAt))}` : ""}${by}`;
    case "skipped":
      return `Skipped${by}`;
    case "moved":
      return d.rescheduleTo
        ? `Moved to ${dateLabel(d.rescheduleTo)}${d.rescheduleToTime ? `, ${fmtTime(d.rescheduleToTime)}` : ""}`
        : "Moved";
    case "missed":
      return "Not recorded";
    default:
      return "";
  }
}

export function Today({ onReschedule }: { onReschedule?: (d: Dose) => void }) {
  const app = useCare();
  const { grouped, meds, selectedDate: date, doseAction: onDose, readOnly, setTab } = app;
  const loading = app.planLoading;
  const patient = app.patient!;
  const canAct = app.canActOnDoses(patient);
  const onAddPatient = () => app.startAddPatient();
  const [adding, setAdding] = useState(false);
  const onAdd = () => setAdding(true);
  const now = useNow();
  const { unreadCount } = app;
  const [busy, setBusy] = useState<string[]>([]);
  const [openId, setOpenId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  // Doses recorded during this visit stay in place, so a wrong tap can be undone where it happened.
  const [touched, setTouched] = useState<string[]>([]);

  const all = grouped.flatMap((g) => g.items);
  const state = (d: Dose) => stateOf(d, date, now);
  const counted = all.filter((d) => d.status !== "rescheduled");
  const taken = counted.filter((d) => d.status === "taken").length;
  const allTaken = counted.length > 0 && taken === counted.length;
  const next = all.find((d) => ["due", "soon", "later"].includes(state(d)));
  const open = all.find((d) => d.id === openId);
  const name = patient.name.split(" ")[0];

  const [celebrate, setCelebrate] = useState(false);
  const before = useRef(taken);
  useEffect(() => {
    const finished = allTaken && before.current < taken;
    before.current = taken;
    if (!finished) return;
    setCelebrate(true);
    const t = window.setTimeout(() => setCelebrate(false), 1600);
    return () => window.clearTimeout(t);
  }, [allTaken, taken]);

  /** Records doses one after another, ignoring taps on a dose that is already being saved. */
  const act = async (doses: Dose[], action: DoseAction) => {
    const ids = doses.map((d) => d.id);
    if (ids.some((id) => busy.includes(id))) return;
    setBusy((b) => [...b, ...ids]);
    setTouched((t) => [...t, ...ids]);
    setOpenId("");
    try {
      for (const d of doses) await onDose(d, action);
    } finally {
      setBusy((b) => b.filter((id) => !ids.includes(id)));
    }
  };
  const canRecord = (d: Dose) => canAct && ["due", "soon"].includes(state(d));
  const canUndo = (d: Dose) =>
    canAct &&
    (d.status === "rescheduled" ||
      ((d.status === "taken" || d.status === "skipped") &&
        ["open", "early"].includes(doseWindow(date, d, now))));
  // The amount of an injection is worth a look, so it opens first instead of saving on one tap.
  const needsLook = (d: Dose) => d.form === "Injection";

  const low = meds.filter(
    (m) => m.isRecurring && !isPausedOn(m) && m.supplyCount <= m.refillThreshold,
  );

  // One block per time of day, soonest first. Finished blocks fold into one line.
  const blocks = grouped.flatMap((g) =>
    [...new Set(g.items.map((d) => d.time))].map((t) => ({
      part: g.name,
      time: t,
      doses: g.items.filter((d) => d.time === t),
    })),
  );
  const finished = (b: { doses: Dose[] }) =>
    b.doses.every(
      (d) => ["taken", "skipped", "moved"].includes(state(d)) && !touched.includes(d.id),
    );
  const folded = blocks.filter(finished);
  const foldedDoses = folded.reduce((n, b) => n + b.doses.length, 0);
  const shown = showDone ? blocks : blocks.filter((b) => !finished(b));

  const row = (d: Dose) => {
    const s = state(d);
    const saving = busy.includes(d.id);
    const text = statusText(d, s);
    const detail = [d.strength, d.doseAmount, d.withFood ? "with food" : ""]
      .filter(Boolean)
      .join(", ");
    return (
      <li key={d.id} className={`dose-line is-${s}`}>
        <button className="dose-open" onClick={() => setOpenId(d.id)}>
          <span className="dose-art">
            <MedArt form={d.form} time={d.time} />
          </span>
          <span className="dose-copy">
            <b>{d.medName}</b>
            <span>{detail}</span>
            {text && <span className="dose-state">{text}</span>}
          </span>
        </button>
        {(canRecord(d) || s === "taken") && (
          <button
            className={s === "taken" ? "dose-check done" : "dose-check"}
            disabled={saving || (s === "taken" && !canUndo(d))}
            aria-label={s === "taken" ? `${d.medName} taken. Undo` : `Mark ${d.medName} as taken`}
            aria-busy={saving}
            onClick={() =>
              s === "taken"
                ? setOpenId(d.id)
                : needsLook(d)
                  ? setOpenId(d.id)
                  : void act([d], "taken")
            }
          >
            <span>
              {saving ? (
                <i className="spinner" />
              ) : (
                s === "taken" && <Check size={18} strokeWidth={3} />
              )}
            </span>
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="page-scroll today-new">
      {celebrate && <Celebration />}
      <header className="today-head">
        <button
          className="today-person"
          onClick={() => (patient.id ? setChoosing(true) : onAddPatient())}
          aria-haspopup="dialog"
        >
          <Avatar name={patient.name} src={patient.profileImageUrl} />
          <span>
            <b>
              {name || "Add a person"}
              <ChevronDown size={18} aria-hidden="true" />
            </b>
            {!loading && patient.id && (
              <small>
                {!counted.length
                  ? "No doses today"
                  : allTaken
                    ? "All taken today"
                    : `${taken} of ${counted.length} taken${next ? (state(next) === "due" ? `, ${fmtTime(next.time)} is due` : `, next ${fmtTime(next.time)}`) : ""}`}
              </small>
            )}
          </span>
        </button>
        <button
          className="icon-btn today-calendar"
          aria-label="Calendar"
          onClick={() => setTab("calendar")}
        >
          <CalendarDays size={22} aria-hidden="true" />
        </button>
        <button
          className="icon-btn today-alerts"
          aria-label={unreadCount ? `Alerts, ${unreadCount} new` : "Alerts"}
          onClick={() => setTab("alerts")}
        >
          <Bell size={22} aria-hidden="true" />
          {unreadCount > 0 && <i />}
        </button>
      </header>

      <SyncLine />
      {patient.id && (
        <ReminderReachBanner
          patientId={patient.id}
          patientName={patient.name || "this patient"}
          onSetup={() => setTab("notifications")}
        />
      )}
      {loading && <SkeletonList rows={3} label="Loading schedule" />}

      {!loading && all.length > 0 && (
        <>
          <ul className="pill-box" aria-label="Today by time of day">
            {grouped.map(({ name: p, items }) => {
              const Icon = ICONS[p];
              const plan = items.filter((d) => d.status !== "rescheduled");
              const missed = plan.filter((d) => state(d) === "missed").length;
              const left = plan.filter((d) => !["taken", "skipped"].includes(state(d))).length;
              const text = !plan.length
                ? "None"
                : missed
                  ? `Check ${missed}`
                  : left
                    ? `${left} left`
                    : "Done";
              return (
                <li
                  key={p}
                  className={`part-${p.toLowerCase()} ${next && items.includes(next) ? "now" : ""} ${missed ? "check" : ""}`}
                >
                  <Icon size={18} aria-hidden="true" />
                  <b>{p}</b>
                  <i aria-hidden="true">
                    {text === "Done" ? (
                      <Check size={15} strokeWidth={3} />
                    ) : (
                      plan
                        .filter((d) => !["taken", "skipped"].includes(state(d)))
                        .slice(0, 2)
                        .map((d) => <MedArt key={d.id} form={d.form} time={d.time} size={30} />)
                    )}
                  </i>
                  <span>{text}</span>
                </li>
              );
            })}
          </ul>

          {low.length > 0 && (
            <div className="today-strip">
              <PackageSearch size={18} aria-hidden="true" />
              <span>
                {low.length > 1
                  ? `${low.length} medicines are running low`
                  : low[0].runOutDate
                    ? `${low[0].name} runs out ${soonDate(low[0].runOutDate)}`
                    : `${low[0].name} is running low`}
              </span>
              <button className="btn soft sm" onClick={() => setTab("stock")}>
                Refill
              </button>
            </div>
          )}
          {foldedDoses > 0 && (
            <div className="today-strip">
              <Check size={18} aria-hidden="true" />
              <span>
                {foldedDoses} done{next ? " earlier" : ""} today
              </span>
              <button
                className="btn soft sm"
                aria-expanded={showDone}
                onClick={() => setShowDone(!showDone)}
              >
                {showDone ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                {showDone ? "Hide" : "Show"}
              </button>
            </div>
          )}

          {shown.map((b) => {
            const Icon = ICONS[b.part];
            const together = b.doses.filter((d) => canRecord(d) && !needsLook(d));
            return (
              <section key={b.part + b.time} className={`dose-block part-${b.part.toLowerCase()}`}>
                <h2>
                  <Icon size={17} aria-hidden="true" />
                  {fmtTime(b.time)} <small>{b.part}</small>
                  {b.doses.some((d) => state(d) === "due") && <em>Due now</em>}
                </h2>
                <div className="card">
                  <ul>{b.doses.map(row)}</ul>
                  {together.length > 1 && (
                    <button
                      className="btn primary full"
                      disabled={together.some((d) => busy.includes(d.id))}
                      onClick={() => void act(together, "taken")}
                    >
                      <Check size={18} aria-hidden="true" />
                      {together.length === 2
                        ? "Mark both as taken"
                        : `Mark ${together.length} as taken`}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
          {!readOnly && (
            <button className="btn soft full" onClick={onAdd}>
              <Plus size={18} aria-hidden="true" />
              Add a medicine
            </button>
          )}
        </>
      )}

      {!loading && all.length === 0 && (
        <div className="card empty-card">
          <EmptyArt kind={patient.id ? (meds.length ? "calendar" : "pills") : "patient"} />
          <b>
            {!patient.id
              ? "Add a person first"
              : meds.length
                ? "Nothing planned today"
                : "No medicines yet"}
          </b>
          <span className="muted">
            {!patient.id
              ? "Then add their medicines and reminders."
              : meds.length
                ? "The calendar shows the next doses."
                : "Add the first one and Tended plans each day."}
          </span>
          {!readOnly && (
            <button className="btn primary" onClick={patient.id ? onAdd : onAddPatient}>
              <Plus size={18} aria-hidden="true" />
              {patient.id ? "Add a medicine" : "Add a person"}
            </button>
          )}
        </div>
      )}

      {readOnly && patient.id && <CareTeamCard patientId={patient.id} title="Your caregivers" />}

      {choosing && <PersonSheet onClose={() => setChoosing(false)} />}
      {adding && <AddSheet onClose={() => setAdding(false)} />}

      {open && (
        <DoseSheet
          d={open}
          s={state(open)}
          opens={time(opensAt(date, open))}
          canRecord={canRecord(open)}
          canUndo={canUndo(open)}
          onAct={(a) => void act([open], a)}
          onReschedule={
            onReschedule && !["taken", "skipped", "moved"].includes(state(open))
              ? () => {
                  setOpenId("");
                  onReschedule(open);
                }
              : undefined
          }
          onClose={() => setOpenId("")}
        />
      )}
    </div>
  );
}

/** One dose: what it is, what happened, and everything that can be done with it now. */
function DoseSheet({
  d,
  s,
  opens,
  canRecord,
  canUndo,
  onAct,
  onReschedule,
  onClose,
}: {
  d: Dose;
  s: State;
  opens: string;
  canRecord: boolean;
  canUndo: boolean;
  onAct: (a: DoseAction) => void;
  onReschedule?: () => void;
  onClose: () => void;
}) {
  const changes = (d.history || []).filter((h) => ["rescheduled", "undone"].includes(h.action));
  return (
    <Modal
      title={`${d.medName} ${d.strength}`}
      icon={<MedArt form={d.form} time={d.time} />}
      onClose={onClose}
    >
      <dl className="dose-facts">
        <div>
          <dt>Amount</dt>
          <dd>{d.doseAmount || "Not set"}</dd>
        </div>
        <div>
          <dt>Planned</dt>
          <dd>
            {fmtTime(d.time)}
            {d.rescheduledFromTime &&
              `, moved from ${d.rescheduledFromDate && d.rescheduledFromDate !== d.date ? `${dateLabel(d.rescheduledFromDate)}, ` : ""}${fmtTime(d.rescheduledFromTime)}`}
          </dd>
        </div>
        {(d.withFood || (d.liquid && d.liquid !== "No liquid needed")) && (
          <div>
            <dt>How</dt>
            <dd>
              {[d.withFood && "With food", d.liquid !== "No liquid needed" && d.liquid]
                .filter(Boolean)
                .join(", ")}
            </dd>
          </div>
        )}
        {statusText(d, s) && (
          <div>
            <dt>Status</dt>
            <dd>{statusText(d, s)}</dd>
          </div>
        )}
        {d.skipReason && d.skipReason !== "Skipped by user" && (
          <div>
            <dt>Reason</dt>
            <dd>{d.skipReason}</dd>
          </div>
        )}
      </dl>
      {s === "later" && (
        <div className="notice info">
          <Info aria-hidden="true" />
          <p>You can record this from {opens}.</p>
        </div>
      )}
      {s === "missed" && (
        <div className="notice warning">
          <AlertCircle aria-hidden="true" />
          <p>The time for recording this dose has passed.</p>
        </div>
      )}
      {canRecord && (
        <>
          <button className="btn primary full" onClick={() => onAct("taken")}>
            <Check size={18} aria-hidden="true" />
            Mark as taken
          </button>
          <button className="btn soft full" onClick={() => onAct("skip")}>
            <X size={18} aria-hidden="true" />
            Skip this dose
          </button>
        </>
      )}
      {onReschedule && (
        <button className="btn soft full" onClick={onReschedule}>
          Move to another time
        </button>
      )}
      {canUndo && (
        <button className="btn danger-ghost full" onClick={() => onAct("undo")}>
          {s === "moved" ? "Undo the move" : `Undo, not ${s}`}
        </button>
      )}
      {changes.length > 0 && (
        <details className="dose-changes">
          <summary>{changes.length === 1 ? "1 change" : `${changes.length} changes`}</summary>
          <ol>
            {changes.map((h) => (
              <li key={h.id}>
                <b>{h.summary}</b>
                <small>
                  {h.actorName},{" "}
                  {new Date(h.at).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                  {h.reason && `. ${h.reason}`}
                </small>
              </li>
            ))}
          </ol>
        </details>
      )}
    </Modal>
  );
}

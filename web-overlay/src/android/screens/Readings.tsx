import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { confirmAction } from "../../components/ConfirmHost";
import { Field } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { SkeletonList } from "../../components/Skeleton";
import { fmtTime, today } from "../../lib/dates";
import {
  dayMonth,
  readingText,
  readingTitle,
  readingsIn,
  useRecords,
  type Reading,
} from "../facts";
import { Card, Choices, Note, Page, Row } from "../parts";

type Kind = Reading["kind"];
const KINDS = [
  ["bp", "Blood pressure"],
  ["sugar", "Blood sugar"],
] as const;
const day = (d: string) => (d === today() ? "Today" : dayMonth(d));

/** Blood pressure and sugar as the family wrote them down. Tended doesn't judge a reading. */
export function Readings() {
  const app = useCare();
  const { records, failed, reload } = useRecords(app.patient?.id || "");
  const [kind, setKind] = useState<Kind>("bp");
  const [adding, setAdding] = useState(false);
  const rows = readingsIn(records).filter((r) => r.kind === kind);
  const last = rows[0];

  const remove = async (r: Reading) => {
    const ok = await confirmAction({
      title: "Remove this reading?",
      message: `${readingText(r)}, ${day(r.date)}. This can't be undone.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await api.deleteMedicalRecord(app.patient!.id, r.id);
      reload();
    } catch (e) {
      app.fail(e);
    }
  };

  return (
    <Page
      title="Readings"
      foot={
        !app.readOnly && (
          <button className="btn primary full" onClick={() => setAdding(true)}>
            <Plus size={18} aria-hidden="true" />
            Add {kind === "bp" ? "blood pressure" : "blood sugar"}
          </button>
        )
      }
    >
      <p className="a-for">{app.patient?.name}</p>
      <Choices label="Kind" options={KINDS} value={kind} onChange={setKind} />
      {failed && <Note tone="m">The readings couldn't be loaded. Check the internet.</Note>}
      {!records && !failed && <SkeletonList rows={3} label="Loading readings" />}
      {last && (
        <div className="card a-plot">
          <b>{readingText(last)}</b>
          <span>
            {day(last.date)}
            {last.time && `, ${fmtTime(last.time)}`}
          </span>
          {rows.length > 1 && <Plot rows={rows.slice(0, 10).reverse()} />}
        </div>
      )}
      {records && !rows.length && <p className="a-none">No readings yet.</p>}
      {rows.length > 0 && (
        <Card>
          {rows.map((r) => (
            <Row
              key={r.id}
              title={readingText(r)}
              text={[day(r.date), r.time && fmtTime(r.time), r.note].filter(Boolean).join(", ")}
              end={
                !app.readOnly && (
                  <button
                    className="icon-btn"
                    aria-label={`Remove ${readingText(r)}`}
                    onClick={() => void remove(r)}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                )
              }
            />
          ))}
        </Card>
      )}
      {adding && (
        <AddReading
          kind={kind}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            app.flash("Reading saved");
            reload();
          }}
        />
      )}
    </Page>
  );
}

/** Pressure as bars from the lower to the upper number, sugar as dots. */
function Plot({ rows }: { rows: Reading[] }) {
  const bp = rows[0].kind === "bp";
  const values = rows.flatMap((r) => (bp ? [r.high, r.low] : [r.high]));
  const min = Math.floor((Math.min(...values) - 10) / 20) * 20;
  const max = Math.ceil((Math.max(...values) + 10) / 20) * 20;
  const y = (v: number) => 130 - ((v - min) / (max - min)) * 120;
  const x = (i: number) => 52 + (i * 240) / Math.max(1, rows.length - 1);
  return (
    <>
      <svg
        viewBox="0 0 310 160"
        role="img"
        aria-label={`Last ${rows.length} readings: ${rows.map(readingText).join(", ")}`}
      >
        {[min, (min + max) / 2, max].map((v) => (
          <g key={v}>
            <path d={`M36 ${y(v)}H304`} className="grid" />
            <text x="30" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {rows.map((r, i) =>
          bp ? (
            <path key={r.id} d={`M${x(i)} ${y(r.high)}V${y(r.low)}`} className="bar" />
          ) : (
            <circle key={r.id} cx={x(i)} cy={y(r.high)} r="5" className="point" />
          ),
        )}
        {[0, rows.length - 1].map((i) => (
          <text key={i} x={x(i)} y="152" textAnchor={i ? "end" : "start"}>
            {dayMonth(rows[i].date)}
          </text>
        ))}
      </svg>
      {bp && <small>Each bar runs from the lower to the upper number.</small>}
    </>
  );
}

function AddReading({
  kind,
  onClose,
  onSaved,
}: {
  kind: Kind;
  onClose: () => void;
  onSaved: () => void;
}) {
  const app = useCare();
  const [high, setHigh] = useState("");
  const [low, setLow] = useState("");
  const [pulse, setPulse] = useState("");
  const [meal, setMeal] = useState("");
  const [date, setDate] = useState(today());
  const [time, setTime] = useState(new Date().toTimeString().slice(0, 5));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bp = kind === "bp";

  const save = async () => {
    const h = Number(high);
    const l = Number(low);
    const whole = (v: string) => /^\d{2,3}$/.test(v);
    // Only catches slips of the finger. It says nothing about what a good reading is.
    if (!whole(high) || (bp && !whole(low))) return setError("Enter the numbers from the meter.");
    if (bp && (h > 300 || l < 20 || l >= h))
      return setError("The upper number comes first and is the larger one. Check the meter.");
    if (!bp && (h < 10 || h > 900)) return setError("Check the number on the meter.");
    if (pulse && (!whole(pulse) || Number(pulse) > 250)) return setError("Check the pulse.");
    if (date > today()) return setError("The date can't be after today.");
    setBusy(true);
    try {
      await api.createMedicalRecord(app.patient!.id, {
        date,
        type: "lab",
        title: readingTitle(kind, h, l),
        details: [time, pulse && `pulse ${pulse}`, meal].filter(Boolean).join(", "),
        doctor: "",
        facility: "",
        medicines: [],
      });
      onSaved();
    } catch (e) {
      app.fail(e);
      setBusy(false);
    }
  };
  const number = (label: string, v: string, set: (v: string) => void, hint?: string) => (
    <Field label={label} hint={hint}>
      <input
        className="input"
        inputMode="numeric"
        maxLength={3}
        value={v}
        onChange={(e) => {
          set(e.target.value.replace(/\D/g, ""));
          setError("");
        }}
      />
    </Field>
  );
  return (
    <Modal
      title={bp ? "Add blood pressure" : "Add blood sugar"}
      onClose={onClose}
      actions={
        <button className="btn primary full" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button>
      }
    >
      <p className="muted">For {app.patient?.name}</p>
      <div className="a-two">
        {bp ? (
          <>
            {number("Upper number", high, setHigh)}
            {number("Lower number", low, setLow)}
          </>
        ) : (
          number("Blood sugar, mg/dL", high, setHigh)
        )}
      </div>
      {bp ? (
        number("Pulse", pulse, setPulse, "optional")
      ) : (
        <Choices
          label="When"
          options={[
            ["before food", "Before food"],
            ["after food", "After food"],
            ["", "Not sure"],
          ]}
          value={meal}
          onChange={setMeal}
        />
      )}
      <div className="a-two">
        <Field label="Date">
          <input
            className="input"
            type="date"
            max={today()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="Time">
          <input
            className="input"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </Field>
      </div>
      {error && <Note tone="r">{error}</Note>}
    </Modal>
  );
}

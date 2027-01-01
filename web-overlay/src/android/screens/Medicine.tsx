import { useEffect, useState } from "react";
import {
  Boxes,
  CalendarDays,
  Clock3,
  HeartPulse,
  History,
  PauseCircle,
  Pencil,
  Play,
  ScrollText,
  ShoppingCart,
  Utensils,
} from "lucide-react";
import type { HistoryRow, Medicine as Med } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { Modal } from "../../components/Modal";
import { isPausedOn } from "../../constants/options";
import { addDays, fmtTime, today } from "../../lib/dates";
import { err } from "../../lib/errors";
import { MedicineHistoryDialog } from "../../screens/modals/MedicineHistoryDialog";
import { PauseDialog } from "../../screens/modals/PauseDialog";
import { RefillDialog, RefillHistoryDialog } from "../../screens/modals/RefillDialogs";
import { dayMonth, historyText, howOften, loadHistory, stockOf, timesOf, useNews } from "../facts";
import { Card, MedicinePicture, Note, Page, Row, Tile, openMedicineId } from "../parts";

/** One medicine: what is left, when it is taken, and everything that can be changed. */
export function Medicine({ onReschedule }: { onReschedule: (m: Med) => void }) {
  const app = useCare();
  const [sheet, setSheet] = useState<"" | "refill" | "stock" | "pause" | "doses" | "changes">("");
  const m = app.meds.find((x) => x.id === openMedicineId());
  if (!m)
    return (
      <Page title="Medicine">
        {!app.planLoading && <p className="a-none">This medicine is no longer in the plan.</p>}
      </Page>
    );
  const s = stockOf(m);
  const paused = isPausedOn(m);
  const edit = !app.readOnly;
  const close = () => setSheet("");
  const soon = m.scheduleValidFrom && m.scheduleValidFrom > today() ? m.scheduleValidFrom : "";

  return (
    <Page
      title={
        <span className="a-title">
          <MedicinePicture m={m} />
          <span>
            {m.name}
            <small>{m.strength}</small>
          </span>
        </span>
      }
      action={
        edit && (
          <button
            className="icon-btn"
            aria-label={`Edit ${m.name}`}
            onClick={() => app.openWizard(m)}
          >
            <Pencil size={20} aria-hidden="true" />
          </button>
        )
      }
    >
      {paused && <Note>Paused. No doses or reminders until you resume it.</Note>}
      {soon && (
        <Note>
          From {dayMonth(soon)}: {m.times.map(fmtTime).join(", ")}
        </Note>
      )}
      <Card>
        <div className="a-stock">
          <span>
            <b>{s.out ? "Out of stock" : s.left}</b>
            <span>{s.lasts}</span>
          </span>
          {edit && !paused && (
            <button className="btn primary sm" onClick={() => setSheet("refill")}>
              <ShoppingCart size={17} aria-hidden="true" />
              Refill
            </button>
          )}
        </div>
      </Card>
      <Card>
        <Row
          lead={<Tile icon={Clock3} />}
          title={timesOf(m).map(fmtTime).join(", ")}
          text={[m.doseAmount, howOften(m)].filter(Boolean).join(". ")}
        />
        <Row
          lead={<Tile icon={Utensils} />}
          title={m.withFood ? "With food" : "No food rule added"}
          text={
            m.liquid && m.liquid !== "No liquid needed" ? `Take with ${m.liquid.toLowerCase()}` : ""
          }
        />
        <Row
          lead={<Tile icon={CalendarDays} />}
          title={
            m.durationType === "ongoing"
              ? "No end date"
              : `For ${m.durationValue} ${m.durationUnit}`
          }
          text={`Since ${dayMonth(m.startDate, true)}`}
        />
      </Card>
      <Card>
        {m.condition && (
          <Row lead={<Tile icon={HeartPulse} />} title="What it is for" text={m.condition} />
        )}
        <Row
          lead={<Tile icon={Boxes} tone="m" />}
          title="Stock history"
          text="Doses, refills and corrections"
          onClick={() => setSheet("stock")}
        />
        <Row
          lead={<Tile icon={History} />}
          title="Dose history"
          text="Only this medicine"
          onClick={() => setSheet("doses")}
        />
        {app.can("change_history") && (
          <Row
            lead={<Tile icon={ScrollText} />}
            title="Changes"
            text="Who changed what, and when"
            onClick={() => setSheet("changes")}
          />
        )}
        {edit && !paused && app.can("rescheduling") && (
          <Row
            lead={<Tile icon={Clock3} />}
            title="Change times"
            text="From a day you choose"
            onClick={() => onReschedule(m)}
          />
        )}
        {edit && (
          <Row
            lead={<Tile icon={paused ? Play : PauseCircle} />}
            title={paused ? "Resume" : "Pause"}
            text={paused ? "Start doses and reminders again" : "Stop doses and reminders for now"}
            onClick={() => (paused ? void app.resumeMedicine(m) : setSheet("pause"))}
          />
        )}
      </Card>
      {edit && (
        <button className="btn a-danger full" onClick={() => void app.removeMedicine(m)}>
          Stop medicine
        </button>
      )}
      {sheet === "refill" && (
        <RefillDialog medicine={m} onClose={close} onRefill={app.refillMedicine} />
      )}
      {sheet === "stock" && <RefillHistoryDialog medicine={m} onClose={close} />}
      {sheet === "pause" && (
        <PauseDialog medicine={m} onClose={close} onPause={app.pauseMedicine} />
      )}
      {sheet === "changes" && <MedicineHistoryDialog medicine={m} onClose={close} />}
      {sheet === "doses" && <Doses m={m} patientId={app.patient!.id} onClose={close} />}
    </Page>
  );
}

function Doses({ m, patientId, onClose }: { m: Med; patientId: string; onClose: () => void }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState("");
  const news = useNews();
  useEffect(() => {
    loadHistory(patientId, addDays(today(), -30), today(), m.name)
      .then((r) => setRows(r.filter((x) => x.medicineId === m.id && x.status !== "rescheduled")))
      .catch((e) => setError(err(e)));
  }, [m.id, m.name, patientId, news]);
  const count = (s: string) => rows?.filter((r) => r.status === s).length ?? 0;
  return (
    <Modal title={`${m.name}, last 30 days`} onClose={onClose}>
      {error && <Note tone="m">{error}</Note>}
      {!rows && !error && <p className="muted">Loading…</p>}
      {rows && (
        <>
          <div className="a-three">
            <span>
              <b>{count("taken")}</b>Taken
            </span>
            <span>
              <b>{count("skipped")}</b>Skipped
            </span>
            <span>
              <b>{count("missed")}</b>Not recorded
            </span>
          </div>
          <Card>
            {rows.map((r) => (
              <Row
                key={r.id}
                title={r.date === today() ? "Today" : dayMonth(r.date)}
                text={`${fmtTime(r.time)}. ${historyText(r)}`}
              />
            ))}
          </Card>
        </>
      )}
    </Modal>
  );
}

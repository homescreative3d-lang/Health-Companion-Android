import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, House } from "lucide-react";
import { api, type Dose, type HistoryRow } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { addDays, fmtTime, today, toLocalIsoDate } from "../../lib/dates";
import { err } from "../../lib/errors";
import { dayMonth, loadHistory, markOf, useNews } from "../facts";
import { Mark, MarkKey } from "./History";
import { Card, MedArt, Note, Page, Row, Tile, go } from "../parts";

/** A month with a mark for each day, and the doses of the day you tap. */
export function Calendar() {
  const { patient, meds } = useCare();
  const id = patient?.id || "";
  const [month, setMonth] = useState(today().slice(0, 7));
  const [day, setDay] = useState(today());
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [error, setError] = useState("");

  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const count = new Date(y, m, 0).getDate();
  const blanks = (first.getDay() + 6) % 7;
  const date = (d: number) => `${month}-${String(d).padStart(2, "0")}`;

  const news = useNews();
  useEffect(() => setRows([]), [id, month]);
  useEffect(() => {
    if (!id || date(1) > today()) return;
    let live = true;
    const end = date(count);
    loadHistory(id, date(1), end < today() ? end : today())
      .then((r) => live && setRows(r))
      .catch((e) => live && setError(err(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, month, news]);
  useEffect(() => setDoses(null), [id, day]);
  useEffect(() => {
    if (!id) return;
    let live = true;
    setError("");
    api
      .getDoses(day, id)
      .then((d) => live && setDoses([...d].sort((a, b) => a.time.localeCompare(b.time))))
      .catch((e) => live && (setError(err(e)), setDoses([])));
    return () => {
      live = false;
    };
  }, [id, day, meds, news]);

  const move = (by: number) => {
    const next = toLocalIsoDate(new Date(y, m - 1 + by, 1));
    setMonth(next.slice(0, 7));
    setDay(next.slice(0, 7) === today().slice(0, 7) ? today() : next);
  };
  return (
    <Page
      title={first.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
      action={
        <>
          <button className="icon-btn" aria-label="Earlier month" onClick={() => move(-1)}>
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <button className="icon-btn" aria-label="Next month" onClick={() => move(1)}>
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </>
      }
    >
      <p className="a-for">{patient?.name}</p>
      <div className="a-month">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const d = date(i + 1);
          return (
            <button
              key={d}
              aria-pressed={d === day}
              aria-label={dayMonth(d)}
              className={d === today() ? "today" : ""}
              onClick={() => setDay(d)}
            >
              {i + 1}
              <Mark mark={d < today() ? markOf(rows.filter((r) => r.date === d)) : ""} />
            </button>
          );
        })}
      </div>
      <MarkKey />
      <h2 className="a-h2">
        {day === today() ? "Today, " : day === addDays(today(), 1) ? "Tomorrow, " : ""}
        {dayMonth(day)}
      </h2>
      {error && <Note tone="m">{error}</Note>}
      {day === today() && (
        <Card>
          <Row
            lead={<Tile icon={House} tone="a" />}
            title="See today"
            text="Record doses there"
            onClick={go("today")}
          />
        </Card>
      )}
      {doses === null ? (
        <p className="a-none">Loading…</p>
      ) : doses.length ? (
        <Card>
          {doses.map((d) => (
            <Row
              key={d.id}
              lead={<MedArt form={d.form} time={d.time} />}
              title={d.medName}
              text={`${fmtTime(d.time)}, ${
                d.status === "taken"
                  ? `taken${d.actionedByName ? `, by ${d.actionedByName.split(" ")[0]}` : ""}`
                  : d.status === "skipped"
                    ? "skipped"
                    : d.status === "missed" || day < today()
                      ? "not recorded"
                      : d.status === "rescheduled"
                        ? "moved"
                        : d.doseAmount || "planned"
              }`}
            />
          ))}
        </Card>
      ) : (
        !error && <p className="a-none">Nothing planned.</p>
      )}
    </Page>
  );
}

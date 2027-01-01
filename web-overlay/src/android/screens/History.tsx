import { useEffect, useState } from "react";
import { Check, CircleAlert, FileText, HeartPulse } from "lucide-react";
import type { HistoryRow } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { SkeletonList } from "../../components/Skeleton";
import { addDays, today } from "../../lib/dates";
import { err } from "../../lib/errors";
import {
  dayMonth,
  historyText,
  loadHistory,
  markOf,
  readingText,
  readingsIn,
  useRecords, useNews } from "../facts";
import { Card, Choices, Head, MedArt, Note, Row, Tile, go } from "../parts";

const FILTERS = [
  ["", "All"],
  ["taken", "Taken"],
  ["missed", "Not recorded"],
  ["skipped", "Skipped"],
] as const;

/** The last week at a glance, then every dose. */
export function History() {
  const app = useCare();
  const id = app.patient?.id || "";
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [days, setDays] = useState(7);
  const [show, setShow] = useState<string>("");
  const [error, setError] = useState("");
  const { records } = useRecords(id, app.can("medical_history"));
  const last = readingsIn(records)[0];

  const news = useNews();
  useEffect(() => {
    if (!id) return setRows([]);
    let live = true;
    setError("");
    loadHistory(id, addDays(today(), -days), today())
      .then((r) => live && setRows(r.filter((x) => x.status !== "rescheduled")))
      .catch((e) => live && (setError(err(e)), setRows([])));
    return () => {
      live = false;
    };
  }, [id, days, news]);
  useEffect(() => {
    setRows(null);
    setDays(7);
  }, [id]);

  const week = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 7));
  const past = (rows || []).filter((r) => r.date >= week[0] && r.date < today());
  const taken = past.filter((r) => r.status === "taken").length;
  const shown = (rows || []).filter((r) =>
    show ? r.status === show : ["taken", "missed", "skipped"].includes(r.status),
  );
  const dates = [...new Set(shown.map((r) => r.date))].sort().reverse();

  return (
    <div className="a-page">
      <Head
        title={past.length ? `${taken} of ${past.length} taken` : "History"}
        text="Last 7 days"
        person
      />
      {past.length > 0 && (
        <div>
          <div className="card a-week">
            {week.map((d) => {
              const mark = markOf(past.filter((r) => r.date === d));
              return (
                <span key={d}>
                  <Mark mark={mark} />
                  {new Date(`${d}T12:00`).toLocaleDateString("en-IN", { weekday: "short" })}
                </span>
              );
            })}
          </div>
          <MarkKey />
        </div>
      )}
      <Card>
        <Row
          lead={<Tile icon={FileText} />}
          title="Doctor report"
          text="To share or print"
          onClick={go("report")}
        />
        {app.can("medical_history") && (
          <Row
            lead={<Tile icon={HeartPulse} />}
            title="Pressure and sugar"
            text={
              last
                ? `Last: ${readingText(last)}, ${last.date === today() ? "today" : dayMonth(last.date)}`
                : "Add a reading"
            }
            onClick={go("readings")}
          />
        )}
      </Card>
      <Choices label="Show" options={FILTERS} value={show} onChange={setShow} />
      {error && <Note tone="m">{error}</Note>}
      {!rows ? (
        <SkeletonList rows={4} label="Loading history" />
      ) : (
        <>
          {!shown.length && !error && <p className="a-none">Nothing recorded here.</p>}
          {dates.map((d) => (
            <section key={d}>
              <h2 className="a-h2">
                {d === today() ? "Today" : d === addDays(today(), -1) ? "Yesterday" : dayMonth(d)}
              </h2>
              <Card>
                {shown
                  .filter((r) => r.date === d)
                  .sort((a, b) => b.time.localeCompare(a.time))
                  .map((r) => (
                    <Row
                      key={r.id}
                      lead={<MedArt form={r.form} time={r.time} />}
                      title={r.medicineName}
                      text={historyText(r)}
                    />
                  ))}
              </Card>
            </section>
          ))}
          {days < 365 && id && (
            <button className="btn soft full" onClick={() => setDays(days === 7 ? 30 : days + 60)}>
              Show older
            </button>
          )}
        </>
      )}
    </div>
  );
}

export const Mark = ({ mark }: { mark: ReturnType<typeof markOf> }) =>
  mark === "all" ? (
    <Check className="a-mark ok" size={20} strokeWidth={2.6} aria-label="All taken" />
  ) : mark === "some" ? (
    <CircleAlert className="a-mark ask" size={20} aria-label="Not recorded or skipped" />
  ) : (
    <i className="a-mark none" role="img" aria-label="Nothing to show" />
  );
export const MarkKey = () => (
  <p className="a-key" aria-hidden="true">
    <Check size={16} strokeWidth={2.6} /> All taken
    <CircleAlert size={16} /> Not recorded or skipped
  </p>
);

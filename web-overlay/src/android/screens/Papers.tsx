/** Things made to be handed over: the medicine list, the doctor report and the emergency card. */
import { useEffect, useState } from "react";
import { Copy, Download, Phone, Share2 } from "lucide-react";
import { api, type CareTeamMember, type HistoryRow } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { SkeletonList } from "../../components/Skeleton";
import { addDays, fmtTime, today } from "../../lib/dates";
import { err } from "../../lib/errors";
import {
  ageOf,
  allergiesIn,
  byTime,
  dayMonth,
  howOften,
  loadHistory,
  phoneIn,
  readingText,
  readingsIn,
  stockOf,
  timesOf,
  useRecords, useNews } from "../facts";
import { Card, Choices, Note, Page, Row, Switch } from "../parts";
import { sharePdf, shareText } from "../share";

const SOURCE = "As entered by family, not checked by a clinic";

/** Says "Not recorded" rather than "none", because nobody confirmed there are none. */
const allergyLine = (list: string[], failed: boolean) =>
  failed ? "Allergies couldn't be loaded" : `Allergies: ${list.join(", ") || "Not recorded"}`;

export function ShareList() {
  const app = useCare();
  const p = app.patient!;
  const { records, failed } = useRecords(p.id, app.can("medical_history"));
  const [show, setShow] = useState({ age: true, condition: true, doctor: true, stock: false });
  const allergies = allergyLine(allergiesIn(records), failed);
  const about = [show.age && ageOf(p) != null && `${ageOf(p)} years`, show.doctor && p.doctor]
    .filter(Boolean)
    .join(". ");
  const meds = byTime(app.meds).map((m) => ({
    id: m.id,
    name: `${m.name} ${m.strength}`,
    how: [
      m.doseAmount,
      timesOf(m).map(fmtTime).join(", "),
      howOften(m),
      m.withFood && "with food",
      show.condition && m.condition && `for ${m.condition}`,
      show.stock && stockOf(m).left,
    ]
      .filter(Boolean)
      .join(", "),
  }));
  const lines = [
    about,
    allergies,
    "",
    ...meds.flatMap((m) => [`# ${m.name}`, m.how]),
    "",
    `${SOURCE}. ${dayMonth(today(), true)}`,
  ];
  const text = [`Medicine list for ${p.name}`, ...lines.map((l) => l.replace(/^# /, ""))]
    .filter((l, i, a) => l || a[i - 1])
    .join("\n");
  const run = (job: Promise<unknown>) => void job.catch((e) => app.fail(e));
  const waiting = app.can("medical_history") && !records && !failed;

  return (
    <Page
      title="Share medicine list"
      foot={
        <>
          <button
            className="btn primary full"
            disabled={waiting}
            onClick={() => run(shareText(`Medicine list for ${p.name}`, text))}
          >
            <Share2 size={18} aria-hidden="true" />
            Share
          </button>
          <div className="a-two">
            <button
              className="btn soft"
              disabled={waiting}
              onClick={() =>
                run(sharePdf(`${p.name} medicine list`, `Medicine list for ${p.name}`, lines))
              }
            >
              <Download size={18} aria-hidden="true" />
              PDF
            </button>
            <button
              className="btn soft"
              disabled={waiting}
              onClick={() =>
                run(navigator.clipboard.writeText(text).then(() => app.flash("Copied")))
              }
            >
              <Copy size={18} aria-hidden="true" />
              Copy text
            </button>
          </div>
        </>
      }
    >
      <p className="muted">This is exactly what the other person will see.</p>
      <div className="a-paper">
        <h2>{p.name}</h2>
        {about && <p>{about}</p>}
        <p className="a-allergy">{allergies}</p>
        {meds.map((m) => (
          <div key={m.id}>
            <b>{m.name}</b>
            <span>{m.how}</span>
          </div>
        ))}
        <small>{SOURCE}</small>
      </div>
      <h2 className="a-h2">Include</h2>
      <Card>
        <Switch title="Age" on={show.age} onChange={(age) => setShow({ ...show, age })} />
        <Switch
          title="What each medicine is for"
          on={show.condition}
          onChange={(condition) => setShow({ ...show, condition })}
        />
        <Switch
          title="Doctor"
          on={show.doctor}
          onChange={(doctor) => setShow({ ...show, doctor })}
        />
        <Switch
          title="Stock left"
          on={show.stock}
          onChange={(stock) => setShow({ ...show, stock })}
        />
      </Card>
    </Page>
  );
}

export function Report() {
  const app = useCare();
  const p = app.patient!;
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState("");
  const { records } = useRecords(p.id, app.can("medical_history"));
  const from = addDays(today(), -days);
  const to = addDays(today(), -1);
  const news = useNews();
  useEffect(() => setRows(null), [p.id, from, to]);
  useEffect(() => {
    let live = true;
    setError("");
    loadHistory(p.id, from, to)
      .then(
        (r) => live && setRows(r.filter((x) => ["taken", "skipped", "missed"].includes(x.status))),
      )
      .catch((e) => live && setError(err(e)));
    return () => {
      live = false;
    };
  }, [p.id, from, to, news]);

  const ids = [...new Set((rows || []).map((r) => r.medicineId))];
  const meds = ids.map((id) => {
    const mine = rows!.filter((r) => r.medicineId === id);
    return {
      id,
      name: mine[0].medicineName,
      taken: mine.filter((r) => r.status === "taken").length,
      all: mine.length,
    };
  });
  const taken = meds.reduce((n, m) => n + m.taken, 0);
  const all = meds.reduce((n, m) => n + m.all, 0);
  const reads = readingsIn(records).filter((r) => r.date >= from);
  const notTaken = (rows || []).filter((r) => r.status !== "taken");
  const lines = [
    `${dayMonth(from, true)} to ${dayMonth(to, true)}. ${SOURCE}.`,
    `${taken} of ${all} planned doses recorded as taken.`,
    "# Each medicine",
    ...meds.map((m) => `${m.name}: ${m.taken} of ${m.all}`),
    ...(reads.length
      ? [
          "# Pressure and sugar",
          ...reads.map(
            (r) =>
              `${dayMonth(r.date)}${r.time ? `, ${fmtTime(r.time)}` : ""}: ${readingText(r)}${r.note ? `, ${r.note}` : ""}`,
          ),
        ]
      : []),
    ...(notTaken.length
      ? [
          "# Not recorded or skipped",
          ...notTaken.map(
            (r) =>
              `${dayMonth(r.date)}, ${fmtTime(r.time)}: ${r.medicineName}, ${r.status === "skipped" ? "skipped" : "not recorded"}`,
          ),
        ]
      : []),
  ];
  const run = (job: Promise<unknown>) => void job.catch((e) => app.fail(e));

  return (
    <Page
      title="Doctor report"
      foot={
        <div className="a-two">
          <button
            className="btn primary"
            disabled={!all}
            onClick={() =>
              run(sharePdf(`${p.name} dose report`, `Dose report for ${p.name}`, lines))
            }
          >
            <Download size={18} aria-hidden="true" />
            PDF
          </button>
          <button
            className="btn soft"
            disabled={!all}
            onClick={() =>
              run(
                shareText(
                  `Dose report for ${p.name}`,
                  [`Dose report for ${p.name}`, ...lines].join("\n").replace(/^# /gm, "\n"),
                ),
              )
            }
          >
            <Share2 size={18} aria-hidden="true" />
            Text
          </button>
        </div>
      }
    >
      <Choices
        label="Period"
        options={[
          [7, "7 days"],
          [30, "30 days"],
        ]}
        value={days}
        onChange={setDays}
      />
      {error && <Note tone="m">{error}</Note>}
      {!rows && !error && <SkeletonList rows={4} label="Loading report" />}
      {rows && !all && <p className="a-none">No doses were planned in these days.</p>}
      {rows && all > 0 && (
        <div className="a-paper">
          <h2>
            {p.name}
            <b>
              {taken} of {all}
            </b>
          </h2>
          <p>
            {dayMonth(from)} to {dayMonth(to, true)}. {SOURCE}.
          </p>
          {meds.map((m) => (
            <div key={m.id} className="a-meter">
              <span>{m.name}</span>
              <span>
                {m.taken} of {m.all}
              </span>
              <i style={{ ["--w" as string]: `${(m.taken / m.all) * 100}%` }} />
            </div>
          ))}
          {reads.length > 0 && (
            <div>
              <b>Pressure and sugar</b>
              {reads.slice(0, 12).map((r) => (
                <span key={r.id}>
                  {dayMonth(r.date)}: {readingText(r)}
                </span>
              ))}
              {reads.length > 12 && <span>And {reads.length - 12} more in the PDF</span>}
            </div>
          )}
        </div>
      )}
    </Page>
  );
}

export function Emergency() {
  const app = useCare();
  const p = app.patient!;
  const { records, failed } = useRecords(p.id, app.can("medical_history"));
  const [team, setTeam] = useState<CareTeamMember[]>([]);
  useEffect(() => {
    api
      .careTeam(p.id)
      .then(setTeam)
      .catch(() => {});
  }, [p.id]);
  const allergies = allergiesIn(records);
  const people = team.filter((t) => t.phone && t.id !== app.user?.id);
  const doctor = phoneIn(p.doctor);
  return (
    <div className="a-emergency">
      <Page title="Emergency card">
        <h2 className="a-name">{p.name}</h2>
        <p>
          {[ageOf(p) != null && `${ageOf(p)} years`, p.conditions.join(", ")]
            .filter(Boolean)
            .join(". ")}
        </p>
        <a className="btn a-112 full" href="tel:112">
          <Phone size={20} aria-hidden="true" />
          Call 112
        </a>
        <div className="card">
          <b className="a-allergy">Allergies</b>
          <p className="a-big">
            {failed
              ? "Couldn't be loaded. Check the internet."
              : app.can("medical_history") && !records
                ? "Loading…"
                : allergies.join(", ") || "Not recorded"}
          </p>
        </div>
        <div className="card">
          <b>Medicines</b>
          {app.planLoading && <p>Loading…</p>}
          {!app.planLoading && !app.meds.length && <p>None saved</p>}
          {byTime(app.meds).map((m) => (
            <Row
              key={m.id}
              title={`${m.name} ${m.strength}`}
              text={[m.doseAmount, timesOf(m).map(fmtTime).join(", ")].filter(Boolean).join(", ")}
            />
          ))}
          <small>{SOURCE}</small>
        </div>
        {people.map((t) => (
          <a key={t.id} className="btn a-call full" href={`tel:${t.phone}`}>
            <Phone size={18} aria-hidden="true" />
            Call {t.displayName}
          </a>
        ))}
        {doctor && (
          <a className="btn a-call full" href={`tel:${doctor}`}>
            <Phone size={18} aria-hidden="true" />
            Call the doctor
          </a>
        )}
      </Page>
    </div>
  );
}

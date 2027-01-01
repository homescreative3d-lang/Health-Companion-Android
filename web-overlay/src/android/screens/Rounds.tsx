/** Medicine round for care home staff: everyone with a dose in one part of the day. */
import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { api, type Dose, type Organization, type OrgPatient } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { Avatar } from "../../components/Avatar";
import { Modal } from "../../components/Modal";
import { SkeletonList } from "../../components/Skeleton";
import { useNow } from "../../hooks/useNow";
import { DAY_PARTS, fmtTime, part, today, type DayPart } from "../../lib/dates";
import { doseWindow, opensAt } from "../../lib/doseWindow";
import { err } from "../../lib/errors";
import { allergiesIn, isDone, useNews } from "../facts";
import { Card, Choices, MedArt, Note, Row } from "../parts";
import { PartIcon } from "./PartIcon";

type Round = { patient: OrgPatient; doses: Dose[]; allergies: string[] | null };
const REASONS = ["Refused", "Asleep", "Feeling unwell", "Doctor said so", "Not in stock", "Away"];

export function Rounds({
  org,
  onOpen,
}: {
  org: Organization;
  onOpen: (patientId: string) => void;
}) {
  const app = useCare();
  const now = useNow();
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [error, setError] = useState("");
  const [at, setAt] = useState<DayPart>(part(now.toTimeString().slice(0, 5)));
  const [busy, setBusy] = useState<string[]>([]);
  const [give, setGive] = useState<{ r: Round; d: Dose } | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const people = (await api.orgPatients(org.id)).filter((p) => p.medicineCount > 0);
      const out: Round[] = [];
      // A few at a time, so a large home doesn't flood the server.
      for (let i = 0; i < people.length; i += 6)
        out.push(
          ...(await Promise.all(
            people.slice(i, i + 6).map(async (patient) => ({
              patient,
              doses: (await api.getDoses(today(), patient.id)).filter(
                (d) => d.status !== "rescheduled",
              ),
              allergies: await api
                .getMedicalRecords(patient.id)
                .then(allergiesIn)
                .catch(() => null),
            })),
          )),
        );
      setRounds(out.filter((r) => r.doses.length));
    } catch (e) {
      setError(err(e));
    }
  }, [org.id]);
  const news = useNews();
  useEffect(() => {
    void load();
  }, [load, news]);

  const record = async (d: Dose, action: "taken" | "undo" | { skip: string }) => {
    if (busy.includes(d.id)) return;
    setBusy((b) => [...b, d.id]);
    setGive(null);
    try {
      const saved =
        action === "taken"
          ? await api.take(d.id)
          : action === "undo"
            ? await api.undo(d.id)
            : await api.skip(d.id, action.skip);
      setRounds((all) =>
        all!.map((r) => ({
          ...r,
          doses: r.doses.map((x) => (x.id === d.id ? { ...x, ...saved } : x)),
        })),
      );
    } catch (e) {
      app.fail(e);
      void load();
    } finally {
      setBusy((b) => b.filter((x) => x !== d.id));
    }
  };

  const all = rounds || [];
  const inPart = (r: Round, p: DayPart) => r.doses.filter((d) => part(d.time) === p);
  const window = (d: Dose) => doseWindow(today(), d, now);
  const here = all
    .filter((r) => inPart(r, at).length)
    .sort(
      (a, b) =>
        Number(inPart(a, at).every((d) => isDone(d.status))) -
        Number(inPart(b, at).every((d) => isDone(d.status))),
    );
  const doses = here.flatMap((r) => inPart(r, at));
  const count = (s: string) => doses.filter((d) => d.status === s).length;

  return (
    <div className="a-page a-rounds">
      <header className="a-head">
        <div>
          <h1>{at} round</h1>
          <p>
            {here.filter((r) => inPart(r, at).every((d) => isDone(d.status))).length} of{" "}
            {here.length} people done
          </p>
        </div>
        <button className="icon-btn" aria-label="Load again" onClick={() => void load()}>
          <RefreshCw size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="pill-box">
        {DAY_PARTS.map((p) => {
          const d = all.flatMap((r) => inPart(r, p));
          const left = d.filter((x) => !isDone(x.status)).length;
          return (
            <button
              key={p}
              aria-pressed={p === at}
              className={`part-${p.toLowerCase()} ${p === at ? "now" : ""}`}
              onClick={() => setAt(p)}
            >
              <PartIcon part={p} />
              <b>{p}</b>
              <span>{!d.length ? "None" : left ? `${left} left` : "Done"}</span>
            </button>
          );
        })}
      </div>
      {error && <Note tone="m">{error}</Note>}
      {!rounds && !error && <SkeletonList rows={4} label="Loading the round" />}
      {rounds && !here.length && <p className="a-none">Nobody has a dose here.</p>}
      {here.length > 0 && (
        <div className="a-three">
          <span>
            <b>{doses.length - count("taken") - count("skipped")}</b>Waiting
          </span>
          <span>
            <b>{count("taken")}</b>Given
          </span>
          <span>
            <b>{count("skipped")}</b>Not given
          </span>
        </div>
      )}
      {here.map((r) => (
        <div key={r.patient.id} className="card a-card">
          <Row
            lead={<Avatar name={r.patient.name} />}
            title={r.patient.name}
            text={
              r.patient.dob
                ? `Born ${r.patient.dob.split("-").reverse().join("/")}`
                : "No date of birth"
            }
            onClick={() => onOpen(r.patient.id)}
          />
          {r.allergies?.length ? (
            <Note tone="r">
              <b>Allergies: {r.allergies.join(", ")}</b>
            </Note>
          ) : (
            <p className="a-plain">
              {r.allergies ? "No allergies recorded" : "Allergies couldn't be loaded"}
            </p>
          )}
          {inPart(r, at).map((d) => {
            const w = window(d);
            const state = d.status;
            const open = !isDone(state) && ["open", "early"].includes(w);
            return (
              <Row
                key={d.id}
                lead={<MedArt form={d.form} time={d.time} />}
                title={`${d.medName} ${d.strength}`}
                text={
                  state === "taken"
                    ? `Given${d.actionedByName ? ` by ${d.actionedByName}` : ""}`
                    : state === "skipped"
                      ? `Not given. ${d.skipReason || ""}`
                      : `${fmtTime(d.time)}, ${d.doseAmount || "amount not set"}${
                          w === "upcoming"
                            ? `. From ${opensAt(today(), d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`
                            : w === "locked"
                              ? ". Not recorded"
                              : ""
                        }`
                }
                end={
                  open ? (
                    <button
                      className="btn primary sm"
                      disabled={busy.includes(d.id)}
                      aria-label={`Give ${d.medName} to ${r.patient.name}`}
                      onClick={() => setGive({ r, d })}
                    >
                      Give
                    </button>
                  ) : isDone(state) && w !== "locked" ? (
                    <button
                      className="a-small"
                      disabled={busy.includes(d.id)}
                      aria-label={`Undo ${d.medName} for ${r.patient.name}`}
                      onClick={() => void record(d, "undo")}
                    >
                      Undo
                    </button>
                  ) : state === "taken" ? (
                    <Check size={20} className="a-mark ok" aria-hidden="true" />
                  ) : undefined
                }
              />
            );
          })}
        </div>
      ))}
      {give && (
        <Give {...give} onClose={() => setGive(null)} onRecord={(a) => void record(give.d, a)} />
      )}
    </div>
  );
}

/** The last look before giving: right person, medicine, amount and time. */
function Give({
  r,
  d,
  onClose,
  onRecord,
}: {
  r: Round;
  d: Dose;
  onClose: () => void;
  onRecord: (a: "taken" | { skip: string }) => void;
}) {
  const [no, setNo] = useState(false);
  const [why, setWhy] = useState("");
  return (
    <Modal title={r.patient.name} onClose={onClose}>
      {r.allergies?.length ? (
        <Note tone="r">
          <b>Allergies: {r.allergies.join(", ")}</b>
        </Note>
      ) : (
        <p className="a-plain">
          {r.allergies ? "No allergies recorded" : "Allergies couldn't be loaded"}
        </p>
      )}
      <Card>
        <Row
          lead={<MedArt form={d.form} time={d.time} size={52} />}
          title={`${d.medName} ${d.strength}`}
          text={`${d.doseAmount || "Amount not set"}, planned ${fmtTime(d.time)}${d.withFood ? ", with food" : ""}`}
        />
      </Card>
      {no ? (
        <>
          <b>Why was it not given?</b>
          <Choices
            label="Reason"
            options={REASONS.map((x) => [x, x] as const)}
            value={why}
            onChange={setWhy}
          />
          <button
            className="btn primary full"
            disabled={!why}
            onClick={() => onRecord({ skip: why })}
          >
            Save as not given
          </button>
        </>
      ) : (
        <>
          <button className="btn primary full" onClick={() => onRecord("taken")}>
            <Check size={20} aria-hidden="true" />
            Given
          </button>
          <button className="btn soft full" onClick={() => setNo(true)}>
            Not given
          </button>
        </>
      )}
    </Modal>
  );
}

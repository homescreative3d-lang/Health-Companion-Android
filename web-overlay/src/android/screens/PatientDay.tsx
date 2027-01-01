/** The simple screen for someone who takes their own medicines: what is next, and one big button. */
import { useState } from "react";
import { Check, HeartPulse, Phone, Settings } from "lucide-react";
import type { Dose } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { Modal } from "../../components/Modal";
import { useNow } from "../../hooks/useNow";
import { fmtTime, part, today } from "../../lib/dates";
import { doseWindow, opensAt } from "../../lib/doseWindow";
import { setting } from "../look";
import { MedArt, go } from "../parts";

const HINDI: Record<string, string> = {
  "Good morning": "सुप्रभात",
  "Good afternoon": "नमस्ते",
  "Good evening": "शुभ संध्या",
  "Time for medicine": "दवा का समय",
  "Did you take this?": "क्या आपने यह ले ली?",
  "Did you take these?": "क्या आपने ये ले लीं?",
  "Planned for": "समय था",
  "Yes, I took it": "हाँ, ले ली",
  "Yes, I took them": "हाँ, ले लीं",
  "No, or I'm not sure": "नहीं, या याद नहीं",
  "Next, at": "अगली दवा",
  "I took it": "मैंने ले ली",
  "I took them": "मैंने ले लीं",
  "All done for today": "आज की सब दवाएँ हो गईं",
  "Nothing planned today": "आज कोई दवा नहीं है",
  "With food": "खाने के साथ",
  Call: "फ़ोन करें",
  "Get help": "मदद लें",
  OK: "ठीक है",
  "That's all right": "कोई बात नहीं",
  "Please ask your family, doctor or pharmacist before you take it now.":
    "अभी लेने से पहले परिवार, डॉक्टर या फ़ार्मासिस्ट से पूछ लें।",
};
const say = (t: string) => (setting("lang") === "hi" ? HINDI[t] || t : t);

export function PatientDay() {
  const app = useCare();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [unsure, setUnsure] = useState("");
  const [told, setTold] = useState(true);
  const [help, setHelp] = useState(false);
  const p = app.patient!;
  const open = app.doses
    .filter((d) => !["taken", "skipped", "rescheduled"].includes(d.status))
    .filter((d) => doseWindow(today(), d, now) !== "locked")
    .sort((a, b) => a.time.localeCompare(b.time));
  const w = (d: Dose) => doseWindow(today(), d, now);
  const late = (d: Dose) =>
    w(d) === "open" && now.getTime() - opensAt(today(), d).getTime() > 3600_000;
  const first = open.find((d) => d.time !== unsure);
  const list = open.filter((d) => d.time === first?.time);
  const can = !!first && ["early", "open"].includes(w(first));
  const ask = !!first && late(first);
  const many = list.length > 1;
  const sky = part(now.toTimeString().slice(0, 5));
  const hello =
    sky === "Morning" ? "Good morning" : sky === "Afternoon" ? "Good afternoon" : "Good evening";
  const phone = p.ownerPhone || "";
  const owner = (p.ownerName || "").split(" ")[0];

  const took = async () => {
    if (busy) return;
    setBusy(true);
    try {
      for (const d of list) await app.doseAction(d, "taken");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`a-sky sky-${sky.toLowerCase()}`}>
      <header>
        <h1>
          {say(hello)},<br />
          {p.name.split(" ")[0]}
        </h1>
        <button className="icon-btn" aria-label="More" onClick={go("profile")}>
          <Settings size={24} aria-hidden="true" />
        </button>
      </header>
      <section className="a-next">
        {!told ? (
          <>
            <h2>{say("That's all right")}</h2>
            <p>{say("Please ask your family, doctor or pharmacist before you take it now.")}</p>
            <button className="btn soft full" onClick={() => setTold(true)}>
              {say("OK")}
            </button>
          </>
        ) : !first ? (
          <h2>{say(app.doses.length ? "All done for today" : "Nothing planned today")}</h2>
        ) : (
          <>
            <h2>
              {ask
                ? say(many ? "Did you take these?" : "Did you take this?")
                : can
                  ? say("Time for medicine")
                  : `${say("Next, at")} ${fmtTime(first.time)}`}
              {(ask || can) && (
                <small>
                  {say("Planned for")} {fmtTime(first.time)}
                </small>
              )}
            </h2>
            <ul>
              {list.map((d) => (
                <li key={d.id}>
                  <MedArt form={d.form} time={d.time} size={62} />
                  <span>
                    <b>{d.medName}</b>
                    {d.doseAmount}
                    {d.withFood && <small>{say("With food")}</small>}
                  </span>
                </li>
              ))}
            </ul>
            {can && (
              <button className="btn primary full" disabled={busy} onClick={() => void took()}>
                <Check size={26} aria-hidden="true" />
                {say(
                  ask
                    ? many
                      ? "Yes, I took them"
                      : "Yes, I took it"
                    : many
                      ? "I took them"
                      : "I took it",
                )}
              </button>
            )}
            {ask && (
              <button
                className="btn soft full"
                onClick={() => {
                  setUnsure(first.time);
                  setTold(false);
                }}
              >
                {say("No, or I'm not sure")}
              </button>
            )}
          </>
        )}
      </section>
      <footer>
        {phone && (
          <a className="btn a-white" href={`tel:${phone}`}>
            <Phone size={22} aria-hidden="true" />
            {say("Call")} {owner}
          </a>
        )}
        <button className="btn a-help" onClick={() => setHelp(true)}>
          <HeartPulse size={22} aria-hidden="true" />
          {say("Get help")}
        </button>
      </footer>
      {help && (
        <Modal title={say("Get help")} onClose={() => setHelp(false)}>
          <a className="btn a-help full" href="tel:112">
            <Phone size={20} aria-hidden="true" />
            112
          </a>
          {phone && (
            <a className="btn soft full" href={`tel:${phone}`}>
              <Phone size={20} aria-hidden="true" />
              {say("Call")} {p.ownerName}
            </a>
          )}
        </Modal>
      )}
    </div>
  );
}

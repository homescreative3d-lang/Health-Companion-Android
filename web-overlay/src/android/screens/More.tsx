import { useState } from "react";
import {
  Bell,
  BookOpen,
  Building2,
  CircleHelp,
  Compass,
  Download,
  Eye,
  FileText,
  HeartPulse,
  History,
  Info,
  KeyRound,
  Mail,
  Phone,
  Plus,
  ScrollText,
  Settings as Cog,
  Shield,
  Smartphone,
  ToggleRight,
  User,
  Users,
} from "lucide-react";
import { api, type Patient } from "../../api";
import { useCare } from "../../hooks/CareAppContext";
import { Avatar } from "../../components/Avatar";
import { confirmAction } from "../../components/ConfirmHost";
import { Field } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { addDays, dateLabel, today } from "../../lib/dates";
import { isAndroidApp, TendedNative } from "../../native/tendedNative";
import { FeatureFlagsDialog } from "../../screens/modals/FeatureFlagsDialog";
import {
  aboutPerson,
  allergiesIn,
  loadHistory,
  phoneIn,
  readingText,
  readingsIn,
  useRecords,
} from "../facts";
import { saveLook, saveSetting, savedLook, setting, type Look } from "../look";
import {
  AllergyNote,
  Card,
  Choices,
  Head,
  MedArt,
  Note,
  Page,
  Row,
  Switch,
  Tile,
  go,
} from "../parts";
import { shareFile } from "../share";
import { SyncSetting, signOutSafely } from "./SyncStatus";

const openHelp = () => document.querySelector<HTMLElement>(".help-fab")?.click();
const openPerson = (app: ReturnType<typeof useCare>, p: Patient, tab: "person" | "emergency") =>
  void app.selectPatient(p, tab);

export function More() {
  const app = useCare();
  const people = app.patients.filter((p) => p.id && (p.name || p.relationship !== "self"));
  const family = app.family[0];
  return (
    <div className="a-page">
      <Head title="More" />
      <Card>
        <Row
          lead={<Tile icon={Cog} />}
          title="Settings"
          text="Reminders, text size, account"
          onClick={go("settings")}
        />
        <Row
          lead={<Tile icon={CircleHelp} />}
          title="Help"
          text="Ask a question or email support"
          onClick={openHelp}
        />
        <Row
          lead={<Tile icon={Compass} />}
          title="Show me around"
          text="A quick tour of the app"
          onClick={() => window.dispatchEvent(new Event("tended:tour"))}
        />
      </Card>
      <h2 className="a-h2">People</h2>
      {people.map((p) => {
        const phone = p.mobile || "";
        return (
          <div key={p.id} className="card a-person">
            <Row
              lead={<Avatar name={p.name} src={p.profileImageUrl} />}
              title={p.name || "Unnamed"}
              text={aboutPerson(p)}
              onClick={() => openPerson(app, p, "person")}
            />
            <div>
              {phone ? (
                <a className="a-small" href={`tel:${phone}`}>
                  <Phone size={17} aria-hidden="true" />
                  Call
                </a>
              ) : (
                !app.readOnly &&
                p.relationship !== "self" && (
                  <button
                    className="a-small"
                    onClick={() => void app.selectPatient(p, "patientDetailsEdit")}
                  >
                    <Plus size={17} aria-hidden="true" />
                    Add number
                  </button>
                )
              )}
              <button className="a-small" onClick={() => openPerson(app, p, "emergency")}>
                <HeartPulse size={17} aria-hidden="true" />
                Emergency
              </button>
            </div>
          </div>
        );
      })}
      {!app.readOnly && (
        <button className="btn soft full" onClick={() => app.startAddPatient()}>
          <Plus size={18} aria-hidden="true" />
          Add person
        </button>
      )}
      {app.can("family_sharing") && !app.readOnly && (
        <>
          <h2 className="a-h2">{family?.name || "Family"}</h2>
          <Card>
            {family?.members.map((m) => (
              <Row
                key={m.id}
                lead={<Avatar name={m.displayName} src={m.profileImageUrl} />}
                title={m.isMe ? `${m.displayName.split(" ")[0]} (you)` : m.displayName}
                text={m.role === "admin" ? "Family admin" : "Member"}
                onClick={go("family")}
              />
            ))}
            <Row
              lead={<Tile icon={family ? Mail : Users} />}
              title={family ? "Invitations" : "Start a family"}
              text={
                family
                  ? family.pending.length
                    ? `${family.pending.length} waiting for an answer`
                    : "Invite someone who helps"
                  : "Share the care with people you trust"
              }
              onClick={go("family")}
            />
          </Card>
        </>
      )}
    </div>
  );
}

export function Person() {
  const app = useCare();
  const p = app.patient!;
  const { records } = useRecords(p.id, app.can("medical_history"));
  const doctor = phoneIn(p.doctor);
  const last = readingsIn(records)[0];
  const first = p.name.split(" ")[0] || "this person";
  return (
    <Page
      title={
        <span className="a-title">
          <Avatar name={p.name} src={p.profileImageUrl} />
          <span>
            {p.name || "Unnamed"}
            <small>{aboutPerson(p)}</small>
          </span>
        </span>
      }
    >
      <AllergyNote allergies={allergiesIn(records)} />
      <Card>
        <Row
          lead={<Tile icon={User} />}
          title={p.doctor || "No doctor added"}
          text="Doctor"
          end={
            doctor && (
              <a className="a-small" href={`tel:${doctor}`}>
                <Phone size={17} aria-hidden="true" />
                Call
              </a>
            )
          }
        />
        <Row
          lead={<Tile icon={HeartPulse} />}
          title="Health conditions"
          text={p.conditions.join(", ") || "None added"}
        />
      </Card>
      <Card>
        {app.can("medical_history") && (
          <>
            <Row
              lead={<Tile icon={HeartPulse} />}
              title="Pressure and sugar"
              text={last ? readingText(last) : "Add a reading"}
              onClick={go("readings")}
            />
            <Row
              lead={<Tile icon={FileText} />}
              title="Health records"
              text="Prescriptions, tests, allergies"
              onClick={go("records")}
            />
          </>
        )}
        <Row
          lead={<Tile icon={Shield} tone="r" />}
          title="Emergency card"
          text="Allergies, medicines, contacts"
          onClick={go("emergency")}
        />
      </Card>
      <Card>
        <Row
          lead={<Tile icon={User} />}
          title={app.readOnly ? "All details" : "Details and photo"}
          text={app.readOnly ? `About ${first}` : "Name, age, contact, doctor, files"}
          onClick={go("patientDetails")}
        />
      </Card>
    </Page>
  );
}

export function Settings() {
  const app = useCare();
  const user = app.user!;
  const [flags, setFlags] = useState(false);
  const [note, setNote] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);

  const password = async () => {
    const ok = await confirmAction({
      title: "Change your password?",
      message: `We email a link to ${user.email}. Open it to choose a new password.`,
      confirmLabel: "Email me a link",
      tone: "default",
    });
    if (!ok) return;
    try {
      await api.forgotPassword(user.email);
      app.flash("Check your email");
    } catch (e) {
      app.fail(e);
    }
  };
  /** Everything about the chosen person, as a table that opens in Excel. */
  const download = async () => {
    setBusy(true);
    try {
      const p = app.patient!;
      const rows = await loadHistory(p.id, addDays(today(), -365), today());
      const cell = (v: unknown) => {
        const s = String(v ?? "");
        // A leading sign would run as a formula in a spreadsheet.
        return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
      };
      const line = (...c: unknown[]) => c.map(cell).join(",");
      const csv = [
        line("Medicine", "Strength", "Each time", "Times", "For", "Stock", "Unit"),
        ...app.meds.map((m) =>
          line(
            m.name,
            m.strength,
            m.doseAmount,
            m.times.join(" "),
            m.condition,
            m.stockQuantity,
            m.stockUnit,
          ),
        ),
        "",
        line("Date", "Planned", "Medicine", "Status", "Recorded at", "Recorded by", "Reason"),
        ...rows.map((r) =>
          line(
            r.date,
            r.time,
            r.medicineName,
            r.status === "missed" ? "not recorded" : r.status,
            r.takenAt,
            r.actionedByName,
            r.skipReason,
          ),
        ),
      ].join("\r\n");
      await shareFile(
        `${p.name || "Tended"} medicines and doses.csv`,
        new Blob(["\ufeff", csv], { type: "text/csv" }),
      );
    } catch (e) {
      app.fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Settings">
      <Card>
        <Row
          lead={<Avatar name={user.displayName} src={user.profileImageUrl} />}
          title={user.displayName}
          text={user.email}
          onClick={go("profileDetails")}
        />
      </Card>
      <h2 className="a-h2">Medicines</h2>
      <Card>
        <Row
          lead={<Tile icon={Bell} />}
          title="Reminders and alarms"
          text="When and how we remind you"
          onClick={go("notifications")}
        />
        {isAndroidApp() && (
          <Row
            lead={<Tile icon={Smartphone} />}
            title="App updates & alarms"
            text="Check for updates, test an alarm"
            onClick={() => void TendedNative.openAppSettings()}
          />
        )}
      </Card>
      <h2 className="a-h2">This phone</h2>
      <Card>
        <Row
          lead={<Tile icon={Eye} />}
          title="Display"
          text="Colours, text size, clock"
          onClick={go("display")}
        />
        <Row
          lead={<Tile icon={KeyRound} />}
          title="Change password"
          text="We email you a link"
          onClick={() => void password()}
        />
      </Card>
      <h2 className="a-h2">Your data</h2>
      <Card>
        <SyncSetting />
        {app.can("change_history") && (
          <Row
            lead={<Tile icon={History} />}
            title="Activity log"
            text="Who changed what, and when"
            onClick={go("activity")}
          />
        )}
        {app.patient?.id && (
          <Row
            lead={<Tile icon={Download} />}
            title={busy ? "Preparing…" : "Download my data"}
            text={`${app.patient.name || "Medicines"}: medicines and doses, opens in Excel`}
            onClick={() => !busy && void download()}
          />
        )}
      </Card>
      <h2 className="a-h2">About</h2>
      <Card>
        <Row
          lead={<Tile icon={BookOpen} />}
          title="How to use Tended"
          text="Step by step"
          onClick={() => app.setGuide(true)}
        />
        <Row
          lead={<Tile icon={Info} />}
          title="Medical note"
          text="What Tended is not"
          onClick={() => setNote(true)}
        />
        {app.isSystemAdmin && (
          <Row
            lead={<Tile icon={ToggleRight} />}
            title="Feature flags"
            text="For Tended admins"
            onClick={() => setFlags(true)}
          />
        )}
        {(user.enterpriseAccess || (user.organizations?.length ?? 0) > 0) && (
          <Row
            lead={<Tile icon={Building2} />}
            title="Care home or clinic"
            text="Switch to your organisation"
            onClick={() => app.setWorkspace("enterprise")}
          />
        )}
      </Card>
      <button className="btn a-danger full" onClick={() => void signOutSafely(app.signOut)}>
        Sign out
      </button>
      <button className="text-btn a-quiet" onClick={() => setClosing(true)}>
        Close my account
      </button>
      {flags && <FeatureFlagsDialog onClose={() => setFlags(false)} />}
      {closing && <CloseAccount onClose={() => setClosing(false)} />}
      {note && (
        <Modal title="Medical note" onClose={() => setNote(false)}>
          <p>Tended helps you manage and record medicines. It does not give medical advice.</p>
          <p>
            It is not a medical device. It never tells you what to take, how much, or when to change
            a dose. Ask your doctor or pharmacist about any doubt.
          </p>
          <p>In an emergency in India, call 112.</p>
        </Modal>
      )}
    </Page>
  );
}

function CloseAccount({ onClose }: { onClose: () => void }) {
  const app = useCare();
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Close your account?"
      onClose={onClose}
      actions={
        <button
          className="btn danger full"
          disabled={word !== "DELETE" || busy}
          onClick={() => {
            setBusy(true);
            void app.deleteAccount().finally(() => setBusy(false));
          }}
        >
          {busy ? "Closing…" : "Close my account"}
        </button>
      }
    >
      <p>
        This works when no doses are waiting, or when everyone you care for has another caregiver.
        Their plans move to that caregiver. It can't be undone.
      </p>
      <Field label="Type DELETE to confirm">
        <input
          className="input"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          autoCapitalize="characters"
        />
      </Field>
    </Modal>
  );
}

export function Display() {
  const [look, setLook] = useState<Look>(savedLook);
  const [, redraw] = useState(0);
  const set = (key: Parameters<typeof saveSetting>[0], value: string) => {
    saveSetting(key, value);
    redraw((n) => n + 1);
  };
  return (
    <Page title="Display">
      <Card>
        <Row
          lead={<MedArt form="Pill" time="Evening" />}
          title="Metformin"
          text={`500 mg, 1 tablet, ${setting("clock") === "24" ? "20:00" : "8:00 PM"}`}
          end={<span className="a-tag t-a">Preview</span>}
        />
      </Card>
      <h2 className="a-h2">Colours</h2>
      <Choices
        label="Colours"
        options={[
          ["phone", "Same as phone"],
          ["light", "Light"],
          ["dark", "Dark"],
        ]}
        value={look}
        onChange={(v) => {
          setLook(v);
          saveLook(v);
        }}
      />
      <h2 className="a-h2">Text size</h2>
      <Choices
        label="Text size"
        options={[
          ["", "Normal"],
          ["large", "Large"],
          ["huge", "Extra large"],
        ]}
        value={setting("text")}
        onChange={(v) => set("text", v)}
      />
      <h2 className="a-h2">Clock</h2>
      <Choices
        label="Clock"
        options={[
          ["", "8:00 PM"],
          ["24", "20:00"],
        ]}
        value={setting("clock")}
        onChange={(v) => set("clock", v)}
      />
      <Card>
        <Switch
          title="Bolder text"
          text="Easier to read in bright light"
          on={setting("bold") === "1"}
          onChange={(on) => set("bold", on ? "1" : "")}
        />
      </Card>
      <h2 className="a-h2">Patient screen language</h2>
      <Choices
        label="Patient screen language"
        options={[
          ["", "English"],
          ["hi", "हिन्दी"],
        ]}
        value={setting("lang")}
        onChange={(v) => set("lang", v)}
      />
      <p className="muted">Used on the simple screen that a linked patient sees.</p>
    </Page>
  );
}

/** What needs attention, and what is already dealt with. */
export function Alerts() {
  const app = useCare();
  const [done, setDone] = useState(false);
  const isNew = (n: (typeof app.notifications)[number]) => !n.isRead && !n.resolvedAt;
  const list = app.notifications.filter((n) => isNew(n) !== done);
  const days = [...new Set(list.map((n) => day(n.createdAt)))];
  return (
    <Page
      title="Alerts"
      action={
        <button className="icon-btn" aria-label="Reminder settings" onClick={go("notifications")}>
          <Cog size={21} aria-hidden="true" />
        </button>
      }
    >
      <Choices
        label="Show"
        options={[
          ["new", "New"],
          ["done", "Done"],
        ]}
        value={done ? "done" : "new"}
        onChange={(v) => setDone(v === "done")}
      />
      {!list.length && <p className="a-none">{done ? "Nothing here yet." : "Nothing new."}</p>}
      {days.map((d) => (
        <section key={d}>
          <h2 className="a-h2">{dateLabel(d)}</h2>
          <Card>
            {list
              .filter((n) => day(n.createdAt) === d)
              .map((n) => (
                <Row
                  key={n.id}
                  lead={
                    <Tile
                      icon={iconFor(n.type)}
                      tone={/missed|refill|stock/.test(n.type) ? "m" : ""}
                    />
                  }
                  title={n.title}
                  text={n.message}
                  onClick={() => app.openNotification(n)}
                />
              ))}
          </Card>
        </section>
      ))}
      {!done && list.length > 1 && (
        <button className="btn soft full" onClick={() => void app.readAllNotifications()}>
          Mark all as done
        </button>
      )}
      <Note>Doses you can still record are on Today.</Note>
    </Page>
  );
}
const day = (at: string) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const iconFor = (type: string) =>
  /family|invite|patient|member/.test(type) ? Users : /refill|stock/.test(type) ? ScrollText : Bell;

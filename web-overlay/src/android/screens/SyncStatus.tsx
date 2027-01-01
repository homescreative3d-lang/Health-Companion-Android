/** What the person needs to know about data on this phone, and nothing when all is well. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BellOff, CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { useCare } from "../../hooks/CareAppContext";
import { confirmAction } from "../../components/ConfirmHost";
import { fmtTime, today, toLocalIsoDate } from "../../lib/dates";
import { isAndroidApp, TendedNative } from "../../native/tendedNative";
import { phone, type Check } from "../device/phone";
import { dayMonth } from "../facts";
import { Page, Switch, go } from "../parts";

export const usePhone = () => useSyncExternalStore(phone.watch, phone.state);

const when = (at: string) => {
  const d = new Date(at);
  const date = toLocalIsoDate(d);
  const time = fmtTime(d.toTimeString().slice(0, 5));
  return date === today() ? time : `${dayMonth(date)}, ${time}`;
};
const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`;

/** The line above Today while something is waiting or needs a look. */
export function SyncLine() {
  const app = useCare();
  const s = usePhone();
  // After offline work has been sent, show what the server and other phones have now.
  const had = useRef(s.waiting);
  useEffect(() => {
    const sent = had.current > 0 && !s.waiting && s.cloud.enabled;
    had.current = s.waiting;
    if (sent && app.patient?.id) void app.selectPatient(app.patient);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.waiting]);
  const [silent, setSilent] = useState(0);
  useEffect(() => {
    if (!isAndroidApp()) return;
    const look = () =>
      !document.hidden &&
      void TendedNative.getStatus()
        .then((n) => setSilent(n.problems))
        .catch(() => {});
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  // Only worth a line when it takes a moment.
  const first = !s.ready && s.sending;
  const old = s.ready && s.sending && s.online && Date.now() - Date.parse(s.syncedAt) > 10 * 60_000;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!first && !old) return setSlow(false);
    const t = window.setTimeout(() => setSlow(true), 1500);
    return () => window.clearTimeout(t);
  }, [first, old]);
  return (
    <>
      {slow && (
        <p className="a-offline" role="status">
          <RefreshCw size={18} aria-hidden="true" />
          {first ? "Saving everything on this phone, so it works without internet." : "Looking for changes from other phones."}
        </p>
      )}
      {silent > 0 && (
        <button className="a-offline ask" onClick={() => void TendedNative.openAppSettings()}>
          <BellOff size={18} aria-hidden="true" />
          Reminders may not ring on this phone. Tap to fix.
        </button>
      )}
      {s.ready && s.cloud.enabled && !s.online && (
        <p className="a-offline" role="status">
          <CloudOff size={18} aria-hidden="true" />
          {s.waiting
            ? `No internet. ${changes(s.waiting)} saved on this phone.`
            : "No internet. You can keep recording doses."}
        </p>
      )}
      {s.checks.length > 0 && (
        <button className="a-offline ask" onClick={go("checks")}>
          <TriangleAlert size={18} aria-hidden="true" />
          {s.checks.length === 1 ? "1 thing to check" : `${s.checks.length} things to check`}
        </button>
      )}
    </>
  );
}

const FIELD: Record<string, string> = {
  name: "Name",
  strength: "Strength",
  doseAmount: "Amount each time",
  times: "Times",
  withFood: "With food",
  condition: "What it is for",
  frequencyPattern: "How often",
  startDate: "Starts",
  refillThreshold: "Refill reminder",
  dob: "Date of birth",
  conditions: "Health conditions",
  mobile: "Mobile number",
  doctor: "Doctor",
  notes: "Care notes",
  medicalHistory: "Medical history",
  title: "Title",
  details: "Details",
};
const say = (v: unknown): string =>
  Array.isArray(v)
    ? v.map(say).join(", ") || "Empty"
    : typeof v === "boolean"
      ? v
        ? "Yes"
        : "No"
      : /^\d\d:\d\d$/.test(String(v))
        ? fmtTime(String(v))
        : String(v ?? "") || "Empty";

/** Things two phones recorded differently. A person decides, never the app. */
export function Checks() {
  const app = useCare();
  const { checks, online } = usePhone();
  const [busy, setBusy] = useState("");
  const mine = async (c: Check) => {
    setBusy(c.id);
    try {
      await phone.useMine(c);
      if (app.patient) await app.selectPatient(app.patient);
      app.flash("Yours is in use now");
    } catch (e) {
      app.fail(e);
    } finally {
      setBusy("");
    }
  };
  return (
    <Page title="Please check">
      {!checks.length && <p className="a-none">Nothing to check.</p>}
      {checks.map((c) => (
        <div key={c.id} className="card a-check">
          <h2>{c.title}</h2>
          <p>{c.text}</p>
          {c.fields?.map((f) => (
            <dl key={f.key}>
              <dt>{FIELD[f.key] || f.key}</dt>
              <dd>
                <span>In use now</span>
                {say(f.theirs)}
              </dd>
              <dd>
                <span>Yours</span>
                {say(f.mine)}
              </dd>
            </dl>
          ))}
          <small>You made this change {when(c.at)}</small>
          <div className="a-two">
            {c.fields && c.path && (
              <button className="btn primary" disabled={!!busy || !online} onClick={() => void mine(c)}>
                {busy === c.id ? "Saving…" : "Use mine"}
              </button>
            )}
            <button className="btn soft" disabled={!!busy} onClick={() => void phone.close(c)}>
              {c.fields && c.path ? "Keep theirs" : "Done"}
            </button>
          </div>
        </div>
      ))}
    </Page>
  );
}

/** Settings: the switch is only there for someone who uses Tended alone. */
export function SyncSetting() {
  const app = useCare();
  const s = usePhone();
  const [busy, setBusy] = useState(false);
  if (!s.ready) return null;
  const change = async (on: boolean) => {
    const ok = await confirmAction(
      on
        ? {
            title: "Sync with the server?",
            message: `${s.waiting ? `${changes(s.waiting)} from this phone will be sent. ` : ""}You can then sign in on another phone and share with family.`,
            confirmLabel: "Turn on",
            tone: "default",
          }
        : {
            title: "Keep data only on this phone?",
            message:
              "If you lose this phone or remove Tended, what you record from now on is gone. The copy already on our server stays as it is today. Other phones stop getting updates.",
            confirmLabel: "Only this phone",
            tone: "danger",
          },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await phone.setCloud(on);
      app.flash(on ? "Your data is in sync" : "Your data stays on this phone");
    } catch (e) {
      app.fail(e);
    } finally {
      setBusy(false);
    }
  };
  return s.cloud.canChange ? (
    <Switch
      title={busy ? "Please wait…" : "Sync with the server"}
      text={
        s.cloud.enabled
          ? s.syncedAt
            ? `Last synced ${when(s.syncedAt)}`
            : "On"
          : "Off. Your data is only on this phone"
      }
      on={s.cloud.enabled}
      onChange={(on) => !busy && void change(on)}
    />
  ) : null;
}

/** Signing out removes the copy on this phone, unless it holds something the server doesn't have. */
export async function signOutSafely(signOut: () => void) {
  const s = phone.state();
  if (s.ready && (s.waiting || !s.cloud.enabled)) {
    const ok = await confirmAction({
      title: "Sign out?",
      message: s.cloud.enabled
        ? `${changes(s.waiting)} haven't reached the server yet. They stay on this phone and are sent when you sign in here again.`
        : "Your data is only on this phone. It stays here and opens when you sign in on this phone again.",
      confirmLabel: "Sign out",
      tone: "default",
    });
    if (!ok) return;
  }
  await phone.leave().catch(() => {});
  signOut();
}
